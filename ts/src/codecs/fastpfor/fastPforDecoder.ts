import {
    MASKS,
    DEFAULT_PAGE_SIZE,
    BLOCK_SIZE,
    greatestMultiple,
    roundUpToMultipleOf32,
    normalizePageSize,
} from "./fastPforShared.ts";
import {
    fastUnpack32_2,
    fastUnpack32_3,
    fastUnpack32_4,
    fastUnpack32_5,
    fastUnpack32_6,
    fastUnpack32_7,
    fastUnpack32_8,
    fastUnpack32_9,
    fastUnpack32_10,
    fastUnpack32_11,
    fastUnpack32_12,
    fastUnpack32_16,
    fastUnpack256_1,
    fastUnpack256_2,
    fastUnpack256_3,
    fastUnpack256_4,
    fastUnpack256_5,
    fastUnpack256_6,
    fastUnpack256_7,
    fastUnpack256_8,
    fastUnpack256_16,
    fastUnpack256_Generic,
} from "./fastPforUnpack.ts";

/**
 * FastPFOR decoding implementation.
 *
 * @remarks
 * Terminology note: "exceptions" in FastPFOR refer to **outlier values** within a block that do not fit in the
 * chosen base bit-width for that block. These are stored in separate "exception streams" and later applied back
 * to the unpacked base values. This is unrelated to JavaScript/TypeScript runtime exceptions.
 */

/**
 * Workspace for the FastPFOR decoder.
 */
export type FastPforDecoderWorkspace = {
    dataToBePacked: Array<Uint32Array>;
    dataPointers: Int32Array;
    exceptionSizes: Int32Array;
};

/**
 * Workspace for decoding the FastPFOR *wire format* (big-endian int32 words).
 *
 * @remarks
 * This workspace owns:
 * - a scratch `encodedWords` buffer to materialize big-endian words
 * - the reusable `FastPforDecoderWorkspace` used by `decodeFastPforInt32`
 *
 * The caller is responsible for creating and reusing this object.
 */
export type FastPforWireDecodeWorkspace = {
    encodedWords: Uint32Array;
    decoderWorkspace: FastPforDecoderWorkspace;
};

const MAX_BIT_WIDTH = 32;
const BIT_WIDTH_SLOTS = MAX_BIT_WIDTH + 1;

const PAGE_SIZE = normalizePageSize(DEFAULT_PAGE_SIZE);
/**
 * An upper bound on the values one payload word can encode. Each block of 256 values costs at least its
 * 2-byte header, so a word of metadata covers at most 512 values, and a tail word holds at most 4.
 */
const MAX_VALUES_PER_WORD = 1024;

/**
 * Creates an isolated workspace for decoding.
 * Reusing a workspace across calls avoids repeated allocations.
 */
export function createDecoderWorkspace(): FastPforDecoderWorkspace {
    return {
        dataToBePacked: new Array(BIT_WIDTH_SLOTS),
        dataPointers: new Int32Array(BIT_WIDTH_SLOTS),
        exceptionSizes: new Int32Array(BIT_WIDTH_SLOTS),
    };
}

export function createFastPforWireDecodeWorkspace(
    initialEncodedWordCapacity: number = 16,
): FastPforWireDecodeWorkspace {
    if (initialEncodedWordCapacity < 0) {
        throw new RangeError(`initialEncodedWordCapacity must be >= 0, got ${initialEncodedWordCapacity}`);
    }

    const capacity = Math.max(16, initialEncodedWordCapacity | 0);
    return {
        encodedWords: new Uint32Array(capacity),
        decoderWorkspace: createDecoderWorkspace(),
    };
}

export function ensureFastPforWireEncodedWordsCapacity(
    workspace: FastPforWireDecodeWorkspace,
    requiredWordCount: number,
): Uint32Array {
    if (requiredWordCount <= workspace.encodedWords.length) return workspace.encodedWords;

    const next = new Uint32Array(Math.max(16, requiredWordCount * 2));
    workspace.encodedWords = next;
    return next;
}

