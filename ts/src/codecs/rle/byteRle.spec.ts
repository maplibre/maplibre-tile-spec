import { describe, expect, it } from "vitest";
import IntWrapper from "../../decoding/intWrapper.ts";
import { decodeByteRle, encodeByteRle } from "./byteRle.ts";

describe("decodeByteRle", () => {
    it("should decode byte RLE with runs", () => {
        // Encode 5 identical bytes
        const data = new Uint8Array([42, 42, 42, 42, 42]);
        const encoded = encodeByteRle(data);
        const offset = new IntWrapper(0);
        const result = decodeByteRle(encoded, 5, encoded.length, offset);

        expect(result).toEqual(data);
    });

    it("should decode byte RLE with literals", () => {
        // Encode 3 different bytes (will be encoded as literals)
        const data = new Uint8Array([1, 2, 3]);
        const encoded = encodeByteRle(data);
        const offset = new IntWrapper(0);
        const result = decodeByteRle(encoded, 3, encoded.length, offset);

        expect(result).toEqual(data);
        expect(offset.get()).toBe(encoded.length);
    });

    it("should handle truncated stream when byteLength runs out before numBytes", () => {
        // Request 10 bytes but byteLength only allows 2 bytes (header + value)
        // header=0 means numRuns=3, but stream ends after value byte
        const data = new Uint8Array([0, 42]);
        const offset = new IntWrapper(0);
        const result = decodeByteRle(data, 10, 2, offset);

        // Should only fill 3 bytes (what the run specified) then stop at stream boundary
        expect(result.length).toBe(10);
        expect(result[0]).toBe(42);
        expect(result[1]).toBe(42);
        expect(result[2]).toBe(42);
        // Remaining bytes should be 0
        expect(result[3]).toBe(0);
        expect(result[9]).toBe(0);
        expect(offset.get()).toBe(2); // Should stop at byteLength boundary
    });

    it("should decode mixed literals and runs", () => {
        const data = new Uint8Array([1, 2, 5, 5, 5, 5, 5, 7, 8]);
        const encoded = encodeByteRle(data);
        const offset = new IntWrapper(0);
        const result = decodeByteRle(encoded, 9, encoded.length, offset);

        expect(result).toEqual(data);
    });

    it("should handle 128 literal max", () => {
        const data = new Uint8Array(130);
        for (let i = 0; i < 130; i++) {
            data[i] = i % 256;
        }
        const encoded = encodeByteRle(data);
        const offset = new IntWrapper(0);
        const result = decodeByteRle(encoded, 130, encoded.length, offset);

        expect(result).toEqual(data);
    });

    it("should handle 130 run max", () => {
        // A run of 131 identical bytes needs a 130 byte run plus a literal
        const data = new Uint8Array(131).fill(7);
        const encoded = encodeByteRle(data);
        const offset = new IntWrapper(0);
        const result = decodeByteRle(encoded, 131, encoded.length, offset);

        expect(result).toEqual(data);
    });
});
