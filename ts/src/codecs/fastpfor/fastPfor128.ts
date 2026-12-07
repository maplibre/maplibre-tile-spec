/**
 * FastPFOR as v2 codes it: 128-value blocks of little-endian words.
 * See https://maplibre.org/maplibre-tile-spec/encodings/#fastpfor
 *
 * A block is one group of 128 values interleaved across four lanes. An exception array is packed in such groups, then
 * the rest in groups of 32 values, each one sequentially.
 * `fastPfor128.spec.ts` checks decoding, rejection and encoding on the cases in `test/fixtures/fastpfor/0x02`.
 */
import type IntWrapper from "../../decoding/intWrapper.ts";
import { fastUnpack32 } from "./fastPforDecoder.ts";
import { fastPack32 } from "./fastPforEncoder.ts";

const BLOCK_SIZE = 128;
/** Values in an interleaved group, which takes 4 words per bit of width. */
const GROUP_SIZE = 128;
const PAGE_SIZE = 65536;
/** A payload cannot decode to more than this many values per word. */
const MAX_VALUES_PER_WORD = 1024;
/** Bits an exception costs for its position byte, in the encoder's choice of width. */
const OVERHEAD_OF_EACH_EXCEPTION = 8;

const LITTLE_ENDIAN_HOST = new Uint8Array(new Uint32Array([1]).buffer)[0] === 1;

function fail(reason: string): never {
    throw new Error(`FastPFOR (v2): ${reason}`);
}

/** Reads `byteLength` bytes at `start` as little-endian words. */
function readWords(data: Uint8Array, start: number, byteLength: number): Uint32Array {
    const count = byteLength >>> 2;
    if (LITTLE_ENDIAN_HOST) {
        // Copy explicitly: `slice` on a Node Buffer returns a view into a larger backing store.
        const copy = new Uint8Array(byteLength);
        copy.set(data.subarray(start, start + byteLength));
        return new Uint32Array(copy.buffer, 0, count);
    }
    const view = new DataView(data.buffer, data.byteOffset + start, byteLength);
    const words = new Uint32Array(count);
    for (let i = 0; i < count; i++) words[i] = view.getUint32(i * 4, true);
    return words;
}

/**
 * Unpacks a group of 128 values at `width` bits from the `4 * width` words at `inPos`. Value `i` is row `i >> 2` of
 * lane `i & 3`, and word `w` of lane `l` is at `4 * w + l`. The lanes share their bit offsets, so each row takes the
 * same bits from the current word of every lane.
 */
function unpackGroup(input: Uint32Array, inPos: number, out: Uint32Array, outPos: number, width: number): void {
    const end = outPos + GROUP_SIZE;
    if (width === 0) {
        out.fill(0, outPos, end);
        return;
    }
    const mask = 0xffffffff >>> (32 - width);
    let wordPos = inPos;
    let w0 = input[wordPos];
    let w1 = input[wordPos + 1];
    let w2 = input[wordPos + 2];
    let w3 = input[wordPos + 3];
    let used = 0;
    for (let o = outPos; o < end; o += 4) {
        let v0 = w0 >>> used;
        let v1 = w1 >>> used;
        let v2 = w2 >>> used;
        let v3 = w3 >>> used;
        used += width;
        if (used >= 32) {
            used -= 32;
            wordPos += 4;
            // The last row ends on a word boundary, and the words after the group are not its own.
            if (o + 4 < end) {
                w0 = input[wordPos];
                w1 = input[wordPos + 1];
                w2 = input[wordPos + 2];
                w3 = input[wordPos + 3];
            }
            if (used > 0) {
                v0 |= w0 << (width - used);
                v1 |= w1 << (width - used);
                v2 |= w2 << (width - used);
                v3 |= w3 << (width - used);
            }
        }
        out[o] = v0 & mask;
        out[o + 1] = v1 & mask;
        out[o + 2] = v2 & mask;
        out[o + 3] = v3 & mask;
    }
}

/** Packs the 128 values at `inPos` into `4 * width` words at `outPos`, as `unpackGroup` reads them, one lane at a time. */
function packGroup(values: Uint32Array, inPos: number, out: Uint32Array, outPos: number, width: number): void {
    if (width === 0) return;
    const mask = 0xffffffff >>> (32 - width);
    for (let lane = 0; lane < 4; lane++) {
        let wordPos = outPos + lane;
        let word = 0;
        let used = 0;
        for (let row = 0; row < 32; row++) {
            const value = values[inPos + 4 * row + lane] & mask;
            word |= value << used;
            used += width;
            if (used >= 32) {
                out[wordPos] = word;
                wordPos += 4;
                used -= 32;
                word = used > 0 ? value >>> (width - used) : 0;
            }
        }
    }
}

