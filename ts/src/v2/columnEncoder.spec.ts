import { describe, expect, it } from "vitest";
import { encodeColumns02 } from "./columnEncoder.ts";
import { type Column02, DataType02 } from "./columns.ts";

describe("encodeColumns02 refuses", () => {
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
        expect(() => encodeColumns02([oneId], [], 2)).toThrow("A column holds one value per present feature, 2, not 1");
    });

    it("a property column", () => {
        const property: Column02 = {
            type: DataType02.UInt32,
            name: "a",
            presence: { kind: "all" },
            values: Uint32Array.of(1),
        };
        expect(() => encodeColumns02([property], [], 1)).toThrow(
            "v2 cannot encode UInt32 columns yet: it writes only ids",
        );
    });
});
