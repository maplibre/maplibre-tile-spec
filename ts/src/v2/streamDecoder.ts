import { decodeFastPfor128 } from "../codecs/fastpfor/fastPfor128.ts";
import { decodePresence, PresenceCoding, skipPresence } from "../codecs/presence.ts";
import { decodeRunPairsU32, decodeRunPairsU64, decodeRunPairsU8 } from "../codecs/rle/runPairs.ts";
import { readBigVarint02, readVarint02 } from "../codecs/varint.ts";
import { decodeZigZagInt64Value } from "../codecs/zigZag.ts";
import { decodeDoublesLE, decodeFloatsLE, decodeUint32sLE, decodeUint64sLE } from "../decoding/decodingUtils.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { decodePredictedHeader02, type PredictedHeader02 } from "./predictedDecoder.ts";

/**
 * What a stream holds, known from its position before its encoding byte is read.
 * The family numbers the logical encodings and fixes the width of raw words.
 */
export enum StreamFamily02 {
    Int32,
    Int64,
    Int8,
    Bool,
    Float32,
    Float64,
    /** A vertex dictionary, which only Morton codes. */
    Vertex,
    /** A byte blob, whose value count is its byte length. */
    Bytes,
    /** A vertex stream outside a dictionary layout, whose encoding byte holds a predicted header in bits 6-1. */
    Predicted,
}

export enum Logical02 {
    None,
    Delta,
    Rle,
    DeltaRle,
    BitPacked,
    Delta2,
    Bitmap,
    BooleanRle,
    Alp,
    Morton,
    Predicted,
    FrontCoded,
}

/** The logical encodings an encoding byte numbers in bits 6-4, which a predicted vertex stream does not have. */
type NumberedLogical02 = Exclude<Logical02, Logical02.Predicted>;

const INT_MEMBERS: readonly NumberedLogical02[] = [
    Logical02.None,
    Logical02.Delta,
    Logical02.Rle,
    Logical02.DeltaRle,
    Logical02.BitPacked,
    Logical02.Delta2,
];

/** The logical encodings of each family, indexed by their code in bits 6-4 of the encoding byte. */
export const FAMILY_MEMBERS: Record<StreamFamily02, readonly NumberedLogical02[]> = {
    [StreamFamily02.Int32]: INT_MEMBERS,
    [StreamFamily02.Int64]: INT_MEMBERS,
    [StreamFamily02.Int8]: INT_MEMBERS,
    [StreamFamily02.Bool]: [Logical02.Bitmap, Logical02.BooleanRle],
    [StreamFamily02.Float32]: [Logical02.None, Logical02.Alp],
    [StreamFamily02.Float64]: [Logical02.None, Logical02.Alp],
    [StreamFamily02.Vertex]: [Logical02.Morton],
    [StreamFamily02.Bytes]: [Logical02.None, Logical02.FrontCoded],
    [StreamFamily02.Predicted]: [],
};

/**
 * How the words of an integer stream, or the elements of a raw one, are stored.
 * Each value is its physical field, bits 3-2 of the encoding byte; `00` is `None` without a byte length.
 */
export enum Physical02 {
    /** Fixed-width little-endian words, or elements as they are. */
    None = 0b01,
    VarInt = 0b10,
    /** SIMD-FastPFOR with 128-value little-endian blocks. */
    FastPfor128 = 0b11,
}

/**
 * How an integer stream whose encoding the encoder chooses is stored: its physical encoding over logical None,
 * Delta over the physical encoding it names, or runs, which have no physical encoding.
 */
export type IntEncoding02 =
    | Physical02
    | { logical: Logical02.Delta; physical: Physical02 }
    | { logical: Logical02.Rle | Logical02.DeltaRle };

/** The layout of a string column, named by the extension bits of its leading stream. */
export enum StrLayout02 {
    Plain,
    Dict,
    Fsst,
    FsstDict,
}

