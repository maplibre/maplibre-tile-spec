import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
    compareWithTolerance,
    expectUnsupported,
    getTestCases,
    writeActualOutput,
} from "../../../test/synthetic/synthetic-test-utils/index.ts";
import FeatureTable from "../vector/featureTable.ts";
import { featureTablesToFeatureCollection } from "../vector/featureTablesToGeoJson.ts";
import { createConstGeometryVector } from "../vector/geometry/constGeometryVector.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { decodeLayer02, decodeLayerHeader02, type Layer02 } from "./layerDecoder.ts";
import { encodeLayer02 } from "./layerEncoder.ts";
import { decodePredictedHeader02 } from "./predictedDecoder.ts";
import { decodeStream02, StreamFamily02 } from "./streamDecoder.ts";
import { bitsOf, readSynthetic, V2_SYNTHETICS, v2LayerBodies } from "./v2TestUtils.ts";

const SUPPORTED = new Set(["extent_nibble_15", "mix_2_pt_pt", "point", "points_run_aligned"]);

const UNSUPPORTED = [
    "0x01",
    "0x01-rust",
    ...readdirSync(V2_SYNTHETICS)
        .filter((file) => file.endsWith(".mlt"))
        .map((file) => file.replace(/\.mlt$/, ""))
        .filter((name) => !SUPPORTED.has(name))
        .map((name) => `0x02/${name}`),
];

describe("MLT v2 decoder - synthetic tests", () => {
    expect.addEqualityTesters([compareWithTolerance]);
    const testCases = getTestCases(UNSUPPORTED);
    for (const { name, content, fileName } of testCases.active) {
        it(name, async () => {
            const actual = await decodeV2(fileName);
            writeActualOutput(fileName, actual);
            expect(actual).toEqual(content);
        });
    }

    for (const { name, content, fileName } of testCases.skipped) {
        it(`${name} (unsupported)`, () => expectUnsupported(() => decodeV2(fileName), content));
    }
});

describe("MLT v2 encoder - synthetic round trips", () => {
    it.each([...SUPPORTED])("writes the layers of %s back byte for byte", (name) => {
        const bodies = v2LayerBodies(readSynthetic(`${name}.mlt`));
        expect(bodies.map(reencode)).toEqual(bodies);
    });
});

function reencode(body: Uint8Array): Uint8Array {
    const { header, sharedPresence, geometry } = decodeLayer02(body);
    return encodeLayer02(header, geometry, predictedHeaderOf(body), sharedPresence.map(bitsOf));
}

function predictedHeaderOf(body: Uint8Array) {
    const { header, rest } = decodeLayerHeader02(body);
    const { payload } = decodeStream02(rest, new IntWrapper(0), StreamFamily02.Vertex, header.featureCount);
    return decodePredictedHeader02(payload[0]);
}

async function decodeV2(mltFilePath: string) {
    const tile = new Uint8Array(await readFile(mltFilePath));
    const tables = v2LayerBodies(tile).map((body) => toFeatureTable(decodeLayer02(body)));
    return featureTablesToFeatureCollection(tables) as unknown as Record<string, unknown>;
}

function toFeatureTable({ header, geometry }: Layer02): FeatureTable {
    if (header.uniformGeometryType !== GEOMETRY_TYPE.POINT) {
        throw new Error("Only v2 layers of uniform Point features map to a FeatureTable so far");
    }
    const vector = createConstGeometryVector(
        header.featureCount,
        GEOMETRY_TYPE.POINT,
        {},
        undefined,
        geometry.vertices,
    );
    return new FeatureTable(header.name, vector, undefined, [], header.extent);
}
