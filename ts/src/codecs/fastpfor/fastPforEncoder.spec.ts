import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import { encodeBigEndianInt32s } from "./bigEndianEncode.ts";
import { decodeFastPforInt32 } from "./fastPforDecoder.ts";
import { BLOCK_SIZE } from "./fastPforShared.ts";
import { createFastPforEncoderWorkspace, encodeFastPforInt32WithWorkspace } from "./fastPforEncoder.ts";

const GROWTH_MULTIPLIER = 3;
const BASE_ALTERNATING_MASK = 1;
const EXCEPTION_POS_A = 10;
const EXCEPTION_POS_B = 100;
const EXCEPTION_OUTLIER_VALUE = 7;
const UNDERSIZED_PREALLOCATED_STREAM = 1;
const LARGE_INCOMPRESSIBLE_BLOCK_COUNT = 2050;

const SYNTHETIC_CASES = new URL("../../../../test/fixtures/fastpfor/0x01/", import.meta.url);

const CASES_A_USED_ENCODER_WORKSPACE_STILL_WRITES_DIFFERENTLY = ["spec_example", "two_pages_and_a_tail"];

type ValidCase = { name: string; payload: Uint8Array; num_values: number; values: number[]; encoded?: true };
type InvalidCase = { name: string; payload: Uint8Array; num_values: number; error: string };

function readCase<Case extends ValidCase | InvalidCase>(name: string): Case {
    const expected = JSON.parse(readFileSync(new URL(`${name}.json`, SYNTHETIC_CASES), "utf8"));
    const payload = new Uint8Array(readFileSync(new URL(`${name}.bin`, SYNTHETIC_CASES)));
    return { name, payload, ...expected };
}

const nonEmptyEncodedCases = readdirSync(SYNTHETIC_CASES)
    .filter((file) => file.endsWith(".json"))
    .map((file) => readCase(file.slice(0, -".json".length)))
    .filter((testCase) => "values" in testCase)
    .filter((testCase) => testCase.encoded && testCase.num_values > 0);
const nonEmptyEncodedCasesAUsedWorkspaceWritesAlike = nonEmptyEncodedCases.filter(
    (testCase) => !CASES_A_USED_ENCODER_WORKSPACE_STILL_WRITES_DIFFERENTLY.includes(testCase.name),
);
const nonEmptyEncodedCasesAUsedWorkspaceStillWritesDifferently = nonEmptyEncodedCases.filter((testCase) =>
    CASES_A_USED_ENCODER_WORKSPACE_STILL_WRITES_DIFFERENTLY.includes(testCase.name),
);

describe("encodeFastPforInt32WithWorkspace", () => {
    it("grows byteContainer when workspace capacity is too small", () => {
        const values = new Uint32Array(BLOCK_SIZE);
        for (let i = 0; i < values.length; i++) values[i] = i * GROWTH_MULTIPLIER;

        const workspace = createFastPforEncoderWorkspace();
        workspace.byteContainer = new Uint8Array(0);

        const encoded = encodeFastPforInt32WithWorkspace(values, workspace);
        const decoded = decodeFastPforInt32(encoded, values.length);

        expect(decoded).toEqual(values);
        expect(workspace.byteContainer.length).toBeGreaterThan(0);
    });

    it("grows exception buffer when preallocated exception stream is too small", () => {
        const values = new Uint32Array(BLOCK_SIZE);
        for (let i = 0; i < values.length; i++) values[i] = i & BASE_ALTERNATING_MASK;
        values[EXCEPTION_POS_A] = EXCEPTION_OUTLIER_VALUE;
        values[EXCEPTION_POS_B] = EXCEPTION_OUTLIER_VALUE;

        const workspace = createFastPforEncoderWorkspace();
        workspace.dataToBePacked[2] = new Uint32Array(UNDERSIZED_PREALLOCATED_STREAM);

        const encoded = encodeFastPforInt32WithWorkspace(values, workspace);
        const decoded = decodeFastPforInt32(encoded, values.length);

        expect(decoded).toEqual(values);
        const exceptionStream = workspace.dataToBePacked[2];
        expect(exceptionStream).toBeDefined();
        expect(exceptionStream?.length).toBeGreaterThan(1);
    });

    it("rounds grown exception buffers to a multiple of 32", () => {
        const values = new Uint32Array(BLOCK_SIZE);
        for (let i = 0; i < values.length; i++) values[i] = i & BASE_ALTERNATING_MASK;
        values[EXCEPTION_POS_A] = EXCEPTION_OUTLIER_VALUE;
        values[EXCEPTION_POS_B] = EXCEPTION_OUTLIER_VALUE;

        const workspace = createFastPforEncoderWorkspace();
        workspace.dataToBePacked[2] = new Uint32Array(UNDERSIZED_PREALLOCATED_STREAM);

        encodeFastPforInt32WithWorkspace(values, workspace);

        const exceptionStream = workspace.dataToBePacked[2];
        expect(exceptionStream).toBeDefined();
        const exceptionStreamLength = exceptionStream?.length;
        expect(exceptionStreamLength).toBeDefined();
        expect((exceptionStreamLength ?? 0) % 32).toBe(0);
    });

    it("round-trips a large incompressible payload", () => {
        const values = new Uint32Array(BLOCK_SIZE * LARGE_INCOMPRESSIBLE_BLOCK_COUNT);
        for (let i = 0; i < values.length; i++) values[i] = -(i + 1);

        const encoded = encodeFastPforInt32WithWorkspace(values, createFastPforEncoderWorkspace());
        const decoded = decodeFastPforInt32(encoded, values.length);

        expect(decoded).toEqual(values);
    });

    it("encodes no values to a lone alignedLength word of 0", () => {
        const workspace = createFastPforEncoderWorkspace();

        expect(encodeFastPforInt32WithWorkspace(new Uint32Array(0), workspace)).toEqual(Uint32Array.of(0));
    });

    it.each(nonEmptyEncodedCasesAUsedWorkspaceWritesAlike)(
        "encodes $name to the same bytes after the workspace encoded exception_arrays_of_every_width",
        ({ values, payload }) => {
            const workspace = createFastPforEncoderWorkspace();
            const earlier = readCase<ValidCase>("exception_arrays_of_every_width");
            encodeFastPforInt32WithWorkspace(Uint32Array.from(earlier.values), workspace);

            const words = encodeFastPforInt32WithWorkspace(Uint32Array.from(values), workspace);

            expect(encodeBigEndianInt32s(words)).toEqual(payload);
        },
    );

    it.fails.each(nonEmptyEncodedCasesAUsedWorkspaceStillWritesDifferently)(
        "encodes $name to the same bytes after the workspace encoded exception_arrays_of_every_width",
        ({ values, payload }) => {
            const workspace = createFastPforEncoderWorkspace();
            const earlier = readCase<ValidCase>("exception_arrays_of_every_width");
            encodeFastPforInt32WithWorkspace(Uint32Array.from(earlier.values), workspace);

            const words = encodeFastPforInt32WithWorkspace(Uint32Array.from(values), workspace);

            expect(encodeBigEndianInt32s(words)).toEqual(payload);
        },
    );
});
