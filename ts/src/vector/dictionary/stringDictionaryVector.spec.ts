import { describe, expect, it, onTestFinished, vi } from "vitest";
import IntWrapper from "../../decoding/intWrapper.ts";
import { decodeString } from "../../decoding/stringDecoder.ts";
import { encodeDictionaryStrings } from "../../encoding/stringEncoder.ts";
import { StringDictionaryVector } from "./stringDictionaryVector.ts";

describe("StringDictionaryVector", () => {
    it("hands out each string once, with the code of every feature that has a value", () => {
        const data = encodeDictionaryStrings(["dog", null, "cat", "dog"]);

        const vector = decodeString("pet", data, new IntWrapper(0), 4) as StringDictionaryVector;

        expect(vector.dictionary).toEqual(["dog", "cat"]);
        expect([0, 2, 3].map((feature) => vector.codes[feature])).toEqual([0, 1, 0]);
        expect(vector.has(1)).toBe(false);
    });

    it("decodes only the string it is asked for", () => {
        const decode = vi.spyOn(TextDecoder.prototype, "decode");
        onTestFinished(() => decode.mockRestore());
        // Only longer strings go through TextDecoder.
        const strings = new TextEncoder().encode("Mediterranean SeaAtlantic Ocean");
        const vector = new StringDictionaryVector("sea", Uint32Array.of(1, 0), Uint32Array.of(0, 17, 31), strings);

        expect(vector.getValue(0)).toBe("Atlantic Ocean");
        expect(decode).toHaveBeenCalledOnce();
    });

    it("does not decode a string again for the dictionary", () => {
        const decode = vi.spyOn(TextDecoder.prototype, "decode");
        onTestFinished(() => decode.mockRestore());
        const strings = new TextEncoder().encode("Mediterranean SeaAtlantic Ocean");
        const vector = new StringDictionaryVector("sea", Uint32Array.of(1, 0), Uint32Array.of(0, 17, 31), strings);
        vector.getValue(0);

        expect(vector.dictionary).toEqual(["Mediterranean Sea", "Atlantic Ocean"]);
        expect(decode).toHaveBeenCalledTimes(2);
    });
});