type PageState = {
    /** Next word of the packed blocks, relative to the word after the block value count. */
    inPos: number;
    /** Exception values, by width difference. */
    exceptions: Uint32Array[];
    exceptionCounts: Int32Array;
    exceptionReadPos: Int32Array;
};

/**
 * Decodes `numValues` values from the `byteLength` bytes at `offset`, and advances `offset` past them.
 * Throws if the payload is malformed or does not hold exactly `numValues` values.
 */
export function decodeFastPfor128(
    data: Uint8Array,
    numValues: number,
    byteLength: number,
    offset: IntWrapper,
): Uint32Array {
    const start = offset.get();
    if (byteLength < 0 || start + byteLength > data.length) {
        fail(`payload of ${byteLength} bytes at ${start} overruns the ${data.length}-byte buffer`);
    }
    if (numValues === 0) {
        if (byteLength !== 0) fail(`a stream of no values has a payload of ${byteLength} bytes`);
        return new Uint32Array(0);
    }
    if ((byteLength & 3) !== 0) fail(`payload of ${byteLength} bytes is not whole words`);

    const words = readWords(data, start, byteLength);
    if (numValues > words.length * MAX_VALUES_PER_WORD) {
        fail(`${numValues} values cannot come from ${words.length} words`);
    }

    const blockValues = words[0];
    const expectedBlockValues = numValues - (numValues % BLOCK_SIZE);
    if (blockValues !== expectedBlockValues) {
        fail(`${blockValues} values in blocks, expected ${expectedBlockValues}`);
    }

    const out = new Uint32Array(numValues);
    const rest = words.subarray(1);
    const state: PageState = {
        inPos: 0,
        exceptions: [],
        exceptionCounts: new Int32Array(33),
        exceptionReadPos: new Int32Array(33),
    };
    for (let outPos = 0; outPos < blockValues; outPos += PAGE_SIZE) {
        decodePage(data, start + 4, rest, state, out, outPos, Math.min(PAGE_SIZE, blockValues - outPos));
    }

    const tailStart = start + 4 + state.inPos * 4;
    const tailValues = decodeTail(data, tailStart, start + byteLength, out, blockValues);
    if (tailValues !== numValues - blockValues) {
        fail(`decoded ${blockValues + tailValues} values, expected ${numValues}`);
    }

    offset.add(byteLength);
    return out;
}

function wordAt(words: Uint32Array, index: number): number {
    if (index >= words.length) fail("payload ends inside a page");
    return words[index];
}

function decodePage(
    data: Uint8Array,
    restStart: number,
    rest: Uint32Array,
    state: PageState,
    out: Uint32Array,
    outStart: number,
    pageValues: number,
): void {
    const n = rest.length;
    const metaOffset = wordAt(rest, state.inPos);
    if (metaOffset === 0) fail("meta_offset 0 points at itself, not past the packed blocks");
    let inPos = state.inPos + 1;
    const packedEnd = state.inPos + metaOffset;
    let inExcept = packedEnd;
    const metaSize = wordAt(rest, inExcept);
    inExcept++;
    let bytePos = inExcept * 4;
    const metaEnd = bytePos + metaSize;
    inExcept += Math.ceil(metaSize / 4);

    const bitmap = wordAt(rest, inExcept);
    inExcept++;

    const { exceptions, exceptionCounts, exceptionReadPos } = state;
    exceptionCounts.fill(0);
    exceptionReadPos.fill(0);
    for (let k = 2; k <= 32; k++) {
        if (((bitmap >>> (k - 1)) & 1) === 0) continue;
        const size = wordAt(rest, inExcept);
        inExcept++;
        if (size > PAGE_SIZE) fail(`exception array of ${size} values is larger than a page`);
        exceptionCounts[k] = size;
        const roundedUp = (size + 31) & ~31;
        if ((exceptions[k]?.length ?? 0) < roundedUp) exceptions[k] = new Uint32Array(roundedUp);
        const buffer = exceptions[k];

        let j = 0;
        while (j + GROUP_SIZE <= size) {
            if (inExcept + 4 * k > n) fail("payload ends inside an exception array");
            unpackGroup(rest, inExcept, buffer, j, k);
            inExcept += 4 * k;
            j += GROUP_SIZE;
        }
        while (j + 32 <= size && inExcept + k <= n) {
            fastUnpack32(rest, inExcept, buffer, j, k);
            inExcept += k;
            j += 32;
        }
        if (j < size) {
            // The last group is padded with zero values, and the words the padding alone fills are not written.
            const wordsNeeded = Math.ceil(((size - j) * k) / 32);
            if (n - Math.min(inExcept, n) < wordsNeeded) fail("payload ends inside an exception array");
            const group = new Uint32Array(32);
            group.set(rest.subarray(inExcept, inExcept + wordsNeeded));
            fastUnpack32(group, 0, buffer, j, k);
            inExcept += k;
            j += 32;
        }
        inExcept -= ((j - size) * k) >>> 5;
    }

    // The bitmap after the metadata is in the payload, so the metadata is too.
    const metaByte = (): number => {
        if (bytePos >= metaEnd) fail("the blocks read more metadata bytes than the metadata size");
        return data[restStart + bytePos++];
    };

    const blocks = pageValues / BLOCK_SIZE;
    let outPos = outStart;
    for (let block = 0; block < blocks; block++) {
        const width = metaByte();
        if (width > 32) fail(`block width ${width} is above 32`);
        const numExceptions = metaByte();
        if (inPos + 4 * width > packedEnd) fail("a packed block runs past meta_offset");
        unpackGroup(rest, inPos, out, outPos, width);
        inPos += 4 * width;
        if (numExceptions > 0) {
            const maxWidth = metaByte();
            const index = maxWidth - width;
            if (index <= 0 || maxWidth > 32) fail(`block max width ${maxWidth} with width ${width}`);
            for (let e = 0; e < numExceptions; e++) {
                const position = metaByte();
                if (position >= BLOCK_SIZE) fail(`exception position ${position} is outside the block`);
                if (index === 1) {
                    out[outPos + position] |= 1 << width;
                } else {
                    const readPos = exceptionReadPos[index];
                    if (readPos >= exceptionCounts[index]) fail(`exception array ${index} has no value left`);
                    out[outPos + position] |= exceptions[index][readPos] << width;
                    exceptionReadPos[index] = readPos + 1;
                }
            }
        }
        outPos += BLOCK_SIZE;
    }
    if (inPos !== packedEnd) fail("the packed blocks end before meta_offset");
    state.inPos = inExcept;
}

