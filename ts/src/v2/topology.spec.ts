import { describe, expect, it } from "vitest";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { TopologyLevel02 } from "./geometryLayout.ts";
import { RunKind02 } from "./predictedDecoder.ts";
import { decodeTopology02, encodeTopology02, pointFeatures02, vertexRuns02 } from "./topology.ts";

const { Geometries, Parts, Rings } = TopologyLevel02;

const POINT_LINE_POLYGON_MULTIPOLYGON = Uint8Array.of(
    GEOMETRY_TYPE.POINT,
    GEOMETRY_TYPE.LINESTRING,
    GEOMETRY_TYPE.POLYGON,
    GEOMETRY_TYPE.MULTIPOLYGON,
);

const MIXED_LENGTHS = {
    [Geometries]: Uint32Array.of(2),
    [Parts]: Uint32Array.of(2, 1, 1),
    [Rings]: Uint32Array.of(3, 4, 3, 4, 4),
};

const MIXED_TOPOLOGY = {
    geometryOffsets: Uint32Array.of(0, 1, 2, 3, 5),
    partOffsets: Uint32Array.of(0, 1, 2, 4, 5, 6),
    ringOffsets: Uint32Array.of(0, 1, 4, 8, 11, 15, 19),
};

describe("decodeTopology02 and encodeTopology02", () => {
    it("round trip a point, a line, a polygon with a hole and a multipolygon of two polygons", () => {
        const topology = decodeTopology02(POINT_LINE_POLYGON_MULTIPOLYGON, MIXED_LENGTHS, 19);
        expect(topology).toEqual(MIXED_TOPOLOGY);
        expect(encodeTopology02(POINT_LINE_POLYGON_MULTIPOLYGON, topology)).toEqual(MIXED_LENGTHS);
    });

    it("round trip an empty MultiLineString on a layout with only geometry lengths", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.MULTILINESTRING);
        const lengths = { [Geometries]: Uint32Array.of(0) };
        const topology = decodeTopology02(types, lengths, 0);
        expect(topology).toEqual({ geometryOffsets: Uint32Array.of(0, 0) });
        expect(encodeTopology02(types, topology)).toEqual(lengths);
    });
});

describe("decodeTopology02", () => {
    it("rejects part lengths that Point features do not read", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.POINT);
        expect(() => decodeTopology02(types, { [Parts]: Uint32Array.of(3) }, 1)).toThrow(
            "The part lengths hold 1 values, but the features read 0 of them",
        );
    });

    it("rejects fewer part lengths than LineString features", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING, GEOMETRY_TYPE.LINESTRING);
        expect(() => decodeTopology02(types, { [Parts]: Uint32Array.of(2) }, 2)).toThrow(
            "Feature 1 needs more than the 1 part lengths stored",
        );
    });

    it("rejects a non-empty MultiLineString without part lengths", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.MULTILINESTRING);
        expect(() => decodeTopology02(types, { [Geometries]: Uint32Array.of(2) }, 2)).toThrow(
            "Feature 0, a MULTILINESTRING, needs part lengths the layout does not store",
        );
    });

    it("rejects a polygon of 0 rings", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.POLYGON);
        expect(() => decodeTopology02(types, { [Parts]: Uint32Array.of(0), [Rings]: Uint32Array.of() }, 0)).toThrow(
            "Feature 0 has a polygon of 0 rings, which has no exterior",
        );
    });

    it("rejects geometry lengths that cover more parts than the stored lengths and vertices can hold, before allocating them", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.MULTIPOINT);
        const lengths = { [Geometries]: Uint32Array.of(30_000_000), [Parts]: Uint32Array.of() };
        expect(() => decodeTopology02(types, lengths, 0)).toThrow(
            "The part lengths would cover 30000000 items, more than the 1 lengths and vertices stored",
        );
    });

    it("rejects part lengths that sum past 2^32 - 1", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING, GEOMETRY_TYPE.LINESTRING);
        expect(() => decodeTopology02(types, { [Parts]: Uint32Array.of(0xffffffff, 1) }, 1)).toThrow(
            "The part lengths sum past 2^32 - 1",
        );
    });

    it("rejects a Point feature without a vertex when no length streams are stored", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.POINT);
        expect(() => decodeTopology02(types, {}, 0)).toThrow(
            "1 features without length streams need 1 vertices, but the layer holds 0",
        );
    });

    it("rejects a vertex past the Point features when no length streams are stored", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.POINT);
        expect(() => decodeTopology02(types, {}, 2)).toThrow(
            "1 features without length streams need 1 vertices, but the layer holds 2",
        );
    });

    it("rejects offsets that end before the last vertex", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING);
        expect(() => decodeTopology02(types, { [Parts]: Uint32Array.of(2) }, 3)).toThrow(
            "The geometry offsets end at vertex 2, but the layer holds 3 vertices",
        );
    });
});

describe("encodeTopology02", () => {
    it("rejects part offsets with more entries than the LineString features reach", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING);
        expect(() => encodeTopology02(types, { partOffsets: Uint32Array.of(0, 1, 2) })).toThrow(
            "The part offsets hold 3 entries, but the features reach 1 items, so they need 2",
        );
    });

    it("rejects part offsets that do not start at 0", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING);
        expect(() => encodeTopology02(types, { partOffsets: Uint32Array.of(1, 3) })).toThrow(
            "The part offsets start at 1, not 0",
        );
    });

    it("rejects part offsets that decrease", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING, GEOMETRY_TYPE.LINESTRING);
        expect(() => encodeTopology02(types, { partOffsets: Uint32Array.of(0, 3, 2) })).toThrow(
            "The part offsets decrease from 3 to 2",
        );
    });

    it("rejects a polygon of 0 rings", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.POLYGON);
        const topology = { partOffsets: Uint32Array.of(0, 0), ringOffsets: Uint32Array.of(0) };
        expect(() => encodeTopology02(types, topology)).toThrow(
            "Feature 0 has a polygon of 0 rings, which has no exterior",
        );
    });

    it("rejects a LineString without part offsets", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.LINESTRING);
        expect(() => encodeTopology02(types, { geometryOffsets: Uint32Array.of(0, 1) })).toThrow(
            "Feature 0, a LINESTRING, needs part lengths the layout does not store",
        );
    });

    it("rejects a Point feature of two parts, which stores no part length", () => {
        const types = Uint8Array.of(GEOMETRY_TYPE.POINT);
        expect(() => encodeTopology02(types, { partOffsets: Uint32Array.of(0, 2) })).toThrow(
            "Feature 0, a POINT, stores no part length, so it holds 1 item there, not 2",
        );
    });
});

describe("vertexRuns02 and pointFeatures02", () => {
    it("find the line, the polygon rings and the point start of a point, a line, a polygon and a multipolygon", () => {
        expect(vertexRuns02(POINT_LINE_POLYGON_MULTIPOLYGON, MIXED_TOPOLOGY)).toEqual([
            { start: 1, length: 3, kind: RunKind02.Line },
            { start: 4, length: 4, kind: RunKind02.Ring },
            { start: 8, length: 3, kind: RunKind02.Ring },
            { start: 11, length: 4, kind: RunKind02.Ring },
            { start: 15, length: 4, kind: RunKind02.Ring },
        ]);
        expect(pointFeatures02(POINT_LINE_POLYGON_MULTIPOLYGON, MIXED_TOPOLOGY)).toEqual(Uint32Array.of(0));
    });
});
