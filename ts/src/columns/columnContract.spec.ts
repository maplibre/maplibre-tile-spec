import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { encodeTile, type FeatureGeometry } from "../encoding/mltEncoder.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { getTestCases } from "../../../test/synthetic/synthetic-test-utils";
import { decodeTileColumns } from "./decodeTileColumns.ts";
import type { MltColumnLayer } from "./columnTypes.ts";

const TILE_DIR = path.resolve(__dirname, "../../../test/expected/0x01");
const SYNTHETIC_DIR = path.resolve(__dirname, "../../../test/synthetic");

function readTile(dir: string, name: string): { name: string; data: Uint8Array } {
    return { name, data: readFileSync(path.join(dir, name)) };
}

const OMT_LARGE = readTile(TILE_DIR, "omt/14_8299_10748.mlt");
const OMT_SMALL = readTile(TILE_DIR, "omt/4_8_10.mlt");

const SMOKE_TILES = [OMT_LARGE, OMT_SMALL, readTile(SYNTHETIC_DIR, "0x01-rust/mix_3_poly_line_poly_tes.mlt")];

const point: FeatureGeometry = { type: "Point", coordinates: [1, 2] };

/** Whether feature `index` has a value by the `present` bits (all have one when they are left out). */
function isBitSet(present: Uint8Array | undefined, index: number): boolean {
    return present === undefined || ((present[index >> 3] >> (index & 7)) & 1) === 1;
}

function presentIds(layer: MltColumnLayer): number[] {
    const ids = layer.ids;
    return Array.from(ids?.values ?? []).filter((_, i) => isBitSet(ids.present, i));
}

function expectConsistentLayer(layer: MltColumnLayer): void {
    const count = layer.featureCount;
    const expectPresentBits = (present: Uint8Array | undefined) => {
        if (present) expect(present.length).toBeGreaterThanOrEqual(Math.ceil(count / 8));
    };

    expect(layer.version).toBe(1);
    expect(layer.geometry.dimension).toBe(2);
    expect(layer.geometry.types).toHaveLength(count);
    expect(layer.geometry.vertices.length % 2).toBe(0);
    if (layer.geometry.triangleOffsets) expect(layer.geometry.triangleOffsets).toHaveLength(count + 1);

    if (layer.ids) {
        expect(layer.ids.values).toHaveLength(count);
        expectPresentBits(layer.ids.present);
    }

    for (const column of layer.properties) {
        if ("values" in column) expect(column.values).toHaveLength(count);
        expectPresentBits(column.present);
    }
}

function decodeLayer(features: Parameters<typeof encodeTile>[0][number]["features"], propertyTypes = {}) {
    const data = encodeTile([{ name: "layer", features }], { propertyTypes });
    return decodeTileColumns(data).layers[0];
}

/** The `x, y` pairs of a GeoJSON geometry as the column contract holds them: a polygon ring's closing vertex is left out. */
function geoJsonVertices(geometry: GeoJSON.Geometry): number[] {
    switch (geometry.type) {
        case "Point":
            return geometry.coordinates;
        case "MultiPoint":
        case "LineString":
            return geometry.coordinates.flat();
        case "MultiLineString":
            return geometry.coordinates.flat(2);
        case "Polygon":
            return geometry.coordinates.flatMap((ring) => ring.slice(0, -1).flat());
        case "MultiPolygon":
            return geometry.coordinates.flatMap((polygon) => polygon.flatMap((ring) => ring.slice(0, -1).flat()));
        default:
            throw new Error(`unexpected ${geometry.type}`);
    }
}

describe("decodeTileColumns contract", () => {
    it("fixture tiles hold the layer invariants", () => {
        for (const { name, data } of SMOKE_TILES) {
            const tile = decodeTileColumns(data);
            expect(tile.layers.length, name).toBeGreaterThan(0);
            tile.layers.forEach(expectConsistentLayer);
        }
    });

    it("a line and a multipolygon with a hole keep types, vertices and topology offsets", () => {
        const layer = decodeTileColumns(readTile(SYNTHETIC_DIR, "0x01/mix_2_line_mpoly.mlt").data).layers[0];
        const geometry = layer.geometry;
        expect(geometry.layout).toBe("outlines");
        expect(Array.from(geometry.types)).toEqual([GEOMETRY_TYPE.LINESTRING, GEOMETRY_TYPE.MULTIPOLYGON]);
        // A polygon ring's closing vertex is not stored.
        expect(Array.from(geometry.vertices)).toEqual([
            5, 38, 12, 45, 9, 70, 7, 20, 26, 9, 21, 31, 15, 20, 18, 25, 20, 15, 69, 57, 73, 64, 71, 66,
        ]);
        expect(Array.from(geometry.geometryOffsets)).toEqual([0, 1, 3]);
        expect(Array.from(geometry.partOffsets)).toEqual([0, 1, 3, 4]);
        expect(Array.from(geometry.ringOffsets)).toEqual([0, 3, 6, 9, 12]);
        expect(geometry.triangleOffsets).toBeUndefined();
        expect(geometry.indexBuffer).toBeUndefined();
        expect("ids" in layer).toBe(false);
    });

    it("gives non-polygon features an empty run in triangleOffsets", () => {
        const layer = decodeTileColumns(readTile(SYNTHETIC_DIR, "0x01-rust/mix_3_poly_line_poly_tes.mlt").data)
            .layers[0];
        const geometry = layer.geometry;
        expect(geometry.layout).toBe("tessPolygonsWithOutlines");
        expect(Array.from(geometry.types)).toEqual([
            GEOMETRY_TYPE.POLYGON,
            GEOMETRY_TYPE.LINESTRING,
            GEOMETRY_TYPE.POLYGON,
        ]);
        // Each polygon is a single triangle, so the line in between adds no triangles.
        expect(Array.from(geometry.triangleOffsets)).toEqual([0, 1, 1, 2]);
        expect(geometry.indexBuffer).toHaveLength(geometry.triangleOffsets.at(-1) * 3);
        // The second polygon follows 6 vertices (the first polygon's 3 and the line's 3), so its indices shift by 6.
        expect(Array.from(geometry.indexBuffer)).toEqual([1, 2, 0, 7, 8, 6]);
    });

    it("a multipolygon's triangle indices count from the layer's first vertex", () => {
        const geometry = decodeTileColumns(readTile(SYNTHETIC_DIR, "0x01-rust/mix_2_poly_mpoly_tes.mlt").data)
            .layers[0].geometry;
        expect(geometry.layout).toBe("tessPolygonsWithOutlines");
        expect(Array.from(geometry.types)).toEqual([GEOMETRY_TYPE.POLYGON, GEOMETRY_TYPE.MULTIPOLYGON]);
        expect(Array.from(geometry.triangleOffsets)).toEqual([0, 1, 8]);
        // The multipolygon starts at vertex 3, after the polygon, and its second polygon at vertex 9.
        expect(Array.from(geometry.indexBuffer)).toEqual([
            1, 2, 0, 3, 6, 7, 8, 6, 3, 8, 3, 4, 8, 4, 5, 5, 3, 7, 5, 7, 8, 10, 11, 9,
        ]);
    });

    it("layers and properties restrict what is decoded", () => {
        const all = decodeTileColumns(OMT_SMALL.data);
        const target = all.layers.find((layer) => layer.properties.length > 1);
        const layerName = target.name;
        const propertyName = target.properties[0].name;

        const restricted = decodeTileColumns(OMT_SMALL.data, {
            layers: [layerName],
            properties: new Map([[layerName, [propertyName]]]),
        });
        expect(restricted.layers.map((layer) => layer.name)).toEqual([layerName]);
        expect(restricted.layers[0].properties.map((column) => column.name)).toEqual([propertyName]);
        expect(restricted.layers[0].featureCount).toBe(target.featureCount);
    });
});