/**
 * Decodes the variable-byte tail in `data[start, end)` into `out` from `outStart`, and returns how many values it held.
 * Bit 7 marks the last byte of a value, and an unfinished value at the end is dropped. A u32 takes at most five bytes,
 * so a fifth byte must end its value, and its bits past 32 are dropped.
 */
function decodeTail(data: Uint8Array, start: number, end: number, out: Uint32Array, outStart: number): number {
    let outPos = outStart;
    let pos = start;
    while (pos < end) {
        let value = 0;
        let decoded = false;
        for (let i = 0; i < 5 && pos < end; i++) {
            const byte = data[pos++];
            if (i < 4) {
                value |= (byte & 0x7f) << (i * 7);
                if (byte >= 128) {
                    decoded = true;
                    break;
                }
            } else {
                if (byte < 128) fail("a tail value does not end by its fifth byte");
                value |= (byte & 0x0f) << 28;
                decoded = true;
            }
        }
        // A typed array drops writes past its end, and the caller rejects the extra values.
        if (decoded) out[outPos++] = value;
    }
    return outPos - outStart;
}

/** Bits needed for `value`, 0 for 0. */
function bitWidth(value: number): number {
    return 32 - Math.clz32(value);
}

/**
 * Encodes `values`. No values give an empty payload.
 */
export function encodeFastPfor128(values: Uint32Array): Uint8Array {
    const count = values.length;
    if (count === 0) return new Uint8Array(0);

    const blockValues = count - (count % BLOCK_SIZE);
    const tailCount = count - blockValues;
    // A block value takes at most 3 words, for its packed bits, its exception bits and its metadata,
    // and 1024 words cover the page headers. A tail value takes at most 5 bytes.
    const out = new Uint32Array(1 + blockValues * 3 + 1024 + Math.ceil((tailCount * 5) / 4) + 1);
    out[0] = blockValues;
    const encoder: PageEncoder = {
        outPos: 1,
        meta: new Uint8Array((3 + BLOCK_SIZE) * (PAGE_SIZE / BLOCK_SIZE) + 4),
        exceptions: [],
        exceptionCounts: new Int32Array(33),
        freqs: new Int32Array(33),
    };
    for (let pos = 0; pos < blockValues; pos += PAGE_SIZE) {
        encodePage(values, pos, Math.min(PAGE_SIZE, blockValues - pos), out, encoder);
    }

    const tail = encodeTail(values, blockValues);
    const bytes = new Uint8Array(encoder.outPos * 4 + tail.length);
    const view = new DataView(bytes.buffer);
    for (let i = 0; i < encoder.outPos; i++) view.setUint32(i * 4, out[i], true);
    bytes.set(tail, encoder.outPos * 4);
    return bytes;
}

