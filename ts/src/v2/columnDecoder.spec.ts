import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { DataType02 } from "./columns.ts";

const NONE_OVER_VARINT = 0b0_000_10_00;

describe("decodeColumns02", () => {
    it("reads an inline Boolean RLE presence field and counts its values", () => {
        const booleanRleUInt32 = 0x26;
        const literalRunOf2 = 0xfe;
        const bitmap = [0b0000_1101, 0b10];
        const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
        const data = Uint8Array.of(1, booleanRleUInt32, 1, 0x76, literalRunOf2, ...bitmap, ...stream1To4);
        expect(decodeColumns02(data, new IntWrapper(0), 10, []).columns).toEqual([
            {
                type: DataType02.UInt32,
                name: "v",
                presence: { kind: "inline", bits: new BitVector(Uint8Array.of(...bitmap), 10) },
                values: Uint32Array.of(1, 2, 3, 4),
            },
        ]);
    });

    it("reads a shared presence field by its index", () => {
        const shared = [
            new BitVector(Uint8Array.of(0xff, 0b11), 10),
            new BitVector(Uint8Array.of(0b0000_1101, 0b10), 10),
        ];
        const sharedField1UInt32 = 0x56;
        const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
        const data = Uint8Array.of(1, sharedField1UInt32, 1, 0x76, ...stream1To4);
        expect(decodeColumns02(data, new IntWrapper(0), 10, shared).columns).toEqual([
            {
                type: DataType02.UInt32,
                name: "v",
                presence: { kind: "shared", index: 1 },
                values: Uint32Array.of(1, 2, 3, 4),
            },
        ]);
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

        it("a Bool data stream whose explicit count differs from its presence, before reading its payload", () => {
            const allPresentBool = 0x02;
            const explicitCount9Bitmap = [0b1_000_00_00, 9];
            const data = Uint8Array.of(1, allPresentBool, 1, 0x62, ...explicitCount9Bitmap);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 data stream of column "b" has an explicit count of 9, but its presence implies 1',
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