/**
 * Reads byte `pos` of the payload, numbering the bytes of each word from its lowest.
 */
function metaByte(inValues: Uint32Array, pos: number): number {
    return (inValues[pos >>> 2] >>> ((pos & 3) << 3)) & 0xff;
}

/**
 * Unpacks the per-bitWidth "exception streams" described by the page's bitmap.
 *
 * @remarks
 * For each bit-width present in the bitmap, a stream header gives the count of outlier values for that
 * bit-width, followed by packed bits representing those values.
 *
 * @param inValues - Packed input (32-bit words).
 * @param inExcept - Offset (32-bit word index) where the exception bitmap starts.
 * @param workspace - Decoder workspace used to store the unpacked exception streams.
 * @returns The new input offset (32-bit word index) after consuming all exception streams.
 */
function unpackExceptionStreams(inValues: Uint32Array, inExcept: number, workspace: FastPforDecoderWorkspace): number {
    const bitmap = inValues[inExcept++] | 0;
    const dataToBePacked = workspace.dataToBePacked;
    // The exception arrays hold this page's exceptions only. Clear the sizes an earlier page or decode call
    // left, so a block cannot apply exceptions this page never wrote.
    workspace.exceptionSizes.fill(0);

    for (let bitWidth = 2; bitWidth <= MAX_BIT_WIDTH; bitWidth = (bitWidth + 1) | 0) {
        if (((bitmap >>> (bitWidth - 1)) & 1) === 0) continue;

        if (inExcept >= inValues.length) {
            throw new Error(
                `FastPFOR decode: truncated exception stream header (bitWidth=${bitWidth}, streamWordIndex=${inExcept}, needWords=1, availableWords=${inValues.length - inExcept}, encodedWords=${inValues.length})`,
            );
        }
        const size = inValues[inExcept++] >>> 0;
        const roundedUp = roundUpToMultipleOf32(size);

        const wordsNeeded = Math.ceil((size * bitWidth) / 32);
        if (inExcept + wordsNeeded > inValues.length) {
            throw new Error(
                `FastPFOR decode: truncated exception stream (bitWidth=${bitWidth}, size=${size}, streamWordIndex=${inExcept}, needWords=${wordsNeeded}, availableWords=${inValues.length - inExcept}, encodedWords=${inValues.length})`,
            );
        }

        // A page holds at most one exception per value.
        if (size > PAGE_SIZE) {
            throw new Error(
                `FastPFOR decode: exception stream of ${size} values for bitWidth=${bitWidth} exceeds the page size ${PAGE_SIZE}`,
            );
        }

        let exceptionStream = dataToBePacked[bitWidth];
        if (!exceptionStream || exceptionStream.length < roundedUp) {
            exceptionStream = dataToBePacked[bitWidth] = new Uint32Array(roundedUp);
        }

        let j = 0;
        for (; j < size; j = (j + 32) | 0) {
            fastUnpack32(inValues, inExcept, exceptionStream, j, bitWidth);
            inExcept = (inExcept + bitWidth) | 0;
        }

        const overflow = (j - size) | 0;
        inExcept = (inExcept - ((overflow * bitWidth) >>> 5)) | 0;

        workspace.exceptionSizes[bitWidth] = size;
    }

    return inExcept;
}

/**
 * Unpacks one 256-value block from the packed bitstream using a specialized implementation for common widths.
 *
 * @param inValues - Packed input (32-bit words).
 * @param inPos - Input offset (32-bit word index) where the packed block starts.
 * @param out - Output buffer.
 * @param outPos - Output offset where the 256 values will be written.
 * @param bitWidth - Base bit-width used for this block.
 * @returns The new input offset (32-bit word index) right after the packed block data.
 */