/** The z axis byte of a vertex stream of `(x, y, z)` triples. */
export interface ZAxis02 {
    /** The grid step is `10^zStep` metres, with `zStep` in `-3..=4`. */
    zStep: number;
    /** `z = 0` is the terrain instead of mean sea level. */
    ground: boolean;
}

/** The parameters of Framed, Exception-Free ALP: `v = (base + offset) * 10^f / 10^e`. */
export interface Alp02 {
    e: number;
    f: number;
    base: bigint;
}

/** The grid Morton codes are laid on, which spans all 16 bits of each axis. */
export type Morton02 = {
    /** Added to `x` and `y` before interleaving. */
    shift: number;
};

/**
 * A stream header, with the fields its logical encoding has.
 * `numValues` is the decoded element count, which is the byte length for a byte blob.
 */
export type StreamHeader02 =
    | {
          logical: Logical02.None | Logical02.Delta | Logical02.Delta2;
          physical: Physical02;
          numValues: number;
      }
    | {
          logical: Logical02.Rle | Logical02.DeltaRle | Logical02.BitPacked;
          numValues: number;
      }
    | { logical: Logical02.Bitmap | Logical02.BooleanRle | Logical02.FrontCoded; numValues: number }
    | { logical: Logical02.Alp; physical: Physical02; numValues: number; alp: Alp02 }
    | { logical: Logical02.Morton; physical: Physical02; numValues: number; morton: Morton02 }
    /** `zAxis` is `null` for `(x, y)` pairs. */
    | { logical: Logical02.Predicted; numValues: number; predicted: PredictedHeader02; zAxis: ZAxis02 | null };

export interface Stream02 {
    header: StreamHeader02;
    /** A view into the input, not a copy. */
    payload: Uint8Array;
}

/** A string column's leading stream, whose extension bits name the column's layout. */
export interface StrStream02 extends Stream02 {
    layout: StrLayout02;
}

/** A stream whose header has been read, but not its payload. */
export interface PendingStream02 {
    header: StreamHeader02;
    /** `null` for a `Bool` stream, whose payload has none: only walking it finds its end. */
    byteLength: number | null;
}

export const EXPLICIT_COUNT_BIT = 0x80;
export const LOGICAL_SHIFT = 4;
export const PHYSICAL_SHIFT = 2;
const EXTENSION_MASK = 0x3;
export const XYZ_BIT = 0x1;
export const PREDICTED_HEADER_SHIFT = 1;
export const PREDICTED_HEADER_MASK = 0x3f;
export const MAX_ALP_EXPONENT = 18;
export const MIN_Z_STEP = -3;
export const MAX_Z_STEP = 4;
export const Z_GROUND_BIT = 0x8;
const PHYSICAL_NO_LENGTH = 0b00;

/** The bytes of one raw element in a `None` stream whose physical field `00` leaves its byte length out. */
export function rawElementBytes(family: StreamFamily02): number {
    if (family === StreamFamily02.Int8) {
        return 1;
    }
    return family === StreamFamily02.Int64 || family === StreamFamily02.Float64 ? 8 : 4;
}

/** Whether a logical encoding defines its own payload layout, so its physical field must be `00`. */
function ownsPayloadLayout(logical: Logical02): boolean {
    switch (logical) {
        case Logical02.Rle:
        case Logical02.DeltaRle:
        case Logical02.BitPacked:
        case Logical02.Bitmap:
        case Logical02.BooleanRle:
            return true;
        default:
            return false;
    }
}

/**
 * Reads a v2 stream at `offset` and moves `offset` past it.
 *
 * `family` and `impliedCount` come from the stream's position.
 * `impliedCount` is `null` where the position implies no count, so the header must carry one.
 */
export function decodeStream02(
    data: Uint8Array,
    offset: IntWrapper,
    family: StreamFamily02,
    impliedCount: number | null,
): Stream02 {
    return decodeStreamPayload02(data, offset, decodeStreamHeader02(data, offset, family, impliedCount));
}

