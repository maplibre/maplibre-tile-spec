import { describe, expect, it } from "vitest";
import { decodePredicted02, LineGuess02, RunKind02, StartGuess02 } from "./predictedDecoder.ts";
import { encodePredicted02 } from "./predictedEncoder.ts";

describe("encodePredicted02", () => {
    it("round-trips the rectangle and line part of the spec's example through its payload", () => {
        const vertices = Int32Array.of(100, 200, 130, 200, 130, 240, 100, 240, 105, 205, 115, 205, 125, 207);
        const runs = [
            { start: 0, length: 4, kind: RunKind02.Ring },
            { start: 4, length: 3, kind: RunKind02.Line },
        ];
        const header = {
            startGuess: StartGuess02.RunStart,
            lineGuess: LineGuess02.ContinuedFromThree,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(
            0x05,
            0x76,
            0x54,
            0x00,
            0x03,
            0x10,
            0x88,
            0x20,
            0x04,
            0x39,
            0x08,
            0x84,
            0x57,
            0x2a,
            0xc8,
            0x09,
        );
        expect(encodePredicted02(vertices, runs, header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, 7)).toEqual(vertices);
    });

    it("round-trips the vertex of point.mlt through its payload", () => {
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const vertices = Int32Array.of(13, 42);
        const payload = Uint8Array.of(0x00, 0x54, 0x2a, 0x29);
        expect(encodePredicted02(vertices, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, [], 1)).toEqual(vertices);
    });

    it("round-trips the vertices of mix_2_pt_pt.mlt through its payload", () => {
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const vertices = Int32Array.of(38, 29, 38, 29);
        const payload = Uint8Array.of(0x00, 0x44, 0x90, 0x51, 0x43, 0x00);
        expect(encodePredicted02(vertices, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, [], 2)).toEqual(vertices);
    });

    it("round-trips the line of line_diagonal_predicted.mlt through its payload under line guess 1", () => {
        const vertices = Int32Array.of(196, 3904, 292, 3808, 388, 3712, 484, 3616, 580, 3520, 676, 3424);
        const runs = [{ start: 0, length: 6, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.ContinuedFromSix,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x02, 0xc8, 0x67, 0x00, 0x22, 0x0a, 0xe8, 0x02, 0xf9, 0xff, 0x03);
        expect(encodePredicted02(vertices, runs, header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, 6)).toEqual(vertices);
    });

    it("round-trips the rings of poly_multi.mlt through its payload under start guess 1", () => {
        const vertices = Int32Array.of(11, 52, 61, 22, 71, 72, 23, 34, 13, 24, 73, 4);
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Ring },
            { start: 3, length: 3, kind: RunKind02.Ring },
        ];
        const header = {
            startGuess: StartGuess02.RunStart,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(
            0x01,
            0x64,
            0x55,
            0x9a,
            0x28,
            0x12,
            0x77,
            0x8a,
            0x44,
            0x3c,
            0x9e,
            0x27,
            0x62,
            0x0f,
        );
        expect(encodePredicted02(vertices, runs, header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, 6)).toEqual(vertices);
    });

    it("round-trips a corner and a continued edge whose guesses wrap at 32 bits", () => {
        const max = 2 ** 31 - 1;
        const min = -(2 ** 31);
        const vertices = Int32Array.from(
            [
                [max, min],
                [min, max],
                [max, max],
                [min, min],
                [max, min],
                [min, max],
                [max, min],
            ].flat(),
        );
        const runs = [
            { start: 0, length: 4, kind: RunKind02.Ring },
            { start: 4, length: 3, kind: RunKind02.Line },
        ];
        const header = {
            startGuess: StartGuess02.RunStart,
            lineGuess: LineGuess02.ContinuedFromThree,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        expect(decodePredicted02(encodePredicted02(vertices, runs, header), runs, 7)).toEqual(vertices);
    });

    it("rejects an odd number of words", () => {
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        expect(() => encodePredicted02(Int32Array.of(1, 2, 3), [], header)).toThrow(
            "3 words are not a whole number of (x, y) pairs",
        );
    });
});
