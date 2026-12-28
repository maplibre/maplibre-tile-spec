import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { DataType02 } from "./columns.ts";
import { EXPLICIT_COUNT_BIT, StrLayout02 } from "./streamDecoder.ts";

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
        it("reject lengths with an explicit count other than the presence count, before decoding them", () => {
            const twoLengthsInOneByte = [EXPLICIT_COUNT_BIT | NONE_OVER_VARINT, 2, 1, 1];
            const blobA = [RAW_BLOB, 1, 0x61];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...twoLengthsInOneByte, ...blobA);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 lengths stream of column "s" has an explicit count of 2, but its presence implies 1',
            );
        });

        // The tile `string_dict_code_past_end` covers this once front coding decodes.
        it("reject a code past the end of the dictionary", () => {
            const codeOne = [NONE_OVER_VARINT | StrLayout02.Dict, 1, 1];
            const lengthOne = [NONE_OVER_VARINT, 1, 1];
            const blobA = [RAW_BLOB, 1, 0x61];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...codeOne, ...lengthOne, ...blobA);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'Code 0 of column "s" is 1, but its dictionary has 1 entries',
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

        it("throw not supported yet for bit-packed lengths", () => {
            const bitPackedLengths = [0b0_100_00_00, 2, 1, 0];
            const emptyBlob = [RAW_BLOB, 0];
            const data = Uint8Array.of(1, ALL_PRESENT_STRING, 1, 0x73, ...bitPackedLengths, ...emptyBlob);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                "Decoding a BitPacked stream is not supported yet",
            );
        });
    });

    describe("shared dictionaries", () => {
        const PLAIN_SHARED_DICT = 0x0f;
        const entriesAB = [EXPLICIT_COUNT_BIT | NONE_OVER_VARINT, 2, 2, 1, 1, RAW_BLOB, 2, 0x61, 0x62];
        const codeZero = [NONE_OVER_VARINT | StrLayout02.Dict, 1, 0];

        it("read an inline, a shared and an all-present child, each with one code per present feature", () => {
            const bitmapString = 0x1b;
            const sharedField0String = 0x4b;
            const codes = (...values: number[]) => [NONE_OVER_VARINT | StrLayout02.Dict, values.length, ...values];
            const data = Uint8Array.of(
                1,
                ...[PLAIN_SHARED_DICT, 1, 0x6e, 3, ...entriesAB],
                ...[bitmapString, 1, 0x78, 0b10, ...codes(1)],
                ...[sharedField0String, 1, 0x79, ...codes(0)],
                ...[ALL_PRESENT_STRING, 1, 0x7a, ...codes(1, 0)],
            );
            const shared = [new BitVector(Uint8Array.of(0b01), 2)];
            expect(decodeColumns02(data, new IntWrapper(0), 2, shared).columns).toEqual([
                {
                    type: DataType02.SharedDict,
                    name: "n",
                    entries: { lengths: Uint32Array.of(1, 1), bytes: Uint8Array.of(0x61, 0x62) },
                    children: [
                        {
                            name: "x",
                            presence: { kind: "inline", bits: new BitVector(Uint8Array.of(0b10), 2) },
                            codes: Uint32Array.of(1),
                        },
                        { name: "y", presence: { kind: "shared", index: 0 }, codes: Uint32Array.of(0) },
                        { name: "z", presence: { kind: "all" }, codes: Uint32Array.of(1, 0) },
                    ],
                },
            ]);
        });

        // The tile `shared_dict_no_children` covers this once front coding decodes.
        it("may have no children", () => {
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 0, ...entriesAB);
            expect(decodeColumns02(data, new IntWrapper(0), 1, []).columns).toEqual([
                {
                    type: DataType02.SharedDict,
                    name: "n",
                    entries: { lengths: Uint32Array.of(1, 1), bytes: Uint8Array.of(0x61, 0x62) },
                    children: [],
                },
            ]);
        });

        // The tile `shared_dict_child_names_duplicate` covers this once front coding decodes.
        it("reject two children of one name", () => {
            const child = [ALL_PRESENT_STRING, 1, 0x78, ...codeZero];
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 2, ...entriesAB, ...child, ...child);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 column name "nx" of child 1 of column 0 is already the name of column 0',
            );
        });

        it("reject a child whose full name an earlier column has", () => {
            const allPresentUInt32 = 0x06;
            const columnNx = [allPresentUInt32, 2, 0x6e, 0x78, NONE_OVER_VARINT, 1, 5];
            const childX = [ALL_PRESENT_STRING, 1, 0x78, ...codeZero];
            const data = Uint8Array.of(2, ...columnNx, PLAIN_SHARED_DICT, 1, 0x6e, 1, ...entriesAB, ...childX);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 column name "nx" of child 0 of column 1 is already the name of column 0',
            );
        });

        // The tile `shared_dict_child_not_string` covers this once front coding decodes.
        it("reject a child that is not a String", () => {
            const allPresentInt32 = 0x05;
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 1, ...entriesAB, allPresentInt32);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                "The v2 child 0 of column 0 has type Int32, but a shared dictionary holds only String",
            );
        });

        it("reject a child of a reserved presence nibble", () => {
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 1, ...entriesAB, 0x3b);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                "The v2 type byte 0x3b of child 0 of column 0 has reserved presence nibble 3",
            );
        });

        it("reject data that ends before a child", () => {
            const child = [ALL_PRESENT_STRING, 1, 0x78, ...codeZero];
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 2, ...entriesAB, ...child);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                "The v2 column section ends before the type byte of child 1 of column 0",
            );
        });

        it("reject codes in another string layout", () => {
            const plainZero = [NONE_OVER_VARINT | StrLayout02.Plain, 1, 0];
            const childX = [ALL_PRESENT_STRING, 1, 0x78, ...plainZero];
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 1, ...entriesAB, ...childX);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 codes stream of column "nx" has the Plain string layout, not Dict',
            );
        });

        it("reject codes with an explicit count other than the presence count", () => {
            const twoCodes = [EXPLICIT_COUNT_BIT | NONE_OVER_VARINT | StrLayout02.Dict, 2, 2, 0, 1];
            const childX = [ALL_PRESENT_STRING, 1, 0x78, ...twoCodes];
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 1, ...entriesAB, ...childX);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'The v2 codes stream of column "nx" has an explicit count of 2, but its presence implies 1',
            );
        });

        // The tile `shared_dict_code_past_end` covers this once front coding decodes.
        it("reject a code past the end of the dictionary", () => {
            const codeTwo = [NONE_OVER_VARINT | StrLayout02.Dict, 1, 2];
            const childX = [ALL_PRESENT_STRING, 1, 0x78, ...codeTwo];
            const data = Uint8Array.of(1, PLAIN_SHARED_DICT, 1, 0x6e, 1, ...entriesAB, ...childX);
            expect(() => decodeColumns02(data, new IntWrapper(0), 1, [])).toThrow(
                'Code 0 of column "nx" is 2, but its dictionary has 2 entries',
            );
        });

        // The tile `props_shared_dict_sp` covers this once front coding decodes.
        it("of the FSST kind hold their entries expanded, beside the symbol table", () => {
            const fsstSharedDict = 0x1f;
            const lengths3And1 = [EXPLICIT_COUNT_BIT | NONE_OVER_VARINT, 2, 2, 3, 1];
            const symbolBc = [EXPLICIT_COUNT_BIT | NONE_OVER_VARINT, 1, 1, 2, RAW_BLOB, 2, 0x62, 0x63];
            const corpusABcD = [RAW_BLOB, 5, 0xff, 0x61, 0x00, 0xff, 0x64];
            const data = Uint8Array.of(1, fsstSharedDict, 1, 0x6e, 0, ...lengths3And1, ...symbolBc, ...corpusABcD);
            expect(decodeColumns02(data, new IntWrapper(0), 1, []).columns).toEqual([
                {
                    type: DataType02.SharedDict,
                    name: "n",
                    entries: {
                        lengths: Uint32Array.of(3, 1),
                        bytes: Uint8Array.of(0x61, 0x62, 0x63, 0x64),
                        symbolTable: { lengths: Uint32Array.of(2), bytes: Uint8Array.of(0x62, 0x63) },
                    },
                    children: [],
                },
            ]);
        });

        it("reject kind 11, which is not a presence nibble past the shared fields", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0xbf), new IntWrapper(0), 1, [])).toThrow(
                "The v2 type byte 0xbf of column 0 has reserved shared dictionary kind 11",
            );
        });
    });
});