/**
 * Reads the header of the stream {@link decodeStream02} reads and leaves `offset` at its payload,
 * so that the caller can check the count before the payload is read.
 */
export function decodeStreamHeader02(
    data: Uint8Array,
    offset: IntWrapper,
    family: StreamFamily02,
    impliedCount: number | null,
): PendingStream02 {
    return readHeader(data, offset, family, impliedCount, false);
}

/** Reads the payload after `pending`'s header and moves `offset` past it. */
export function decodeStreamPayload02(data: Uint8Array, offset: IntWrapper, pending: PendingStream02): Stream02 {
    const { header, byteLength } = pending;
    const start = offset.get();
    if (byteLength === null) {
        skipPresence(data, offset, header.numValues, presenceCoding(header.logical));
        return { header, payload: data.subarray(start, offset.get()) };
    }
    const end = start + byteLength;
    if (end > data.length) {
        throw new Error(`The ${byteLength}-byte payload of a v2 stream overruns the buffer: ${end} > ${data.length}`);
    }
    offset.set(end);
    return { header, payload: data.subarray(start, end) };
}

/** Reads a string column's leading stream, an `Int32` stream whose extension bits name the column's layout. */
export function decodeStrStream02(data: Uint8Array, offset: IntWrapper, impliedCount: number | null): StrStream02 {
    const start = offset.get();
    const pending = readHeader(data, offset, StreamFamily02.Int32, impliedCount, true);
    return { layout: data[start] & EXTENSION_MASK, ...decodeStreamPayload02(data, offset, pending) };
}

/** Reads a stream's encoding byte and the fields between it and the payload. */
function readHeader(
    data: Uint8Array,
    offset: IntWrapper,
    family: StreamFamily02,
    impliedCount: number | null,
    hasStrLayout: boolean,
): PendingStream02 {
    const encodingByte = readU8(data, offset, "encoding byte");
    if (family === StreamFamily02.Predicted) {
        const predicted = decodePredictedHeader02((encodingByte >> PREDICTED_HEADER_SHIFT) & PREDICTED_HEADER_MASK);
        const numValues = readCount(data, offset, encodingByte, impliedCount);
        const byteLength = readVarint02(data, offset, "byte length");
        const zAxis = (encodingByte & XYZ_BIT) !== 0 ? readZAxis(data, offset) : null;
        return { header: { logical: Logical02.Predicted, numValues, predicted, zAxis }, byteLength };
    }
    const code = (encodingByte >> LOGICAL_SHIFT) & 0x7;
    const physicalBits = (encodingByte >> PHYSICAL_SHIFT) & 0x3;
    const extension = encodingByte & EXTENSION_MASK;
    const explicitCount = (encodingByte & EXPLICIT_COUNT_BIT) !== 0;

    const logical = FAMILY_MEMBERS[family][code];
    if (logical === undefined) {
        throw encodingByteError(
            encodingByte,
            `has logical code ${code}, which the ${StreamFamily02[family]} family does not assign`,
        );
    }
    if (family === StreamFamily02.Vertex && extension === XYZ_BIT) {
        throw encodingByteError(
            encodingByte,
            "marks Morton vertices as (x, y, z) triples, but a Morton code spans only x and y",
        );
    }
    if (extension !== 0 && !hasStrLayout) {
        throw encodingByteError(
            encodingByte,
            `has extension bits ${bits2(extension)}, which the ${StreamFamily02[family]} family does not assign`,
        );
    }

    let writesByteLength = true;
    if (family === StreamFamily02.Bytes) {
        if (physicalBits !== Physical02.None) {
            throw encodingByteError(
                encodingByte,
                `has physical field ${bits2(physicalBits)}, but a byte blob always has 0b01`,
            );
        }
    } else if (ownsPayloadLayout(logical)) {
        if (physicalBits !== PHYSICAL_NO_LENGTH) {
            throw encodingByteError(
                encodingByte,
                `has physical field ${bits2(physicalBits)}, but ${Logical02[logical]} defines its own payload layout`,
            );
        }
        writesByteLength = family !== StreamFamily02.Bool;
    } else if (physicalBits === PHYSICAL_NO_LENGTH) {
        if (logical !== Logical02.None) {
            throw encodingByteError(
                encodingByte,
                `has physical field ${bits2(physicalBits)}, which only logical None may use`,
            );
        }
        writesByteLength = false;
    } else if (family === StreamFamily02.Int8 && physicalBits !== Physical02.None) {
        throw encodingByteError(
            encodingByte,
            `has physical field ${bits2(physicalBits)}, which an 8-bit stream does not allow`,
        );
    } else if (
        logical === Logical02.None &&
        (family === StreamFamily02.Float32 || family === StreamFamily02.Float64) &&
        physicalBits !== Physical02.None
    ) {
        throw encodingByteError(
            encodingByte,
            `has physical field ${bits2(physicalBits)}, which is unassigned for raw ${StreamFamily02[family]} values`,
        );
    }

    let numValues = 0;
    if (family !== StreamFamily02.Bytes) {
        numValues = readCount(data, offset, encodingByte, impliedCount);
    } else if (explicitCount) {
        throw encodingByteError(
            encodingByte,
            "sets the explicit count bit on a byte blob, whose count is its byte length",
        );
    }

    let byteLength: number | null = null;
    if (family !== StreamFamily02.Bool) {
        byteLength = writesByteLength ? readVarint02(data, offset, "byte length") : numValues * rawElementBytes(family);
        if (family === StreamFamily02.Bytes) {
            numValues = byteLength;
        }
    }

    const physical: Physical02 = physicalBits === PHYSICAL_NO_LENGTH ? Physical02.None : physicalBits;
    let header: StreamHeader02;
    switch (logical) {
        case Logical02.None:
        case Logical02.Delta:
        case Logical02.Delta2:
            header = { logical, physical, numValues };
            break;
        case Logical02.Rle:
        case Logical02.DeltaRle:
        case Logical02.BitPacked:
        case Logical02.Bitmap:
        case Logical02.BooleanRle:
        case Logical02.FrontCoded:
            header = { logical, numValues };
            break;
        case Logical02.Alp:
            header = { logical, physical, numValues, alp: readAlp(data, offset) };
            break;
        case Logical02.Morton:
            header = { logical, physical, numValues, morton: readMorton(data, offset) };
            break;
    }
    return { header, byteLength };
}

