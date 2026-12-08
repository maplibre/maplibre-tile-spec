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
const validCases = cases.filter((c) => "values" in c);
const invalidCases = cases.filter((c) => "error" in c);

describe("FastPFOR v2 synthetic cases", () => {
    it.each(validCases)("decodes $name", ({ num_values, values, payload }) => {
        const offset = new IntWrapper(0);
        expect(decodeFastPfor128(payload, num_values, payload.length, offset)).toEqual(Uint32Array.from(values));
        expect(offset.get()).toBe(payload.length);
    });

    it.each(invalidCases)("rejects $name", ({ num_values, payload }) => {
        expect(() => decodeFastPfor128(payload, num_values, payload.length, new IntWrapper(0))).toThrow(
            /^FastPFOR \(v2\):/,
        );
    });

    it.each(validCases)("round-trips the values of $name through encode and decode", ({ values }) => {
        const original = Uint32Array.from(values);
        const encoded = encodeFastPfor128(original);
        const offset = new IntWrapper(0);
        expect(decodeFastPfor128(encoded, original.length, encoded.length, offset)).toEqual(original);
        expect(offset.get()).toBe(encoded.length);
    });
});

describe("FastPFOR v2 reads only its own bytes", () => {
    const { num_values, values, payload } = readCase<ValidCase>("exception_arrays_of_every_width");

    it("from a Node Buffer at an unaligned offset", () => {
        const buffer = Buffer.concat([Buffer.alloc(3, 0xee), Buffer.from(payload), Buffer.alloc(5, 0xee)]);
        const offset = new IntWrapper(3);
        expect(decodeFastPfor128(buffer, num_values, payload.length, offset)).toEqual(Uint32Array.from(values));
        expect(offset.get()).toBe(3 + payload.length);
    });

    it("and rejects a payload that overruns its buffer", () => {
        expect(() => decodeFastPfor128(payload, num_values, payload.length + 4, new IntWrapper(0))).toThrow(
            /^FastPFOR \(v2\):/,
        );
    });
});
