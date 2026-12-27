import assert from "node:assert/strict";
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { parse, join } from "node:path";
import { VectorTile, type VectorTileFeature } from "@mapbox/vector-tile";
import { PbfReader } from "pbf";

import { type FeatureTable, type Feature, decodeTile, encodeTile } from "./index.ts";
import path from "node:path";
import fs from "node:fs";

const ITERATOR_TILE = path.resolve(__dirname, "../../test/expected/0x01/simple/multiline-boolean.mlt");
const V2_TILE = path.resolve(__dirname, "../../test/synthetic/0x02/extent_32768.mlt");
const V2_LINE_TILE = path.resolve(__dirname, "../../test/synthetic/0x02/line.mlt");
const V2_LONG_IDS_TILE = path.resolve(__dirname, "../../test/synthetic/0x02/ids64_opt.mlt");
const V2_NESTED_TILE = path.resolve(__dirname, "../../test/synthetic/0x02/nested_struct_types.mlt");

describe("MLT Decoder - MVT comparison for SIMPLE tiles", () => {
    const simpleMltTileDir = "../test/expected/0x01/simple";
    const simpleMvtTileDir = "../test/fixtures/simple";
    testTiles(simpleMltTileDir, simpleMvtTileDir);
});

describe("MLT Decoder - MVT comparison for Amazon tiles", () => {
    const amazonMltTileDir = "../test/expected/0x01/amazon";
    const amazonMvtTileDir = "../test/fixtures/amazon";
    testTiles(amazonMltTileDir, amazonMvtTileDir);
});

describe("MLT Decoder - MVT comparison for OMT tiles", () => {
    const omtMltTileDir = "../test/expected/0x01/omt";
    const omtMvtTileDir = "../test/fixtures/omt";
    testTiles(omtMltTileDir, omtMvtTileDir);
}, 150000);

describe("MLT Decoder - MVT comparison for Bing tiles", () => {
    const bingMltTileDir = "../test/expected/0x01/bing";
    const bingMvtTileDir = "../test/fixtures/bing";
    testTiles(bingMltTileDir, bingMvtTileDir);
}, 150000);

describe("MLT Decoder - v2 layers", () => {
    it("decodes v1 and v2 layers side by side, in tile order", () => {
        const v1 = new Uint8Array(fs.readFileSync(ITERATOR_TILE));
        const v2 = new Uint8Array(fs.readFileSync(V2_TILE));
        const mixed = new Uint8Array([...v1, ...v2, ...v1]);

        const v1Tables = decodeTile(v1);
        const v2Tables = decodeTile(v2);
        expect(v2Tables.length).toBeGreaterThan(0);
        assert.deepEqual(decodeTile(mixed), [...v1Tables, ...v2Tables, ...v1Tables]);
    });

    it("scales and clamps the coordinates of a v2 layer to the requested extent", () => {
        const line = new Uint8Array(fs.readFileSync(V2_LINE_TILE)); // extent 64
        const [table] = decodeTile(line, { extent: 128, min: 0, max: 128 });
        expect(table.getFeature(0).geometry.coordinates).toEqual([
            [
                { x: 22, y: 104 },
                { x: 128, y: 128 },
                { x: 122, y: 44 },
            ],
        ]);
    });

    it("gives the 64-bit ids of a v2 layer as numbers by default", () => {
        const [table] = decodeTile(fs.readFileSync(V2_LONG_IDS_TILE));
        expect(table.getFeatures().map((feature) => feature.id)).toEqual([undefined, 9234567890, 101, 105, 106]);
    });

    it("gives the 64-bit ids of a v2 layer as bigints when they may exceed the safe integer range", () => {
        const [table] = decodeTile(fs.readFileSync(V2_LONG_IDS_TILE), undefined, false);
        expect(table.getFeatures().map((feature) => feature.id)).toEqual([undefined, 9234567890n, 101n, 105n, 106n]);
    });

    it("gives the nested 64-bit integers of a v2 layer as bigints by default", () => {
        const [table] = decodeTile(fs.readFileSync(V2_NESTED_TILE));
        expect(table.getFeature(1).properties.obj).toMatchObject({ i64: 0n, u64: 5000000000n });
    });

    it("gives the nested 64-bit integers of a v2 layer as numbers when asked to", () => {
        const [table] = decodeTile(fs.readFileSync(V2_NESTED_TILE), undefined, true, true);
        expect(table.getFeature(1).properties.obj).toMatchObject({ i64: 0, u64: 5000000000 });
    });
});

describe("MLT Decoder - 64-bit integer properties", () => {
    const tile = encodeTile([
        {
            name: "layer",
            features: [
                {
                    geometry: { type: "Point", coordinates: [0, 0] },
                    properties: { population: 2 ** 40, meta: { count: 3, area: 2 ** 40, ranks: [2 ** 40] } },
                },
            ],
        },
    ]);

    it("gives them as bigints by default", () => {
        const [table] = decodeTile(tile);
        expect(table.getFeature(0).properties).toEqual({
            population: 2n ** 40n,
            meta: { count: 3n, area: 2n ** 40n, ranks: [2n ** 40n] },
        });
    });

    it("gives them as numbers, nested ones included, when asked to", () => {
        const [table] = decodeTile(tile, undefined, true, true);
        expect(table.getFeature(0).properties).toEqual({
            population: 2 ** 40,
            meta: { count: 3, area: 2 ** 40, ranks: [2 ** 40] },
        });
    });
});

