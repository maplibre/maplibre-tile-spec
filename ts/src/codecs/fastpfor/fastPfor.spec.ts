import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

import IntWrapper from "../../decoding/intWrapper.ts";
import { decodeFastPfor, decodeFastPforWithWorkspace, encodeFastPfor } from "./fastPfor.ts";
import { createFastPforWireDecodeWorkspace } from "./fastPforDecoder.ts";

const SYNTHETIC_CASES = new URL("../../../../test/fixtures/fastpfor/0x01/", import.meta.url);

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

describe("decodeFastPfor", () => {
    it("should reject FastPFOR byte lengths that are not multiple of 4", () => {
        const encoded = new Uint8Array([0x01, 0x02, 0x03]);
        const offset = new IntWrapper(0);

        expect(() => decodeFastPfor(encoded, 0, encoded.length, offset)).toThrow(/invalid encodedByteLength=3/);
        expect(offset.get()).toBe(0);
    });

    it("rejects an encodedByteLength longer than the bytes left", () => {
        const encoded = new Uint8Array(8);
        const offset = new IntWrapper(0);

        expect(() => decodeFastPfor(encoded, 1, 2 ** 29, offset)).toThrow(
            "FastPFOR: encodedByteLength=536870912 at offset=0 runs past the end of encodedBytes (length=8)",
        );
        expect(offset.get()).toBe(0);
    });

    it.each(validCases)("decodes $name to its values", ({ num_values, values, payload }) => {
        const offset = new IntWrapper(0);

        const decoded = decodeFastPfor(payload, num_values, payload.length, offset);

        expect(decoded).toEqual(Uint32Array.from(values));
        expect(offset.get()).toBe(payload.length);
    });

    it.each(invalidCases)("rejects $name", ({ num_values, payload }) => {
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

    it("rejects an encodedByteLength longer than the bytes left after the offset", () => {
        const encoded = new Uint8Array(8);
        const offset = new IntWrapper(4);
        const workspace = createFastPforWireDecodeWorkspace();

        expect(() => decodeFastPforWithWorkspace(encoded, 1, 8, offset, workspace)).toThrow(
            "FastPFOR: encodedByteLength=8 at offset=4 runs past the end of encodedBytes (length=8)",
        );
        expect(offset.get()).toBe(4);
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

    it.each(invalidCases)(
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

    it("rejects exception_array_not_in_the_bitmap after the workspace decoded exception_array_33", () => {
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
        ).toThrow(
            "FastPFOR decode: exception stream overflow for exceptionBitWidth=9 (ptr=0, need 33, size=0) at block 0",
        );
    });
});

describe("encodeFastPfor", () => {
    it.each(encodedCases)("encodes $name to the same bytes", ({ values, payload }) => {
        expect(encodeFastPfor(Uint32Array.from(values))).toEqual(payload);
    });

    it.each(validCases)("round-trips the values of $name through decodeFastPfor", ({ values }) => {
        const original = Uint32Array.from(values);
        const offset = new IntWrapper(0);

        const encoded = encodeFastPfor(original);
        const decoded = decodeFastPfor(encoded, original.length, encoded.length, offset);

        expect(decoded).toEqual(original);
        expect(offset.get()).toBe(encoded.length);
    });
});
