import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "../../decoding/intWrapper.ts";
import { decodeFastPfor128, encodeFastPfor128 } from "./fastPfor128.ts";

const SYNTHETIC_CASES = new URL("../../../../test/fixtures/fastpfor/0x02/", import.meta.url);

type ValidCase = { name: string; payload: Uint8Array; num_values: number; values: number[] };
type InvalidCase = { name: string; payload: Uint8Array; num_values: number; error: string };

function readCase<Case extends ValidCase | InvalidCase>(name: string): Case {
    const expected = JSON.parse(readFileSync(new URL(`${name}.json`, SYNTHETIC_CASES), "utf8"));
    const payload = new Uint8Array(readFileSync(new URL(`${name}.bin`, SYNTHETIC_CASES)));
    return { name, payload, ...expected };
}

const cases = readdirSync(SYNTHETIC_CASES)
    .filter((file) => file.endsWith(".json"))
    .map((file) => readCase(file.slice(0, -".json".length)));
const validCases = cases.filter((testCase) => "values" in testCase);
const invalidCases = cases.filter((testCase) => "error" in testCase);

describe("decodeFastPfor128", () => {
    it.each(validCases)("decodes $name to its values", ({ num_values, values, payload }) => {
        const offset = new IntWrapper(0);

        const decoded = decodeFastPfor128(payload, num_values, payload.length, offset);

        expect(decoded).toEqual(Uint32Array.from(values));
        expect(offset.get()).toBe(payload.length);
    });

    it.each(invalidCases)("rejects $name", ({ num_values, payload }) => {
        expect(() => decodeFastPfor128(payload, num_values, payload.length, new IntWrapper(0))).toThrow(
            /^FastPFOR \(v2\):/,
        );
    });

    it("decodes a payload at an unaligned offset inside a larger Node Buffer", () => {
        const { num_values, values, payload } = readCase<ValidCase>("exception_arrays_of_every_width");
        const prefix = Buffer.alloc(3, 0xee);
        const suffix = Buffer.alloc(5, 0xee);
        const buffer = Buffer.concat([prefix, payload, suffix]);
        const offset = new IntWrapper(prefix.length);

        const decoded = decodeFastPfor128(buffer, num_values, payload.length, offset);

        expect(decoded).toEqual(Uint32Array.from(values));
        expect(offset.get()).toBe(prefix.length + payload.length);
    });

    it("rejects a byte length that runs past the end of the buffer", () => {
        const { num_values, payload } = readCase<ValidCase>("exception_arrays_of_every_width");

        expect(() => decodeFastPfor128(payload, num_values, payload.length + 4, new IntWrapper(0))).toThrow(
            /^FastPFOR \(v2\):/,
        );
    });
});

describe("encodeFastPfor128", () => {
    it.each(validCases)("round-trips the values of $name through decodeFastPfor128", ({ values }) => {
        const original = Uint32Array.from(values);
        const offset = new IntWrapper(0);

        const encoded = encodeFastPfor128(original);
        const decoded = decodeFastPfor128(encoded, original.length, encoded.length, offset);

        expect(decoded).toEqual(original);
        expect(offset.get()).toBe(encoded.length);
    });
});
