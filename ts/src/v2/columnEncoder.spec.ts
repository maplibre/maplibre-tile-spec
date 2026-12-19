import { describe, expect, it } from "vitest";
import { encodeColumns02 } from "./columnEncoder.ts";
import { type Column02, type ColumnPresence02, DataType02 } from "./columns.ts";

const ALL: ColumnPresence02 = { kind: "all" };

function id(values: number[], presence = ALL): Column02 {
    return { type: DataType02.Id, name: "", presence, values: Uint32Array.from(values) };
}

describe("encodeColumns02 refuses", () => {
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
        expect(() => encodeColumns02([id([1])], [], 2)).toThrow(
            "A column holds one value per present feature, 2, not 1",
        );
    });

    it("a property column", () => {
        const property: Column02 = { type: DataType02.UInt32, name: "a", presence: ALL, values: Uint32Array.of(1) };
        expect(() => encodeColumns02([property], [], 1)).toThrow(
            "v2 cannot encode UInt32 columns yet: it writes only ids",
        );
    });
});
