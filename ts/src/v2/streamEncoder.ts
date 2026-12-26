import { encodeFastPfor128 } from "../codecs/fastpfor/fastPfor128.ts";
import { encodeSmallestPresence, PresenceCoding } from "../codecs/presence.ts";
import { encodeRunPairsU32, encodeRunPairsU64, encodeRunPairsU8 } from "../codecs/rle/runPairs.ts";
import { encodeVarintInt32, encodeVarintInt64 } from "../codecs/varint.ts";
import { encodeZigZagInt64Value } from "../codecs/zigZag.ts";
import { assertUint, concatenateBuffers, encodeUint32sLE, encodeUint64sLE } from "../encoding/encodingUtils.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { encodePredictedHeader02 } from "./predictedEncoder.ts";
import {
    EXPLICIT_COUNT_BIT,
    FAMILY_MEMBERS,
    type IntEncoding02,
    isDelta02,
    LOGICAL_SHIFT,
    Logical02,
    MAX_ALP_EXPONENT,
    MAX_Z_STEP,
    MIN_Z_STEP,
    PHYSICAL_SHIFT,
    PREDICTED_HEADER_SHIFT,
    Physical02,
    rawElementBytes,
    type Stream02,
    type StreamHeader02,
    type StrStream02,
    StreamFamily02,
    XYZ_BIT,
    type ZAxis02,
    Z_GROUND_BIT,
} from "./streamDecoder.ts";

const MAX_UINT32 = 0xffffffff;
const MIN_INT64 = -(2n ** 63n);
const MAX_INT64 = 2n ** 63n - 1n;

/**
 * Writes a v2 stream: its header, then its payload as it is.
 * The inverse of `decodeStream02`.
 *
 * The count is written only where it differs from `impliedCount`.
 * Logical `None` over physical `None` leaves the byte length out wherever the family allows it.
 *
 * It rejects only values its bytes cannot hold.
 * It does not check that the logical and physical encodings agree, which the decoder does.
 */
export function encodeStream02(stream: Stream02, family: StreamFamily02, impliedCount: number | null): Uint8Array {
    const { header, payload } = stream;
    if (family !== StreamFamily02.Predicted || header.logical !== Logical02.Predicted) {
        return writeStream(stream, family, impliedCount, 0);
    }
    assertUint("Value count", header.numValues, MAX_UINT32);
    assertUint("Byte length", payload.length, MAX_UINT32);
    const explicitCount = header.numValues !== impliedCount;
    const encodingByte =
        (explicitCount ? EXPLICIT_COUNT_BIT : 0) |
        (encodePredictedHeader02(header.predicted) << PREDICTED_HEADER_SHIFT) |
        (header.zAxis === null ? 0 : XYZ_BIT);
    const counts = explicitCount ? [header.numValues, payload.length] : [payload.length];
    return concatenateBuffers(
        Uint8Array.of(encodingByte),
        encodeVarintInt32(Uint32Array.from(counts)),
        header.zAxis === null ? new Uint8Array() : Uint8Array.of(encodeZAxis(header.zAxis)),
        payload,
    );
}

/** Writes a string column's leading stream, whose extension bits hold the column's layout. The inverse of `decodeStrStream02`. */
export function encodeStrStream02(stream: StrStream02, impliedCount: number | null): Uint8Array {
    return writeStream(stream, StreamFamily02.Int32, impliedCount, stream.layout);
}

/**
 * Writes `values` as a stream of 32-bit words, logical `None` unless `encoding` names another.
 * The inverse of `decodeU32Stream02`.
 */
export function encodeU32Stream02(values: Uint32Array, encoding: IntEncoding02): Stream02 {
    if (typeof encoding !== "object") {
        return encodeU32Words(values, encoding);
    }
    const words = isDelta02(encoding.logical) ? deltaWordsU32(values) : values;
    if (encoding.logical === Logical02.Delta) {
        return asDelta(encodeU32Words(words, encoding.physical));
    }
    return { header: { logical: encoding.logical, numValues: values.length }, payload: encodeRunPairsU32(words) };
}

/** The zigzag-encoded difference of each value from the one before it, wrapping at 32 bits. */
function deltaWordsU32(values: Uint32Array): Uint32Array {
    const words = new Uint32Array(values.length);
    let previous = 0;
    for (let i = 0; i < values.length; i++) {
        const difference = (values[i] - previous) | 0;
        words[i] = ((difference << 1) ^ (difference >> 31)) >>> 0;
        previous = values[i];
    }
    return words;
}

