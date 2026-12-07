import { describe, it, expect } from "vitest";
import {
    decodeZigZagDeltaInt64,
    decodeDeltaRleInt32,
    decodeDeltaRleInt64,
    decodeZigZagRleDeltaInt32,
    fastInverseDelta,
    decodeZigZagDeltaInt32,
    decodeZigZagDeltaFloat64,
    decodeRleDeltaInt32,
    encodeDeltaInt32,
    encodeDeltaRleInt32,
    encodeDeltaRleInt64,
    encodeZigZagDeltaInt64,
    encodeZigZagDeltaInt32,
    encodeZigZagDeltaFloat64,
    encodeZigZagRleDeltaInt32,
    encodeRleDeltaInt32,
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

        it("should decode empty delta RLE Int64", () => {
            const data = new BigInt64Array([]);
            const encoded = encodeDeltaRleInt64(data);
            const decoded = decodeDeltaRleInt64(encoded.data, encoded.runs, encoded.numValues);
            expect(Array.from(decoded)).toEqual([]);
        });

        it("should decode delta RLE Int64", () => {
            const data = new BigInt64Array([1n, 2n, 3n, 5n, 6n, 7n]);
            const encoded = encodeDeltaRleInt64(data);
            const decoded = decodeDeltaRleInt64(encoded.data, encoded.runs, encoded.numValues);
            expect(Array.from(decoded)).toEqual([1n, 2n, 3n, 5n, 6n, 7n]);
        });
    });

    describe("ZigZag RLE Delta", () => {
        it("should decode zigzag RLE delta", () => {
            const data = new Int32Array([1, 2, 3, 4]);
            const encoded = encodeZigZagRleDeltaInt32(data);
            const decoded = decodeZigZagRleDeltaInt32(encoded.data, encoded.runs, encoded.numTotalValues);
            // The decoder is adding a 0 at the start
            expect(Array.from(decoded)).toEqual([0, 1, 2, 3, 4]);
        });

        it("should decode RLE delta", () => {
            const data = new Uint32Array([1, 2, 3, 4]);
            const encoded = encodeRleDeltaInt32(data);
            const decoded = decodeRleDeltaInt32(encoded.data, encoded.runs, encoded.numTotalValues);
            // The decoder is adding a 0 at the start
            expect(Array.from(decoded)).toEqual([0, 1, 2, 3, 4]);
        });
    });
});
