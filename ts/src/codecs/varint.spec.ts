import { describe, it, expect } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import {
    decodeVarintInt32,
    decodeVarintInt64,
    decodeVarintFloat64,
    encodeVarintInt32,
    encodeVarintInt64,
    encodeVarintFloat64,
    readVarint02,
} from "./varint.ts";

describe("Varint decoding", () => {
    it("should decode Int32", () => {
        const value = 2 ** 10;
        const encoded = encodeVarintInt32(new Uint32Array([value]));
        const decoded = decodeVarintInt32(encoded, new IntWrapper(0), 1);
        expect(decoded[0]).toEqual(value);
    });

    it("should decode Int64", () => {
        const value = 2n ** 50n;
        const encoded = encodeVarintInt64(new BigUint64Array([value]));
        const decoded = decodeVarintInt64(encoded, new IntWrapper(0), 1);
        expect(decoded[0]).toEqual(value);
    });

    it("should decode Int64 on both sides of the largest integer a double holds exactly", () => {
        const values = new BigUint64Array([2n ** 53n - 1n, 2n ** 53n, 2n ** 64n - 1n]);
        const encoded = encodeVarintInt64(values);
        const decoded = decodeVarintInt64(encoded, new IntWrapper(0), values.length);
        expect(decoded).toEqual(values);
    });

    it("should decode varints of 1 to 10 bytes to float64 and leave the offset after the last one", () => {
        const values = new Float64Array([
            0,
            2 ** 7 - 1,
            2 ** 14 - 1,
            2 ** 21 - 1,
            2 ** 28 - 1,
            2 ** 35 - 1,
            2 ** 42 - 1,
            2 ** 49 - 1,
            Number.MAX_SAFE_INTEGER,
            2 ** 56 + 2 ** 49,
            2 ** 63 + 2 ** 56,
        ]);
        const encoded = encodeVarintInt64(BigUint64Array.from(values, BigInt));
        const padded = new Uint8Array(encoded.length + 3);
        padded.set(encoded, 2);
        const offset = new IntWrapper(2);

        const decoded = decodeVarintFloat64(padded, offset, values.length);

        expect(decoded).toEqual(values);
        expect(offset.get()).toBe(2 + encoded.length);
    });

    it("should throw when a varint decoded to float64 is longer than 10 bytes", () => {
        const encoded = new Uint8Array(11).fill(0xff);

        expect(() => decodeVarintFloat64(encoded, new IntWrapper(0), 1)).toThrow(
            "Expected varint not more than 10 bytes",
        );
    });

    it("should throw when the buffer ends before the last varint decoded to float64", () => {
        const encoded = encodeVarintFloat64(new Float64Array([5, 2 ** 42]));
        const truncated = encoded.subarray(0, encoded.length - 1);

        expect(() => decodeVarintFloat64(truncated, new IntWrapper(0), 2)).toThrow(
            "Unexpected end of buffer while decoding varints (expected 2 values, buffer length 7)",
        );
    });

    it("should throw without allocating when more float64 varints are expected than bytes are left", () => {
        const encoded = new Uint8Array(1);

        expect(() => decodeVarintFloat64(encoded, new IntWrapper(0), Number.MAX_SAFE_INTEGER)).toThrow(
            "Unexpected end of buffer while decoding varints (expected 9007199254740991 values, buffer length 1)",
        );
    });
});

describe("readVarint02", () => {
    it.each([0, 127, 128, 0x7fffffff, 0x80000000, 0xffffffff])("reads %d back as an unsigned value", (value) => {
        const offset = new IntWrapper(0);
        const data = encodeVarintInt32(Uint32Array.of(value));
        expect(readVarint02(data, offset, "value")).toBe(value);
        expect(offset.get()).toBe(data.length);
    });
});
