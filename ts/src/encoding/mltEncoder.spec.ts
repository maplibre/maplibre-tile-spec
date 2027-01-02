import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { VectorTile } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";
import decodeTile from "../mltDecoder.ts";
import { getGeometry } from "../vector/featureTablesToGeoJson.ts";
import {
    encodeTile,
    encodeVectorTile,
    type EncodeOptions,
    type Feature,
    type FeatureGeometry,
    type Layer,
    type VectorTileLike,
} from "./mltEncoder.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { StringDictionaryVector } from "../vector/dictionary/stringDictionaryVector.ts";
import { StringFlatVector } from "../vector/flat/stringFlatVector.ts";

/** Encodes one layer, decodes it again, and returns the features in a comparable plain shape. */
function roundTrip(features: Feature[], options: EncodeOptions = {}, extent = 4096) {
    const tile = encodeTile([{ name: "layer", features, extent }], options);
    const tables = decodeTile(tile, undefined, false);

    expect(tables).toHaveLength(1);
    expect(tables[0].name).toBe("layer");
    expect(tables[0].extent).toBe(extent);

    return tables[0].getFeatures().map((feature) => ({
        id: feature.id,
        type: feature.geometry.type,
        coordinates: feature.geometry.coordinates.map((ring) => ring.map((point) => [point.x, point.y])),
        properties: feature.properties,
    }));
}

describe("encodeTile - geometry", () => {
    it("round-trips a point", () => {
        const [decoded] = roundTrip([{ geometry: { type: "Point", coordinates: [3, 9] } }]);
        expect(decoded.type).toBe(GEOMETRY_TYPE.POINT);
        expect(decoded.coordinates).toEqual([[[3, 9]]]);
    });

    it("round-trips several points", () => {
        const decoded = roundTrip([
            { geometry: { type: "Point", coordinates: [1, 2] } },
            { geometry: { type: "Point", coordinates: [-3, 4] } },
        ]);
        expect(decoded.map((feature) => feature.coordinates)).toEqual([[[[1, 2]]], [[[-3, 4]]]]);
    });

    it("round-trips a multi-point", () => {
        const geometry: FeatureGeometry = {
            type: "MultiPoint",
            coordinates: [
                [1, 2],
                [3, 4],
            ],
        };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.type).toBe(GEOMETRY_TYPE.MULTIPOINT);
        expect(decoded.coordinates).toEqual([[[1, 2]], [[3, 4]]]);
    });

    it("rounds fractional coordinates to the nearest whole unit", () => {
        const geometry: FeatureGeometry = {
            type: "LineString",
            coordinates: [
                [0.6, -0.7],
                [2.4, 3.5],
            ],
        };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.coordinates).toEqual([
            [
                [1, -1],
                [2, 4],
            ],
        ]);
    });

    it("round-trips a line string", () => {
        const geometry: FeatureGeometry = {
            type: "LineString",
            coordinates: [
                [0, 0],
                [5, 5],
                [10, 0],
            ],
        };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.type).toBe(GEOMETRY_TYPE.LINESTRING);
        expect(decoded.coordinates).toEqual([
            [
                [0, 0],
                [5, 5],
                [10, 0],
            ],
        ]);
    });

    it("round-trips a multi-line string", () => {
        const geometry: FeatureGeometry = {
            type: "MultiLineString",
            coordinates: [
                [
                    [0, 0],
                    [1, 1],
                ],
                [
                    [2, 2],
                    [3, 3],
                    [4, 4],
                ],
            ],
        };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.type).toBe(GEOMETRY_TYPE.MULTILINESTRING);
        expect(decoded.coordinates).toEqual(geometry.coordinates);
    });

    it("round-trips a polygon, closing the ring", () => {
        const geometry: FeatureGeometry = {
            type: "Polygon",
            coordinates: [
                [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                    [0, 0],
                ],
            ],
        };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.type).toBe(GEOMETRY_TYPE.POLYGON);
        expect(decoded.coordinates).toEqual([
            [
                [0, 0],
                [10, 0],
                [10, 10],
                [0, 0],
            ],
        ]);
    });

    it("round-trips a polygon with a hole", () => {
        const geometry: FeatureGeometry = {
            type: "Polygon",
            coordinates: [
                [
                    [0, 0],
                    [10, 0],
                    [10, 10],
                    [0, 10],
                ],
                [
                    [2, 2],
                    [4, 2],
                    [4, 4],
                ],
            ],
        };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.coordinates).toHaveLength(2);
        expect(decoded.coordinates[0]).toHaveLength(5);
        expect(decoded.coordinates[1]).toHaveLength(4);
    });

    it("round-trips a multi-polygon whose rings differ in size", () => {
        const geometry: FeatureGeometry = {
            type: "MultiPolygon",
            coordinates: [
                [
                    [
                        [0, 0],
                        [10, 0],
                        [10, 10],
                        [0, 10],
                    ],
                    [
                        [2, 2],
                        [4, 2],
                        [4, 4],
                    ],
                ],
                [
                    [
                        [20, 20],
                        [22, 20],
                        [20, 22],
                    ],
                ],
            ],
        };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.type).toBe(GEOMETRY_TYPE.MULTIPOLYGON);
        expect(decoded.coordinates.map((ring) => ring.length)).toEqual([5, 4, 4]);
    });

    it("leaves a degenerate ring alone rather than trying to open it", () => {
        const geometry: FeatureGeometry = { type: "Polygon", coordinates: [[[7, 8]]] };
        const [decoded] = roundTrip([{ geometry }]);
        expect(decoded.coordinates[0][0]).toEqual([7, 8]);
    });

    it("round-trips features of mixed geometry types in one layer", () => {
        const decoded = roundTrip([
            { geometry: { type: "Point", coordinates: [1, 2] } },
            {
                geometry: {
                    type: "LineString",
                    coordinates: [
                        [3, 4],
                        [5, 6],
                    ],
                },
            },
        ]);
        expect(decoded.map((feature) => feature.type)).toEqual([GEOMETRY_TYPE.POINT, GEOMETRY_TYPE.LINESTRING]);
        expect(decoded[0].coordinates).toEqual([[[1, 2]]]);
        expect(decoded[1].coordinates).toEqual([
            [
                [3, 4],
                [5, 6],
            ],
        ]);
    });
});

