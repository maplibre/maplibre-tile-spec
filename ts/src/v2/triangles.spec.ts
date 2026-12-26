import { describe, expect, it } from "vitest";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { encodeTriangles02 } from "./triangles.ts";

const ONE_POLYGON = Uint8Array.of(GEOMETRY_TYPE.POLYGON);

describe("encodeTriangles02", () => {
    it("rejects offsets that do not have one entry per feature and one at the end", () => {
        const triangles = { offsets: Uint32Array.of(0), indices: new Uint32Array(0) };

        expect(() => encodeTriangles02(ONE_POLYGON, triangles, undefined, 3)).toThrow(
            new Error("The triangle offsets hold 1 entries, but 1 features need 2"),
        );
    });

    it("rejects offsets that decrease", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.POLYGON, GEOMETRY_TYPE.POLYGON);
        const triangles = { offsets: Uint32Array.of(0, 2, 1), indices: Uint32Array.of(0, 1, 2) };

        expect(() => encodeTriangles02(types, triangles, undefined, 3)).toThrow(
            new Error("The triangle offsets decrease from 2 to 1"),
        );
    });

    it("rejects triangles on a feature that is not a polygon", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING);
        const triangles = { offsets: Uint32Array.of(0, 1), indices: Uint32Array.of(0, 1, 2) };

        expect(() => encodeTriangles02(types, triangles, undefined, 3)).toThrow(
            new Error("Feature 0, a LINESTRING, cannot own 1 triangles"),
        );
    });

    it("rejects offsets that leave a triangle over", () => {
        const triangles = { offsets: Uint32Array.of(0, 1), indices: Uint32Array.of(0, 1, 2, 0, 2, 3) };

        expect(() => encodeTriangles02(ONE_POLYGON, triangles, undefined, 4)).toThrow(
            new Error("The triangle offsets run from 0 to 1, but there are 2 triangles"),
        );
    });

    it("rejects a triangle that names a vertex past the last one", () => {
        const triangles = { offsets: Uint32Array.of(0, 1), indices: Uint32Array.of(0, 1, 3) };

        expect(() => encodeTriangles02(ONE_POLYGON, triangles, undefined, 3)).toThrow(
            new Error("A triangle names vertex 3, but the layer holds only 3 vertices"),
        );
    });

    it("rejects trees that decode to other triangles", () => {
        const triangles = { offsets: Uint32Array.of(0, 1), indices: Uint32Array.of(0, 1, 2) };
        const trees = { symbols: Uint32Array.of(0), cycles: Uint32Array.of(0, 2, 1) };

        expect(() => encodeTriangles02(ONE_POLYGON, triangles, trees, 3)).toThrow(
            new Error("The triangle trees given do not decode to the triangles of the geometry"),
        );
    });
});