function unpackBlock256(
    inValues: Uint32Array,
    inPos: number,
    out: Uint32Array,
    outPos: number,
    bitWidth: number,
): number {
    switch (bitWidth) {
        case 1:
            fastUnpack256_1(inValues, inPos, out, outPos);
            break;
        case 2:
            fastUnpack256_2(inValues, inPos, out, outPos);
            break;
        case 3:
            fastUnpack256_3(inValues, inPos, out, outPos);
            break;
        case 4:
            fastUnpack256_4(inValues, inPos, out, outPos);
            break;
        case 5:
            fastUnpack256_5(inValues, inPos, out, outPos);
            break;
        case 6:
            fastUnpack256_6(inValues, inPos, out, outPos);
            break;
        case 7:
            fastUnpack256_7(inValues, inPos, out, outPos);
            break;
        case 8:
            fastUnpack256_8(inValues, inPos, out, outPos);
            break;
        case 16:
            fastUnpack256_16(inValues, inPos, out, outPos);
            break;
        default:
            fastUnpack256_Generic(inValues, inPos, out, outPos, bitWidth);
            break;
    }

    return (inPos + (bitWidth << 3)) | 0;
}

/**
 * Reads and validates the 2-byte block header from the page's metadata.
 *
 * @remarks
 * The header is `[bitWidth, exceptionCount]`, both stored as single bytes.
 *
 * @param inValues - Packed input (32-bit words), whose bytes hold the metadata.
 * @param metaEnd - The byte length of the payload, which bounds the metadata.
 * @param bytePosIn - Current byte offset in the payload.
 * @param block - Block index within the page (for error messages).
 * @returns The parsed header and the updated `bytePosIn`.
 */
function readBlockHeader(
    inValues: Uint32Array,
    metaEnd: number,
    bytePosIn: number,
    block: number,
): { bitWidth: number; exceptionCount: number; bytePosIn: number } {
    if (bytePosIn + 2 > metaEnd) {
        throw new Error(
            `FastPFOR decode: metadata runs past the payload at block=${block} (need 2 bytes for [bitWidth, exceptionCount], bytePos=${bytePosIn}, payloadBytes=${metaEnd})`,
        );
    }

    const bitWidth = metaByte(inValues, bytePosIn++);
    const exceptionCount = metaByte(inValues, bytePosIn++);

    if (bitWidth > MAX_BIT_WIDTH) {
        throw new Error(
            `FastPFOR decode: invalid bitWidth=${bitWidth} at block=${block} (expected 0..${MAX_BIT_WIDTH}). This likely indicates corrupted or truncated input.`,
        );
    }

    return { bitWidth, exceptionCount, bytePosIn };
}

/**
 * Reads and validates the exception header for a block.
 *
 * @remarks
 * The header contains `maxBits` (1 byte), which defines the width of the outlier values as
 * `exceptionBitWidth = maxBits - bitWidth`.
 *
 * @param inValues - Packed input (32-bit words), whose bytes hold the metadata.
 * @param metaEnd - The byte length of the payload, which bounds the metadata.
 * @param bytePosIn - Current byte offset in the payload.
 * @param bitWidth - Base bit-width for the block.
 * @param exceptionCount - Number of exceptions/outliers in this block.
 * @param block - Block index within the page (for error messages).
 * @returns Parsed `maxBits`, `exceptionBitWidth`, and the updated `bytePosIn`.
 */
