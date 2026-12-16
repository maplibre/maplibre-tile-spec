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

    it("throws when asked for a feature the layer does not have", () => {
        const table = decodeRoads();

        expect(() => table.getFeature(3)).toThrow(RangeError);
        expect(() => table.getFeature(-1)).toThrow(RangeError);
    });
});
