import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "./intWrapper.ts";
import {
    createFastPforWireDecodeWorkspace,
    decodeFastPfor,
    decodeFastPforWithWorkspace,
} from "./integerDecodingUtils.ts";
import { encodeFastPfor } from "../encoding/integerEncodingUtils.ts";
import { encodeBigEndianInt32s } from "../encoding/bigEndianEncode.ts";
import { createFastPforEncoderWorkspace, encodeFastPforInt32WithWorkspace } from "../encoding/fastPforEncoder.ts";

/**
 * Synthetic cases written by `rust/mlt-synthetics` from `rust/mlt-core`, one per branch of the codec.
 * TS must decode, reject and encode each one exactly as mlt-core does.
 * Regenerate them with `just rust::generate-synthetic-mlts`.
 */
const CASES = new URL("../../../test/fixtures/fastpfor/0x01/", import.meta.url);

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
    const values = decodeFastPfor(payload, numValues, payload.length, offset);
    expect(offset.get()).toBe(payload.length);
    return values;
}

describe("FastPFOR v1 behaves as mlt-core on every synthetic case", () => {
    it("has cases", () => expect(names.length).toBeGreaterThan(50));

    for (const name of names) {
        const { expected, payload } = load(name);
        if (expected.values) {
            it(`${name}: decodes`, () => {
                expect(decode(payload, expected.num_values)).toEqual(Uint32Array.from(expected.values));
            });
        } else {
            it(`${name}: rejects (mlt-core: ${expected.error})`, () => {
                expect(() => decode(payload, expected.num_values)).toThrow(/^FastPFOR/);
            });
        }
        if (expected.encoded) {
            it(`${name}: encodes to the same bytes`, () => {
                expect(encodeFastPfor(Uint32Array.from(expected.values))).toEqual(payload);
            });
        }
    }
});

describe("FastPFOR v1 workspaces carry nothing from one call to the next", () => {
    it("decoding every case in turn with one workspace", () => {
        const workspace = createFastPforWireDecodeWorkspace();
        for (const name of names) {
            const { expected, payload } = load(name);
            const run = () =>
                decodeFastPforWithWorkspace(payload, expected.num_values, payload.length, new IntWrapper(0), workspace);
            if (expected.values) {
                expect(run(), name).toEqual(Uint32Array.from(expected.values));
            } else {
                expect(run, name).toThrow(/^FastPFOR/);
            }
        }
    });

    it("so a block cannot take exceptions decoded by an earlier call", () => {
        const workspace = createFastPforWireDecodeWorkspace();
        const before = load("exception_array_33");
        decodeFastPforWithWorkspace(
            before.payload,
            before.expected.num_values,
            before.payload.length,
            new IntWrapper(0),
            workspace,
        );
        const { expected, payload } = load("exception_array_not_in_the_bitmap");
        expect(() =>
            decodeFastPforWithWorkspace(payload, expected.num_values, payload.length, new IntWrapper(0), workspace),
        ).toThrow(/^FastPFOR/);
    });

    it("encoding every case in turn with one workspace", () => {
        const workspace = createFastPforEncoderWorkspace();
        for (const name of names) {
            const { expected, payload } = load(name);
            // No values are written as no words by `encodeFastPfor`, not by the word encoder.
            if (!expected.encoded || expected.num_values === 0) continue;
            const words = encodeFastPforInt32WithWorkspace(Uint32Array.from(expected.values), workspace);
            expect(encodeBigEndianInt32s(words), name).toEqual(payload);
        }
    });
});
