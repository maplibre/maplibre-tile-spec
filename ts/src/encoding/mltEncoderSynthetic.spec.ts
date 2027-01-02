import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { compareWithTolerance, getV1TestCases } from "../../../test/synthetic/synthetic-test-utils/index.ts";
import decodeTile from "../mltDecoder.ts";
import { featureTablesToFeatureCollection, getGeometry } from "../vector/featureTablesToGeoJson.ts";
import type FeatureTable from "../vector/featureTable.ts";
import { encodeTile, type Feature, type FeatureGeometry, type Layer, type PropertyValue } from "./mltEncoder.ts";

/**
 * Fixtures that cannot survive this round trip. Each is checked below to still *fail*, so an entry
 * that starts working fails the suite until it is removed from this list.
 */
const UNSUPPORTED: string[] = [];

/** Fixtures that cannot survive the round trip through a v2 layer, checked the same way as {@link UNSUPPORTED}. */
const UNSUPPORTED_V2: string[] = [
    "0x01/extent_1073741824",
    "0x01/extent_32",
    "0x01/extent_buf_1073741824",
    "0x01/extent_buf_32",
    // Two layers share a name, which v1 allows and v2 does not.
    "0x01-rust/duplicate_layer_names",
    "0x01-rust/unknown_tag_between_layers",
];

/**
 * Decodes each synthetic `.mlt`, re-encodes what came out, and checks the result still decodes to
 * the fixture's expected GeoJSON.
 *
 * The reference tile is the input rather than the expected JSON, so values reach the encoder with
 * the types they really have - 64-bit ids stay BigInt instead of being rounded through a JSON
 * double. Only the final comparison goes via GeoJSON. The byte layout is free to differ from the
 * reference: this encoder writes plain streams where the reference uses dictionaries, FastPFOR and
 * the like.
 */
describe("encodeTile - synthetic fixtures round trip", () => {
    expect.addEqualityTesters([compareWithTolerance]);
    const { active, skipped } = getV1TestCases(UNSUPPORTED);

    for (const { name, content, fileName } of active) {
        it(name, async () => {
            const actual = await reEncode(fileName);
            expect(actual).toEqual(normalise(content as GeoJSON.FeatureCollection));
        });
    }

    for (const { name, content, fileName } of skipped) {
        it(`${name} (unsupported)`, async () => {
            let actual: GeoJSON.FeatureCollection | undefined;
            try {
                actual = await reEncode(fileName);
            } catch {
                return;
            }
            expect(actual, "round-tripped cleanly - remove it from the exclusion list").not.toEqual(
                normalise(content as GeoJSON.FeatureCollection),
            );
        });
    }
});

describe("encodeTile - synthetic fixtures round trip through v2 layers", () => {
    expect.addEqualityTesters([compareWithTolerance]);
    const { active, skipped } = getV1TestCases(UNSUPPORTED_V2);

    for (const { name, content, fileName } of active.filter(({ content }) => !hasNestedProperties(content))) {
        it(name, async () => {
            const actual = await reEncode(fileName, 2);
            expect(actual).toEqual(normalise(content as GeoJSON.FeatureCollection));
        });
    }

    for (const { name, content, fileName } of skipped) {
        it(`${name} (unsupported)`, async () => {
            let actual: GeoJSON.FeatureCollection | undefined;
            try {
                actual = await reEncode(fileName, 2);
            } catch {
                return;
            }
            expect(actual, "round-tripped cleanly - remove it from the exclusion list").not.toEqual(
                normalise(content as GeoJSON.FeatureCollection),
            );
        });
    }
});

/** Whether any feature has an object or a list as a property. */
function hasNestedProperties(content: object): boolean {
    const { features } = content as GeoJSON.FeatureCollection;
    return features.some(({ properties }) =>
        Object.values(properties ?? {}).some((value) => typeof value === "object" && value !== null),
    );
}

/** Reads a reference tile, re-encodes what it decodes to as layers of `version`, and decodes that back to GeoJSON. */
async function reEncode(mltFile: string, version: 1 | 2 = 1): Promise<GeoJSON.FeatureCollection> {
    const reference = decodeTile(new Uint8Array(await readFile(mltFile)), undefined, false);
    const encoded = encodeTile(toLayers(reference), { version });
    return featureTablesToFeatureCollection(decodeTile(encoded, undefined, false));
}

/** Turns decoded feature tables back into the layer shape the encoder takes. */
function toLayers(featureTables: FeatureTable[]): Layer[] {
    return featureTables.map((table) => ({
        name: table.name,
        extent: table.extent,
        features: table.getFeatures().map((feature) => {
            const encoded: Feature = {
                geometry: getGeometry(feature.geometry) as FeatureGeometry,
                properties: feature.properties as Record<string, PropertyValue>,
            };
            if (feature.id !== undefined && feature.id !== null) encoded.id = feature.id;
            return encoded;
        }),
    }));
}

/** Property order and key order are not preserved by encoding, so compare a canonical form. */
function normalise(collection: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection {
    return {
        type: "FeatureCollection",
        features: collection.features.map((feature) => {
            const normalised: GeoJSON.Feature = {
                type: "Feature",
                geometry: feature.geometry,
                properties: Object.fromEntries(
                    Object.entries(feature.properties ?? {}).filter(([, value]) => value !== null),
                ),
            };
            if (feature.id !== undefined) normalised.id = feature.id;
            return normalised;
        }),
    };
}
