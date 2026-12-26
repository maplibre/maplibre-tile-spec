import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { encodeColumns02 } from "./columnEncoder.ts";
import { type Column02, DataType02, type SharedDict02 } from "./columns.ts";
import { Physical02 } from "./streamDecoder.ts";

const NONE_OVER_VARINT = 0b0_000_10_00;
const NONE_WITHOUT_LENGTH = 0b0_000_00_00;

describe("encodeColumns02 presence", () => {
    it("writes inline Boolean RLE where it is smaller", () => {
        // The bitmap ff ff ff 00 00 00 00 00 takes 8 bytes, and its runs take 4.
        const values = Array.from({ length: 24 }, (_, i) => i);
        const column: Column02 = {
            type: DataType02.UInt32,
            name: "r",
            presence: { kind: "inline", bits: new BitVector(Uint8Array.of(0xff, 0xff, 0xff, 0, 0, 0, 0, 0), 64) },
            values: Uint32Array.from(values),
        };
        const booleanRleUInt32 = 0x26;
        const threeFf = [0x00, 0xff];
        const fiveZeros = [0x02, 0x00];
        expect(encodeColumns02([column], [], 64)).toEqual(
            Uint8Array.of(1, booleanRleUInt32, 1, 0x72, ...threeFf, ...fiveZeros, NONE_OVER_VARINT, 24, ...values),
        );
    });

    it("drops set padding bits past the feature count", () => {
        // A decoded field is a view of the tile, so padding bits in its last byte may be set.
        const column: Column02 = {
            type: DataType02.UInt32,
            name: "p",
            presence: { kind: "inline", bits: new BitVector(Uint8Array.of(0xff), 3) },
            values: Uint32Array.of(1, 2, 3),
        };
        const bitmapUInt32 = 0x16;
        const threePresent = 0b111;
        expect(encodeColumns02([column], [], 3)).toEqual(
            Uint8Array.of(1, bitmapUInt32, 1, 0x70, threePresent, NONE_OVER_VARINT, 3, 1, 2, 3),
        );
    });

    it("refers to a shared field by its index and counts its present values", () => {
        const column: Column02 = {
            type: DataType02.Int32,
            name: "q",
            presence: { kind: "shared", index: 1 },
            values: Int32Array.of(-1, 5),
        };
        const sharedField1Int32 = 0x55;
        const shared = [
            [true, true, true],
            [true, false, true],
        ];
        expect(encodeColumns02([column], [], 3, shared)).toEqual(
            Uint8Array.of(1, sharedField1Int32, 1, 0x71, NONE_OVER_VARINT, 2, 0x01, 0x0a),
        );
    });

    it("names the seventh shared field with nibble 10", () => {
        const column: Column02 = {
            type: DataType02.UInt32,
            name: "z",
            presence: { kind: "shared", index: 6 },
            values: Uint32Array.of(4),
        };
        const sharedField6UInt32 = 0xa6;
        const shared = Array.from({ length: 7 }, () => [true]);
        expect(encodeColumns02([column], [], 1, shared)).toEqual(
            Uint8Array.of(1, sharedField6UInt32, 1, 0x7a, NONE_OVER_VARINT, 1, 4),
        );
    });
});

describe("encodeColumns02 physical encodings", () => {
    it("writes VarInt where an encoding is missing", () => {
        const a: Column02 = {
            type: DataType02.UInt32,
            name: "a",
            presence: { kind: "all" },
            values: Uint32Array.of(1),
        };
        const b: Column02 = {
            type: DataType02.UInt32,
            name: "b",
            presence: { kind: "all" },
            values: Uint32Array.of(2),
        };
        expect(encodeColumns02([a, b], [[Physical02.None]], 1)).toEqual(
            Uint8Array.of(
                2,
                ...[0x06, 1, 0x61, NONE_WITHOUT_LENGTH, 0x01, 0x00, 0x00, 0x00],
                ...[0x06, 1, 0x62, NONE_OVER_VARINT, 1, 2],
            ),
        );
    });

    it("writes an 8-bit column as one raw byte per value, ignoring its encoding", () => {
        const int8: Column02 = {
            type: DataType02.Int8,
            name: "a",
            presence: { kind: "all" },
            values: Int8Array.of(-1, 127),
        };
        const uint8: Column02 = {
            type: DataType02.UInt8,
            name: "b",
            presence: { kind: "all" },
            values: Uint8Array.of(200, 0),
        };
        const encodings = [[Physical02.VarInt], [Physical02.FastPfor128]];
        const zigzagged = [0x01, 0xfe];
        expect(encodeColumns02([int8, uint8], encodings, 2)).toEqual(
            Uint8Array.of(
                2,
                ...[0x03, 1, 0x61, NONE_WITHOUT_LENGTH, ...zigzagged],
                ...[0x04, 1, 0x62, NONE_WITHOUT_LENGTH, 200, 0],
            ),
        );
    });
});

