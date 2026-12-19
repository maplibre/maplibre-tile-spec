import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { bitsOf } from "./v2TestUtils.ts";

const NONE_OVER_VARINT = 0b0_000_10_00;

describe("decodeColumns02", () => {
    describe("presence", () => {
        it("reads an inline Bitmap presence field and counts its values", () => {
            const present = [true, false, true, true, false, false, false, false, false, true];
            const bitmapUInt32 = 0x16;
            const bitmap = [0b0000_1101, 0b10];
            const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
            const data = Uint8Array.of(1, bitmapUInt32, 1, 0x76, ...bitmap, ...stream1To4);
            const [{ presence, values }] = decodeColumns02(data, new IntWrapper(0), present.length, []).columns;
            expect(presence.kind === "inline" ? bitsOf(presence.bits) : presence).toEqual(present);
            expect(values).toEqual(Uint32Array.of(1, 2, 3, 4));
        });

        it("reads an inline Boolean RLE presence field and counts its values", () => {
            const present = [true, false, true, true, false, false, false, false, false, true];
            const booleanRleUInt32 = 0x26;
            const literalRunOf2 = 0xfe;
            const runs = [literalRunOf2, 0b0000_1101, 0b10];
            const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
            const data = Uint8Array.of(1, booleanRleUInt32, 1, 0x76, ...runs, ...stream1To4);
            const [{ presence, values }] = decodeColumns02(data, new IntWrapper(0), present.length, []).columns;
            expect(presence.kind === "inline" ? bitsOf(presence.bits) : presence).toEqual(present);
            expect(values).toEqual(Uint32Array.of(1, 2, 3, 4));
        });

        it("reads a shared presence field by its index", () => {
            const shared = [
                new BitVector(Uint8Array.of(0xff, 0b11), 10),
                new BitVector(Uint8Array.of(0b0000_1101, 0b10), 10),
            ];
            const sharedField1UInt32 = 0x56;
            const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
            const data = Uint8Array.of(1, sharedField1UInt32, 1, 0x76, ...stream1To4);
            const [{ presence, values }] = decodeColumns02(data, new IntWrapper(0), 10, shared).columns;
            expect(presence).toEqual({ kind: "shared", index: 1 });
            expect(values).toEqual(Uint32Array.of(1, 2, 3, 4));
        });
    });

    describe("rejects", () => {
        it("type byte 0x32, for its reserved presence nibble before its Bool data type", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0x32), new IntWrapper(0), 1, [])).toThrow(
                "The v2 type byte 0x32 of column 0 has reserved presence nibble 3",
            );
        });

        it("type byte 0x42, naming shared field 0 in a layer without shared fields", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0x42), new IntWrapper(0), 1, [])).toThrow(
                "The v2 type byte 0x42 of column 0 names shared presence field 0, but the layer has only 0",
            );
        });

        it("type byte 0xa6, naming shared field 6 in a layer of 1", () => {
            const oneSharedField = [new BitVector(Uint8Array.of(1), 1)];
            expect(() => decodeColumns02(Uint8Array.of(1, 0xa6), new IntWrapper(0), 1, oneSharedField)).toThrow(
                "The v2 type byte 0xa6 of column 0 names shared presence field 6, but the layer has only 1",
            );
        });
    });

    describe("throws not supported yet for a shared dictionary", () => {
        it("of the Plain kind, type byte 0x0f", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0x0f), new IntWrapper(0), 1, [])).toThrow(
                "The v2 shared dictionary column type is not supported yet",
            );
        });

        it("of type byte 0x3f, whose 3 is a dictionary kind and not the reserved presence nibble", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0x3f), new IntWrapper(0), 1, [])).toThrow(
                "The v2 shared dictionary column type is not supported yet",
            );
        });

        it("of type byte 0xbf, whose 11 is a dictionary kind and not a presence nibble past the shared fields", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0xbf), new IntWrapper(0), 1, [])).toThrow(
                "The v2 shared dictionary column type is not supported yet",
            );
        });
    });
});