describe("encodeTile - ids and properties", () => {
    const point: FeatureGeometry = { type: "Point", coordinates: [0, 0] };

    it("round-trips feature ids", () => {
        const decoded = roundTrip([
            { id: 7, geometry: point },
            { id: 9, geometry: point },
        ]);
        expect(decoded.map((feature) => feature.id)).toEqual([7, 9]);
    });

    it("round-trips string properties", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { name: "alpha" } },
            { geometry: point, properties: { name: "beta" } },
        ]);
        expect(decoded.map((feature) => feature.properties.name)).toEqual(["alpha", "beta"]);
    });

    it("writes the string columns named in stringEncodings as dictionaries, and leaves the others as they are", () => {
        const features: Feature[] = ["alpha", null, "beta", "alpha"].map((name, rank) => ({
            geometry: point,
            properties: { name, kind: "city", rank },
        }));
        const stringEncodings = { name: "dictionary", rank: "dictionary" } as const;
        const table = decodeTile(encodeTile([{ name: "layer", features }], { stringEncodings }), undefined, false)[0];
        const rows = [0, 1, 2, 3];

        const names = table.getPropertyVector("name");
        expect(names).toBeInstanceOf(StringDictionaryVector);
        expect(rows.map((row) => names.getValue(row))).toEqual(["alpha", null, "beta", "alpha"]);
        expect(table.getPropertyVector("kind")).toBeInstanceOf(StringFlatVector);
        expect(rows.map((row) => table.getPropertyVector("rank").getValue(row))).toEqual(rows);
    });

    it("writes every string column as a dictionary when stringEncodings is one encoding", () => {
        const features: Feature[] = ["alpha", "beta", "alpha"].map((name) => ({
            geometry: point,
            properties: { name, kind: "city" },
        }));
        const tile = encodeTile([{ name: "layer", features }], { stringEncodings: "dictionary" });
        const table = decodeTile(tile, undefined, false)[0];

        const names = table.getPropertyVector("name");
        expect(names).toBeInstanceOf(StringDictionaryVector);
        expect([0, 1, 2].map((row) => names.getValue(row))).toEqual(["alpha", "beta", "alpha"]);
        expect(table.getPropertyVector("kind")).toBeInstanceOf(StringDictionaryVector);
    });

    it("round-trips integer properties", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { count: 1 } },
            { geometry: point, properties: { count: -2147483648 } },
        ]);
        expect(decoded.map((feature) => feature.properties.count)).toEqual([1, -2147483648]);
    });

    it("round-trips double properties", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { ratio: 1.5 } },
            { geometry: point, properties: { ratio: -0.25 } },
        ]);
        expect(decoded.map((feature) => feature.properties.ratio)).toEqual([1.5, -0.25]);
    });

    it("round-trips boolean properties", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { open: true } },
            { geometry: point, properties: { open: false } },
        ]);
        expect(decoded.map((feature) => feature.properties.open)).toEqual([true, false]);
    });

    it("round-trips 64-bit integer properties", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { big: 2n ** 40n } },
            { geometry: point, properties: { big: -(2n ** 40n) } },
        ]);
        expect(decoded.map((feature) => feature.properties.big)).toEqual([2n ** 40n, -(2n ** 40n)]);
    });

    it("round-trips a float column when the type is given", () => {
        const decoded = roundTrip(
            [
                { geometry: point, properties: { ratio: 1.5 } },
                { geometry: point, properties: { ratio: -2.25 } },
            ],
            { propertyTypes: { ratio: "float" } },
        );
        expect(decoded.map((feature) => feature.properties.ratio)).toEqual([1.5, -2.25]);
    });

    it("omits a property that is absent for a feature", () => {
        const decoded = roundTrip([{ geometry: point, properties: { name: "alpha" } }, { geometry: point }]);
        expect(decoded[0].properties.name).toBe("alpha");
        expect(decoded[1].properties.name).toBeUndefined();
    });

    it("omits a property named after an object built-in from a feature without it", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { constructor: "Eiffel" } },
            { geometry: point, properties: { name: "bridge" } },
        ]);
        expect(decoded.map((feature) => feature.properties)).toEqual([{ constructor: "Eiffel" }, { name: "bridge" }]);
    });

    it("infers the type of a property named after an object built-in when propertyTypes does not name it", () => {
        const properties = { constructor: "Eiffel", ratio: 0.5 };
        const [decoded] = roundTrip([{ geometry: point, properties }], { propertyTypes: { ratio: "float" } });
        expect(decoded.properties).toEqual(properties);
    });

    it("round-trips several property columns at once", () => {
        const decoded = roundTrip([{ geometry: point, properties: { name: "alpha", count: 3, open: true } }]);
        expect(decoded[0].properties).toMatchObject({ name: "alpha", count: 3, open: true });
    });

    it("round-trips a property column that is null for every feature", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { note: null } },
            { geometry: point, properties: { note: null } },
        ]);
        expect(decoded.every((feature) => feature.properties.note === undefined)).toBe(true);
    });

    it("keeps every value of a property column that mixes value types", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { mixed: "a" } },
            { geometry: point, properties: { mixed: 1 } },
            { geometry: point, properties: { mixed: true } },
        ]);
        expect(decoded.map((feature) => feature.properties.mixed)).toEqual(["a", 1, true]);
    });
});

