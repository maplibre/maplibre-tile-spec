import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "../../decoding/intWrapper.ts";
import { decodeFastPfor, decodeFastPforWithWorkspace, encodeFastPfor } from "./fastPfor.ts";
import { createFastPforWireDecodeWorkspace } from "./fastPforDecoder.ts";

const SYNTHETIC_CASES = new URL("../../../../test/fixtures/fastpfor/0x01/", import.meta.url);

const CASES_THE_DECODER_STILL_ACCEPTS = [
    "blocks_written_as_tail",
    "exception_array_larger_than_a_page",
    "exception_array_of_an_earlier_page",
    "metadata_size_near_4_gib",
    "more_tail_values_than_the_stream",
    "tail_value_after_whole_blocks",
    "zero_values_with_a_payload",
];
const CASES_THE_ENCODER_STILL_WRITES_DIFFERENTLY = ["empty", "two_pages_and_a_tail"];

type ValidCase = { name: string; payload: Uint8Array; num_values: number; values: number[]; encoded?: true };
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
const encodedCases = validCases.filter((testCase) => testCase.encoded);

const invalidCasesTheDecoderRejects = invalidCases.filter(
    (testCase) => !CASES_THE_DECODER_STILL_ACCEPTS.includes(testCase.name),
);
const invalidCasesTheDecoderStillAccepts = invalidCases.filter((testCase) =>
    CASES_THE_DECODER_STILL_ACCEPTS.includes(testCase.name),
);
const encodedCasesTheEncoderWritesAlike = encodedCases.filter(
    (testCase) => !CASES_THE_ENCODER_STILL_WRITES_DIFFERENTLY.includes(testCase.name),
);
const encodedCasesTheEncoderStillWritesDifferently = encodedCases.filter((testCase) =>
    CASES_THE_ENCODER_STILL_WRITES_DIFFERENTLY.includes(testCase.name),
);

describe("decodeFastPfor", () => {
    it("should reject FastPFOR byte lengths that are not multiple of 4", () => {
        const encoded = new Uint8Array([0x01, 0x02, 0x03]);
        const offset = new IntWrapper(0);

        expect(() => decodeFastPfor(encoded, 0, encoded.length, offset)).toThrow(/invalid encodedByteLength=3/);
        expect(offset.get()).toBe(0);
    });

    it.each(validCases)("decodes $name to its values", ({ num_values, values, payload }) => {
        const offset = new IntWrapper(0);

        const decoded = decodeFastPfor(payload, num_values, payload.length, offset);

        expect(decoded).toEqual(Uint32Array.from(values));
        expect(offset.get()).toBe(payload.length);
    });

    it.each(invalidCasesTheDecoderRejects)("rejects $name", ({ num_values, payload }) => {
        expect(() => decodeFastPfor(payload, num_values, payload.length, new IntWrapper(0))).toThrow(/^FastPFOR/);
    });

    it.fails.each(invalidCasesTheDecoderStillAccepts)("rejects $name", ({ num_values, payload }) => {
        expect(() => decodeFastPfor(payload, num_values, payload.length, new IntWrapper(0))).toThrow(/^FastPFOR/);
    });
});

describe("decodeFastPforWithWorkspace", () => {
    it("should reject FastPFOR byte lengths with workspace API when not multiple of 4", () => {
        const encoded = new Uint8Array([0x01, 0x02, 0x03]);
        const offset = new IntWrapper(0);
        const workspace = createFastPforWireDecodeWorkspace();

        expect(() => decodeFastPforWithWorkspace(encoded, 0, encoded.length, offset, workspace)).toThrow(
            /invalid encodedByteLength=3/,
        );
        expect(offset.get()).toBe(0);
    });

    it.each(validCases)(
        "decodes $name to its values after the workspace decoded exception_arrays_of_every_width",
        ({ num_values, values, payload }) => {
            const workspace = createFastPforWireDecodeWorkspace();
            const earlier = readCase<ValidCase>("exception_arrays_of_every_width");
            decodeFastPforWithWorkspace(
                earlier.payload,
                earlier.num_values,
                earlier.payload.length,
                new IntWrapper(0),
                workspace,
            );

            const decoded = decodeFastPforWithWorkspace(
                payload,
                num_values,
                payload.length,
                new IntWrapper(0),
                workspace,
            );

            expect(decoded).toEqual(Uint32Array.from(values));
        },
    );

    it.each(invalidCasesTheDecoderRejects)(
        "rejects $name after the workspace decoded exception_arrays_of_every_width",
        ({ num_values, payload }) => {
            const workspace = createFastPforWireDecodeWorkspace();
            const earlier = readCase<ValidCase>("exception_arrays_of_every_width");
            decodeFastPforWithWorkspace(
                earlier.payload,
                earlier.num_values,
                earlier.payload.length,
                new IntWrapper(0),
                workspace,
            );

            expect(() =>
                decodeFastPforWithWorkspace(payload, num_values, payload.length, new IntWrapper(0), workspace),
            ).toThrow(/^FastPFOR/);
        },
    );

    it.fails.each(invalidCasesTheDecoderStillAccepts)(
        "rejects $name after the workspace decoded exception_arrays_of_every_width",
        ({ num_values, payload }) => {
            const workspace = createFastPforWireDecodeWorkspace();
            const earlier = readCase<ValidCase>("exception_arrays_of_every_width");
            decodeFastPforWithWorkspace(
                earlier.payload,
                earlier.num_values,
                earlier.payload.length,
                new IntWrapper(0),
                workspace,
            );

            expect(() =>
                decodeFastPforWithWorkspace(payload, num_values, payload.length, new IntWrapper(0), workspace),
            ).toThrow(/^FastPFOR/);
        },
    );

    it.fails("rejects exception_array_not_in_the_bitmap after the workspace decoded exception_array_33", () => {
        const workspace = createFastPforWireDecodeWorkspace();
        const earlier = readCase<ValidCase>("exception_array_33");
        decodeFastPforWithWorkspace(
            earlier.payload,
            earlier.num_values,
            earlier.payload.length,
            new IntWrapper(0),
            workspace,
        );
        const { num_values, payload } = readCase<InvalidCase>("exception_array_not_in_the_bitmap");

        expect(() =>
            decodeFastPforWithWorkspace(payload, num_values, payload.length, new IntWrapper(0), workspace),
        ).toThrow(/^FastPFOR/);
    });
});

describe("encodeFastPfor", () => {
    it.each(encodedCasesTheEncoderWritesAlike)("encodes $name to the same bytes", ({ values, payload }) => {
        expect(encodeFastPfor(Uint32Array.from(values))).toEqual(payload);
    });

    it.fails.each(encodedCasesTheEncoderStillWritesDifferently)(
        "encodes $name to the same bytes",
        ({ values, payload }) => {
            expect(encodeFastPfor(Uint32Array.from(values))).toEqual(payload);
        },
    );

    it.each(validCases)("round-trips the values of $name through decodeFastPfor", ({ values }) => {
        const original = Uint32Array.from(values);
        const offset = new IntWrapper(0);

        const encoded = encodeFastPfor(original);
        const decoded = decodeFastPfor(encoded, original.length, encoded.length, offset);

        expect(decoded).toEqual(original);
        expect(offset.get()).toBe(encoded.length);
    });
});
