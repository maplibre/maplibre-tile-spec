import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "../../decoding/intWrapper.ts";
import { decodeFastPfor128, encodeFastPfor128 } from "./fastPfor128.ts";

const SYNTHETIC_CASES = new URL("../../../../test/fixtures/fastpfor/0x02/", import.meta.url);

type SyntheticCase = { num_values: number; values?: number[]; error?: string; encoded?: boolean };

function readCase(name: string) {
    const expected: SyntheticCase = JSON.parse(readFileSync(new URL(`${name}.json`, SYNTHETIC_CASES), "utf8"));
    const payload = new Uint8Array(readFileSync(new URL(`${name}.bin`, SYNTHETIC_CASES)));
    return {
        name,
        numValues: expected.num_values,
        values: Uint32Array.from(expected.values ?? []),
        error: expected.error,
        encoded: expected.encoded,
        payload,
    };
}

const cases = readdirSync(SYNTHETIC_CASES)
    .filter((file) => file.endsWith(".json"))
    .map((file) => readCase(file.slice(0, -".json".length)));
const decodableCases = cases.filter((c) => c.error === undefined);
const rejectedCases = cases.filter((c) => c.error !== undefined);
const encodableCases = cases.filter((c) => c.encoded);

describe("FastPFOR v2 synthetic cases", () => {
    it.each(decodableCases)("decodes $name", ({ numValues, values, payload }) => {
        const offset = new IntWrapper(0);
        expect(decodeFastPfor128(payload, numValues, payload.length, offset)).toEqual(values);
        expect(offset.get()).toBe(payload.length);
    });

    it.each(rejectedCases)("rejects $name", ({ numValues, payload }) => {
        expect(() => decodeFastPfor128(payload, numValues, payload.length, new IntWrapper(0))).toThrow(
            /^FastPFOR \(v2\):/,
        );
    });

    it.each(encodableCases)("encodes $name to the same bytes", ({ values, payload }) => {
        expect(encodeFastPfor128(values)).toEqual(payload);
    });

    it.each(decodableCases)("round-trips the values of $name through encode and decode", ({ values }) => {
        const encoded = encodeFastPfor128(values);
        const offset = new IntWrapper(0);
        expect(decodeFastPfor128(encoded, values.length, encoded.length, offset)).toEqual(values);
        expect(offset.get()).toBe(encoded.length);
    });
});

describe("FastPFOR v2 reads only its own bytes", () => {
    const { numValues, values, payload } = readCase("exception_arrays_of_every_width");

    it("from a Node Buffer at an unaligned offset", () => {
        const buffer = Buffer.concat([Buffer.alloc(3, 0xee), Buffer.from(payload), Buffer.alloc(5, 0xee)]);
        const offset = new IntWrapper(3);
        expect(decodeFastPfor128(buffer, numValues, payload.length, offset)).toEqual(values);
        expect(offset.get()).toBe(3 + payload.length);
    });

    it("and rejects a payload that overruns its buffer", () => {
        expect(() => decodeFastPfor128(payload, numValues, payload.length + 4, new IntWrapper(0))).toThrow(
            /^FastPFOR \(v2\):/,
        );
    });
});