describe("encodeTile - nested properties", () => {
    const point: FeatureGeometry = { type: "Point", coordinates: [0, 0] };

    it("round-trips a map", () => {
        const decoded = roundTrip([{ geometry: point, properties: { nested: { a: "b", c: 1 } } }]);
        expect(decoded[0].properties.nested).toEqual({ a: "b", c: 1 });
    });

    it("round-trips a list", () => {
        const decoded = roundTrip([{ geometry: point, properties: { nested: ["a", 1, true] } }]);
        expect(decoded[0].properties.nested).toEqual(["a", 1, true]);
    });

    it("round-trips maps and lists nested in each other", () => {
        const value = { a: [1, { b: ["c", { d: 2.5 }] }] };
        const decoded = roundTrip([{ geometry: point, properties: { nested: value } }]);
        expect(decoded[0].properties.nested).toEqual(value);
    });

    it("takes a scalar as a whole feature value, so root shapes can differ per feature", () => {
        const decoded = roundTrip([
            { geometry: point, properties: { nested: "a" } },
            { geometry: point, properties: { nested: 1 } },
            { geometry: point, properties: { nested: { b: "c" } } },
            { geometry: point, properties: { nested: ["d"] } },
        ]);
        expect(decoded.map((feature) => feature.properties.nested)).toEqual(["a", 1, { b: "c" }, ["d"]]);
    });

    it("omits a nested property that is absent for a feature", () => {
        const decoded = roundTrip([{ geometry: point, properties: { nested: { a: "b" } } }, { geometry: point }]);
        expect(decoded[0].properties.nested).toEqual({ a: "b" });
        expect(decoded[1].properties.nested).toBeUndefined();
    });

    it("keeps an empty map apart from an absent value", () => {
        const decoded = roundTrip([{ geometry: point, properties: { nested: {} } }, { geometry: point }]);
        expect(decoded[0].properties.nested).toEqual({});
        expect(decoded[1].properties.nested).toBeUndefined();
    });

    it("writes a signed and an unsigned dictionary when the values need both", () => {
        const decoded = roundTrip([{ geometry: point, properties: { nested: [-2, 2n ** 63n] } }]);
        expect(decoded[0].properties.nested).toEqual([-2, 2n ** 63n]);
    });

    it("writes single-precision floats when asked to", () => {
        const decoded = roundTrip([{ geometry: point, properties: { nested: [1.5, -2.25] } }], {
            mapOptions: { singlePrecisionFloats: true },
        });
        expect(decoded[0].properties.nested).toEqual([1.5, -2.25]);
    });

    it("keeps a column nested when the type is pinned, so its features may differ in type", () => {
        const decoded = roundTrip(
            [
                { geometry: point, properties: { mixed: "a" } },
                { geometry: point, properties: { mixed: 1 } },
            ],
            { propertyTypes: { mixed: "map" } },
        );
        expect(decoded.map((feature) => feature.properties.mixed)).toEqual(["a", 1]);
    });

    it("rejects a null nested inside a value, which the format cannot express", () => {
        expect(() =>
            encodeTile([{ name: "layer", features: [{ geometry: point, properties: { nested: { a: null } } }] }]),
        ).toThrow(/Nested null values cannot be encoded/);
    });
});