type PageEncoder = {
    outPos: number;
    meta: Uint8Array;
    exceptions: Uint32Array[];
    exceptionCounts: Int32Array;
    freqs: Int32Array;
};

function encodePage(values: Uint32Array, start: number, pageValues: number, out: Uint32Array, enc: PageEncoder): void {
    const { meta, exceptions, exceptionCounts, freqs } = enc;
    const headerPos = enc.outPos;
    let outPos = headerPos + 1;
    let metaLen = 0;
    exceptionCounts.fill(0);

    for (let blockStart = start; blockStart < start + pageValues; blockStart += BLOCK_SIZE) {
        // Choose the cheapest width: every value packed at `bits`, plus for each exception a position
        // byte and its extra bits, plus a byte for the max width. A tie keeps the wider block, which has
        // no exceptions.
        freqs.fill(0);
        for (let k = 0; k < BLOCK_SIZE; k++) freqs[bitWidth(values[blockStart + k])]++;
        let width = 32;
        while (freqs[width] === 0) width--;
        const maxWidth = width;
        let bestCost = maxWidth * BLOCK_SIZE;
        let numExceptions = 0;
        let candidates = 0;
        for (let bits = maxWidth - 1; bits >= 0; bits--) {
            candidates += freqs[bits + 1];
            if (candidates === BLOCK_SIZE) break;
            const diff = maxWidth - bits;
            const cost = candidates * OVERHEAD_OF_EACH_EXCEPTION + candidates * diff + bits * BLOCK_SIZE + 8;
            if (cost < bestCost) {
                bestCost = cost;
                width = bits;
                numExceptions = candidates;
            }
        }

        meta[metaLen++] = width;
        meta[metaLen++] = numExceptions;
        if (numExceptions > 0) {
            meta[metaLen++] = maxWidth;
            const index = maxWidth - width;
            const needed = exceptionCounts[index] + numExceptions;
            if ((exceptions[index]?.length ?? 0) < needed) {
                // Grow to a multiple of 32, so the last group of 32 always fits when it is packed.
                const grown = new Uint32Array((needed * 2 + 31) & ~31);
                if (exceptions[index]) grown.set(exceptions[index]);
                exceptions[index] = grown;
            }
            for (let k = 0; k < BLOCK_SIZE; k++) {
                const high = values[blockStart + k] >>> width;
                if (high !== 0) {
                    meta[metaLen++] = k;
                    exceptions[index][exceptionCounts[index]++] = high;
                }
            }
        }
        packGroup(values, blockStart, out, outPos, width);
        outPos += 4 * width;
    }

    out[headerPos] = outPos - headerPos;
    out[outPos++] = metaLen;
    while ((metaLen & 3) !== 0) meta[metaLen++] = 0;
    for (let i = 0; i < metaLen; i += 4) {
        out[outPos++] = (meta[i] | (meta[i + 1] << 8) | (meta[i + 2] << 16) | (meta[i + 3] << 24)) >>> 0;
    }

    let bitmap = 0;
    for (let k = 2; k <= 32; k++) {
        if (exceptionCounts[k] !== 0) bitmap |= 1 << (k - 1);
    }
    out[outPos++] = bitmap >>> 0;

    for (let k = 2; k <= 32; k++) {
        const size = exceptionCounts[k];
        if (size === 0) continue;
        out[outPos++] = size;
        // Clear the rest of the last group, which may hold values from an earlier page.
        exceptions[k].fill(0, size, (size + 31) & ~31);
        let j = 0;
        while (j + GROUP_SIZE <= size) {
            packGroup(exceptions[k], j, out, outPos, k);
            outPos += 4 * k;
            j += GROUP_SIZE;
        }
        while (j < size) {
            fastPack32(exceptions[k], j, out, outPos, k);
            outPos += k;
            j += 32;
        }
        // The words the padding alone fills are not written.
        outPos -= ((j - size) * k) >>> 5;
    }
    enc.outPos = outPos;
}

/** Variable-byte encodes the values from `start`, the last byte of each with bit 7 set, padded with zeros to whole words. */
function encodeTail(values: Uint32Array, start: number): Uint8Array {
    const bytes = new Uint8Array(Math.ceil(((values.length - start) * 5) / 4) * 4);
    let pos = 0;
    for (let i = start; i < values.length; i++) {
        let value = values[i];
        while (value >= 128) {
            bytes[pos++] = value & 0x7f;
            value >>>= 7;
        }
        bytes[pos++] = value | 0x80;
    }
    return bytes.subarray(0, (pos + 3) & ~3);
}
