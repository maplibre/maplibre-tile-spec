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
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 7)).toEqual(vertices);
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
        expect(encodePredicted02(vertices, [], [], header)).toEqual(payload);
        expect(decodePredicted02(payload, [], [], 1)).toEqual(vertices);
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
        expect(encodePredicted02(vertices, [], [0, 1], header)).toEqual(payload);
        expect(decodePredicted02(payload, [], [0, 1], 2)).toEqual(vertices);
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
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 6)).toEqual(vertices);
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
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 6)).toEqual(vertices);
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
        expect(decodePredicted02(encodePredicted02(vertices, runs, [], header), runs, [], 7)).toEqual(vertices);
    });

    it("round-trips the spec's run-aligned example, padded before the multipoint and the point", () => {
        const vertices = Int32Array.of(10, 10, 12, 11, 15, 13, 40, 40, 41, 42, 39, 41);
        const runs = [{ start: 0, length: 3, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: true,
        };
        const payload = Uint8Array.of(
            0x20,
            0x33,
            0x33,
            0x01,
            0x12,
            0x24,
            0x49,
            0x54,
            0x02,
            0x40,
            0x01,
            0x5d,
            0x09,
            0x37,
        );
        expect(encodePredicted02(vertices, runs, [3, 5], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [3, 5], 6)).toEqual(vertices);
    });

    it("round-trips the same vertices without run alignment and without padding", () => {
        const vertices = Int32Array.of(10, 10, 12, 11, 15, 13, 40, 40, 41, 42, 39, 41);
        const runs = [{ start: 0, length: 3, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x00, 0x33, 0x33, 0x01, 0x12, 0x24, 0x49, 0x54, 0x02, 0x0a, 0xe8, 0xca, 0x1b);
        expect(encodePredicted02(vertices, runs, [3, 5], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [3, 5], 6)).toEqual(vertices);
    });

    it("round-trips the spec's run-aligned example without padding for point starts inside the line or past the end", () => {
        const vertices = Int32Array.of(10, 10, 12, 11, 15, 13, 40, 40, 41, 42, 39, 41);
        const runs = [{ start: 0, length: 3, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: true,
        };
        const payload = Uint8Array.of(
            0x20,
            0x33,
            0x33,
            0x01,
            0x12,
            0x24,
            0x49,
            0x54,
            0x02,
            0x40,
            0x01,
            0x5d,
            0x09,
            0x37,
        );
        expect(encodePredicted02(vertices, runs, [1, 3, 5, 99], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [1, 3, 5, 99], 6)).toEqual(vertices);
    });

    it("round-trips the points around the empty line of empty_line_mid_run_aligned.mlt through its payload", () => {
        const vertices = Int32Array.of(38, 29, 38, 29);
        const runs = [{ start: 1, length: 0, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: true,
        };
        const payload = Uint8Array.of(0x20, 0x44, 0x90, 0x51, 0x01, 0x21, 0x00);
        expect(encodePredicted02(vertices, runs, [0, 1], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [0, 1], 2)).toEqual(vertices);
    });

    it("round-trips the line, multipoint, polygon and point of mix_line_mpt_polyh_pt_run_aligned.mlt through its payload", () => {
        const vertices = Int32Array.of(
            11,
            52,
            71,
            72,
            61,
            22,
            6,
            25,
            21,
            41,
            23,
            69,
            11,
            52,
            61,
            22,
            71,
            72,
            65,
            66,
            55,
            36,
            35,
            56,
            13,
            42,
        );
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Line },
            { start: 6, length: 3, kind: RunKind02.Ring },
            { start: 9, length: 3, kind: RunKind02.Ring },
        ];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: true,
        };
        const payload = Uint8Array.of(
            0x20,
            0x53,
            0x45,
            0x65,
            0x46,
            0x63,
            0x34,
            0x22,
            0x71,
            0x22,
            0xe7,
            0x08,
            0xd8,
            0x5a,
            0x4f,
            0x48,
            0x10,
            0x01,
            0xbc,
            0x01,
            0xc9,
            0x3d,
            0x95,
            0x04,
            0xee,
            0x3a,
            0xef,
            0x9e,
            0x28,
            0x2e,
            0x17,
        );
        expect(encodePredicted02(vertices, runs, [3, 12], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [3, 12], 13)).toEqual(vertices);
    });

    it("round-trips the points of points_run_aligned.mlt through its payload", () => {
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: true,
        };
        const vertices = Int32Array.of(13, 42, 11, 52, 71, 72, 61, 22);
        const payload = Uint8Array.of(0x20, 0x55, 0x35, 0x29, 0x47, 0x0a, 0x88, 0x45, 0x27, 0x0e);
        expect(encodePredicted02(vertices, [], [0, 1, 2, 3], header)).toEqual(payload);
        expect(decodePredicted02(payload, [], [0, 1, 2, 3], 4)).toEqual(vertices);
    });

    it("round-trips the line of line.mlt through its payload under line guess 0", () => {
        const vertices = Int32Array.of(11, 52, 71, 72, 61, 22);
        const runs = [{ start: 0, length: 3, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x00, 0x63, 0x46, 0x63, 0xb4, 0xa8, 0x38, 0x91, 0x73, 0x04);
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 3)).toEqual(vertices);
    });

    it("round-trips the line and the points after it of mix_2_line_mpt.mlt through its payload", () => {
        const vertices = Int32Array.of(5, 38, 12, 45, 9, 70, 6, 25, 21, 41, 23, 69);
        const runs = [{ start: 0, length: 3, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(
            0x00,
            0x52,
            0x53,
            0x33,
            0x51,
            0x94,
            0x4c,
            0x6b,
            0x56,
            0x2e,
            0x33,
            0x5a,
            0x90,
            0x62,
        );
        expect(encodePredicted02(vertices, runs, [3], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [3], 6)).toEqual(vertices);
    });

    it("round-trips the lines around the empty line of empty_line_mid_line.mlt through its payload", () => {
        const vertices = Int32Array.of(5, 38, 12, 45, 9, 70, 5, 38, 12, 45, 9, 70);
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Line },
            { start: 3, length: 0, kind: RunKind02.Line },
            { start: 3, length: 3, kind: RunKind02.Line },
        ];
        const header = {
            startGuess: StartGuess02.RunStart,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x01, 0x42, 0x33, 0x51, 0x14, 0xb2, 0xd6, 0xac, 0x4c, 0xd0, 0x9a, 0x95);
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 6)).toEqual(vertices);
    });

    it("round-trips a ring of five vertices without a corner through the Rust encoder's payload", () => {
        const vertices = Int32Array.of(10, 10, 50, 12, 60, 40, 30, 60, 5, 35);
        const runs = [{ start: 0, length: 5, kind: RunKind02.Ring }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x00, 0x33, 0x55, 0x24, 0x49, 0x98, 0xa4, 0x62, 0xb7, 0xc8, 0x68, 0x04);
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 5)).toEqual(vertices);
    });

    it("round-trips a line part of five under line guess 1 through the Rust encoder's payload", () => {
        const vertices = Int32Array.of(10, 10, 20, 14, 30, 18, 40, 22, 50, 26);
        const runs = [{ start: 0, length: 5, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.ContinuedFromSix,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x02, 0x33, 0x23, 0x23, 0x24, 0x49, 0x12, 0x92, 0x90, 0x84, 0x24);
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 5)).toEqual(vertices);
    });

    it("round-trips a line part of one vertex under line guess 2 through the Rust encoder's payload", () => {
        const vertices = Int32Array.of(17, 33);
        const runs = [{ start: 0, length: 1, kind: RunKind02.Line }];
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.ContinuedFromThree,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x04, 0x54, 0x14, 0x0a);
        expect(encodePredicted02(vertices, runs, [], header)).toEqual(payload);
        expect(decodePredicted02(payload, runs, [], 1)).toEqual(vertices);
    });

    it("round-trips points whose one large jump escapes under the Rust encoder's parameter 0", () => {
        const vertices = Int32Array.of(1, 5, 3375, 6, 3375, 11);
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x00, 0x20, 0xa4, 0x00, 0x00, 0x0d, 0x93, 0x6e, 0x0a);
        expect(encodePredicted02(vertices, [], [0, 1, 2], header)).toEqual(payload);
        expect(decodePredicted02(payload, [], [0, 1, 2], 3)).toEqual(vertices);
    });

    it("round-trips points whose one large jump picks the Rust encoder's parameter 10 over an escape", () => {
        const vertices = Int32Array.of(1, -4, 2973, -1, 2973, -5);
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const payload = Uint8Array.of(0x00, 0x2a, 0x05, 0x70, 0x10, 0x67, 0x0d, 0x80, 0x03);
        expect(encodePredicted02(vertices, [], [0, 1, 2], header)).toEqual(payload);
        expect(decodePredicted02(payload, [], [0, 1, 2], 3)).toEqual(vertices);
    });

    it("rejects an odd number of words", () => {
        const header = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        expect(() => encodePredicted02(Int32Array.of(1, 2, 3), [], [], header)).toThrow(
            "3 words are not a whole number of (x, y) pairs",
        );
    });
});