describe("decodeTileColumns synthetic fixtures", () => {
    // ids64_minmax_delta (id 2^64 - 1) fails with the decodeTile default idWithinMaxSafeInteger = true and decodes correctly with false.
    const tiles = getTestCases([]).active.filter(
        ({ name }) => !name.startsWith("0x02") && name.replaceAll("\\", "/") !== "0x01/ids64_minmax_delta",
    );

    it.each(tiles)("$name has the types, vertices and ids of its GeoJSON", ({ fileName, content }) => {
        const features = (content as GeoJSON.FeatureCollection).features;
        const layers = decodeTileColumns(new Uint8Array(readFileSync(fileName))).layers;

        const types = layers.flatMap((layer) => Array.from(layer.geometry.types));
        expect(types).toEqual(features.map(({ geometry }) => GEOMETRY_TYPE[geometry.type.toUpperCase()]));

        const vertices = layers.flatMap((layer) => Array.from(layer.geometry.vertices));
        expect(vertices).toEqual(features.flatMap(({ geometry }) => geoJsonVertices(geometry)));

        expect(layers.flatMap(presentIds)).toEqual(
            features.flatMap(({ id }) => (id === undefined ? [] : [Number(id)])),
        );
    });

    it("decodes 64-bit delta ids within 2^53 exactly", () => {
        const layer = decodeTileColumns(readTile(SYNTHETIC_DIR, "0x01/ids64_opt_delta.mlt").data).layers[0];
        expect(presentIds(layer)).toEqual([9234567890, 101, 105, 106]);
    });
});

describe("decodeTileColumns number and string columns", () => {
    it("64-bit ids are numbers, an unsafe one rounded to the nearest number", () => {
        const flat = decodeLayer([
            { id: 1n, geometry: point },
            { id: 2n ** 60n + 1n, geometry: point },
        ]);
        expect(flat.ids?.values).toBeInstanceOf(Float64Array);
        expect(Array.from(flat.ids.values)).toEqual([1, 2 ** 60]);

        const constant = decodeLayer([{ id: 2n ** 60n + 1n, geometry: point }]);
        expect(Array.from(constant.ids.values)).toEqual([2 ** 60]);
    });

    for (const type of ["int64", "uint64"]) {
        it(`${type} properties are numbers, an unsafe one rounded`, () => {
            const layer = decodeLayer(
                [
                    { geometry: point, properties: { big: 5n } },
                    { geometry: point, properties: { big: 2n ** 60n + 1n } },
                ],
                { big: type },
            );
            const column = layer.properties[0];
            expect(column).toMatchObject({ name: "big", type: type === "int64" ? "i64" : "u64" });
            if (!("values" in column)) throw new Error("big has no values");
            expect(column.values).toBeInstanceOf(Float64Array);
            expect(Array.from(column.values)).toEqual([5, 2 ** 60]);
        });
    }

    it("a string column comes as string[]", () => {
        const layer = decodeLayer([
            { geometry: point, properties: { name: "a" } },
            { geometry: point, properties: { name: "b" } },
        ]);
        expect(layer.properties[0]).toEqual({ name: "name", type: "string", values: ["a", "b"] });
    });

    it("a missing value clears its bit in present", () => {
        const layer = decodeLayer([
            { geometry: point, properties: { rank: 7 } },
            { geometry: point, properties: { rank: null } },
            { geometry: point, properties: { rank: 9 } },
        ]);
        const column = layer.properties[0];
        expect(column.present).toBeDefined();
        expect([0, 1, 2].map((i) => isBitSet(column.present, i))).toEqual([true, false, true]);
    });
});
