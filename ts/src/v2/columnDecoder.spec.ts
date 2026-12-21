import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { DataType02 } from "./columns.ts";
import { EXPLICIT_COUNT_BIT } from "./streamDecoder.ts";

const NONE_OVER_VARINT = 0b0_000_10_00;
/** A byte blob of logical None, whose physical field is always `01`. */
const RAW_BLOB = 0b0_000_01_00;
const ALL_PRESENT_STRING = 0x0b;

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

    describe("string columns", () => {
        it("drop the bytes past the last string, which Rust accepts too", () => {
            const lengths1 = [NONE_OVER_VARINT, 1, 1];
            const blobAb = [RAW_BLOB, 2, 0x61, 0x62];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...lengths1, ...blobAb);
            expect(decodeColumns02(data, new IntWrapper(0), 1, []).columns).toEqual([
                {
                    type: DataType02.String,
                    name: "s",
                    presence: { kind: "all" },
                    values: { lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61) },
                },
            ]);
        });

        it("reject invalid UTF-8 past the last string, since the whole blob must be UTF-8", () => {
            const lengths1 = [NONE_OVER_VARINT, 1, 1];
            const blobAFf = [RAW_BLOB, 2, 0x61, 0xff];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...lengths1, ...blobAFf);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 Values blob of column "s" is not valid UTF-8',
            );
        });

        it("reject a string that ends inside a character", () => {
            const lengths1 = [NONE_OVER_VARINT, 1, 1];
            const blobEAcute = [RAW_BLOB, 2, 0xc3, 0xa9];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...lengths1, ...blobEAcute);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'String 0 of column "s" ends at byte 1, inside a character',
            );
        });

        it("reject lengths with an explicit count other than the presence count", () => {
            const twoLengths = [EXPLICIT_COUNT_BIT | NONE_OVER_VARINT, 2, 2, 1, 1];
            const blobAb = [RAW_BLOB, 2, 0x61, 0x62];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...twoLengths, ...blobAb);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 lengths stream of column "s" has an explicit count of 2, but its presence implies 1',
            );
        });

        it("throw not supported yet for the Dict layout, before reading the streams it adds", () => {
            const dictCodes = [NONE_OVER_VARINT | 0b01, 1, 0];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...dictCodes);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                "The v2 Dict string layout is not supported yet",
            );
        });

        it("throw not supported yet for a front-coded blob, before checking its two lengths per string", () => {
            const prefixAndSuffix = [EXPLICIT_COUNT_BIT | NONE_OVER_VARINT, 2, 2, 0, 1];
            const frontCodedA = [0b0_001_01_00, 1, 0x61];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...prefixAndSuffix, ...frontCodedA);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                "A FrontCoded v2 Values blob is not supported yet",
            );
        });

        it("throw not supported yet for Delta lengths", () => {
            const deltaLengths = [0b0_001_10_00, 1, 0];
            const emptyBlob = [RAW_BLOB, 0];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...deltaLengths, ...emptyBlob);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                "Delta v2 string lengths are not supported yet",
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
