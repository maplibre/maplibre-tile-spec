import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "../../decoding/intWrapper.ts";
import { encodeBigEndianInt32s } from "./bigEndianEncode.ts";
import { decodeFastPfor, decodeFastPforWithWorkspace, encodeFastPfor } from "./fastPfor.ts";
import { createFastPforWireDecodeWorkspace } from "./fastPforDecoder.ts";
import { createFastPforEncoderWorkspace, encodeFastPforInt32WithWorkspace } from "./fastPforEncoder.ts";

const SYNTHETIC_CASES = new URL("../../../../test/fixtures/fastpfor/0x01/", import.meta.url);

const TESTS_THE_CODEC_STILL_FAILS = new Set([
    "blocks_written_as_tail: rejects",
    "decoding every case in turn with one workspace",
    "empty: encodes to the same bytes",
    "encoding every non-empty case in turn with one workspace",
    "exception_array_larger_than_a_page: rejects",
    "exception_array_of_an_earlier_page: rejects",
    "meta_offset_0: decodes",
    "metadata_read_past_its_size: decodes",
    "metadata_size_near_4_gib: rejects",
    "more_tail_values_than_the_stream: rejects",
    "packed_block_runs_over_the_metadata: decodes",
    "packed_blocks_end_before_the_metadata: decodes",
    "so a block cannot take exceptions decoded by an earlier call",
    "tail_fifth_byte_without_end_bit: decodes",
    "tail_value_after_whole_blocks: rejects",
    "two_pages_and_a_tail: encodes to the same bytes",
    "zero_values_with_a_payload: rejects",
]);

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

describe("FastPFOR v1 decodes, rejects and encodes every synthetic case", () => {
    it("has cases", () => expect(caseNames.length).toBeGreaterThan(50));

    for (const name of caseNames) {
        const { expected, payload } = readCase(name);

        if (expected.values) {
            (TESTS_THE_CODEC_STILL_FAILS.has(`${name}: decodes`) ? it.fails : it)(`${name}: decodes`, () => {
                const offset = new IntWrapper(0);
                const values = decodeFastPfor(payload, expected.num_values, payload.length, offset);
                expect(values).toEqual(Uint32Array.from(expected.values));
                expect(offset.get()).toBe(payload.length);
            });
        } else {
            (TESTS_THE_CODEC_STILL_FAILS.has(`${name}: rejects`) ? it.fails : it)(`${name}: rejects`, () => {
                expect(() => decodeFastPfor(payload, expected.num_values, payload.length, new IntWrapper(0))).toThrow(
                    /^FastPFOR/,
                );
            });
        }

        if (expected.encoded) {
            (TESTS_THE_CODEC_STILL_FAILS.has(`${name}: encodes to the same bytes`) ? it.fails : it)(
                `${name}: encodes to the same bytes`,
                () => {
                    expect(encodeFastPfor(Uint32Array.from(expected.values))).toEqual(payload);
                },
            );
        }
    }
});

describe("FastPFOR v1 workspaces carry nothing from one call to the next", () => {
    (TESTS_THE_CODEC_STILL_FAILS.has("decoding every case in turn with one workspace") ? it.fails : it)(
        "decoding every case in turn with one workspace",
        () => {
            const workspace = createFastPforWireDecodeWorkspace();
            for (const name of caseNames) {
                const { expected, payload } = readCase(name);
                const decodeWithSharedWorkspace = () =>
                    decodeFastPforWithWorkspace(
                        payload,
                        expected.num_values,
                        payload.length,
                        new IntWrapper(0),
                        workspace,
                    );
                if (expected.values) {
                    expect(decodeWithSharedWorkspace(), name).toEqual(Uint32Array.from(expected.values));
                } else {
                    expect(decodeWithSharedWorkspace, name).toThrow(/^FastPFOR/);
                }
            }
        },
    );

    (TESTS_THE_CODEC_STILL_FAILS.has("so a block cannot take exceptions decoded by an earlier call") ? it.fails : it)(
        "so a block cannot take exceptions decoded by an earlier call",
        () => {
            const workspace = createFastPforWireDecodeWorkspace();
            const earlier = readCase("exception_array_33");
            decodeFastPforWithWorkspace(
                earlier.payload,
                earlier.expected.num_values,
                earlier.payload.length,
                new IntWrapper(0),
                workspace,
            );

            const { expected, payload } = readCase("exception_array_not_in_the_bitmap");
            expect(() =>
                decodeFastPforWithWorkspace(payload, expected.num_values, payload.length, new IntWrapper(0), workspace),
            ).toThrow(/^FastPFOR/);
        },
    );

    (TESTS_THE_CODEC_STILL_FAILS.has("encoding every non-empty case in turn with one workspace") ? it.fails : it)(
        "encoding every non-empty case in turn with one workspace",
        () => {
            const workspace = createFastPforEncoderWorkspace();
            for (const name of caseNames) {
                const { expected, payload } = readCase(name);
                const isNonEmptyEncodedCase = expected.encoded && expected.num_values > 0;
                if (!isNonEmptyEncodedCase) continue;

                const words = encodeFastPforInt32WithWorkspace(Uint32Array.from(expected.values), workspace);
                expect(encodeBigEndianInt32s(words), name).toEqual(payload);
            }
        },
    );
});
