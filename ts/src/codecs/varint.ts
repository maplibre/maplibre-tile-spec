import IntWrapper from "../decoding/intWrapper.ts";
import { encodeZigZagInt32Value } from "./zigZag.ts";

//based on https://github.com/mapbox/pbf/blob/main/index.js
export function decodeVarintInt32(buf: Uint8Array, bufferOffset: IntWrapper, numValues: number): Uint32Array {
    const dst = new Uint32Array(numValues);
    let dstOffset = 0;
    let offset = bufferOffset.get();
    for (let i = 0; i < dst.length; i++) {
        let b = buf[offset++];
        let val = b & 0x7f;
        if (b < 0x80) {
            dst[dstOffset++] = val;
            continue;
        }

        b = buf[offset++];
        val |= (b & 0x7f) << 7;
        if (b < 0x80) {
            dst[dstOffset++] = val;
            continue;
        }

        b = buf[offset++];
        val |= (b & 0x7f) << 14;
        if (b < 0x80) {
            dst[dstOffset++] = val;
            continue;
        }

        b = buf[offset++];
        val |= (b & 0x7f) << 21;
        if (b < 0x80) {
            dst[dstOffset++] = val;
            continue;
        }

        b = buf[offset++];
        val |= (b & 0x0f) << 28;
        dst[dstOffset++] = val;
    }

    bufferOffset.set(offset);
    return dst;
}

/** Reads an unsigned varint of up to 64 bits, rejecting one with a redundant zero byte at its end. */
export function readBigVarint02(data: Uint8Array, offset: IntWrapper, what: string): bigint {
    let pos = offset.get();
    let value = 0n;
    for (let i = 0; ; i++) {
        if (pos >= data.length) {
            throw new Error(`The v2 stream ends inside its ${what}`);
        }
        const byte = data[pos++];
        if (i === 9 && byte > 1) {
            throw new Error(`The ${what} varint exceeds 64 bits`);
        }
        value |= BigInt(byte & 0x7f) << BigInt(7 * i);
        if (byte < 0x80) {
            if (i > 0 && byte === 0) {
                throw new Error(`The ${what} varint ends in a redundant zero byte`);
            }
            offset.set(pos);
            return value;
        }
    }
}

/** Reads an unsigned varint of up to 32 bits, rejecting one with a redundant zero byte at its end. */
export function readVarint02(data: Uint8Array, offset: IntWrapper, what: string): number {
    let pos = offset.get();
    let value = 0;
    for (let i = 0; ; i++) {
        if (pos >= data.length) {
            throw new Error(`The v2 stream ends inside its ${what}`);
        }
        const byte = data[pos++];
        if (i === 4 && byte > 0xf) {
            throw new Error(`The ${what} varint exceeds 32 bits`);
        }
        value |= (byte & 0x7f) << (7 * i);
        if (byte < 0x80) {
            if (i > 0 && byte === 0) {
                throw new Error(`The ${what} varint ends in a redundant zero byte`);
            }
            offset.set(pos);
            return value >>> 0;
        }
    }
}

export function decodeVarintInt64(src: Uint8Array, offset: IntWrapper, numValues: number): BigUint64Array {
    const dst = new BigUint64Array(numValues);
    for (let i = 0; i < dst.length; i++) {
        dst[i] = decodeVarintInt64Value(src, offset);
    }
    return dst;
}

// Source: https://github.com/bazelbuild/bazel/blob/master/src/main/java/com/google/devtools/build/lib/util/VarInt.java
function decodeVarintInt64Value(bytes: Uint8Array, pos: IntWrapper): bigint {
    let value = 0n;
    let shift = 0;
    let index = pos.get();
    while (index < bytes.length) {
        const b = bytes[index++];
        value |= BigInt(b & 0x7f) << BigInt(shift);
        if ((b & 0x80) === 0) {
            break;
        }
        shift += 7;
        if (shift >= 64) {
            throw new Error("Varint too long");
        }
    }
    pos.set(index);
    return value;
}

/**
 * Decodes `numValues` unsigned varints of up to 64 bits into doubles, which hold them exactly up to 53 bits, and
 * moves `offset` past the last one. The low 32 bits and the bits above them are accumulated separately, since the
 * bitwise operators only keep 32 bits. Based on https://github.com/mapbox/pbf/blob/main/index.js
 * @throws If a varint is longer than 10 bytes, or if `src` ends before all values are decoded. A varint takes at
 * least one byte, so a `src` with fewer bytes left than `numValues` throws before anything is allocated or decoded.
 */
