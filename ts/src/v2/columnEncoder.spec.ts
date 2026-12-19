import { describe, expect, it } from "vitest";
import { encodePresence, PresenceCoding } from "../codecs/presence.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { encodeColumns02 } from "./columnEncoder.ts";
import { type Column02, type ColumnPresence02, DataType02 } from "./columns.ts";
import { Physical02 } from "./streamDecoder.ts";

const ALL: ColumnPresence02 = { kind: "all" };
const NONE_OVER_VARINT = 0b0_000_10_00;
const NONE_WITHOUT_LENGTH = 0b0_000_00_00;

function inline(bits: boolean[]): ColumnPresence02 {
    return { kind: "inline", bits: new BitVector(encodePresence(bits, PresenceCoding.Bitmap), bits.length) };
}

function uint8(name: string, values: number[], presence = ALL): Column02 {
    return { type: DataType02.UInt8, name, presence, values: Uint8Array.from(values) };
}

function uint32(name: string, values: number[], presence = ALL): Column02 {
    return { type: DataType02.UInt32, name, presence, values: Uint32Array.from(values) };
}

function id(values: number[], presence = ALL): Column02 {
    return { type: DataType02.Id, name: "", presence, values: Uint32Array.from(values) };
}

describe("encodeColumns02 presence", () => {
    it("writes inline Boolean RLE where it is smaller", () => {
        // The bitmap is ff ff ff 00 00 00 00 00, so 8 bytes against 4 of runs.
        const bits = Array.from({ length: 64 }, (_, i) => i < 24);
        const values = Array.from({ length: 24 }, (_, i) => i);
        const booleanRleUInt32 = 0x26;
        const threeFf = [0x00, 0xff];
        const fiveZeros = [0x02, 0x00];
        expect(encodeColumns02([uint32("r", values, inline(bits))], [], 64)).toEqual(
            Uint8Array.of(1, booleanRleUInt32, 1, 0x72, ...threeFf, ...fiveZeros, NONE_OVER_VARINT, 24, ...values),
        );
    });

    it("drops set padding bits past the feature count", () => {
        // A decoded field is a view into the tile, whose last byte may have padding bits set.
        const paddedBits: ColumnPresence02 = { kind: "inline", bits: new BitVector(Uint8Array.of(0xff), 3) };
        const bitmapUInt32 = 0x16;
        const threePresent = 0b111;
        expect(encodeColumns02([uint32("p", [1, 2, 3], paddedBits)], [], 3)).toEqual(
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
        const sharedField6UInt32 = 0xa6;
        const shared = Array.from({ length: 7 }, () => [true]);
        expect(encodeColumns02([uint32("z", [4], { kind: "shared", index: 6 })], [], 1, shared)).toEqual(
            Uint8Array.of(1, sharedField6UInt32, 1, 0x7a, NONE_OVER_VARINT, 1, 4),
        );
    });
});

describe("encodeColumns02 physical encodings", () => {
    it("writes VarInt where an encoding is missing", () => {
        const bytes = encodeColumns02([uint8("a", [1]), uint8("b", [2])], [{ physical: Physical02.None }], 1);
        expect(bytes).toEqual(
            Uint8Array.of(
                2,
                ...[0x04, 1, 0x61, NONE_WITHOUT_LENGTH, 0x01, 0x00, 0x00, 0x00],
                ...[0x04, 1, 0x62, NONE_OVER_VARINT, 1, 2],
            ),
        );
    });
});

describe("encodeColumns02 refuses", () => {
    it("a name an earlier column already uses", () => {
        expect(() => encodeColumns02([uint8("a", [1]), uint32("a", [2])], [], 1)).toThrow(
            'Column name "a" is already used by an earlier column',
        );
    });

    it("a name with a lone surrogate, which would reach the tile as U+FFFD like any other, but not a surrogate pair", () => {
        expect(() => encodeColumns02([uint32("\uD800", [1]), uint32("\uDFFF", [2])], [], 1)).toThrow(
            "is not well-formed Unicode",
        );
        expect(() => encodeColumns02([uint32("\u{1F600}", [1])], [], 1)).not.toThrow();
    });

    it("a second empty name", () => {
        expect(() => encodeColumns02([uint8("", [1]), uint8("", [2])], [], 1)).toThrow(
            'Column name "" is already used by an earlier column',
        );
    });

    it("a second id column", () => {
        expect(() => encodeColumns02([id([1]), id([2])], [], 1)).toThrow("A v2 layer holds at most one id column");
    });

    it("an id column with a name", () => {
        const named: Column02 = { type: DataType02.Id, name: "id", presence: ALL, values: Uint32Array.of(1) };
        expect(() => encodeColumns02([named], [], 1)).toThrow(
            'An id column has no name field, so its name must be empty, not "id"',
        );
    });

    it("fewer values than features", () => {
        expect(() => encodeColumns02([uint8("a", [1])], [], 2)).toThrow(
            "A column holds one value per present feature, 2, not 1",
        );
    });

    it("more values than an inline field has present", () => {
        expect(() => encodeColumns02([uint8("a", [1, 2, 3], inline([true, false, true]))], [], 3)).toThrow(
            "A column holds one value per present feature, 2, not 3",
        );
    });

    it("fewer values than a shared field has present", () => {
        const shared = [[true, false, true]];
        expect(() => encodeColumns02([uint8("a", [1], { kind: "shared", index: 0 })], [], 3, shared)).toThrow(
            "A column holds one value per present feature, 2, not 1",
        );
    });

    it("an inline field without one bit per feature", () => {
        expect(() => encodeColumns02([uint8("a", [1, 2], inline([true, false, true]))], [], 4)).toThrow(
            "An inline presence field holds one bit per feature, 4, not 3",
        );
    });

    it("a shared index at the layer's shared field count", () => {
        expect(() => encodeColumns02([uint8("a", [1], { kind: "shared", index: 1 })], [], 1, [[true]])).toThrow(
            "Shared presence index 1 is past the layer's 1 shared fields",
        );
    });

    it("a shared index past the seven fields the nibble can name", () => {
        const shared = Array.from({ length: 8 }, () => [true]);
        expect(() => encodeColumns02([uint8("a", [1], { kind: "shared", index: 7 })], [], 1, shared)).toThrow(
            "Shared presence index 7 is not an integer in 0..6",
        );
    });

    it("a shared field without one bit per feature", () => {
        const shared = [[true, true]];
        expect(() => encodeColumns02([uint8("a", [1, 2], { kind: "shared", index: 0 })], [], 3, shared)).toThrow(
            "A shared presence field holds one bit per feature, 3, not 2",
        );
    });
});
