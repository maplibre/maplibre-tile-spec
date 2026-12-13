import { describe, expect, it } from "vitest";
import {
    alignedVertices02,
    decodePredicted02,
    decodePredictedHeader02,
    LineGuess02,
    type PredictedHeader02,
    RunKind02,
    StartGuess02,
} from "./predictedDecoder.ts";
import { encodePredicted02, encodePredictedHeader02 } from "./predictedEncoder.ts";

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

describe("alignedVertices02", () => {
    it("marks the first vertex of every run and of every point feature outside the runs", () => {
        const runs = [
            { start: 1, length: 3, kind: RunKind02.Line },
            { start: 4, length: 0, kind: RunKind02.Ring },
            { start: 4, length: 2, kind: RunKind02.Ring },
        ];
        expect(alignedVertices02(runs, [0, 6, 8], 9)).toEqual(Uint8Array.of(1, 1, 0, 0, 1, 0, 1, 0, 1));
    });
});

describe("decodePredicted02", () => {
    it("rejects overlapping runs", () => {
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Line },
            { start: 2, length: 2, kind: RunKind02.Line },
        ];
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x00), runs, [], 4)).toThrow(
            "A run at vertex 2 starts before the run ahead of it ends at 3",
        );
    });

    it("rejects a run past the last vertex", () => {
        const runs = [{ start: 1, length: 3, kind: RunKind02.Ring }];
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x00), runs, [], 3)).toThrow(
            "A run of 3 vertices at vertex 1 ends past the 3 vertices",
        );
    });

    it("rejects a set padding bit before a point feature", () => {
        const vertices = Int32Array.of(10, 10, 12, 11, 15, 13, 40, 40, 41, 42, 39, 41);
        const runs = [{ start: 0, length: 3, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: true,
        };
        const payload = encodePredicted02(vertices, runs, [3, 5], header);
        const lastByteOfTheLine = 8;
        payload[lastByteOfTheLine] |= 0x80;
        expect(() => decodePredicted02(payload, runs, [3, 5], 6)).toThrow("A Rice padding bit is set");
    });

    it("rejects a payload without a header byte", () => {
        expect(() => decodePredicted02(new Uint8Array(0), [], [], 0)).toThrow(
            "A Predicted vertex payload has no header byte",
        );
    });

    it("rejects a payload that ends before the parameters of a class with vertices", () => {
        const runs = [{ start: 0, length: 4, kind: RunKind02.Ring }];
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x00), runs, [], 4)).toThrow(
            "The Predicted vertex payload ends before the Rice parameters of the Ring class",
        );
    });

    it("rejects more vertices than the payload has bits for before decoding them", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x00), [], [], 5)).toThrow(
            "A Predicted payload of 2 bytes cannot hold 5 vertices",
        );
    });

    it("rejects a whole byte after the last codeword", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x54, 0x2a, 0x29, 0x00), [], [], 1)).toThrow(
            "A whole byte of Rice bit data follows the last codeword",
        );
    });

    it("rejects vertex copies as not supported yet", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x08), [], [], 0)).toThrow(
            "Predicted vertex copies are not supported yet",
        );
    });

    it("rejects line endpoint references as not supported yet", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x10), [], [], 0)).toThrow(
            "Predicted line endpoint references are not supported yet",
        );
    });
});
