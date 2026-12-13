import { describe, expect, it } from "vitest";
import { decodePredictedHeader02, LineGuess02, type PredictedHeader02, StartGuess02 } from "./predictedDecoder.ts";
import { encodePredictedHeader02 } from "./predictedEncoder.ts";

describe("Predicted header byte", () => {
    it("round-trips the start guess 1 and line guess 2 of the spec's example through 0x05", () => {
        const header: PredictedHeader02 = {
            startGuess: StartGuess02.RunStart,
            lineGuess: LineGuess02.ContinuedFromThree,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const byte = encodePredictedHeader02(header);
        expect(byte).toBe(0x05);
        expect(decodePredictedHeader02(byte)).toEqual(header);
    });

    it("round-trips the copies, line references and run-aligned bits through 0x3a", () => {
        const header: PredictedHeader02 = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.ContinuedFromSix,
            copies: true,
            lineReferences: true,
            runAligned: true,
        };
        const byte = encodePredictedHeader02(header);
        expect(byte).toBe(0x3a);
        expect(decodePredictedHeader02(byte)).toEqual(header);
    });
});

describe("decodePredictedHeader02", () => {
    it("rejects the reserved line guess 3", () => {
        expect(() => decodePredictedHeader02(0x06)).toThrow("Predicted header byte 0x06 has the reserved line guess 3");
    });

    it("rejects a set reserved bit 6", () => {
        expect(() => decodePredictedHeader02(0x40)).toThrow("Predicted header byte 0x40 sets the reserved bits 7-6");
    });

    it("rejects a set reserved bit 7", () => {
        expect(() => decodePredictedHeader02(0x80)).toThrow("Predicted header byte 0x80 sets the reserved bits 7-6");
    });
});
