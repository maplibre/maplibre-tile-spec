import { describe, expect, it } from "vitest";
import {
    classifyVertices02,
    decodePredicted02,
    decodePredictedHeader02,
    LineGuess02,
    type PredictedHeader02,
    RunKind02,
    StartGuess02,
    VertexClass02,
    VertexGuess02,
} from "./predictedDecoder.ts";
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

describe("classifyVertices02", () => {
    it("classifies the rectangle and line part of the spec's example", () => {
        const runs = [
            { start: 0, length: 4, kind: RunKind02.Ring },
            { start: 4, length: 3, kind: RunKind02.Line },
        ];
        const guesses = { startGuess: StartGuess02.RunStart, lineGuess: LineGuess02.ContinuedFromThree };
        expect(classifyVertices02(runs, 7, guesses)).toEqual({
            classes: Uint8Array.of(
                VertexClass02.Start,
                VertexClass02.Ring,
                VertexClass02.Ring,
                VertexClass02.Corner,
                VertexClass02.Start,
                VertexClass02.LineSecond,
                VertexClass02.Line,
            ),
            guesses: Uint8Array.of(
                VertexGuess02.RunStart,
                VertexGuess02.Previous,
                VertexGuess02.Previous,
                VertexGuess02.Corner,
                VertexGuess02.RunStart,
                VertexGuess02.Previous,
                VertexGuess02.ContinuedEdge,
            ),
        });
    });

    it("classifies every vertex as a point guessed from the one before without runs", () => {
        expect(
            classifyVertices02([], 3, { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.Previous }),
        ).toEqual({
            classes: Uint8Array.of(VertexClass02.Point, VertexClass02.Point, VertexClass02.Point),
            guesses: Uint8Array.of(VertexGuess02.Previous, VertexGuess02.Previous, VertexGuess02.Previous),
        });
    });

    it("classifies the vertices between and after runs as points", () => {
        const runs = [{ start: 1, length: 2, kind: RunKind02.Line }];
        expect(
            classifyVertices02(runs, 5, { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.Previous }).classes,
        ).toEqual(
            Uint8Array.of(
                VertexClass02.Point,
                VertexClass02.Start,
                VertexClass02.LineSecond,
                VertexClass02.Point,
                VertexClass02.Point,
            ),
        );
    });

    it("gives a corner only to a ring of exactly four vertices", () => {
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Ring },
            { start: 3, length: 5, kind: RunKind02.Ring },
        ];
        expect(
            classifyVertices02(runs, 8, { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.Previous }),
        ).toEqual({
            classes: Uint8Array.of(
                VertexClass02.Start,
                VertexClass02.Ring,
                VertexClass02.Ring,
                VertexClass02.Start,
                VertexClass02.Ring,
                VertexClass02.Ring,
                VertexClass02.Ring,
                VertexClass02.Ring,
            ),
            guesses: new Uint8Array(8).fill(VertexGuess02.Previous),
        });
    });

    it("classifies a line part of one vertex as its start only", () => {
        const runs = [{ start: 0, length: 1, kind: RunKind02.Line }];
        const guesses = { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.ContinuedFromThree };
        expect(classifyVertices02(runs, 1, guesses).classes).toEqual(Uint8Array.of(VertexClass02.Start));
    });

    it("continues the last edge in a line part of six under line guess 1", () => {
        const runs = [{ start: 0, length: 6, kind: RunKind02.Line }];
        const guesses = { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.ContinuedFromSix };
        expect(classifyVertices02(runs, 6, guesses).guesses).toEqual(
            Uint8Array.of(
                VertexGuess02.Previous,
                VertexGuess02.Previous,
                VertexGuess02.ContinuedEdge,
                VertexGuess02.ContinuedEdge,
                VertexGuess02.ContinuedEdge,
                VertexGuess02.ContinuedEdge,
            ),
        );
    });

    it("guesses from the vertex before in a line part of five under line guess 1", () => {
        const runs = [{ start: 0, length: 5, kind: RunKind02.Line }];
        const guesses = { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.ContinuedFromSix };
        expect(classifyVertices02(runs, 5, guesses)).toEqual({
            classes: Uint8Array.of(
                VertexClass02.Start,
                VertexClass02.LineSecond,
                VertexClass02.Line,
                VertexClass02.Line,
                VertexClass02.Line,
            ),
            guesses: new Uint8Array(5).fill(VertexGuess02.Previous),
        });
    });

    it("guesses from the vertex before in a line part of six under line guess 0", () => {
        const runs = [{ start: 0, length: 6, kind: RunKind02.Line }];
        expect(
            classifyVertices02(runs, 6, { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.Previous }).guesses,
        ).toEqual(new Uint8Array(6).fill(VertexGuess02.Previous));
    });

    it("skips a run without vertices", () => {
        const runs = [
            { start: 0, length: 0, kind: RunKind02.Ring },
            { start: 0, length: 2, kind: RunKind02.Line },
        ];
        expect(
            classifyVertices02(runs, 2, { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.Previous }).classes,
        ).toEqual(Uint8Array.of(VertexClass02.Start, VertexClass02.LineSecond));
    });

    it("rejects overlapping runs", () => {
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Line },
            { start: 2, length: 2, kind: RunKind02.Line },
        ];
        expect(() =>
            classifyVertices02(runs, 4, { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.Previous }),
        ).toThrow("A run at vertex 2 starts before the run ahead of it ends at 3");
    });

    it("rejects a run past the last vertex", () => {
        const runs = [{ start: 1, length: 3, kind: RunKind02.Ring }];
        expect(() =>
            classifyVertices02(runs, 3, { startGuess: StartGuess02.Previous, lineGuess: LineGuess02.Previous }),
        ).toThrow("A run of 3 vertices at vertex 1 ends past the 3 vertices");
    });
});

