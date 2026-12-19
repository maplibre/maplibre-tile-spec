import { describe, expect, it } from "vitest";
import BitVector from "../vector/flat/bitVector.ts";
import { encodeColumns02 } from "./columnEncoder.ts";
import { type Column02, type ColumnPresence02, DataType02 } from "./columns.ts";
import { Physical02 } from "./streamDecoder.ts";

const ALL: ColumnPresence02 = { kind: "all" };
const NONE_OVER_VARINT = 0b0_000_10_00;
const NONE_WITHOUT_LENGTH = 0b0_000_00_00;

function uint8(name: string, values: number[], presence = ALL): Column02 {
    return { type: DataType02.UInt8, name, presence, values: Uint8Array.from(values) };
}

function uint32(name: string, values: number[], presence = ALL): Column02 {
    return { type: DataType02.UInt32, name, presence, values: Uint32Array.from(values) };
}

function id(values: number[], presence = ALL): Column02 {
    return { type: DataType02.Id, name: "", presence, values: Uint32Array.from(values) };
}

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

    it("a presence field", () => {
        const inline: ColumnPresence02 = { kind: "inline", bits: new BitVector(Uint8Array.of(0b01), 2) };
        expect(() => encodeColumns02([uint8("a", [1], inline)], [], 2)).toThrow(
            "v2 cannot encode a presence field yet, only columns whose every feature has a value",
        );
    });

    it("fewer values than features", () => {
        expect(() => encodeColumns02([uint8("a", [1])], [], 2)).toThrow(
            "A column holds one value per present feature, 2, not 1",
        );
    });
});
