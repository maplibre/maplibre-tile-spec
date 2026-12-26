import { describe, expect, it } from "vitest";
import {
    decodeRunPairsU32,
    decodeRunPairsU64,
    decodeRunPairsU8,
    encodeRunPairsU32,
    encodeRunPairsU64,
    encodeRunPairsU8,
} from "./runPairs.ts";

describe("decodeRunPairsU32", () => {
    it("reads the spec's example, five 5s then three 7s", () => {
        expect(decodeRunPairsU32(Uint8Array.of(5, 5, 3, 7), 8)).toEqual(Uint32Array.of(5, 5, 5, 5, 5, 7, 7, 7));
    });

    it("reads no runs for no values", () => {
        expect(decodeRunPairsU32(new Uint8Array(0), 0)).toEqual(new Uint32Array(0));
    });

    it("rejects a run past the count", () => {
        expect(() => decodeRunPairsU32(Uint8Array.of(2, 5, 3, 7), 4)).toThrow(
            "RLE has a run that ends at value 5, past its count of 4",
        );
    });

    it("rejects runs that end before the count", () => {
        expect(() => decodeRunPairsU32(Uint8Array.of(2, 5), 4)).toThrow(
            "The RLE run lengths add up to 2, not the count of 4",
        );
    });

    it("rejects a run length without a value", () => {
        expect(() => decodeRunPairsU32(Uint8Array.of(2, 5, 2), 4)).toThrow("The v2 stream ends inside its run value");
    });

    it("rejects a single run that expands past 64 MiB before allocating", () => {
        const numValues = 2 ** 24 + 1;
        const payload = Uint8Array.of(0x81, 0x80, 0x80, 0x08, 0x05);
        expect(() => decodeRunPairsU32(payload, numValues)).toThrow(
            "RLE of 16777217 32-bit values expands past 67108864 bytes",
        );
    });
});

describe("decodeRunPairsU8", () => {
    it("rejects a run length without its value byte", () => {
        expect(() => decodeRunPairsU8(Uint8Array.of(2), 2)).toThrow("The v2 stream ends before its run value");
    });
});

describe("encodeRunPairs", () => {
    it("round-trips 32-bit runs of one and of many up to the largest word", () => {
        const words = Uint32Array.of(1, 0xffffffff, 0xffffffff, ...new Uint32Array(300).fill(128));
        const payload = encodeRunPairsU32(words);
        expect(payload).toEqual(Uint8Array.of(1, 1, 2, 0xff, 0xff, 0xff, 0xff, 0x0f, 0xac, 0x02, 0x80, 0x01));
        expect(decodeRunPairsU32(payload, words.length)).toEqual(words);
    });

    it("round-trips the largest 64-bit word", () => {
        const words = BigUint64Array.of(2n ** 64n - 1n, 2n ** 64n - 1n, 0n);
        expect(decodeRunPairsU64(encodeRunPairsU64(words), words.length)).toEqual(words);
    });

    it("round-trips 8-bit words as single bytes, even from 128 on", () => {
        const words = Uint8Array.of(200, 200, 200, 1);
        const payload = encodeRunPairsU8(words);
        expect(payload).toEqual(Uint8Array.of(3, 200, 1, 1));
        expect(decodeRunPairsU8(payload, words.length)).toEqual(words);
    });
});
