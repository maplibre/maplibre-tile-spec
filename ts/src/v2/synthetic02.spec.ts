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
import { createFlatGeometryVector } from "../vector/geometry/flatGeometryVector.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import type { GeometryEncoding02 } from "./geometryEncoder.ts";
import { LAYOUT_LEVELS } from "./geometryLayout.ts";
import { decodeLayer02, decodeLayerHeader02, type Layer02 } from "./layerDecoder.ts";
import { encodeLayer02 } from "./layerEncoder.ts";
import { decodePredictedHeader02 } from "./predictedDecoder.ts";
import { decodeStream02, Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { bitsOf, readSynthetic, V2_SYNTHETICS, v2LayerBodies } from "./v2TestUtils.ts";

const SUPPORTED = new Set([
    "coordinates_outside_extent",
    "empty_line_alone",
    "empty_line_alone_run_aligned",
    "empty_line_mid_line",
    "empty_line_own_after",
    "empty_line_own_around",
    "empty_line_own_before",
    "empty_mline_alone",
    "empty_mline_alone_run_aligned",
    "empty_mline_gap_alone",
    "empty_mline_own_after",
    "empty_mline_own_around",
    "empty_mline_own_before",
    "empty_mpoly_own_after",
    "empty_mpoly_own_before",
    "empty_mpt_alone",
    "empty_mpt_alone_run_aligned",
    "empty_mpt_own_after",
    "empty_mpt_own_around",
    "empty_mpt_own_before",
    "empty_poly_alone",
    "empty_poly_alone_run_aligned",
    "empty_poly_gap_alone",
    "empty_poly_mid_poly",
    "empty_poly_own_after",
    "empty_poly_own_around",
    "empty_poly_own_before",
    "extent_131072",
    "extent_32768",
    "extent_4096",
    "extent_512",
    "extent_buf_131072",
    "extent_buf_32768",
    "extent_buf_4096",
    "extent_buf_512",
    "extent_nibble_15",
    "line",
    "line_diagonal_predicted",
    "line_jump_x_predicted",
    "line_morton_curve_no_morton",
    "line_wandering_predicted",
    "line_zero_length",
    "mix_2_line_line",
    "mix_2_mline_mline",
    "mix_2_mpt_mpt",
    "mix_2_poly_poly",
    "mix_2_poly_polyh",
    "mix_2_polyh_polyh",
    "mix_2_pt_pt",
    "mix_3_poly_polyh_poly",
    "multiline",
    "multipoint",
    "point",
    "points_run_aligned",
    "poly",
    "poly_collinear",
    "poly_collinear_fpf",
    "poly_fpf",
    "poly_hole",
    "poly_hole_fpf",
    "poly_hole_touching",
    "poly_hole_touching_fpf",
    "poly_morton_ring_no_morton",
    "poly_self_intersect",
    "poly_self_intersect_fpf",
    "poly_shared_wall_predicted",
    "vertex_delta_wraps",
]);

const GROUPED_BY_WINDING_IN_GEOJSON = ["empty_mpoly_gap_alone"];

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
    it.each([...SUPPORTED, ...GROUPED_BY_WINDING_IN_GEOJSON])("writes the layers of %s back byte for byte", (name) => {
        const bodies = v2LayerBodies(readSynthetic(`${name}.mlt`));
        expect(bodies.map(reencode)).toEqual(bodies);
    });
});

function reencode(body: Uint8Array): Uint8Array {
    const { header, sharedPresence, geometry } = decodeLayer02(body);
    return encodeLayer02(header, geometry, geometryEncodingOf(body), sharedPresence.map(bitsOf));
}

function geometryEncodingOf(body: Uint8Array): GeometryEncoding02 {
    const { header, rest } = decodeLayerHeader02(body);
    const offset = new IntWrapper(0);
    const lengthStreams = LAYOUT_LEVELS[header.geometryLayout].map(
        () => decodeStream02(rest, offset, StreamFamily02.Int32, header.featureCount).header,
    );
    const { payload } = decodeStream02(rest, offset, StreamFamily02.Vertex, header.featureCount);
    const first = lengthStreams[0];
    return {
        predicted: decodePredictedHeader02(payload[0]),
        lengths: first !== undefined && "physical" in first ? first.physical : Physical02.VarInt,
    };
}

async function decodeV2(mltFilePath: string) {
    const tile = new Uint8Array(await readFile(mltFilePath));
    const tables = v2LayerBodies(tile).map((body) => toFeatureTable(decodeLayer02(body)));
    return featureTablesToFeatureCollection(tables) as unknown as Record<string, unknown>;
}

function toFeatureTable({ header, geometry }: Layer02): FeatureTable {
    const vector = createFlatGeometryVector(Uint32Array.from(geometry.types), geometry, undefined, geometry.vertices);
    return new FeatureTable(header.name, vector, undefined, [], header.extent);
}