export function decodeVarintFloat64(src: Uint8Array, offset: IntWrapper, numValues: number): Float64Array {
    let position = offset.get();
    if (numValues > src.length - position) {
        throw truncatedVarintsError(src, numValues);
    }

    const dst = new Float64Array(numValues);
    for (let i = 0; i < numValues; i++) {
        let b = src[position++];
        let low = b & 0x7f;
        if (b < 0x80) {
            dst[i] = low;
            continue;
        }

        b = src[position++];
        low |= (b & 0x7f) << 7;
        if (b < 0x80) {
            dst[i] = low;
            continue;
        }

        b = src[position++];
        low |= (b & 0x7f) << 14;
        if (b < 0x80) {
            dst[i] = low;
            continue;
        }

        b = src[position++];
        low |= (b & 0x7f) << 21;
        if (b < 0x80) {
            dst[i] = low;
            continue;
        }

        b = src[position++];
        low |= (b & 0x0f) << 28;
        let high = (b & 0x70) >> 4;
        for (let shift = 3; b >= 0x80; shift += 7) {
            if (shift > 31) {
                throw new Error("Expected varint not more than 10 bytes");
            }
            b = src[position++];
            high |= (b & 0x7f) << shift;
        }
        dst[i] = (high >>> 0) * 0x100000000 + (low >>> 0);
    }

    if (position > src.length) {
        throw truncatedVarintsError(src, numValues);
    }

    offset.set(position);
    return dst;
}

function truncatedVarintsError(src: Uint8Array, numValues: number): Error {
    return new Error(
        `Unexpected end of buffer while decoding varints (expected ${numValues} values, buffer length ${src.length})`,
    );
}

export function encodeVarintInt32Value(value: number, dst: Uint8Array, offset: IntWrapper): void {
    let v = value;
    while (v > 0x7f) {
        dst[offset.get()] = (v & 0x7f) | 0x80;
        offset.increment();
        v >>>= 7;
    }
    dst[offset.get()] = v & 0x7f;
    offset.increment();
}

export function encodeVarintInt32(values: Uint32Array): Uint8Array {
    const buffer = new Uint8Array(values.length * 5);
    const offset = new IntWrapper(0);

    for (const value of values) {
        encodeVarintInt32Value(value, buffer, offset);
    }
    return buffer.slice(0, offset.get());
}

export function encodeVarintInt64(values: BigUint64Array): Uint8Array {
    const buffer = new Uint8Array(values.length * 10);
    const offset = new IntWrapper(0);

    for (const value of values) {
        encodeVarintInt64Value(value, buffer, offset);
    }
    return buffer.slice(0, offset.get());
}

/** The largest 64-bit value that a double holds exactly, up to which a varint is written without bigint arithmetic. */
const MAX_SAFE_BIGINT = BigInt(Number.MAX_SAFE_INTEGER);

function encodeVarintInt64Value(value: bigint, dst: Uint8Array, offset: IntWrapper): void {
    if (value <= MAX_SAFE_BIGINT) {
        encodeVarintFloat64Value(Number(value), dst, offset);
        return;
    }
    let v = value;
    while (v > 0x7fn) {
        dst[offset.get()] = Number(v & 0x7fn) | 0x80;
        offset.increment();
        v >>= 7n;
    }
    dst[offset.get()] = Number(v & 0x7fn);
    offset.increment();
}

export function encodeVarintFloat64(values: Float64Array): Uint8Array {
    // 1. Calculate the exact size required for the buffer
    let size = 0;
    for (let i = 0; i < values.length; i++) {
        let val = values[i];
        // Ensure we handle the value as a positive integer
        val = val < 0 ? 0 : Math.floor(val);

        // 0 always takes 1 byte
        if (val === 0) {
            size++;
            continue;
        }

        // Calculate bytes needed: ceil(log128(val + 1))
        while (val > 0) {
            size++;
            val = Math.floor(val / 128);
        }
    }

    const dst = new Uint8Array(size);
    const offset = new IntWrapper(0);

    for (let i = 0; i < values.length; i++) {
        encodeVarintFloat64Value(values[i], dst, offset);
    }

    return dst;
}

/**
 * Encodes a single number into the buffer at the given offset using Varint encoding.
 * Handles numbers up to 2^53 (MAX_SAFE_INTEGER) correctly.
 */
function encodeVarintFloat64Value(val: number, buf: Uint8Array, offset: IntWrapper): void {
    // Ensure integer
    val = Math.floor(val);

    // Handle 0 explicitly or ensure loop runs once
    if (val === 0) {
        buf[offset.get()] = 0;
        offset.increment();
        return;
    }

    while (val >= 128) {
        // Write 7 bits of data | 0x80 (continuation bit)
        buf[offset.get()] = (val % 128) | 0x80;
        offset.increment();
        // Shift right by 7 bits
        val = Math.floor(val / 128);
    }

    // Write the last byte (no continuation bit)
    buf[offset.get()] = val;
    offset.increment();
}

/** The zigzag varints of 32-bit integers, as `encodeVarintInt32(encodeZigZagInt32(values))` writes them. */
export function encodeZigZagVarintInt32(values: ArrayLike<number>): Uint8Array {
    const buffer = new Uint8Array(values.length * 5);
    const offset = new IntWrapper(0);
    for (let i = 0; i < values.length; i++) {
        encodeVarintInt32Value(encodeZigZagInt32Value(values[i]) >>> 0, buffer, offset);
    }
    return buffer.slice(0, offset.get());
}