/** Reads the count after `encodingByte`, or takes `impliedCount` where the byte has no explicit count. */
function readCount(data: Uint8Array, offset: IntWrapper, encodingByte: number, impliedCount: number | null): number {
    if ((encodingByte & EXPLICIT_COUNT_BIT) !== 0) {
        return readVarint02(data, offset, "value count");
    }
    if (impliedCount === null) {
        throw encodingByteError(encodingByte, "has no explicit count, and the stream's position implies none");
    }
    return impliedCount;
}

function presenceCoding(logical: Logical02): PresenceCoding {
    return logical === Logical02.Bitmap ? PresenceCoding.Bitmap : PresenceCoding.ByteRle;
}

/** Whether `logical` stores zigzag-encoded differences, so that signed values are not zigzag-encoded themselves. */
export function isDelta02(logical: Logical02): boolean {
    return logical === Logical02.Delta || logical === Logical02.DeltaRle;
}

/**
 * Decodes the payload of a 32-bit integer stream, an `Int32` one or a string column's leading stream.
 * A Delta or Delta-RLE stream comes back as the values its differences add up to, which a signed type takes as they are.
 * Delta2 and bit packing are not supported yet.
 */
export function decodeU32Stream02({ header, payload }: Stream02): Uint32Array {
    let words: Uint32Array;
    switch (header.logical) {
        case Logical02.None:
        case Logical02.Delta:
            words = decodeU32Words(payload, header.physical, header.numValues);
            break;
        case Logical02.Rle:
        case Logical02.DeltaRle:
            words = decodeRunPairsU32(payload, header.numValues);
            break;
        default:
            throw new Error(`Decoding a ${Logical02[header.logical]} stream is not supported yet`);
    }
    if (isDelta02(header.logical)) {
        undoDeltaU32(words);
    }
    return words;
}