describe("encodeTile - v2 layers", () => {
    const point: FeatureGeometry = { type: "Point", coordinates: [1, 2] };

    it("leaves a property named like a built-in of every object absent where a feature does not have it", () => {
        const decoded = roundTrip(
            [
                { geometry: point, properties: { constructor: "builder" } },
                { geometry: point, properties: {} },
            ],
            { version: 2 },
        );
        expect(decoded.map((feature) => Object.entries(feature.properties))).toEqual([
            [["constructor", "builder"]],
            [],
        ]);
    });

    it("leaves an object key named like a built-in of every object absent where an object does not have it", () => {
        const decoded = roundTrip(
            [
                { geometry: point, properties: { nested: { constructor: "builder" } } },
                { geometry: point, properties: { nested: { a: "b" } } },
            ],
            { version: 2 },
        );
        expect(decoded.map((feature) => Object.entries(feature.properties.nested))).toEqual([
            [["constructor", "builder"]],
            [["a", "b"]],
        ]);
    });

    it("keeps 64-bit integers that only an unsigned column can hold", () => {
        const decoded = roundTrip(
            [
                { geometry: point, properties: { big: 1n } },
                { geometry: point, properties: { big: 2n ** 63n } },
            ],
            { version: 2 },
        );
        expect(decoded.map((feature) => feature.properties.big)).toEqual([1n, 2n ** 63n]);
    });

    it("writes 64-bit integers that no integer type holds together as strings", () => {
        const decoded = roundTrip(
            [
                { geometry: point, properties: { big: -1n } },
                { geometry: point, properties: { big: 2n ** 63n } },
            ],
            { version: 2 },
        );
        expect(decoded.map((feature) => feature.properties.big)).toEqual(["-1", "9223372036854775808"]);
    });

    it("writes a plain string column of more strings than a function takes arguments", () => {
        const count = 200_000;
        const features = Array.from({ length: count }, (_, i) => ({ geometry: point, properties: { name: `n${i}` } }));
        const tables = decodeTile(encodeTile([{ name: "layer", features, extent: 4096 }], { version: 2 }));
        expect(tables[0].getFeatures()[count - 1].properties.name).toBe(`n${count - 1}`);
    });

    it("writes repeated strings once under the dictionary encoding", () => {
        const names = Array.from({ length: 100 }, (_, i) => `a rather long street name ${i % 2}`);
        const features = names.map((name) => ({ geometry: point, properties: { name } }));
        const layers = [{ name: "layer", features }];

        const dictionary = encodeTile(layers, { version: 2, stringEncodings: "dictionary" });

        expect(dictionary.length).toBeLessThan(encodeTile(layers, { version: 2 }).length / 5);
        const decoded = decodeTile(dictionary)[0].getFeatures();
        expect(decoded.map((feature) => feature.properties.name)).toEqual(names);
    });

    it("keeps the ids and integers of a layer long enough for FastPFOR", () => {
        const features = Array.from({ length: 1000 }, (_, i) => ({
            id: 7 * i,
            geometry: point,
            properties: { offset: 500 - i },
        }));
        const decoded = roundTrip(features, { version: 2 });
        expect(decoded.map((feature) => feature.id)).toEqual(features.map((feature) => feature.id));
        expect(decoded.map((feature) => feature.properties)).toEqual(features.map((feature) => feature.properties));
    });
});