/** `stream`, whose words are differences, marked as logical `Delta`. */
function asDelta({ header, payload }: Stream02): Stream02 {
    if (!("physical" in header)) {
        throw new Error(`A ${Logical02[header.logical]} stream cannot be marked as Delta`);
    }
    return { header: { logical: Logical02.Delta, physical: header.physical, numValues: header.numValues }, payload };
}

function encodeU32Words(values: Uint32Array, physical: Physical02): Stream02 {
    let payload: Uint8Array;
    if (physical === Physical02.None) {
        payload = encodeUint32sLE(values);
    } else if (physical === Physical02.VarInt) {
        payload = encodeVarintInt32(values);
    } else {
        payload = encodeFastPfor128(values);
    }
    return { header: { logical: Logical02.None, physical, numValues: values.length }, payload };
}

/** Writes `values` as {@link encodeU32Stream02} does, with 64-bit words. The inverse of `decodeU64Stream02`. */
export function encodeU64Stream02(values: BigUint64Array, encoding: IntEncoding02): Stream02 {
    if (typeof encoding !== "object") {
        return encodeU64Words(values, encoding);
    }
    const words = isDelta02(encoding.logical) ? deltaWordsU64(values) : values;
    if (encoding.logical === Logical02.Delta) {
        return asDelta(encodeU64Words(words, encoding.physical));
    }
    return { header: { logical: encoding.logical, numValues: values.length }, payload: encodeRunPairsU64(words) };
}

/** {@link deltaWordsU32} for 64-bit words. */
function deltaWordsU64(values: BigUint64Array): BigUint64Array {
    const words = new BigUint64Array(values.length);
    let previous = 0n;
    for (let i = 0; i < values.length; i++) {
        words[i] = encodeZigZagInt64Value(BigInt.asIntN(64, values[i] - previous));
        previous = values[i];
    }
    return words;
}

function encodeU64Words(values: BigUint64Array, physical: Physical02): Stream02 {
    if (physical === Physical02.FastPfor128) {
        throw new Error("Encoding FastPFOR with 64-bit words is not supported yet");
    }
    return {
        header: { logical: Logical02.None, physical, numValues: values.length },
        payload: physical === Physical02.None ? encodeUint64sLE(values) : encodeVarintInt64(values),
    };
}

/**
 * Writes `values` as a stream of 8-bit words, raw unless `encoding` names runs, since they have no other physical encoding.
 * The inverse of `decodeU8Stream02`.
 */
export function encodeU8Stream02(values: Uint8Array, encoding: IntEncoding02 = Physical02.None): Stream02 {
    if (typeof encoding !== "object") {
        return {
            header: { logical: Logical02.None, physical: Physical02.None, numValues: values.length },
            payload: values.slice(),
        };
    }
    if (encoding.logical === Logical02.Delta) {
        throw new Error("Encoding a Delta stream of 8-bit words is not supported yet");
    }
    const words = encoding.logical === Logical02.DeltaRle ? deltaWordsU8(values) : values;
    return { header: { logical: encoding.logical, numValues: values.length }, payload: encodeRunPairsU8(words) };
}

/** {@link deltaWordsU32} for 8-bit words. */
function deltaWordsU8(values: Uint8Array): Uint8Array {
    const words = new Uint8Array(values.length);
    let previous = 0;
    for (let i = 0; i < values.length; i++) {
        const difference = ((values[i] - previous) << 24) >> 24;
        words[i] = (difference << 1) ^ (difference >> 7);
        previous = values[i];
    }
    return words;
}

/** Writes `values` as a logical `None` stream of raw floats. The inverse of `decodeF32Stream02`. */
export function encodeF32Stream02(values: Float32Array): Stream02 {
    return {
        header: { logical: Logical02.None, physical: Physical02.None, numValues: values.length },
        // Copied as words, since reading a NaN as a number can change its bits.
        payload: encodeUint32sLE(new Uint32Array(values.buffer, values.byteOffset, values.length)),
    };
}