describe("FeatureTable", () => {
    it("should iterate through features correctly", () => {
        const bytes = new Uint8Array(fs.readFileSync(ITERATOR_TILE));
        const featureTables = decodeTile(bytes);

        const table = featureTables[0];

        assert.equal(table.name, "layer");
        assert.equal(table.extent, 4096);

        let featureCount = 0;
        for (const feature of table.getFeatures()) {
            assert.ok(feature.geometry);
            assert.ok(Array.isArray(feature.geometry.coordinates));
            assert.ok(feature.geometry.coordinates.length > 0);
            assert.equal(typeof feature.geometry.type, "number");

            featureCount++;
        }
        assert.equal(featureCount, table.numFeatures);
    });
});

function testTiles(mltSearchDir: string, mvtSearchDir: string) {
    const mltFileNames = readdirSync(mltSearchDir)
        .filter((file) => parse(file).ext === ".mlt")
        .map((file) => parse(file).name);
    for (const fileName of mltFileNames) {
        it(`should compare ${fileName} tile`, () => {
            const mltFileName = `${fileName}.mlt`;
            const mltPath = join(mltSearchDir, mltFileName);
            const mvtPath = join(mvtSearchDir, `${fileName}.mvt`);

            const encodedMvt = readFileSync(mvtPath);
            const encodedMlt = readFileSync(mltPath);
            const buf = new PbfReader(encodedMvt);
            const decodedMvt = new VectorTile(buf);

            const decodedMlt = decodeTile(encodedMlt, undefined, true);
            comparePlainGeometryEncodedTile(decodedMlt, decodedMvt);
        });
    }
}

function removeEmptyStrings(mvtProperties: Record<string, any>) {
    for (const key of Object.keys(mvtProperties)) {
        const value = mvtProperties[key];
        if (typeof value === "string" && !value.length) {
            delete mvtProperties[key];
        }
    }
}

function comparePlainGeometryEncodedTile(mlt: FeatureTable[], mvt: VectorTile) {
    for (const featureTable of mlt) {
        const layer = mvt.layers[featureTable.name];

        // Use getFeatures() instead of iterator (like C++ and Java implementations)
        const mltFeatures = featureTable.getFeatures();

        assert.equal(mltFeatures.length, layer.length);

        for (let j = 0; j < layer.length; j++) {
            const mvtFeature = layer.feature(j);
            const mltFeature = mltFeatures[j];

            compareId(mltFeature, mvtFeature, true);

            const mltGeometry = mltFeature.geometry?.coordinates;
            const mvtGeometry = mvtFeature.loadGeometry();
            assert.deepEqual(mltGeometry, mvtGeometry);

            const mltProperties = mltFeature.properties;
            // vector-tile v3 returns a null-prototype object; copy to a plain object so
            // assert.deepEqual's prototype check passes.
            const mvtProperties = { ...mvtFeature.properties };
            transformPropertyNames(mltProperties);
            transformPropertyNames(mvtProperties);
            convertBigIntPropertyValues(mltProperties);
            //TODO: fix -> since a change in the java converter shared dictionary encoding empty strings are not
            //encoded anymore
            removeEmptyStrings(mvtProperties);
            removeEmptyStrings(mltProperties);
            assert.deepEqual(mltProperties, mvtProperties);
        }
    }
}

function compareId(mltFeature: Feature, mvtFeature: VectorTileFeature, idWithinMaxSafeInteger: boolean) {
    if (!mvtFeature.id) {
        /* Java MVT library in the MVT converter decodes zero for undefined ids */
        /* The Rust encoder writes no id column when the MVT has none, which decodes to undefined */
        assert.ok(mltFeature.id === 0 || mltFeature.id === null || mltFeature.id === undefined || mltFeature.id === 0n);
    } else {
        const mltFeatureId = mltFeature.id;
        /* For const and sequence vectors the decoder can return bigint compared to the vector-tile-js library */
        const actualId =
            idWithinMaxSafeInteger && typeof mltFeatureId !== "bigint" ? mltFeatureId : Number(mltFeatureId);
        /*
         * The id check can fail for two known reasons:
         * - The java-vector-tile library used in the Java converter returns negative integers for the
         *   unoptimized tileset in some tiles
         * - The vector-tile-js library is using number types for the id so there can only be stored
         *   values up to 53 bits without loss of precision
         **/
        if (mltFeatureId < 0 || mltFeatureId > Number.MAX_SAFE_INTEGER) {
            /* Expected to fail in some/most cases */
            try {
                assert.equal(actualId, mvtFeature.id);
            } catch (_e) {
                //console.info("id mismatch", featureTableName, mltFeatureId, mvtFeature.id);
            }
            return;
        }

        if (!Number.isSafeInteger(mvtFeature.id)) {
            return;
        }

        assert.equal(actualId, mvtFeature.id);
    }
}

/* Change bigint to number for comparison with MVT */
function convertBigIntPropertyValues(mltProperties: Record<string, any>) {
    for (const key of Object.keys(mltProperties)) {
        if (typeof mltProperties[key] === "bigint") {
            mltProperties[key] = Number(mltProperties[key]);
        }
    }
}

function transformPropertyNames(properties: Record<string, any>) {
    const propertyNames = Object.keys(properties);
    for (let k = 0; k < propertyNames.length; k++) {
        const key = propertyNames[k];

        let newKey = key;
        /* rename the property names which are separated with : in mlt to match _ in omt mvts */
        if (key.startsWith("name") && key.includes(":")) {
            newKey = (key as any).replaceAll(":", "_");
            properties[newKey] = properties[key];
            delete properties[key];
        }

        /* Currently id is not supported as a property name in a FeatureTable,
         *  so this quick workaround is implemented */
        if (newKey === "_id") {
            properties.id = properties[newKey];
            delete properties[newKey];
        }
    }
}
