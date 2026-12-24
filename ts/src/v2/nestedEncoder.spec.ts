import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { encodeColumns02 } from "./columnEncoder.ts";
import { type Column02, DataType02 } from "./columns.ts";
import { Physical02 } from "./streamDecoder.ts";

describe("encodeColumns02 nested columns", () => {
    it("writes a struct in a struct, with Boolean RLE presence and three physical encodings, that decodes back", () => {
        const first24Of64 = new BitVector(Uint8Array.of(0xff, 0xff, 0xff, 0, 0, 0, 0, 0), 64);
        const column: Column02 = {
            type: DataType02.Struct,
            name: "o",
            presence: { kind: "all" },
            values: [
                {
                    type: DataType02.UInt32,
                    name: "a",
                    presence: undefined,
                    values: Uint32Array.from({ length: 64 }, (_, i) => i),
                },
                {
                    type: DataType02.Struct,
                    name: "s",
                    presence: first24Of64,
                    values: [
                        {
                            type: DataType02.Int32,
                            name: "b",
                            presence: new BitVector(Uint8Array.of(0b101, 0, 0), 24),
                            values: Int32Array.of(-1, 1),
                        },
                    ],
                },
                {
                    type: DataType02.UInt32,
                    name: "c",
                    presence: first24Of64,
                    values: Uint32Array.from({ length: 24 }, (_, i) => i),
                },
            ],
        };
        const encodings = [[Physical02.FastPfor128, Physical02.None, Physical02.VarInt]];
        const bytes = encodeColumns02([column], encodings, 64);
        expect(decodeColumns02(bytes, new IntWrapper(0), 64, [])).toEqual({ columns: [column], encodings });
    });
});

describe("encodeColumns02 refuses", () => {
    it("a struct without fields", () => {
        const column: Column02 = { type: DataType02.Struct, name: "o", presence: { kind: "all" }, values: [] };
        expect(() => encodeColumns02([column], [], 1)).toThrow('The struct of column "o" has no fields');
    });

    it("two fields of one name", () => {
        const column: Column02 = {
            type: DataType02.Struct,
            name: "o",
            presence: { kind: "all" },
            values: [
                { type: DataType02.UInt8, name: "a", presence: undefined, values: Uint8Array.of(1) },
                { type: DataType02.UInt32, name: "a", presence: undefined, values: Uint32Array.of(1) },
            ],
        };
        expect(() => encodeColumns02([column], [], 1)).toThrow('The struct of column "o" has two fields named "a"');
    });

    it("a node presence without one bit per value of its parent", () => {
        const column: Column02 = {
            type: DataType02.Struct,
            name: "o",
            presence: { kind: "all" },
            values: [
                {
                    type: DataType02.UInt8,
                    name: "a",
                    presence: new BitVector(Uint8Array.of(0b01), 2),
                    values: Uint8Array.of(1),
                },
            ],
        };
        expect(() => encodeColumns02([column], [], 3)).toThrow(
            'The presence of field "a" of column "o" has 2 bits, but its parent holds 3',
        );
    });

    it("a leaf with fewer values than its struct", () => {
        const column: Column02 = {
            type: DataType02.Struct,
            name: "o",
            presence: { kind: "all" },
            values: [{ type: DataType02.UInt8, name: "a", presence: undefined, values: Uint8Array.of(1) }],
        };
        expect(() => encodeColumns02([column], [], 2)).toThrow(
            'The values of field "a" of column "o" number 1, but its presence implies 2',
        );
    });

    it("a list column with fewer lengths than present lists", () => {
        const column: Column02 = {
            type: DataType02.List,
            name: "l",
            presence: { kind: "all" },
            values: {
                lengths: Uint32Array.of(2),
                element: { type: DataType02.UInt8, presence: undefined, values: Uint8Array.of(1, 2) },
            },
        };
        expect(() => encodeColumns02([column], [], 2)).toThrow(
            'The lengths of column "l" number 1, but its presence implies 2',
        );
    });

    it("a list with fewer elements than its lengths sum to", () => {
        const column: Column02 = {
            type: DataType02.List,
            name: "l",
            presence: { kind: "all" },
            values: {
                lengths: Uint32Array.of(2, 1),
                element: { type: DataType02.UInt8, presence: undefined, values: Uint8Array.of(1, 2) },
            },
        };
        expect(() => encodeColumns02([column], [], 2)).toThrow(
            'The values of the elements of column "l" number 2, but its presence implies 3',
        );
    });

    it("a map with fewer keys than its lengths sum to", () => {
        const column: Column02 = {
            type: DataType02.Map,
            name: "m",
            presence: { kind: "all" },
            values: {
                lengths: Uint32Array.of(2),
                keys: { codes: undefined, lengths: Uint32Array.of(1), bytes: Uint8Array.of(0x61) },
                value: { type: DataType02.UInt8, presence: undefined, values: Uint8Array.of(1, 2) },
            },
        };
        expect(() => encodeColumns02([column], [], 1)).toThrow(
            'The values of the keys of column "m" number 1, but its presence implies 2',
        );
    });

    it("a leaf 9 levels deep", () => {
        let body: Column02 = {
            type: DataType02.UInt8,
            name: "leaf",
            presence: { kind: "all" },
            values: Uint8Array.of(1),
        };
        for (let level = 8; level >= 1; level--) {
            const field = { ...body, presence: undefined };
            body = { type: DataType02.Struct, name: `${level}`, presence: { kind: "all" }, values: [field] };
        }
        expect(() => encodeColumns02([body], [], 1)).toThrow(
            'The node below field "8" of field "7" of field "6" of field "5" of field "4" of field "3" of field "2" of column "1" is more than 8 levels deep',
        );
    });
});