/** Writes `values` as a logical `None` stream of raw doubles. The inverse of `decodeF64Stream02`. */
export function encodeF64Stream02(values: Float64Array): Stream02 {
    return {
        header: { logical: Logical02.None, physical: Physical02.None, numValues: values.length },
        // Copied as words, since reading a NaN as a number can change its bits.
        payload: encodeUint64sLE(new BigUint64Array(values.buffer, values.byteOffset, values.length)),
    };
}

/**
 * Writes `values` as a `Bool` stream in the coding that takes fewer bytes, a tie going to Bitmap.
 * The inverse of `decodeStreamHeader02` followed by `decodeBoolValues02`.
 */
export function encodeBoolStream02(values: BitVector): Stream02 {
    const bits = Array.from({ length: values.size() }, (_, i) => values.get(i));
    const { coding, bytes } = encodeSmallestPresence(bits);
    const logical = coding === PresenceCoding.Bitmap ? Logical02.Bitmap : Logical02.BooleanRle;
    return { header: { logical, numValues: values.size() }, payload: bytes };
}

function writeStream(
    { header, payload }: Stream02,
    family: StreamFamily02,
    impliedCount: number | null,
    extension: number,
): Uint8Array {
    const members: readonly Logical02[] = FAMILY_MEMBERS[family];
    const code = members.indexOf(header.logical);
    if (code < 0) {
        throw new Error(`The ${StreamFamily02[family]} family has no ${Logical02[header.logical]} encoding`);
    }
    assertUint("Value count", header.numValues, MAX_UINT32);
    const isBlob = family === StreamFamily02.Bytes;
    if (isBlob && header.numValues !== payload.length) {
        throw new Error(`A byte blob counts its ${payload.length} bytes, not ${header.numValues} values`);
    }
    const rawWithoutLength = !isBlob && header.logical === Logical02.None && header.physical === Physical02.None;
    if (rawWithoutLength) {
        const expected = header.numValues * rawElementBytes(family);
        if (payload.length !== expected) {
            throw new Error(`${header.numValues} raw values take ${expected} bytes, not ${payload.length}`);
        }
    }
    const omitsByteLength = rawWithoutLength || family === StreamFamily02.Bool;
    const explicitCount = !isBlob && header.numValues !== impliedCount;

    let physicalBits = 0b00;
    if (isBlob) {
        physicalBits = Physical02.None;
    } else if ("physical" in header && !rawWithoutLength) {
        physicalBits = header.physical;
    }
    const encodingByte =
        (explicitCount ? EXPLICIT_COUNT_BIT : 0) |
        (code << LOGICAL_SHIFT) |
        (physicalBits << PHYSICAL_SHIFT) |
        extension;

    const counts: number[] = [];
    if (explicitCount) {
        counts.push(header.numValues);
    }
    if (!omitsByteLength) {
        assertUint("Byte length", payload.length, MAX_UINT32);
        counts.push(payload.length);
    }
    return concatenateBuffers(
        Uint8Array.of(encodingByte),
        encodeVarintInt32(Uint32Array.from(counts)),
        encodeParameters(header),
        payload,
    );
}

function encodeParameters(header: StreamHeader02): Uint8Array {
    if (header.logical === Logical02.Alp) {
        const { e, f, base } = header.alp;
        assertUint("ALP e", e, MAX_ALP_EXPONENT);
        assertUint("ALP f", f, e);
        if (base < MIN_INT64 || base > MAX_INT64) {
            throw new Error(`ALP base ${base} does not fit in 64 signed bits`);
        }
        const scale = (e * (e + 1)) / 2 + f;
        return concatenateBuffers(
            Uint8Array.of(scale),
            encodeVarintInt64(BigUint64Array.of(encodeZigZagInt64Value(base))),
        );
    }
    if (header.logical === Logical02.Morton) {
        const { shift } = header.morton;
        assertUint("Morton shift", shift, MAX_UINT32);
        return encodeVarintInt32(Uint32Array.of(shift));
    }
    return new Uint8Array();
}

function encodeZAxis({ zStep, ground }: ZAxis02): number {
    if (!(Number.isInteger(zStep) && zStep >= MIN_Z_STEP && zStep <= MAX_Z_STEP)) {
        throw new Error(`A z axis cannot encode the step 10^${zStep} m: it holds ${MIN_Z_STEP}..${MAX_Z_STEP}`);
    }
    return (zStep - MIN_Z_STEP) | (ground ? Z_GROUND_BIT : 0);
}