function decodeU32Words(payload: Uint8Array, physical: Physical02, numValues: number): Uint32Array {
    if (physical === Physical02.FastPfor128) {
        return decodeFastPfor128(payload, numValues, payload.length, new IntWrapper(0));
    }
    if (physical === Physical02.VarInt) {
        checkVarintCount(payload, numValues);
        const values = new Uint32Array(numValues);
        const offset = new IntWrapper(0);
        for (let i = 0; i < numValues; i++) {
            values[i] = readVarint02(payload, offset, "payload");
        }
        return values;
    }
    checkRawLength(payload, numValues, 4);
    return decodeUint32sLE(payload, new IntWrapper(0), numValues);
}

/** Turns zigzag-encoded differences into the values they step through, in place, wrapping at 32 bits. */
function undoDeltaU32(words: Uint32Array): void {
    let previous = 0;
    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        previous = (previous + ((word >>> 1) ^ -(word & 1))) >>> 0;
        words[i] = previous;
    }
}

/**
 * Decodes the payload of an `Int64` stream, as {@link decodeU32Stream02} does a 32-bit one.
 * Delta2, bit packing and FastPFOR are not supported yet.
 */
export function decodeU64Stream02({ header, payload }: Stream02): BigUint64Array {
    let words: BigUint64Array;
    switch (header.logical) {
        case Logical02.None:
        case Logical02.Delta:
            words = decodeU64Words(payload, header.physical, header.numValues);
            break;
        case Logical02.Rle:
        case Logical02.DeltaRle:
            words = decodeRunPairsU64(payload, header.numValues);
            break;
        default:
            throw new Error(`Decoding a ${Logical02[header.logical]} stream is not supported yet`);
    }
    if (isDelta02(header.logical)) {
        undoDeltaU64(words);
    }
    return words;
}

function decodeU64Words(payload: Uint8Array, physical: Physical02, numValues: number): BigUint64Array {
    if (physical === Physical02.FastPfor128) {
        throw new Error("Decoding FastPFOR with 64-bit words is not supported yet");
    }
    if (physical === Physical02.VarInt) {
        checkVarintCount(payload, numValues);
        const values = new BigUint64Array(numValues);
        const offset = new IntWrapper(0);
        for (let i = 0; i < numValues; i++) {
            values[i] = readBigVarint02(payload, offset, "payload");
        }
        return values;
    }
    checkRawLength(payload, numValues, 8);
    return decodeUint64sLE(payload, new IntWrapper(0), numValues);
}

/** {@link undoDeltaU32} for 64-bit words. */
function undoDeltaU64(words: BigUint64Array): void {
    let previous = 0n;
    for (let i = 0; i < words.length; i++) {
        previous = BigInt.asUintN(64, previous + decodeZigZagInt64Value(words[i]));
        words[i] = previous;
    }
}

/** Checked before allocating for `numValues`. */
function checkVarintCount(payload: Uint8Array, numValues: number): void {
    if (numValues > payload.length) {
        throw new Error(`${numValues} varints need at least ${numValues} bytes, not ${payload.length}`);
    }
}

/**
 * Decodes the payload of an 8-bit integer stream, the data stream of an `Int8` or `UInt8` column.
 * Delta, Delta2 and bit packing are not supported yet.
 */
export function decodeU8Stream02({ header, payload }: Stream02): Uint8Array {
    switch (header.logical) {
        case Logical02.None:
            checkRawLength(payload, header.numValues, 1);
            return payload.slice();
        case Logical02.Rle:
            return decodeRunPairsU8(payload, header.numValues);
        case Logical02.DeltaRle: {
            const words = decodeRunPairsU8(payload, header.numValues);
            undoDeltaU8(words);
            return words;
        }
        default:
            throw new Error(`Decoding a ${Logical02[header.logical]} stream is not supported yet`);
    }
}

