import { encodeFastPfor128 } from "../codecs/fastpfor/fastPfor128.ts";
import { encodeVarintInt32, encodeVarintInt64 } from "../codecs/varint.ts";
import { encodeZigZagInt64Value } from "../codecs/zigZag.ts";
import { concatenateBuffers, encodeUint32sLE } from "../encoding/encodingUtils.ts";
import {
    EXPLICIT_COUNT_BIT,
    FAMILY_MEMBERS,
    LOGICAL_SHIFT,
    Logical02,
    MAX_ALP_EXPONENT,
    MAX_Z_STEP,
    MIN_Z_STEP,
    PHYSICAL_SHIFT,
    Physical02,
    rawElementBytes,
    type IntStreamHeader02,
    type StreamHeader02,
    type StrLayout02,
    StreamFamily02,
    XYZ_BIT,
    Z_GROUND_BIT,
} from "./stream.ts";

/**
 * Writes a v2 stream: its header, then `payload` as it is.
 *
 * The count is written only where it differs from `impliedCount`.
 * Logical `None` over physical `None` leaves the byte length out wherever the family allows it.
 *
 * It rejects only values its bytes cannot hold.
 * It does not check that the logical and physical encodings agree, which the decoder does.
 */
export function encodeStream02(
    family: StreamFamily02,
    header: StreamHeader02,
    payload: Uint8Array,
    impliedCount: number | null,
): Uint8Array {
    const xyz = header.logical === Logical02.Predicted && header.zAxis !== null ? XYZ_BIT : 0;
    return writeStream(family, header, payload, impliedCount, xyz);
}

/** Writes a string column's leading stream, whose extension bits hold the column's `layout`. */
export function encodeStrStream02(
    layout: StrLayout02,
    header: IntStreamHeader02,
    payload: Uint8Array,
    impliedCount: number,
): Uint8Array {
    return writeStream(StreamFamily02.Int32, header, payload, impliedCount, layout);
}

function writeStream(
    family: StreamFamily02,
    header: StreamHeader02,
    payload: Uint8Array,
    impliedCount: number | null,
    extension: number,
): Uint8Array {
    const code = FAMILY_MEMBERS[family].indexOf(header.logical);
    if (code < 0) {
        throw new Error(`The ${StreamFamily02[family]} family has no ${Logical02[header.logical]} encoding`);
    }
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
        counts.push(payload.length);
    }
    return concatenateBuffers(
        Uint8Array.of(encodingByte),
        encodeVarintInt32(Uint32Array.from(counts)),
        encodeParameters(header),
        payload,
    );
}

/** Writes `values` as a logical `None` stream of the `Int32` family. */
export function encodeU32Stream02(values: Uint32Array, physical: Physical02, impliedCount: number | null): Uint8Array {
    let payload: Uint8Array;
    if (physical === Physical02.None) {
        payload = encodeUint32sLE(values);
    } else if (physical === Physical02.VarInt) {
        payload = encodeVarintInt32(values);
    } else {
        payload = encodeFastPfor128(values);
    }
    const header: StreamHeader02 = { logical: Logical02.None, physical, numValues: values.length };
    return encodeStream02(StreamFamily02.Int32, header, payload, impliedCount);
}

function encodeParameters(header: StreamHeader02): Uint8Array {
    if (header.logical === Logical02.Alp) {
        const { e, f, base } = header.alp;
        if (!(e >= 0 && e <= MAX_ALP_EXPONENT && f >= 0 && f <= e)) {
            throw new Error(`ALP cannot encode e = ${e} and f = ${f}: it needs 0 <= f <= e <= ${MAX_ALP_EXPONENT}`);
        }
        const scale = (e * (e + 1)) / 2 + f;
        return concatenateBuffers(
            Uint8Array.of(scale),
            encodeVarintInt64(BigUint64Array.of(encodeZigZagInt64Value(base))),
        );
    }
    if (header.logical === Logical02.Morton) {
        return encodeVarintInt32(Uint32Array.of(header.morton.bits, header.morton.shift));
    }
    if (header.logical === Logical02.Predicted && header.zAxis !== null) {
        const { zStep, ground } = header.zAxis;
        if (!(Number.isInteger(zStep) && zStep >= MIN_Z_STEP && zStep <= MAX_Z_STEP)) {
            throw new Error(`A z axis cannot encode the step 10^${zStep} m: it holds ${MIN_Z_STEP}..${MAX_Z_STEP}`);
        }
        return Uint8Array.of((zStep - MIN_Z_STEP) | (ground ? Z_GROUND_BIT : 0));
    }
    return new Uint8Array();
}
