import { describe, expect, it } from "vitest";
import { encodeVarintInt32 } from "../codecs/varint.ts";
import { RunKind02 } from "./topology.ts";
import { copyVertices02, decodeVertexCopies02, encodeVertexCopies02 } from "./vertexCopies.ts";

describe("vertex copies", () => {
    it("round-trips the spec's forward copy", () => {
        const vertices = Int32Array.of(0, 0, 7, 3, 9, 8, 50, 50, 0, 0, 7, 3, 9, 8);
        const copies = [{ start: 4, length: 3, distance: 4, backward: false }];
        const ops = Uint8Array.of(0x04, 0x08, 0x02);
        expect(encodeVertexCopies02(copies, vertices, [])).toEqual(ops);
        expect(decodeVertexCopies02(ops, [], 7)).toEqual(copies);
    });

    it("round-trips the spec's backward copy", () => {
        const vertices = Int32Array.of(0, 0, 10, 0, 10, 10, 0, 10, 10, 10, 10, 0, 20, 0, 20, 10);
        const runs = [
            { start: 0, length: 4, kind: RunKind02.Ring },
            { start: 4, length: 4, kind: RunKind02.Ring },
        ];
        const copies = [{ start: 4, length: 2, distance: 2, backward: true }];
        const ops = Uint8Array.of(0x04, 0x05, 0x01);
        expect(encodeVertexCopies02(copies, vertices, runs)).toEqual(ops);
        expect(decodeVertexCopies02(ops, runs, 8)).toEqual([{ ...copies[0], ring: runs[0] }]);
    });

    it("round-trips the spec's copy that wraps around its source ring", () => {
        const vertices = Int32Array.of(0, 0, 10, 0, 10, 10, 0, 10, 0, 10, 0, 0, 10, 0, 5, -20);
        const runs = [
            { start: 0, length: 4, kind: RunKind02.Ring },
            { start: 4, length: 4, kind: RunKind02.Ring },
        ];
        const copies = [{ start: 4, length: 3, distance: 1, backward: false }];
        const ops = Uint8Array.of(0x04, 0x02, 0x02);
        expect(encodeVertexCopies02(copies, vertices, runs)).toEqual(ops);
        expect(decodeVertexCopies02(ops, runs, 8)).toEqual([{ ...copies[0], ring: runs[0] }]);
    });

    it("repeats what it has just written when it is longer than its distance", () => {
        const vertices = Int32Array.of(1, 2, 3, 4, 0, 0, 0, 0, 0, 0);
        copyVertices02(vertices, { start: 2, length: 3, distance: 2, backward: false, ring: undefined });
        expect(vertices).toEqual(Int32Array.of(1, 2, 3, 4, 1, 2, 3, 4, 1, 2));
    });

    it("wraps backwards around its source ring more than once", () => {
        const vertices = Int32Array.of(9, 9, 1, 1, 2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0);
        const ring = { start: 1, length: 2, kind: RunKind02.Ring };
        copyVertices02(vertices, { start: 3, length: 5, distance: 2, backward: true, ring });
        expect(vertices).toEqual(Int32Array.of(9, 9, 1, 1, 2, 2, 1, 1, 2, 2, 1, 1, 2, 2, 1, 1));
    });

    it("steps from a line into the ring after it without wrapping", () => {
        const vertices = Int32Array.of(1, 1, 2, 2, 3, 3, 4, 4, 1, 1, 2, 2, 3, 3, 4, 4);
        const runs = [
            { start: 0, length: 1, kind: RunKind02.Line },
            { start: 1, length: 0, kind: RunKind02.Ring },
            { start: 1, length: 2, kind: RunKind02.Ring },
        ];
        const copies = [{ start: 4, length: 4, distance: 4, backward: false }];
        const ops = Uint8Array.of(0x04, 0x08, 0x03);
        expect(encodeVertexCopies02(copies, vertices, runs)).toEqual(ops);
        expect(decodeVertexCopies02(ops, runs, 8)).toEqual(copies);
    });

    it("rejects a copy past the last vertex", () => {
        expect(() => decodeVertexCopies02(Uint8Array.of(0x04, 0x02, 0x04), [], 8)).toThrow(
            "A copy of 5 vertices to vertex 4 ends past the 8 vertices",
        );
    });

    it("rejects a distance of 0", () => {
        expect(() => decodeVertexCopies02(Uint8Array.of(0x04, 0x00, 0x01), [], 8)).toThrow(
            "The copy to vertex 4 has its source 0 vertices before it",
        );
    });

    it("rejects a source before the first vertex", () => {
        expect(() => decodeVertexCopies02(Uint8Array.of(0x04, 0x0a, 0x01), [], 8)).toThrow(
            "The copy to vertex 4 has its source 5 vertices before it",
        );
    });

    it("rejects a copy of one vertex that steps backwards", () => {
        expect(() => decodeVertexCopies02(Uint8Array.of(0x04, 0x03, 0x00), [], 8)).toThrow(
            "The copy of one vertex to vertex 4 steps backwards",
        );
    });

    it("rejects an op whose gap has a redundant zero byte", () => {
        expect(() => decodeVertexCopies02(Uint8Array.of(0x84, 0x00, 0x05, 0x01), [], 8)).toThrow(
            "The copy gap varint ends in a redundant zero byte",
        );
    });

    it("rejects a source outside rings that steps back past the first vertex", () => {
        expect(() => decodeVertexCopies02(Uint8Array.of(0x02, 0x03, 0x02), [], 5)).toThrow(
            "The copy to vertex 2 reads a vertex that is not decoded before it",
        );
    });

    it("finds the source ring of every vertex, and none for a point between rings", () => {
        const runs = Array.from({ length: 20 }, (_, i) => ({ start: 1 + 4 * i, length: 3, kind: RunKind02.Ring }));
        for (let source = 0; source < 81; source++) {
            const [copy] = decodeVertexCopies02(encodeVarintInt32(Uint32Array.of(81, 2 * (81 - source), 0)), runs, 82);
            expect(copy.ring).toBe(source % 4 === 0 ? undefined : runs[(source - 1) >> 2]);
        }
    });

    it("rejects a backward copy inside a ring that wraps to a vertex not decoded before it", () => {
        const runs = [{ start: 1, length: 4, kind: RunKind02.Ring }];
        expect(() => decodeVertexCopies02(Uint8Array.of(0x02, 0x03, 0x01), runs, 6)).toThrow(
            "The copy to vertex 2 reads a vertex that is not decoded before it",
        );
        expect(() => decodeVertexCopies02(Uint8Array.of(0x03, 0x03, 0x02), [{ ...runs[0], length: 5 }], 6)).toThrow(
            "The copy to vertex 3 reads a vertex that is not decoded before it",
        );
    });

    it("steps backwards inside a ring as far as the vertices decoded before it reach", () => {
        const runs = [{ start: 1, length: 4, kind: RunKind02.Ring }];
        expect(decodeVertexCopies02(Uint8Array.of(0x03, 0x03, 0x01), runs, 6)).toEqual([
            { start: 3, length: 2, distance: 1, backward: true, ring: runs[0] },
        ]);
        expect(decodeVertexCopies02(Uint8Array.of(0x03, 0x03, 0x02), runs, 6)).toHaveLength(1);
    });

    it("does not encode a copy of other positions than its destination holds", () => {
        const copies = [{ start: 1, length: 2, distance: 1, backward: false }];
        expect(() => encodeVertexCopies02(copies, Int32Array.of(1, 1, 1, 1, 1, 2), [])).toThrow(
            "The copy to vertex 1 does not write the position of vertex 2",
        );
    });

    it("does not encode overlapping copies", () => {
        const copies = [
            { start: 1, length: 2, distance: 1, backward: false },
            { start: 2, length: 1, distance: 1, backward: false },
        ];
        expect(() => encodeVertexCopies02(copies, new Int32Array(6), [])).toThrow(
            "A copy to vertex 2 starts before the copy ahead of it ends at 3",
        );
    });

    it("does not encode a copy of no vertices", () => {
        const copies = [{ start: 1, length: 0, distance: 1, backward: false }];
        expect(() => encodeVertexCopies02(copies, new Int32Array(6), [])).toThrow(
            "The copy to vertex 1 has a length of 0",
        );
    });
});
