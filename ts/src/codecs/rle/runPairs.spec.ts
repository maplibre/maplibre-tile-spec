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
        const payload = Uint8Array.of(5, 5, 3, 7);
        const words = decodeRunPairsU32(payload, 8);
        expect(words).toEqual(Uint32Array.of(5, 5, 5, 5, 5, 7, 7, 7));
        expect(encodeRunPairsU32(words)).toEqual(payload);
    });

    it("reads no runs for no values", () => {
        const words = decodeRunPairsU32(new Uint8Array(0), 0);
        expect(words).toEqual(new Uint32Array(0));
        expect(encodeRunPairsU32(words)).toEqual(new Uint8Array(0));
    });

    it("rejects a single run that expands past 64 MiB before allocating", () => {
        const numValues = 2 ** 24 + 1;
        const payload = Uint8Array.of(0x81, 0x80, 0x80, 0x08, 0x05);
        expect(() => decodeRunPairsU32(payload, numValues)).toThrow(
            "RLE of 16777217 32-bit values expands past 67108864 bytes",
        );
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

    it("round-trips 100,000 8-bit runs of one", () => {
        const words = Uint8Array.from({ length: 100_000 }, (_, i) => i % 2);
        expect(decodeRunPairsU8(encodeRunPairsU8(words), words.length)).toEqual(words);
    });
});