function readBlockExceptionHeader(
    inValues: Uint32Array,
    metaEnd: number,
    bytePosIn: number,
    bitWidth: number,
    exceptionCount: number,
    block: number,
): { maxBits: number; exceptionBitWidth: number; bytePosIn: number } {
    if (bytePosIn + 1 > metaEnd) {
        throw new Error(
            `FastPFOR decode: metadata runs past the payload at block=${block} (need 1 byte for maxBits, bytePos=${bytePosIn}, payloadBytes=${metaEnd})`,
        );
    }
    const maxBits = metaByte(inValues, bytePosIn++);

    if (maxBits < bitWidth || maxBits > MAX_BIT_WIDTH) {
        throw new Error(
            `FastPFOR decode: invalid maxBits=${maxBits} at block=${block} (bitWidth=${bitWidth}, expected ${bitWidth}..${MAX_BIT_WIDTH})`,
        );
    }
    const exceptionBitWidth = (maxBits - bitWidth) | 0;
    if (exceptionBitWidth < 1 || exceptionBitWidth > MAX_BIT_WIDTH) {
        throw new Error(
            `FastPFOR decode: invalid exceptionBitWidth=${exceptionBitWidth} at block=${block} (bitWidth=${bitWidth}, maxBits=${maxBits})`,
        );
    }

    if (bytePosIn + exceptionCount > metaEnd) {
        throw new Error(
            `FastPFOR decode: exception positions underflow at block=${block} (need=${exceptionCount}, have=${metaEnd - bytePosIn})`,
        );
    }

    return { maxBits, exceptionBitWidth, bytePosIn };
}

/**
 * Applies (block-local) FastPFOR "exceptions" (outliers) to an already-unpacked base 256-value block.
 *
 * @param out - Output buffer containing the base unpacked values for the block.
 * @param blockOutPos - Offset in `out` where the 256-value block starts.
 * @param bitWidth - Base bit-width for the block.
 * @param exceptionCount - Number of exceptions/outliers in this block.
 * @param inValues - Packed input (32-bit words), whose bytes hold the metadata.
 * @param metaEnd - The byte length of the payload, which bounds the metadata.
 * @param bytePosIn - Current byte offset in the payload (right after `[bitWidth, exceptionCount]`).
 * @param workspace - Decoder workspace holding the unpacked exception streams.
 * @param block - Block index within the page (for error messages).
 * @returns The updated `bytePosIn` after consuming the exception metadata bytes.
 *
 * The exception metadata is stored in the page's metadata bytes:
 * - `maxBits` (1 byte): the maximum bit-width of any value in the block
 * - `exceptionCount` exception positions (1 byte each, 0..255)
 *
 * The exception values themselves are read from the pre-unpacked exception streams stored in `workspace`.
 * Returns the new byte position after consuming the exception metadata bytes.
 */
function applyBlockExceptions(
    out: Uint32Array,
    blockOutPos: number,
    bitWidth: number,
    exceptionCount: number,
    inValues: Uint32Array,
    metaEnd: number,
    bytePosIn: number,
    workspace: FastPforDecoderWorkspace,
    block: number,
): number {
    const {
        maxBits,
        exceptionBitWidth,
        bytePosIn: afterHeaderPos,
    } = readBlockExceptionHeader(inValues, metaEnd, bytePosIn, bitWidth, exceptionCount, block);
    bytePosIn = afterHeaderPos;

    if (exceptionBitWidth === 1) {
        const shift = 1 << bitWidth;
        for (let k = 0; k < exceptionCount; k = (k + 1) | 0) {
            const pos = metaByte(inValues, bytePosIn++);
            out[(pos + blockOutPos) | 0] |= shift;
        }
        return bytePosIn;
    }

    const exceptionValues = workspace.dataToBePacked[exceptionBitWidth];
    if (!exceptionValues) {
        throw new Error(
            `FastPFOR decode: missing exception stream for exceptionBitWidth=${exceptionBitWidth} (bitWidth=${bitWidth}, maxBits=${maxBits}) at block ${block}`,
        );
    }

    const exceptionPointers = workspace.dataPointers;
    let exPtr = exceptionPointers[exceptionBitWidth] | 0;
    const exSize = workspace.exceptionSizes[exceptionBitWidth] | 0;

    if (exPtr + exceptionCount > exSize) {
        throw new Error(
            `FastPFOR decode: exception stream overflow for exceptionBitWidth=${exceptionBitWidth} (ptr=${exPtr}, need ${exceptionCount}, size=${exSize}) at block ${block}`,
        );
    }

    for (let k = 0; k < exceptionCount; k = (k + 1) | 0) {
        const pos = metaByte(inValues, bytePosIn++);
        const val = exceptionValues[exPtr++] | 0;
        out[(pos + blockOutPos) | 0] |= val << bitWidth;
    }
    exceptionPointers[exceptionBitWidth] = exPtr;
    return bytePosIn;
}

