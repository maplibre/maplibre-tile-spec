import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import FeatureTable from "./featureTable.ts";
import type Vector from "./vector.ts";
import { encodePointGeometryVector } from "../encoding/constGeometryVectorEncoder.ts";
import { encodeTile } from "../encoding/mltEncoder.ts";
import decodeTile from "../mltDecoder.ts";

const geometryVector = encodePointGeometryVector(1, 2);
const propertyVector = (name: string): Vector => ({ name }) as unknown as Vector;

function decodeRoads(): FeatureTable {
    const tile = encodeTile([
        {
            name: "roads",
            features: [
                { id: 1, geometry: { type: "Point", coordinates: [1, 2] }, properties: { name: "a", lanes: 2 } },
                {
                    geometry: {
                        type: "LineString",
                        coordinates: [
                            [0, 0],
                            [5, 5],
                        ],
                    },
                    properties: { name: "b" },
                },
                {
                    id: 3,
                    geometry: {
                        type: "Polygon",
                        coordinates: [
                            [
                                [0, 0],
                                [4, 0],
                                [4, 4],
                            ],
                        ],
                    },
                    properties: { lanes: 4 },
                },
            ],
        },
    ]);
    return decodeTile(tile)[0];
}

describe("FeatureTable", () => {
    it("throws when constructed without a layer name", () => {
        expect(() => new FeatureTable("", geometryVector)).toThrow("Missing layer name");
    });

    it("returns an empty array when no property vectors are provided", () => {
        const table = new FeatureTable("layer", geometryVector);
        expect(table.propertyVectors).toEqual([]);
    });

    it("looks up property vectors by name and returns undefined for unknown names", () => {
        const a = propertyVector("a");
        const b = propertyVector("b");
        const table = new FeatureTable("layer", geometryVector, undefined, [a, b]);

        expect(table.getPropertyVector("a")).toBe(a);
        expect(table.getPropertyVector("b")).toBe(b);
        expect(table.getPropertyVector("missing")).toBeUndefined();
    });

    it("returns each feature as getFeatures does, without building the others", () => {
        const table = decodeRoads();

        expect([0, 1, 2].map((index) => table.getFeature(index))).toEqual(decodeRoads().getFeatures());
        expect(table.getFeature(1)).toMatchObject({ id: undefined, properties: { name: "b" } });
    });

    it("reads the geometry of a feature of a layer mixing every type, in any order", () => {
        const tile = encodeTile([
            {
                name: "shapes",
                features: [
                    { geometry: { type: "Point", coordinates: [1, 2] }, properties: {} },
                    {
                        geometry: {
                            type: "LineString",
                            coordinates: [
                                [0, 0],
                                [5, 5],
                            ],
                        },
                        properties: {},
                    },
                    {
                        geometry: {
                            type: "Polygon",
                            coordinates: [
                                [
                                    [0, 0],
                                    [8, 0],
                                    [8, 8],
                                    [0, 8],
                                ],
                                [
                                    [2, 2],
                                    [2, 4],
                                    [4, 4],
                                    [4, 2],
                                ],
                            ],
                        },
                        properties: {},
                    },
                    {
                        geometry: {
                            type: "MultiPoint",
                            coordinates: [
                                [1, 1],
                                [2, 2],
                            ],
                        },
                        properties: {},
                    },
                    {
                        geometry: {
                            type: "MultiLineString",
                            coordinates: [
                                [
                                    [0, 0],
                                    [1, 1],
                                ],
                                [
                                    [2, 2],
                                    [3, 3],
                                ],
                            ],
                        },
                        properties: {},
                    },
                    {
                        geometry: {
                            type: "MultiPolygon",
                            coordinates: [
                                [
                                    [
                                        [0, 0],
                                        [4, 0],
                                        [4, 4],
                                    ],
                                ],
                                [
                                    [
                                        [10, 0],
                                        [14, 0],
                                        [14, 4],
                                    ],
                                ],
                            ],
                        },
                        properties: {},
                    },
                ],
            },
        ]);
        const table = decodeTile(tile)[0];
        const features = decodeTile(tile)[0].getFeatures();

        for (const index of [5, 0, 4, 1, 3, 2]) {
            expect(table.getFeature(index)).toEqual(features[index]);
        }
    });

    it("reads the geometry of a feature of a pre-tessellated layer", () => {
        const tile = readFileSync(path.resolve(__dirname, "../../../test/expected/0x01/amazon/5_5_11.mlt"));
        const land = () => decodeTile(new Uint8Array(tile)).find((table) => table.name === "Land");
        const table = land();
        const features = land().getFeatures();

        for (const index of [features.length - 1, 0, 1]) {
            expect(table.getFeature(index)).toEqual(features[index]);
        }
    });

    it("reads the geometry of a feature of a layer of points, in any order", () => {
        const tile = encodeTile([
            {
                name: "trees",
                features: [
                    { geometry: { type: "Point", coordinates: [1, 2] }, properties: {} },
                    { geometry: { type: "Point", coordinates: [3, 4] }, properties: {} },
                    { geometry: { type: "Point", coordinates: [5, 6] }, properties: {} },
                ],
            },
        ]);
        const table = decodeTile(tile)[0];

        expect(table.getFeature(2).geometry.coordinates).toEqual([[{ x: 5, y: 6 }]]);
        expect(table.getFeature(0).geometry.coordinates).toEqual([[{ x: 1, y: 2 }]]);
    });

    it("throws when asked for a feature the layer does not have", () => {
        const table = decodeRoads();

        expect(() => table.getFeature(3)).toThrow(RangeError);
        expect(() => table.getFeature(-1)).toThrow(RangeError);
    });
});
