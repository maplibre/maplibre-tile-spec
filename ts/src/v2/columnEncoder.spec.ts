import { describe, expect, it } from "vitest";
import BitVector from "../vector/flat/bitVector.ts";
import { encodeColumns02 } from "./columnEncoder.ts";
import { type Column02, DataType02 } from "./columns.ts";
import { Physical02 } from "./streamDecoder.ts";

const NONE_OVER_VARINT = 0b0_000_10_00;
const NONE_WITHOUT_LENGTH = 0b0_000_00_00;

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
        expect(encodeColumns02([a, b], [{ physical: Physical02.None }], 1)).toEqual(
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
        const encodings = [{ physical: Physical02.VarInt }, { physical: Physical02.FastPfor128 }];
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

    it("a name with a lone high surrogate, which TextEncoder would write as U+FFFD", () => {
        const lone: Column02 = {
            type: DataType02.UInt32,
            name: "\uD800",
            presence: { kind: "all" },
            values: Uint32Array.of(1),
        };
        expect(() => encodeColumns02([lone], [], 1)).toThrow(
            'Column name "\uD800" is not well-formed Unicode, so it has no UTF-8 form',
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
            'Column name "\uDFFF" is not well-formed Unicode, so it has no UTF-8 form',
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

    it("a presence field", () => {
        const withPresence: Column02 = {
            type: DataType02.UInt8,
            name: "a",
            presence: { kind: "inline", bits: new BitVector(Uint8Array.of(0b01), 2) },
            values: Uint8Array.of(1),
        };
        expect(() => encodeColumns02([withPresence], [], 2)).toThrow(
            "v2 cannot encode a presence field yet, only columns whose every feature has a value",
        );
    });

    it("fewer values than features", () => {
        const oneId: Column02 = { type: DataType02.Id, name: "", presence: { kind: "all" }, values: Uint32Array.of(1) };
        expect(() => encodeColumns02([oneId], [], 2)).toThrow("A column holds one value per present feature, 2, not 1");
    });
});