function decodePageBlocks(
    inValues: Uint32Array,
    pageStart: number,
    inPos: number,
    out: Uint32Array,
    outPos: number,
    blocks: number,
    metaEnd: number,
    metaStart: number,
    workspace: FastPforDecoderWorkspace,
): void {
    let tmpInPos = inPos | 0;
    let bytePosIn = metaStart;

    for (let run = 0; run < blocks; run = (run + 1) | 0) {
        const header = readBlockHeader(inValues, metaEnd, bytePosIn, run);
        bytePosIn = header.bytePosIn;
        const bitWidth = header.bitWidth;
        const exceptionCount = header.exceptionCount;

        const blockOutPos = (outPos + run * BLOCK_SIZE) | 0;

        // Bound the block by the payload, not by meta_offset. Reading into the metadata is safe, reading past
        // the payload is not.
        if (tmpInPos + bitWidth * (BLOCK_SIZE / 32) > inValues.length) {
            throw new Error(
                `FastPFOR decode: packed block ${run} at bitWidth=${bitWidth} runs past the payload (pageStart=${pageStart}, blockStart=${tmpInPos}, encoded.length=${inValues.length})`,
            );
        }

        switch (bitWidth) {
            case 0:
                out.fill(0, blockOutPos, blockOutPos + BLOCK_SIZE);
                break;

            case 32:
                for (let i = 0; i < BLOCK_SIZE; i = (i + 1) | 0) {
                    out[(blockOutPos + i) | 0] = inValues[(tmpInPos + i) | 0] | 0;
                }
                tmpInPos = (tmpInPos + BLOCK_SIZE) | 0;
                break;

            default:
                tmpInPos = unpackBlock256(inValues, tmpInPos, out, blockOutPos, bitWidth);
                break;
        }

        if (exceptionCount > 0) {
            bytePosIn = applyBlockExceptions(
                out,
                blockOutPos,
                bitWidth,
                exceptionCount,
                inValues,
                metaEnd,
                bytePosIn,
                workspace,
                run,
            );
        }
    }
}

/**
 * Decodes one FastPFOR page (aligned to 256-value blocks).
 */
function decodePage(
    inValues: Uint32Array,
    out: Uint32Array,
    inPos: number,
    outPos: number,
    thisSize: number,
    workspace: FastPforDecoderWorkspace,
): number {
    const pageStart = inPos | 0;
    // The metadata starts at meta_offset. The packed blocks need not end there, since each is bounded by the
    // payload.
    const whereMeta = inValues[pageStart] >>> 0;

    if (pageStart + whereMeta >= inValues.length) {
        throw new Error(
            `FastPFOR decode: invalid whereMeta=${whereMeta} at pageStart=${pageStart} (expected pageStart+whereMeta < encoded.length=${inValues.length})`,
        );
    }

    const packedStart = (pageStart + 1) | 0;
    const metaSizePos = pageStart + whereMeta;

    const byteSize = inValues[metaSizePos] >>> 0;
    const metaInts = Math.ceil(byteSize / 4);
    const byteContainerStart = metaSizePos + 1;
    const bitmapPos = byteContainerStart + metaInts;

    if (bitmapPos >= inValues.length) {
        throw new Error(
            `FastPFOR decode: invalid byteSize=${byteSize} (metaInts=${metaInts}, pageStart=${pageStart}, metaSizePos=${metaSizePos}, byteContainerStart=${byteContainerStart}) causes bitmapPos=${bitmapPos} out of bounds (encoded.length=${inValues.length})`,
        );
    }

    // Block headers are bounded by the payload, not by byteSize, which only places the exception bitmap.
    const metaStart = byteContainerStart * 4;
    const metaEnd = inValues.length * 4;

    const inExcept = unpackExceptionStreams(inValues, bitmapPos, workspace);

    const exceptionPointers = workspace.dataPointers;
    exceptionPointers.fill(0);
    const startOutPos = outPos | 0;
    const blocks = (thisSize / BLOCK_SIZE) | 0;
    decodePageBlocks(inValues, pageStart, packedStart, out, startOutPos, blocks, metaEnd, metaStart, workspace);

    return inExcept;
}