describe("encodeColumns02 strings", () => {
    it("writes FastPFOR lengths, which no tile has, that decode back to the same column", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: undefined, lengths: Uint32Array.of(1, 0, 2), bytes: Uint8Array.of(0x61, 0x62, 0x63) },
        };
        const encodings = [[Physical02.FastPfor128]];
        const bytes = encodeColumns02([column], encodings, 3);
        expect(decodeColumns02(bytes, new IntWrapper(0), 3, [])).toEqual({ columns: [column], encodings });
    });

    it("writes codes and dictionary lengths in different physical encodings that decode back to the same column", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: {
                codes: Uint32Array.of(1, 0, 1),
                lengths: Uint32Array.of(1, 2),
                bytes: Uint8Array.of(0x61, 0x62, 0x63),
            },
        };
        const encodings = [[Physical02.FastPfor128, Physical02.None]];
        const bytes = encodeColumns02([column], encodings, 3);
        expect(decodeColumns02(bytes, new IntWrapper(0), 3, [])).toEqual({ columns: [column], encodings });
    });
});

describe("encodeColumns02 FSST", () => {
    // The tile `props_str_fsst_dict` covers this once RLE decodes.
    it("writes a compressed dictionary that decodes back to the same column", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: {
                codes: Uint32Array.of(1, 0, 1),
                lengths: Uint32Array.of(1, 2),
                bytes: Uint8Array.of(0x61, 0x62, 0x63),
                symbolTable: { lengths: Uint32Array.of(2), bytes: Uint8Array.of(0x62, 0x63) },
            },
        };
        const encodings = [[Physical02.FastPfor128, Physical02.None, Physical02.VarInt]];
        const bytes = encodeColumns02([column], encodings, 3);
        expect(decodeColumns02(bytes, new IntWrapper(0), 3, [])).toEqual({ columns: [column], encodings });
    });

    it("writes a compressed shared dictionary that decodes back the same", () => {
        const dictionary: SharedDict02 = {
            type: DataType02.SharedDict,
            name: "name:",
            entries: {
                lengths: Uint32Array.of(1, 2),
                bytes: Uint8Array.of(0x61, 0x62, 0x63),
                symbolTable: { lengths: Uint32Array.of(2), bytes: Uint8Array.of(0x62, 0x63) },
            },
            children: [{ name: "de", presence: { kind: "all" }, codes: Uint32Array.of(1, 0) }],
        };
        const encodings = [[Physical02.VarInt, Physical02.None, Physical02.FastPfor128]];
        const bytes = encodeColumns02([dictionary], encodings, 2);
        expect(decodeColumns02(bytes, new IntWrapper(0), 2, [])).toEqual({ columns: [dictionary], encodings });
    });
});

describe("encodeColumns02 shared dictionaries", () => {
    it("writes each stream in its own physical encoding, and all of it decodes back the same", () => {
        const dictionary: SharedDict02 = {
            type: DataType02.SharedDict,
            name: "name:",
            entries: { lengths: Uint32Array.of(1, 2), bytes: Uint8Array.of(0x61, 0x62, 0x63) },
            children: [
                { name: "de", presence: { kind: "shared", index: 0 }, codes: Uint32Array.of(1, 0) },
                {
                    name: "en",
                    presence: { kind: "inline", bits: new BitVector(Uint8Array.of(0b010), 3) },
                    codes: Uint32Array.of(1),
                },
            ],
        };
        const after: Column02 = {
            type: DataType02.UInt32,
            name: "name:",
            presence: { kind: "all" },
            values: Uint32Array.of(1, 2, 3),
        };
        const encodings = [[Physical02.None, Physical02.FastPfor128, Physical02.VarInt], [Physical02.None]];
        const shared = [[true, false, true]];
        const bytes = encodeColumns02([dictionary, after], encodings, 3, shared);
        const sharedBits = [new BitVector(Uint8Array.of(0b101), 3)];
        expect(decodeColumns02(bytes, new IntWrapper(0), 3, sharedBits)).toEqual({
            columns: [dictionary, after],
            encodings,
        });
    });
});

describe("encodeColumns02 names", () => {
    it("writes a surrogate pair as the 4 UTF-8 bytes of its one code point", () => {
        const emoji: Column02 = {
            type: DataType02.UInt32,
            name: "\u{1F600}",
            presence: { kind: "all" },
            values: Uint32Array.of(1),
        };
        const allPresentUInt32 = 0x06;
        const utf8 = [0xf0, 0x9f, 0x98, 0x80];
        expect(encodeColumns02([emoji], [], 1)).toEqual(
            Uint8Array.of(1, allPresentUInt32, 4, ...utf8, NONE_OVER_VARINT, 1, 1),
        );
    });
});

