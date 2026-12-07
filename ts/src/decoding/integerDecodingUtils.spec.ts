import { describe, it, expect } from "vitest";
import {
    createFastPforWireDecodeWorkspace,
    decodeFastPfor,
    decodeFastPforWithWorkspace,
    decodeUnsignedRleInt32,
    decodeUnsignedRleInt64,
    decodeUnsignedRleFloat64,
    decodeUnsignedConstRleInt64,
    decodeZigZagConstRleInt64,
    decodeZigZagSequenceRleInt64,
    decodeZigZagRleInt32,
    decodeZigZagRleInt64,
    decodeZigZagRleFloat64,
    decodeZigZagSequenceRleInt32,
} from "./integerDecodingUtils.ts";
import IntWrapper from "./intWrapper.ts";
import {
    encodeUnsignedRleFloat64,
    encodeUnsignedRleInt32,
    encodeUnsignedRleInt64,
    encodeZigZagRleFloat64,
    encodeZigZagRleInt32,
    encodeZigZagRleInt64,
} from "../encoding/integerEncodingUtils.ts";
import { encodeZigZagInt64Value } from "../codecs/zigZag.ts";

describe("IntegerDecodingUtils", () => {
    describe("RLE decoding", () => {
        describe("Unsigned RLE", () => {
            it("should decode empty unsigned RLE", () => {
                const data = new Uint32Array([]);
                const encodedRle = encodeUnsignedRleInt32(data);
                const decoded = decodeUnsignedRleInt32(encodedRle.data, encodedRle.runs, data.length);
                expect(Array.from(decoded)).toEqual([]);
            });

            it("should decode unsigned RLE", () => {
                const data = new Uint32Array([10, 10, 20, 20, 20]);
                const encodedRle = encodeUnsignedRleInt32(data);
                const decoded = decodeUnsignedRleInt32(encodedRle.data, encodedRle.runs, data.length);
                expect(Array.from(decoded)).toEqual([10, 10, 20, 20, 20]);
            });

            it("should decode empty unsigned RLE Int64", () => {
                const data = new BigInt64Array([]);
                const encodedRle = encodeUnsignedRleInt64(data);
                const decoded = decodeUnsignedRleInt64(encodedRle.data, encodedRle.runs, data.length);
                expect(Array.from(decoded)).toEqual([]);
            });

            it("should decode unsigned RLE Int64", () => {
                const data = new BigInt64Array([10n, 10n, 20n, 20n, 20n]);
                const encodedRle = encodeUnsignedRleInt64(data);
                const decoded = decodeUnsignedRleInt64(encodedRle.data, encodedRle.runs, data.length);
                expect(Array.from(decoded)).toEqual([10n, 10n, 20n, 20n, 20n]);
            });

            it("should decode empty unsigned RLE Float64", () => {
                const data = new Float64Array([]);
                const encodedRle = encodeUnsignedRleFloat64(data);
                const decoded = decodeUnsignedRleFloat64(encodedRle.data, encodedRle.runs, data.length);
                expect(Array.from(decoded)).toEqual([]);
            });

            it("should decode unsigned RLE Float64", () => {
                const data = new Float64Array([10.5, 10.5, 20.5, 20.5, 20.5]);
                const encodedRle = encodeUnsignedRleFloat64(data);
                const decoded = decodeUnsignedRleFloat64(encodedRle.data, encodedRle.runs, data.length);
                expect(Array.from(decoded)).toEqual([10.5, 10.5, 20.5, 20.5, 20.5]);
            });
        });

        describe("ZigZag RLE", () => {
            it("should decode empty ZigZag RLE Int32", () => {
                const data = new Int32Array([]);
                const encoded = encodeZigZagRleInt32(data);
                const decoded = decodeZigZagRleInt32(encoded.data, encoded.runs, encoded.numTotalValues);
                expect(Array.from(decoded)).toEqual([]);
            });

            it("should decode ZigZag RLE Int32", () => {
                const encoded = new Int32Array([2, 2, 3, 3, 3]);
                const encodedData = encodeZigZagRleInt32(encoded);
                const decoded = decodeZigZagRleInt32(encodedData.data, encodedData.runs, encodedData.numTotalValues);
                expect(Array.from(decoded)).toEqual([2, 2, 3, 3, 3]);
            });

            it("should decode empty ZigZag RLE Int64", () => {
                const data = new BigInt64Array([]);
                const encoded = encodeZigZagRleInt64(data);
                const decoded = decodeZigZagRleInt64(encoded.data, encoded.runs, encoded.numTotalValues);
                expect(Array.from(decoded)).toEqual([]);
            });

            it("should decode ZigZag RLE Int64", () => {
                const encoded = new BigInt64Array([2n, 2n, 3n, 3n, 3n]);
                const encodedData = encodeZigZagRleInt64(encoded);
                const decoded = decodeZigZagRleInt64(encodedData.data, encodedData.runs, encodedData.numTotalValues);
                expect(Array.from(decoded)).toEqual([2n, 2n, 3n, 3n, 3n]);
            });

            it("should decode empty ZigZag RLE Float64", () => {
                const data = new Float64Array([]);
                const encoded = encodeZigZagRleFloat64(data);
                const decoded = decodeZigZagRleFloat64(encoded.data, encoded.runs, encoded.numTotalValues);
                expect(Array.from(decoded)).toEqual([]);
            });

            it("should decode ZigZag RLE Float64", () => {
                const encoded = new Float64Array([2, 2, 3, 3, 3]);
                const encodedData = encodeZigZagRleFloat64(encoded);
                const decoded = decodeZigZagRleFloat64(encodedData.data, encodedData.runs, encodedData.numTotalValues);
                expect(Array.from(decoded)).toEqual([2, 2, 3, 3, 3]);
            });
        });
    });

    describe("Const and Sequence RLE", () => {
        it("should decode unsigned const RLE Int64", () => {
            const data = new BigInt64Array([5n, 42n]);
            expect(decodeUnsignedConstRleInt64(data)).toBe(42n);
        });

        it("should decode zigzag const RLE Int64", () => {
            const data = new BigInt64Array([5n, encodeZigZagInt64Value(2n)]);
            expect(decodeZigZagConstRleInt64(data)).toBe(2n);
        });

        it("should decode zigzag sequence RLE Int32", () => {
            const data = new Int32Array([5, 2]);
            const [base, delta] = decodeZigZagSequenceRleInt32(data);
            expect(base).toBe(1);
            expect(delta).toBe(1);
        });

        it("should decode zigzag sequence RLE Int32 with delta", () => {
            const data = new Int32Array([5, 2, 5, 2]);
            const [base, delta] = decodeZigZagSequenceRleInt32(data);
            expect(base).toBe(-3);
            expect(delta).toBe(1);
        });

        it("should decode zigzag sequence RLE Int64", () => {
            const data = new BigInt64Array([5n, 2n]);
            const [base, delta] = decodeZigZagSequenceRleInt64(data);
            expect(base).toBe(1n);
            expect(delta).toBe(1n);
        });

        it("should decode zigzag sequence RLE Int64 with delta", () => {
            const data = new BigInt64Array([5n, 2n, 5n, 2n]);
            const [base, delta] = decodeZigZagSequenceRleInt64(data);
            expect(base).toBe(-3n);
            expect(delta).toBe(1n);
        });
    });

    it("should reject FastPFOR byte lengths that are not multiple of 4", () => {
        const encoded = new Uint8Array([0x01, 0x02, 0x03]);
        const offset = new IntWrapper(0);

        expect(() => decodeFastPfor(encoded, 0, encoded.length, offset)).toThrow(/invalid encodedByteLength=3/);
        expect(offset.get()).toBe(0);
    });

    it("should reject FastPFOR byte lengths with workspace API when not multiple of 4", () => {
        const encoded = new Uint8Array([0x01, 0x02, 0x03]);
        const offset = new IntWrapper(0);
        const workspace = createFastPforWireDecodeWorkspace();

        expect(() => decodeFastPforWithWorkspace(encoded, 0, encoded.length, offset, workspace)).toThrow(
            /invalid encodedByteLength=3/,
        );
        expect(offset.get()).toBe(0);
    });
});