function decodeAlignedPages(
    inValues: Uint32Array,
    out: Uint32Array,
    inPos: number,
    outPos: number,
    outLength: number,
    workspace: FastPforDecoderWorkspace,
): number {
    const alignedOutLength = greatestMultiple(outLength, BLOCK_SIZE);
    const finalOut = outPos + alignedOutLength;
    let tmpOutPos = outPos;
    let tmpInPos = inPos;

    while (tmpOutPos !== finalOut) {
        const thisSize = Math.min(PAGE_SIZE, finalOut - tmpOutPos);
        tmpInPos = decodePage(inValues, out, tmpInPos, tmpOutPos, thisSize, workspace);
        tmpOutPos = (tmpOutPos + thisSize) | 0;
    }

    return tmpInPos;
}

/**
 * Decodes the VariableByte tail, which fills every word after the pages. A byte with bit 7 set ends a value,
 * the opposite of a Protobuf varint, and so does the fifth byte of a value.
 *
 * @remarks
 * Trailing bytes that end no value, such as the zero padding of the last word, are ignored.
 * The tail must hold exactly `expectedCount` values.
 */
function decodeVByte(
    inValues: Uint32Array,
    inPos: number,
    inLength: number,
    out: Uint32Array,
    outPos: number,
    expectedCount: number,
): void {
    const finalWordIndex = inPos + inLength;
    let count = 0;
    let accumulator = 0;
    let accumulatorShift = 0;

    for (let wordIndex = inPos; wordIndex < finalWordIndex; wordIndex++) {
        const word = inValues[wordIndex];
        for (let bitOffset = 0; bitOffset < 32; bitOffset += 8) {
            const byte = (word >>> bitOffset) & 0xff;
            // Four 7-bit groups give 28 bits, so the fifth byte ends the value whatever its bit 7, and its bits
            // above the low 4 shift out of the 32-bit integer.
            accumulator |= (byte & 0x7f) << accumulatorShift;
            if ((byte & 0x80) !== 0 || accumulatorShift === 28) {
                if (count < expectedCount) out[outPos + count] = accumulator;
                count++;
                accumulator = 0;
                accumulatorShift = 0;
            } else {
                accumulatorShift += 7;
            }
        }
    }

    if (count !== expectedCount) {
        throw new Error(
            `FastPFOR VByte: the tail holds ${count} values, expected ${expectedCount} (vbyteStart=${inPos}, vbyteEnd=${finalWordIndex})`,
        );
    }
}

/**
 * Decodes a sequence of FastPFOR-encoded integers.
 *
 * @param encoded The input buffer containing FastPFOR encoded data.
 * @param numValues The number of integers expected to be decoded.
 * @param workspace Optional workspace for reuse across calls. If omitted, a new workspace is created per call.
 */
