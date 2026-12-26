import { describe, expect, it } from "vitest";
import {
    decodePredicted02,
    decodePredictedHeader02,
    LineGuess02,
    type PredictedHeader02,
    StartGuess02,
} from "./predictedDecoder.ts";
import { encodePredictedHeader02 } from "./predictedEncoder.ts";
import { RunKind02 } from "./topology.ts";

describe("Predicted header", () => {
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

describe("decodePredicted02", () => {
    const fixedGuesses = decodePredictedHeader02(0x00);

    it("rejects overlapping runs", () => {
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Line },
            { start: 2, length: 2, kind: RunKind02.Line },
        ];
        expect(() => decodePredicted02(Uint8Array.of(0x00), fixedGuesses, runs, [], 4)).toThrow(
            "A run at vertex 2 starts before the run ahead of it ends at 3",
        );
    });

    it("rejects a run past the last vertex", () => {
        const runs = [{ start: 1, length: 3, kind: RunKind02.Ring }];
        expect(() => decodePredicted02(Uint8Array.of(0x00), fixedGuesses, runs, [], 3)).toThrow(
            "A run of 3 vertices at vertex 1 ends past the 3 vertices",
        );
    });

    it("rejects a payload that ends before the parameters of a class with vertices", () => {
        const runs = [{ start: 0, length: 4, kind: RunKind02.Ring }];
        expect(() => decodePredicted02(Uint8Array.of(0x00), fixedGuesses, runs, [], 4)).toThrow(
            "The Predicted vertex payload ends before the Rice parameters of the Ring class",
        );
    });

    it("rejects a whole byte after the last codeword", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x54, 0x2a, 0x29, 0x00), fixedGuesses, [], [], 1)).toThrow(
            "A whole byte of Rice bit data follows the last codeword",
        );
    });

    it("rejects more shared vertices than a class holds", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x03), decodePredictedHeader02(0x08), [], [], 2)).toThrow(
            "The Point class shares 3 vertices, but holds only 2",
        );
    });

    it("rejects a shared vertex count lower than the vertices copied", () => {
        const payload = Uint8Array.of(0x00, 0x00, 0x01, 0x03, 0x01, 0x02, 0x00);
        expect(() => decodePredicted02(payload, decodePredictedHeader02(0x08), [], [], 2)).toThrow(
            "The Point class has a shared vertex count that differs from the vertices copied",
        );
    });

    it("rejects bit data that runs past the payload", () => {
        const payload = Uint8Array.of(0x00, 0x00, 0x02, 0xff);
        expect(() => decodePredicted02(payload, decodePredictedHeader02(0x08), [], [], 1)).toThrow(
            "The Predicted bit data takes 2 bytes, but the payload holds 1 more",
        );
    });

    it("rejects line endpoint references as not supported yet", () => {
        expect(() => decodePredicted02(new Uint8Array(), decodePredictedHeader02(0x10), [], [], 0)).toThrow(
            "Predicted line endpoint references are not supported yet",
        );
    });
});
