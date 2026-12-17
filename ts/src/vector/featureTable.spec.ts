import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, it, expect } from "vitest";
import FeatureTable from "./featureTable.ts";
import type Vector from "./vector.ts";
import { encodePointGeometryVector } from "../encoding/constGeometryVectorEncoder.ts";
import { encodeTile, type FeatureGeometry } from "../encoding/mltEncoder.ts";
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

/** Returns a geometry of each type in turn, so that a layer of them mixes every type the encoder writes. */
function geometryOfEachType(index: number): FeatureGeometry {
    const square: [number, number][] = [
        [index, 0],
        [index + 4, 0],
        [index + 4, 4],
        [index, 4],
    ];
    switch (index % 6) {
        case 0:
            return { type: "Point", coordinates: [index, index] };
        case 1:
            return { type: "LineString", coordinates: [square[0], square[2]] };
        case 2:
            return { type: "Polygon", coordinates: [square] };
        case 3:
            return { type: "MultiPoint", coordinates: [square[0], square[1]] };
        case 4:
            return {
                type: "MultiLineString",
                coordinates: [
                    [square[0], square[1]],
                    [square[2], square[3]],
                ],
            };
        default:
            return { type: "MultiPolygon", coordinates: [[square], [square.map(([x, y]) => [x + 10, y])]] };
    }
}

/** Returns a layer of `count` features whose geometries come from `geometryAt`. */
function decodeLayer(count: number, geometryAt: (index: number) => FeatureGeometry): FeatureTable {
    const features = Array.from({ length: count }, (_, index) => ({
        geometry: geometryAt(index),
        properties: { index },
    }));
    return decodeTile(encodeTile([{ name: "layer", features }]))[0];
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

    it("reads the geometry of a feature of a layer mixing every type, whichever feature was read before", () => {
        const table = decodeLayer(70, geometryOfEachType);
        const features = decodeLayer(70, geometryOfEachType).getFeatures();

        for (const index of [69, 0, 1, 2, 40, 41, 45, 33, 5]) {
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

    it("reads the geometry of a feature of a layer of points", () => {
        const table = decodeLayer(40, (index) => ({ type: "Point", coordinates: [index, index + 1] }));

        expect(table.getFeature(37).geometry.coordinates).toEqual([[{ x: 37, y: 38 }]]);
        expect(table.getFeature(2).geometry.coordinates).toEqual([[{ x: 2, y: 3 }]]);
    });

    it("throws when asked for a feature the layer does not have", () => {
        const table = decodeRoads();

        expect(() => table.getFeature(3)).toThrow(RangeError);
        expect(() => table.getFeature(-1)).toThrow(RangeError);
    });
});
