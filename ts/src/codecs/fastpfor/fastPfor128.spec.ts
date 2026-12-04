import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "../../decoding/intWrapper.ts";
import { decodeFastPfor128, encodeFastPfor128 } from "./fastPfor128.ts";

const SYNTHETIC_CASES = new URL("../../../../test/fixtures/fastpfor/0x02/", import.meta.url);

type SyntheticCase = { num_values: number; values?: number[]; error?: string; encoded?: boolean };

const caseNames = readdirSync(SYNTHETIC_CASES)
    .filter((file) => file.endsWith(".json"))
    .map((file) => file.slice(0, -".json".length))
    .sort();

function readCase(name: string) {
    const expected: SyntheticCase = JSON.parse(readFileSync(new URL(`${name}.json`, SYNTHETIC_CASES), "utf8"));
    const payload = new Uint8Array(readFileSync(new URL(`${name}.bin`, SYNTHETIC_CASES)));
    return { expected, payload };
}

describe("FastPFOR v2 decodes, rejects and encodes every synthetic case", () => {
    it("has cases", () => expect(caseNames.length).toBeGreaterThan(40));

    for (const name of caseNames) {
        const { expected, payload } = readCase(name);

        if (expected.values) {
            it(`${name}: decodes`, () => {
                const offset = new IntWrapper(0);
                const values = decodeFastPfor128(payload, expected.num_values, payload.length, offset);
                expect(values).toEqual(Uint32Array.from(expected.values));
                expect(offset.get()).toBe(payload.length);
            });
        } else {
            it(`${name}: rejects`, () => {
                expect(() =>
                    decodeFastPfor128(payload, expected.num_values, payload.length, new IntWrapper(0)),
                ).toThrow(/^FastPFOR \(v2\):/);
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
    const { expected, payload } = readCase("exception_arrays_of_every_width");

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
