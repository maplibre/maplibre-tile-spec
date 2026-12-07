import { describe, it, expect } from "vitest";
import {
    decodeZigZagInt32,
    decodeZigZagInt64,
    decodeZigZagFloat64,
    decodeZigZagInt32Value,
    decodeZigZagInt64Value,
    encodeZigZagFloat64,
    encodeZigZagInt32,
    encodeZigZagInt32Value,
    encodeZigZagInt64,
    encodeZigZagInt64Value,
} from "./zigZag.ts";

describe("ZigZag encoding", () => {
    it("should decode zigzag Int32Array", () => {
        const data = new Int32Array([0, 1, 2, 3]);
        const encoded = encodeZigZagInt32(data);
        const decoded = decodeZigZagInt32(encoded);
        expect(Array.from(decoded)).toEqual([0, 1, 2, 3]);
    });

    it("should decode zigzag BigInt64Array", () => {
        const data = new BigInt64Array([0n, 1n, 2n, 3n]);
        const encoded = encodeZigZagInt64(data);
        const decoded = decodeZigZagInt64(encoded);
        expect(Array.from(decoded)).toEqual([0n, 1n, 2n, 3n]);
    });

    it("should decode zigzag Float64Array", () => {
        const value = 2 ** 35;
        const data = new Float64Array([value]);
        encodeZigZagFloat64(data);
        decodeZigZagFloat64(data);
        expect(Array.from(data)).toEqual([value]);
    });

    it("should decode single Int32 zigzag values", () => {
        expect(encodeZigZagInt32Value(decodeZigZagInt32Value(0))).toBe(0);
        expect(encodeZigZagInt32Value(decodeZigZagInt32Value(1))).toBe(1);
        expect(encodeZigZagInt32Value(decodeZigZagInt32Value(2))).toBe(2);
    });

    it("should decode single BigInt zigzag values", () => {
        expect(encodeZigZagInt64Value(decodeZigZagInt64Value(0n))).toBe(0n);
        expect(encodeZigZagInt64Value(decodeZigZagInt64Value(1n))).toBe(1n);
    });
});