/** {@link undoDeltaU32} for 8-bit words. */
function undoDeltaU8(words: Uint8Array): void {
    let previous = 0;
    for (let i = 0; i < words.length; i++) {
        const word = words[i];
        previous += (word >>> 1) ^ -(word & 1);
        words[i] = previous;
    }
}

/** Decodes the payload of a `Float32` stream. Only logical None is supported so far. */
export function decodeF32Stream02({ header, payload }: Stream02): Float32Array {
    if (header.logical !== Logical02.None) {
        throw new Error(`Decoding a ${Logical02[header.logical]} stream is not supported yet`);
    }
    checkRawLength(payload, header.numValues, 4);
    return decodeFloatsLE(payload, new IntWrapper(0), header.numValues);
}

/** Decodes the payload of a `Float64` stream. Only logical None is supported so far. */
export function decodeF64Stream02({ header, payload }: Stream02): Float64Array {
    if (header.logical !== Logical02.None) {
        throw new Error(`Decoding a ${Logical02[header.logical]} stream is not supported yet`);
    }
    checkRawLength(payload, header.numValues, 8);
    return decodeDoublesLE(payload, new IntWrapper(0), header.numValues);
}

function checkRawLength(payload: Uint8Array, numValues: number, valueBytes: number): void {
    const expected = numValues * valueBytes;
    if (payload.length !== expected) {
        throw new Error(
            `A raw ${valueBytes * 8}-bit payload with count ${numValues} takes ${expected} bytes, not ${payload.length}`,
        );
    }
}

/**
 * Decodes the payload after the header of a `Bool` stream, the data stream of a `Bool` column, to one bit per value.
 * The payload has no byte length, so this is the walk that finds its end, and it moves `offset` past it.
 * A Bitmap payload is a view into the input, not a copy.
 */
export function decodeBoolValues02(data: Uint8Array, offset: IntWrapper, { header }: PendingStream02): BitVector {
    return decodePresence(data, offset, header.numValues, presenceCoding(header.logical));
}

function encodingByteError(encodingByte: number, problem: string): Error {
    return new Error(`Encoding byte 0x${encodingByte.toString(16).padStart(2, "0")} ${problem}`);
}

function bits2(field: number): string {
    return `0b${field.toString(2).padStart(2, "0")}`;
}

function readAlp(data: Uint8Array, offset: IntWrapper): Alp02 {
    const scale = readU8(data, offset, "ALP scale byte");
    const maxScale = (MAX_ALP_EXPONENT * (MAX_ALP_EXPONENT + 3)) / 2;
    if (scale > maxScale) {
        throw new Error(`ALP scale byte ${scale} is above ${maxScale}`);
    }
    const e = Math.floor((Math.sqrt(8 * scale + 1) - 1) / 2);
    const f = scale - (e * (e + 1)) / 2;
    const base = decodeZigZagInt64Value(readBigVarint02(data, offset, "ALP base"));
    return { e, f, base };
}

function readMorton(data: Uint8Array, offset: IntWrapper): Morton02 {
    return { shift: readVarint02(data, offset, "Morton shift") };
}

function readZAxis(data: Uint8Array, offset: IntWrapper): ZAxis02 {
    const byte = readU8(data, offset, "z axis byte");
    if (byte > 0xf) {
        throw new Error(`Z axis byte 0x${byte.toString(16)} sets the reserved bits 7-4`);
    }
    return { zStep: (byte & 0x7) + MIN_Z_STEP, ground: (byte & Z_GROUND_BIT) !== 0 };
}

function readU8(data: Uint8Array, offset: IntWrapper, what: string): number {
    const pos = offset.get();
    if (pos >= data.length) {
        throw new Error(`The v2 stream ends before its ${what}`);
    }
    offset.set(pos + 1);
    return data[pos];
}