export function decodeFastPforInt32(
    encoded: Uint32Array,
    numValues: number,
    workspace?: FastPforDecoderWorkspace,
): Uint32Array {
    // numValues comes from the stream metadata. Bound it by the payload size before allocating, so a corrupt
    // count cannot allocate gigabytes.
    if (numValues > encoded.length * MAX_VALUES_PER_WORD) {
        throw new Error(
            `FastPFOR decode: ${encoded.length} words cannot hold ${numValues} values (at most ${MAX_VALUES_PER_WORD} per word)`,
        );
    }

    const decoded = new Uint32Array(numValues);
    if (encoded.length === 0) return decoded;
    const decoderWorkspace = workspace ?? createDecoderWorkspace();

    // The pages hold every whole block and the tail holds the rest, so alignedLength must be numValues
    // rounded down to a multiple of BLOCK_SIZE.
    const alignedLength = encoded[0] >>> 0;
    const expectedAlignedLength = numValues - (numValues % BLOCK_SIZE);
    if (alignedLength !== expectedAlignedLength) {
        throw new Error(
            `FastPFOR decode: invalid alignedLength=${alignedLength} (expected ${expectedAlignedLength} for ${numValues} values in blocks of ${BLOCK_SIZE})`,
        );
    }

    let inPos = 1;
    if (alignedLength > 0) {
        inPos = decodeAlignedPages(encoded, decoded, inPos, 0, alignedLength, decoderWorkspace);
    }
    decodeVByte(encoded, inPos, encoded.length - inPos, decoded, alignedLength, numValues - alignedLength);

    return decoded;
}

export function fastUnpack32(
    inValues: Uint32Array,
    inPos: number,
    out: Uint32Array,
    outPos: number,
    bitWidth: number,
): void {
    switch (bitWidth) {
        case 2:
            fastUnpack32_2(inValues, inPos, out, outPos);
            return;
        case 3:
            fastUnpack32_3(inValues, inPos, out, outPos);
            return;
        case 4:
            fastUnpack32_4(inValues, inPos, out, outPos);
            return;
        case 5:
            fastUnpack32_5(inValues, inPos, out, outPos);
            return;
        case 6:
            fastUnpack32_6(inValues, inPos, out, outPos);
            return;
        case 7:
            fastUnpack32_7(inValues, inPos, out, outPos);
            return;
        case 8:
            fastUnpack32_8(inValues, inPos, out, outPos);
            return;
        case 9:
            fastUnpack32_9(inValues, inPos, out, outPos);
            return;
        case 10:
            fastUnpack32_10(inValues, inPos, out, outPos);
            return;
        case 11:
            fastUnpack32_11(inValues, inPos, out, outPos);
            return;
        case 12:
            fastUnpack32_12(inValues, inPos, out, outPos);
            return;
        case 16:
            fastUnpack32_16(inValues, inPos, out, outPos);
            return;
        case 32:
            for (let i = 0; i < 32; i = (i + 1) | 0) {
                out[(outPos + i) | 0] = inValues[(inPos + i) | 0] | 0;
            }
            return;
        default:
            break;
    }

    const valueMask = MASKS[bitWidth] >>> 0;
    let inputWordIndex = inPos;
    let bitOffset = 0;
    let currentWord = inValues[inputWordIndex] >>> 0;

    for (let i = 0; i < 32; i++) {
        if (bitOffset + bitWidth <= 32) {
            const value = (currentWord >>> bitOffset) & valueMask;
            out[outPos + i] = value | 0;
            bitOffset += bitWidth;

            if (bitOffset === 32) {
                bitOffset = 0;
                inputWordIndex++;
                if (i !== 31) currentWord = inValues[inputWordIndex] >>> 0;
            }
        } else {
            const lowBits = 32 - bitOffset;
            const low = currentWord >>> bitOffset;

            inputWordIndex++;
            currentWord = inValues[inputWordIndex] >>> 0;
            const highMask = MASKS[bitWidth - lowBits] >>> 0;
            const high = currentWord & highMask;

            const value = (low | (high << lowBits)) & valueMask;
            out[outPos + i] = value | 0;
            bitOffset = bitWidth - lowBits;
        }
    }
}