describe("encodeTile - tiles and layers", () => {
    it("encodes several layers into one tile", () => {
        const point: FeatureGeometry = { type: "Point", coordinates: [1, 1] };
        const tile = encodeTile([
            { name: "first", features: [{ geometry: point }] },
            { name: "second", features: [{ geometry: point }] },
        ]);
        const tables = decodeTile(tile, undefined, false);

        expect(tables.map((table) => table.name)).toEqual(["first", "second"]);
    });

    it("uses the default extent when none is given", () => {
        const tile = encodeTile([{ name: "layer", features: [{ geometry: { type: "Point", coordinates: [0, 0] } }] }]);
        expect(decodeTile(tile, undefined, false)[0].extent).toBe(4096);
    });

    it("rejects two v2 layers of the same name, which every decoder has to reject", () => {
        const layer: Layer = { name: "layer", features: [{ geometry: { type: "Point", coordinates: [1, 2] } }] };
        expect(() => encodeTile([layer, layer], { version: 2 })).toThrow(
            'Layer name "layer" is already used by an earlier v2 layer',
        );
    });
});

describe("encodeVectorTile", () => {
    it("rejects two v2 layers of the same name", () => {
        const layer = { name: "layer", extent: 4096, length: 0, feature: () => undefined };
        expect(() => encodeVectorTile({ layers: { a: layer, b: layer } }, { version: 2 })).toThrow(
            'Layer name "layer" is already used by an earlier v2 layer',
        );
    });

    it("keeps the id, geometry and properties of every feature of a decoded MVT tile", () => {
        const fixtures = "../test/fixtures/simple";
        for (const file of readdirSync(fixtures).filter((name) => name.endsWith(".mvt"))) {
            const mvt = new VectorTile(new PbfReader(readFileSync(join(fixtures, file))));

            const tables = decodeTile(encodeVectorTile(mvt), undefined, true, true);

            for (const table of tables) {
                const layer = mvt.layers[table.name];
                expect(table.numFeatures, file).toBe(layer.length);
                for (let index = 0; index < layer.length; index++) {
                    const mvtFeature = layer.feature(index);
                    const feature = table.getFeature(index);
                    expect(feature.id, file).toBe(mvtFeature.id);
                    expect(feature.geometry.coordinates, file).toEqual(mvtFeature.loadGeometry());
                    expect(feature.properties, file).toEqual({ ...mvtFeature.properties });
                }
            }
        }
    });

    it("splits the rings of a polygon feature into polygons by winding", () => {
        const square = (x: number, y: number, size: number) => [
            { x, y },
            { x: x + size, y },
            { x: x + size, y: y + size },
            { x, y: y + size },
            { x, y },
        ];
        const features = [
            { type: 3, id: 1, properties: {}, loadGeometry: () => [square(0, 0, 100), square(20, 20, 10).reverse()] },
            { type: 3, id: 2, properties: {}, loadGeometry: () => [square(0, 0, 100), square(200, 200, 100)] },
        ];
        const tile: VectorTileLike = {
            layers: {
                shapes: { name: "shapes", extent: 4096, length: features.length, feature: (index) => features[index] },
            },
        };

        const [table] = decodeTile(encodeVectorTile(tile));

        const withHole = getGeometry(table.getFeature(0).geometry);
        const separate = getGeometry(table.getFeature(1).geometry);
        expect(withHole.type).toBe("Polygon");
        expect((withHole as GeoJSON.Polygon).coordinates).toHaveLength(2);
        expect(separate.type).toBe("MultiPolygon");
        expect((separate as GeoJSON.MultiPolygon).coordinates).toHaveLength(2);
    });

    it("keeps the index of a feature with no positions or of unknown type", () => {
        const features = [
            { type: 1, id: 1, properties: {}, loadGeometry: () => [[{ x: 1, y: 2 }]] },
            { type: 2, id: 2, properties: {}, loadGeometry: () => [] },
            { type: 3, id: 3, properties: {}, loadGeometry: () => [[]] },
            { type: 0, id: 4, properties: {}, loadGeometry: () => [] },
            { type: 1, id: 5, properties: {}, loadGeometry: () => [[{ x: 3.6, y: -0.6 }]] },
        ];
        const tile: VectorTileLike = {
            layers: {
                shapes: { name: "shapes", extent: 4096, length: features.length, feature: (index) => features[index] },
            },
        };

        const [table] = decodeTile(encodeVectorTile(tile));

        expect(table.getFeatures().map((feature) => [feature.id, feature.geometry.coordinates.flat().length])).toEqual([
            [1, 1],
            [2, 0],
            [3, 0],
            [4, 0],
            [5, 1],
        ]);
        expect(table.getFeature(4).geometry.coordinates[0][0]).toMatchObject({ x: 4, y: -1 });
    });
});
