import { describe, it, expect } from "vitest";
import {
    decodeZigZagDeltaInt64,
    decodeDeltaRleInt32,
    decodeUnsignedZigZagDeltaInt64,
    fastInverseDelta,
    decodeZigZagDeltaInt32,
    decodeZigZagDeltaFloat64,
    encodeDeltaInt32,
    encodeDeltaRleInt32,
    encodeZigZagDeltaInt64,
    encodeZigZagDeltaInt32,
    encodeZigZagDeltaFloat64,
} from "./delta.ts";

describe("Delta encoding", () => {
    describe("ZigZag Delta", () => {
        it("should decode zigzag delta Int32", () => {
            const data = new Int32Array([1, 2, 3, 5, 6, 7]);
            const encoded = encodeZigZagDeltaInt32(data);
            const decoded = decodeZigZagDeltaInt32(encoded);
            expect(Array.from(decoded)).toEqual([1, 2, 3, 5, 6, 7]);
        });

        it("should decode zigzag delta Int64", () => {
            const data = new BigInt64Array([1n, 2n, 3n, 5n, 6n, 7n]);
            const encoded = encodeZigZagDeltaInt64(data);
            const decoded = decodeZigZagDeltaInt64(encoded);
            expect(Array.from(decoded)).toEqual([1n, 2n, 3n, 5n, 6n, 7n]);
        });

        it("wraps an Int64 difference that does not fit in 64 bits", () => {
            const data = new BigInt64Array([-(2n ** 63n), 2n ** 63n - 1n, 0n]);
            expect(decodeZigZagDeltaInt64(encodeZigZagDeltaInt64(data))).toEqual(data);
        });

        it("decodes no unsigned Int64 values to none", () => {
            expect(decodeUnsignedZigZagDeltaInt64(new BigUint64Array(0))).toEqual(new BigUint64Array(0));
        });

        it("should decode zigzag delta Float64", () => {
            const data = new Float64Array([1.0, 2.0, 3.0, 5.0, 6.0, 7.0]);
            encodeZigZagDeltaFloat64(data);
            decodeZigZagDeltaFloat64(data);
            expect(Array.from(data)).toEqual([1.0, 2.0, 3.0, 5.0, 6.0, 7.0]);
        });
    });

    describe("Fast inverse delta", () => {
        it("should apply fast inverse delta", () => {
            const data = new Int32Array([10, 15, 18, 20]);
            fastInverseDelta(data);
            encodeDeltaInt32(data);
            expect(Array.from(data)).toEqual([10, 15, 18, 20]);
        });
    });

    describe("Delta RLE", () => {
        it("should decode empty delta RLE Int32", () => {
            const data = new Int32Array([]);
            const encoded = encodeDeltaRleInt32(data);
            const decoded = decodeDeltaRleInt32(encoded.data, encoded.runs, encoded.numValues);
            expect(Array.from(decoded)).toEqual([]);
        });

        it("should decode delta RLE Int32", () => {
            const data = new Int32Array([1, 2, 3, 5, 6, 7]);
            const encoded = encodeDeltaRleInt32(data);
            const decoded = decodeDeltaRleInt32(encoded.data, encoded.runs, encoded.numValues);
            expect(Array.from(decoded)).toEqual([1, 2, 3, 5, 6, 7]);
        });
    });
});
