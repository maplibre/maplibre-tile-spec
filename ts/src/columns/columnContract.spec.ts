import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { encodeTile } from "../encoding/mltEncoder.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import {
    createFlatGeometryVector,
    createFlatGeometryVectorMortonEncoded,
} from "../vector/geometry/flatGeometryVector.ts";
import { encodeZOrderCurve } from "../codecs/zOrderCurve.ts";
import FeatureTable from "../vector/featureTable.ts";
import { decodeTileColumns, layerColumns } from "./decodeTileColumns.ts";
import type { MltColumnLayer } from "./columnTypes.ts";

const TILE_DIR = path.resolve(__dirname, "../../../test/expected/0x01");

function readTile(dir: string, name: string): { name: string; data: Uint8Array } {
    return { name, data: readFileSync(path.join(dir, name)) };
}

const OMT_LARGE = readTile(TILE_DIR, "omt/14_8299_10748.mlt");
const OMT_SMALL = readTile(TILE_DIR, "omt/4_8_10.mlt");

const SMOKE_TILES = [OMT_LARGE, OMT_SMALL];

const point = { type: "Point", coordinates: [1, 2] } as const;

/** Whether feature `index` has a value by the `present` bits (all have one when they are left out). */
function isBitSet(present: Uint8Array | undefined, index: number): boolean {
    return present === undefined || ((present[index >> 3] >> (index & 7)) & 1) === 1;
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

// Hand-built: no fixture tile stores a vertex dictionary.
const dictionaryTypes = new Uint32Array([GEOMETRY_TYPE.LINESTRING, GEOMETRY_TYPE.LINESTRING]);
const dictionaryTopology = { partOffsets: new Uint32Array([0, 3, 5]) };
const dictionaryVertexOffsets = new Uint32Array([0, 1, 2, 2, 0]);
const dictionaryExpected = [0, 0, 10, 20, 30, 40, 30, 40, 0, 0];

describe("decodeTileColumns contract", () => {
    it("fixture tiles hold the layer invariants", () => {
        for (const { name, data } of SMOKE_TILES) {
            const tile = decodeTileColumns(data);
            expect(tile.layers.length, name).toBeGreaterThan(0);
            tile.layers.forEach(expectConsistentLayer);
        }
    });

    it("roundtrip: point, line, polygon and multipolygon keep types, vertices and topology offsets", () => {
        const triangle = [
            [0, 0],
            [10, 0],
            [0, 10],
            [0, 0],
        ];
        const square = [
            [20, 20],
            [30, 20],
            [20, 30],
            [20, 20],
        ];
        const geometries = [
            { type: "Point", coordinates: [1, 2] },
            {
                type: "LineString",
                coordinates: [
                    [0, 0],
                    [10, 20],
                ],
            },
            { type: "Polygon", coordinates: [triangle] },
            { type: "MultiPolygon", coordinates: [[triangle], [square]] },
        ];
        const features = geometries.map((geometry) => ({ geometry }));
        const data = encodeTile([{ name: "layer", features }]);
        const layer = decodeTileColumns(data).layers[0];
        const geometry = layer.geometry;
        expect(geometry.layout).toBe("outlines");
        expect(Array.from(geometry.types)).toEqual([
            GEOMETRY_TYPE.POINT,
            GEOMETRY_TYPE.LINESTRING,
            GEOMETRY_TYPE.POLYGON,
            GEOMETRY_TYPE.MULTIPOLYGON,
        ]);
        // A polygon ring's closing vertex is not stored.
        expect(Array.from(geometry.vertices)).toEqual([
            1, 2, 0, 0, 10, 20, 0, 0, 10, 0, 0, 10, 0, 0, 10, 0, 0, 10, 20, 20, 30, 20, 20, 30,
        ]);
        expect(Array.from(geometry.geometryOffsets)).toEqual([0, 1, 2, 3, 5]);
        expect(Array.from(geometry.partOffsets)).toEqual([0, 1, 2, 3, 4, 5]);
        expect(Array.from(geometry.ringOffsets)).toEqual([0, 1, 3, 6, 9, 12]);
        expect(geometry.triangleOffsets).toBeUndefined();
        expect(geometry.indexBuffer).toBeUndefined();
        expect("ids" in layer).toBe(false);
    });

    it("layers and properties restrict what is decoded", () => {
        const all = decodeTileColumns(OMT_SMALL.data);
        const layerName = all.layers.find((layer) => layer.properties.length > 1).name;
        const propertyName = all.layers.find((layer) => layer.name === layerName).properties[0].name;

        const restricted = decodeTileColumns(OMT_SMALL.data, {
            layers: [layerName],
            properties: new Map([[layerName, [propertyName]]]),
        });
        expect(restricted.layers.map((layer) => layer.name)).toEqual([layerName]);
        expect(restricted.layers[0].properties.map((column) => column.name)).toEqual([propertyName]);
        expect(restricted.layers[0].featureCount).toBe(
            all.layers.find((layer) => layer.name === layerName).featureCount,
        );
    });
});

describe("layerColumns geometry", () => {
    it("expands a plain and a Morton-coded vertex dictionary to a vertex per offset", () => {
        const plainDictionary = new Int32Array([0, 0, 10, 20, 30, 40]);
        const mortonDictionary = new Int32Array([
            encodeZOrderCurve(0, 0, 16, 0),
            encodeZOrderCurve(10, 20, 16, 0),
            encodeZOrderCurve(30, 40, 16, 0),
        ]);
        const tables = [
            new FeatureTable(
                "layer",
                createFlatGeometryVector(dictionaryTypes, dictionaryTopology, dictionaryVertexOffsets, plainDictionary),
            ),
            new FeatureTable(
                "layer",
                createFlatGeometryVectorMortonEncoded(
                    dictionaryTypes,
                    dictionaryTopology,
                    dictionaryVertexOffsets,
                    mortonDictionary,
                    { numBits: 16, coordinateShift: 0 },
                ),
            ),
        ];

        for (const table of tables) {
            const geometry = layerColumns(table).geometry;
            expect(Array.from(geometry.vertices)).toEqual(dictionaryExpected);
            expect(Array.from(geometry.partOffsets)).toEqual([0, 3, 5]);
        }
    });
});

describe("decodeTileColumns number and string columns", () => {
    it("64-bit ids are numbers, an unsafe one rounded to the nearest number", () => {
        const safe = decodeLayer([
            { id: 1, geometry: point },
            { id: 2n ** 53n - 1n, geometry: point },
        ]);
        expect(safe.ids?.values).toBeInstanceOf(Float64Array);
        expect(Array.from(safe.ids.values)).toEqual([1, 2 ** 53 - 1]);
        expect(Object.keys(safe).sort()).toEqual(
            ["extent", "featureCount", "geometry", "ids", "name", "properties", "version"].sort(),
        );

        const unsafe = decodeLayer([
            { id: 1n, geometry: point },
            { id: 2n ** 60n + 1n, geometry: point },
        ]);
        expect(Array.from(unsafe.ids.values)).toEqual([1, 2 ** 60]);
    });

    for (const type of ["int64", "uint64"] as const) {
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