describe("encodeColumns02 refuses", () => {
    it("a name an earlier column already uses", () => {
        const uint8: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "all" },
            values: Uint8Array.of(1),
        };
        const uint32: Column02 = {
            type: DataType02.UInt32,
            name: "a",
            presence: { kind: "all" },
            values: Uint32Array.of(2),
        };
        expect(() => encodeColumns02([uint8, uint32], [], 1)).toThrow(
            'Column name "a" is already used by an earlier column',
        );
    });

    it("a shared dictionary child whose full name an earlier column already uses", () => {
        const column: Column02 = {
            type: DataType02.UInt8,
            name: "name:de",
            presence: { kind: "all" },
            values: Uint8Array.of(1),
        };
        const dictionary: SharedDict02 = {
            type: DataType02.SharedDict,
            name: "name:",
            entries: { lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61) },
            children: [{ name: "de", presence: { kind: "all" }, codes: Uint32Array.of(0) }],
        };
        expect(() => encodeColumns02([column, dictionary], [], 1)).toThrow(
            'Column name "name:de" is already used by an earlier column',
        );
    });

    it("a shared dictionary child with fewer codes than features", () => {
        const dictionary: SharedDict02 = {
            type: DataType02.SharedDict,
            name: "name:",
            entries: { lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61) },
            children: [{ name: "de", presence: { kind: "all" }, codes: Uint32Array.of(0) }],
        };
        expect(() => encodeColumns02([dictionary], [], 2)).toThrow(
            'The values of column "name:de" number 1, but its presence implies 2',
        );
    });

    it("a shared dictionary child with a code past the end of the dictionary", () => {
        const dictionary: SharedDict02 = {
            type: DataType02.SharedDict,
            name: "name:",
            entries: { lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61) },
            children: [{ name: "de", presence: { kind: "all" }, codes: Uint32Array.of(1) }],
        };
        expect(() => encodeColumns02([dictionary], [], 1)).toThrow(
            'Code 0 of column "name:de" is 1, but its dictionary has 1 entries',
        );
    });

    it("a name with a lone high surrogate, which TextEncoder would write as U+FFFD", () => {
        const lone: Column02 = {
            type: DataType02.UInt32,
            name: "\uD800",
            presence: { kind: "all" },
            values: Uint32Array.of(1),
        };
        expect(() => encodeColumns02([lone], [], 1)).toThrow(
            'Name "\uD800" is not well-formed Unicode, so it has no UTF-8 form',
        );
    });

    it("a name with a lone low surrogate, which TextEncoder would write as U+FFFD", () => {
        const lone: Column02 = {
            type: DataType02.UInt32,
            name: "\uDFFF",
            presence: { kind: "all" },
            values: Uint32Array.of(1),
        };
        expect(() => encodeColumns02([lone], [], 1)).toThrow(
            'Name "\uDFFF" is not well-formed Unicode, so it has no UTF-8 form',
        );
    });

    it("a second empty name", () => {
        const first: Column02 = {
            type: DataType02.UInt8,
            name: "",
            presence: { kind: "all" },
            values: Uint8Array.of(1),
        };
        const second: Column02 = {
            type: DataType02.UInt8,
            name: "",
            presence: { kind: "all" },
            values: Uint8Array.of(2),
        };
        expect(() => encodeColumns02([first, second], [], 1)).toThrow(
            'Column name "" is already used by an earlier column',
        );
    });

    it("a second id column", () => {
        const one: Column02 = { type: DataType02.Id, name: "", presence: { kind: "all" }, values: Uint32Array.of(1) };
        const two: Column02 = { type: DataType02.Id, name: "", presence: { kind: "all" }, values: Uint32Array.of(2) };
        expect(() => encodeColumns02([one, two], [], 1)).toThrow("A v2 layer holds at most one id column");
    });

    it("an id column with a name", () => {
        const named: Column02 = {
            type: DataType02.Id,
            name: "id",
            presence: { kind: "all" },
            values: Uint32Array.of(1),
        };
        expect(() => encodeColumns02([named], [], 1)).toThrow(
            'An id column has no name field, so its name must be empty, not "id"',
        );
    });

    it("fewer values than features", () => {
        const oneId: Column02 = { type: DataType02.Id, name: "", presence: { kind: "all" }, values: Uint32Array.of(1) };
        expect(() => encodeColumns02([oneId], [], 2)).toThrow(
            "The values of the id column number 1, but its presence implies 2",
        );
    });

    it("fewer strings than features", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: undefined, lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61) },
        };
        expect(() => encodeColumns02([column], [], 2)).toThrow(
            'The values of column "s" number 1, but its presence implies 2',
        );
    });

    it("strings that are not valid UTF-8", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: undefined, lengths: Uint32Array.of(1), bytes: Uint8Array.of(0xff) },
        };
        expect(() => encodeColumns02([column], [], 1)).toThrow('The v2 Values blob of column "s" is not valid UTF-8');
    });

    it("a string length that ends inside a character", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: undefined, lengths: Uint32Array.of(1, 1), bytes: Uint8Array.of(0xc3, 0xa9) },
        };
        expect(() => encodeColumns02([column], [], 2)).toThrow(
            'String 0 of column "s" ends at byte 1, inside a character',
        );
    });

    it("string lengths past the end of the bytes", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: undefined, lengths: Uint32Array.of(3), bytes: Uint8Array.of(0x61, 0x62) },
        };
        expect(() => encodeColumns02([column], [], 1)).toThrow(
            'String 0 of column "s" ends at byte 3, past the 2-byte Values blob',
        );
    });

    it("bytes past the last string, which the decoder drops", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: undefined, lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61, 0x62) },
        };
        expect(() => encodeColumns02([column], [], 1)).toThrow(
            'The lengths of column "s" cover 1 of its 2 bytes of strings',
        );
    });

    it("a symbol table whose lengths run past its bytes", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: {
                codes: undefined,
                lengths: Uint32Array.of(1),
                bytes: Uint8Array.of(0x61),
                symbolTable: { lengths: Uint32Array.of(2), bytes: Uint8Array.of(0x61) },
            },
        };
        expect(() => encodeColumns02([column], [], 1)).toThrow(
            "The FSST symbols take 2 bytes, but their table holds 1",
        );
    });

    it("fewer codes than features, though the dictionary has an entry for each", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: Uint32Array.of(0), lengths: Uint32Array.of(1, 1), bytes: Uint8Array.of(0x61, 0x62) },
        };
        expect(() => encodeColumns02([column], [], 2)).toThrow(
            'The values of column "s" number 1, but its presence implies 2',
        );
    });

    it("a code past the end of the dictionary", () => {
        const column: Column02 = {
            type: DataType02.String,
            name: "s",
            presence: { kind: "all" },
            values: { codes: Uint32Array.of(0, 1), lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61) },
        };
        expect(() => encodeColumns02([column], [], 2)).toThrow(
            'Code 1 of column "s" is 1, but its dictionary has 1 entries',
        );
    });

    it("more values than an inline field has present", () => {
        const column: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "inline", bits: new BitVector(Uint8Array.of(0b101), 3) },
            values: Uint8Array.of(1, 2, 3),
        };
        expect(() => encodeColumns02([column], [], 3)).toThrow(
            'The values of column "a" number 3, but its presence implies 2',
        );
    });

    it("fewer values than a shared field has present", () => {
        const column: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "shared", index: 0 },
            values: Uint8Array.of(1),
        };
        const shared = [[true, false, true]];
        expect(() => encodeColumns02([column], [], 3, shared)).toThrow(
            'The values of column "a" number 1, but its presence implies 2',
        );
    });

    it("an inline field without one bit per feature", () => {
        const column: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "inline", bits: new BitVector(Uint8Array.of(0b101), 3) },
            values: Uint8Array.of(1, 2),
        };
        expect(() => encodeColumns02([column], [], 4)).toThrow(
            "An inline presence field holds one bit per feature, 4, not 3",
        );
    });

    it("a shared index at the layer's shared field count", () => {
        const column: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "shared", index: 1 },
            values: Uint8Array.of(1),
        };
        const shared = [[true]];
        expect(() => encodeColumns02([column], [], 1, shared)).toThrow(
            "Shared presence index 1 is past the layer's 1 shared fields",
        );
    });

    it("a shared index past the seven fields the nibble can name", () => {
        const column: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "shared", index: 7 },
            values: Uint8Array.of(1),
        };
        const shared = Array.from({ length: 8 }, () => [true]);
        expect(() => encodeColumns02([column], [], 1, shared)).toThrow(
            "Shared presence index 7 is not an integer in 0..6",
        );
    });

    it("a shared field without one bit per feature", () => {
        const column: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "shared", index: 0 },
            values: Uint8Array.of(1, 2),
        };
        const shared = [[true, true]];
        expect(() => encodeColumns02([column], [], 3, shared)).toThrow(
            "A shared presence field holds one bit per feature, 3, not 2",
        );
    });
});
