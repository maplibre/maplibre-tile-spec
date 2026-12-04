import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "../decoding/intWrapper.ts";
import { decodeFastPfor128, encodeFastPfor128 } from "./fastPfor.ts";

/**
 * Synthetic cases written by `rust/mlt-synthetics` from `rust/mlt-core`, one per branch of the codec.
 * TS must decode, reject and encode each one exactly as mlt-core does.
 * Regenerate them with `just rust::generate-synthetic-mlts`.
 */
const CASES = new URL("../../../test/fixtures/fastpfor128le/", import.meta.url);

type Case = { num_values: number; values?: number[]; error?: string; encoded?: boolean };

const names = readdirSync(CASES)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -".json".length))
    .sort();

function load(name: string) {
    const expected: Case = JSON.parse(readFileSync(new URL(`${name}.json`, CASES), "utf8"));
    const payload = new Uint8Array(readFileSync(new URL(`${name}.bin`, CASES)));
    return { expected, payload };
}

function decode(payload: Uint8Array, numValues: number): Uint32Array {
    const offset = new IntWrapper(0);
    const values = decodeFastPfor128(payload, numValues, payload.length, offset);
    expect(offset.get()).toBe(payload.length);
    return values;
}

describe("FastPFOR v2 behaves as mlt-core on every synthetic case", () => {
    it("has cases", () => expect(names.length).toBeGreaterThan(40));

    for (const name of names) {
        const { expected, payload } = load(name);
        if (expected.values) {
            it(`${name}: decodes`, () => {
                expect(decode(payload, expected.num_values)).toEqual(Uint32Array.from(expected.values));
            });
        } else {
            it(`${name}: rejects (mlt-core: ${expected.error})`, () => {
                expect(() => decode(payload, expected.num_values)).toThrow(/^FastPFOR \(v2\):/);
            });
        }
        if (expected.encoded) {
            it(`${name}: encodes to the same bytes`, () => {
                expect(encodeFastPfor128(Uint32Array.from(expected.values))).toEqual(payload);
            });
        }
    }
});

describe("FastPFOR v2 reads only its own bytes", () => {
    const { expected, payload } = load("exception_arrays_of_every_width");

    it("from a Node Buffer at an unaligned offset", () => {
        const buffer = Buffer.concat([Buffer.alloc(3, 0xee), Buffer.from(payload), Buffer.alloc(5, 0xee)]);
        const offset = new IntWrapper(3);
        const values = decodeFastPfor128(buffer, expected.num_values, payload.length, offset);
        expect(values).toEqual(Uint32Array.from(expected.values));
        expect(offset.get()).toBe(3 + payload.length);
    });

    it("and rejects a payload that overruns its buffer", () => {
        expect(() => decodeFastPfor128(payload, expected.num_values, payload.length + 4, new IntWrapper(0))).toThrow(
            /^FastPFOR \(v2\):/,
        );
    });
});