describe("decodePredicted02", () => {
    it("decodes the rectangle and line part of the spec's example", () => {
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
        const runs = [
            { start: 0, length: 4, kind: RunKind02.Ring },
            { start: 4, length: 3, kind: RunKind02.Line },
        ];
        expect(decodePredicted02(payload, runs, 7)).toEqual(
            Int32Array.of(100, 200, 130, 200, 130, 240, 100, 240, 105, 205, 115, 205, 125, 207),
        );
    });

    it("decodes the line of line_diagonal_predicted.mlt under line guess 1", () => {
        const payload = Uint8Array.of(0x02, 0xc8, 0x67, 0x00, 0x22, 0x0a, 0xe8, 0x02, 0xf9, 0xff, 0x03);
        const runs = [{ start: 0, length: 6, kind: RunKind02.Line }];
        expect(decodePredicted02(payload, runs, 6)).toEqual(
            Int32Array.of(196, 3904, 292, 3808, 388, 3712, 484, 3616, 580, 3520, 676, 3424),
        );
    });

    it("decodes the rings of poly_multi.mlt under start guess 1", () => {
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
        const runs = [
            { start: 0, length: 3, kind: RunKind02.Ring },
            { start: 3, length: 3, kind: RunKind02.Ring },
        ];
        expect(decodePredicted02(payload, runs, 6)).toEqual(
            Int32Array.of(11, 52, 61, 22, 71, 72, 23, 34, 13, 24, 73, 4),
        );
    });

    it("decodes the vertex payload of point.mlt", () => {
        expect(decodePredicted02(Uint8Array.of(0x00, 0x54, 0x2a, 0x29), [], 1)).toEqual(Int32Array.of(13, 42));
    });

    it("decodes the vertex payload of mix_2_pt_pt.mlt", () => {
        const payload = Uint8Array.of(0x00, 0x44, 0x90, 0x51, 0x43, 0x00);
        expect(decodePredicted02(payload, [], 2)).toEqual(Int32Array.of(38, 29, 38, 29));
    });

    it("rejects a payload without a header byte", () => {
        expect(() => decodePredicted02(new Uint8Array(0), [], 0)).toThrow(
            "A Predicted vertex payload has no header byte",
        );
    });

    it("rejects a payload that ends before the parameters of a class with vertices", () => {
        const runs = [{ start: 0, length: 4, kind: RunKind02.Ring }];
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x00), runs, 4)).toThrow(
            "The Predicted vertex payload ends before the Rice parameters of the Ring class",
        );
    });

    it("rejects more vertices than the payload has bits for before decoding them", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x00), [], 5)).toThrow(
            "A Predicted payload of 2 bytes cannot hold 5 vertices",
        );
    });

    it("rejects a whole byte after the last codeword", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x00, 0x54, 0x2a, 0x29, 0x00), [], 1)).toThrow(
            "A whole byte of Rice bit data follows the last codeword",
        );
    });

    it("rejects vertex copies as not supported yet", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x08), [], 0)).toThrow(
            "Predicted vertex copies are not supported yet",
        );
    });

    it("rejects line endpoint references as not supported yet", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x10), [], 0)).toThrow(
            "Predicted line endpoint references are not supported yet",
        );
    });

    it("rejects run-aligned bit data as not supported yet", () => {
        expect(() => decodePredicted02(Uint8Array.of(0x20), [], 0)).toThrow(
            "Run-aligned Predicted vertices are not supported yet",
        );
    });
});
