import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
    compareWithTolerance,
    expectUnsupported,
    getTestCases,
    writeActualOutput,
} from "../../../test/synthetic/synthetic-test-utils/index.ts";
import { unpackNullable, unpackNullableBoolean } from "../decoding/unpackNullableUtils.ts";
import FeatureTable from "../vector/featureTable.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { BooleanFlatVector } from "../vector/flat/booleanFlatVector.ts";
import { Int32FlatVector } from "../vector/flat/int32FlatVector.ts";
import { featureTablesToFeatureCollection } from "../vector/featureTablesToGeoJson.ts";
import { createFlatGeometryVector } from "../vector/geometry/geometryVector.ts";
import type Vector from "../vector/vector.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { type BoolColumn02, type ColumnPresence02, DataType02, type IntColumn02 } from "./columns.ts";
import type { GeometryEncoding02 } from "./geometryEncoder.ts";
import { LAYOUT_LEVELS } from "./geometryLayout.ts";
import { decodeLayer02, decodeLayerHeader02, type Layer02 } from "./layerDecoder.ts";
import { encodeLayer02 } from "./layerEncoder.ts";
import { decodePredictedHeader02 } from "./predictedDecoder.ts";
import { decodeStream02, Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { bitsOf, readSynthetic, V2_SYNTHETICS, v2LayerBodies } from "./v2TestUtils.ts";

const SUPPORTED = new Set([
    "coordinates_outside_extent",
    "empty_all_forward",
    "empty_all_forward_run_aligned",
    "empty_all_reverse",
    "empty_all_reverse_run_aligned",
    "empty_all_spaced",
    "empty_all_spaced_run_aligned",
    "empty_line_alone",
    "empty_line_alone_run_aligned",
    "empty_line_first",
    "empty_line_first_run_aligned",
    "empty_line_last",
    "empty_line_mid",
    "empty_line_mid_line",
    "empty_line_mid_poly",
    "empty_line_mid_run_aligned",
    "empty_line_own_after",
    "empty_line_own_around",
    "empty_line_own_before",
    "empty_line_twice",
    "empty_mline_alone",
    "empty_mline_alone_run_aligned",
    "empty_mline_first",
    "empty_mline_first_run_aligned",
    "empty_mline_gap_alone",
    "empty_mline_gap_mid",
    "empty_mline_gap_mid_run_aligned",
    "empty_mline_last",
    "empty_mline_mid",
    "empty_mline_mid_line",
    "empty_mline_mid_poly",
    "empty_mline_mid_run_aligned",
    "empty_mline_own_after",
    "empty_mline_own_around",
    "empty_mline_own_before",
    "empty_mline_twice",
    "empty_mpoly_mid_poly",
    "empty_mpoly_own_after",
    "empty_mpoly_own_before",
    "empty_mpt_alone",
    "empty_mpt_alone_run_aligned",
    "empty_mpt_first",
    "empty_mpt_first_run_aligned",
    "empty_mpt_last",
    "empty_mpt_mid",
    "empty_mpt_mid_line",
    "empty_mpt_mid_poly",
    "empty_mpt_mid_run_aligned",
    "empty_mpt_own_after",
    "empty_mpt_own_around",
    "empty_mpt_own_before",
    "empty_mpt_twice",
    "empty_poly_alone",
    "empty_poly_alone_run_aligned",
    "empty_poly_first",
    "empty_poly_first_run_aligned",
    "empty_poly_gap_alone",
    "empty_poly_gap_mid",
    "empty_poly_gap_mid_run_aligned",
    "empty_poly_last",
    "empty_poly_mid",
    "empty_poly_mid_line",
    "empty_poly_mid_poly",
    "empty_poly_mid_run_aligned",
    "empty_poly_own_after",
    "empty_poly_own_around",
    "empty_poly_own_before",
    "empty_poly_twice",
    "explicit_count_equal_to_implied",
    "extent_131072",
    "extent_32768",
    "extent_4096",
    "extent_512",
    "extent_buf_131072",
    "extent_buf_32768",
    "extent_buf_4096",
    "extent_buf_512",
    "extent_nibble_15",
    "id",
    "id_between_props",
    "id_explicit_count_equal_to_implied",
    "id_max",
    "id_min",
    "id_prop_empty_name",
    "ids",
    "ids_fpf",
    "ids_opt",
    "line",
    "line_diagonal_predicted",
    "line_jump_x_predicted",
    "line_morton_curve_no_morton",
    "line_wandering_predicted",
    "line_zero_length",
    "mix_2_line_line",
    "mix_2_line_mline",
    "mix_2_line_mpoly",
    "mix_2_line_mpt",
    "mix_2_line_poly",
    "mix_2_line_polyh",
    "mix_2_mline_mline",
    "mix_2_mline_mpoly",
    "mix_2_mpt_mline",
    "mix_2_mpt_mpoly",
    "mix_2_mpt_mpt",
    "mix_2_poly_mline",
    "mix_2_poly_mpoly",
    "mix_2_poly_mpt",
    "mix_2_poly_poly",
    "mix_2_poly_polyh",
    "mix_2_polyh_mline",
    "mix_2_polyh_mpoly",
    "mix_2_polyh_mpt",
    "mix_2_polyh_polyh",
    "mix_2_pt_line",
    "mix_2_pt_mline",
    "mix_2_pt_mpoly",
    "mix_2_pt_mpt",
    "mix_2_pt_poly",
    "mix_2_pt_polyh",
    "mix_2_pt_pt",
    "mix_3_line_mline_line",
    "mix_3_line_mline_mpoly",
    "mix_3_line_mpoly_line",
    "mix_3_line_mpt_line",
    "mix_3_line_mpt_mline",
    "mix_3_line_mpt_mpoly",
    "mix_3_line_poly_line",
    "mix_3_line_poly_mline",
    "mix_3_line_poly_mpoly",
    "mix_3_line_poly_mpt",
    "mix_3_line_poly_polyh",
    "mix_3_line_polyh_line",
    "mix_3_line_polyh_mline",
    "mix_3_line_polyh_mpoly",
    "mix_3_line_polyh_mpt",
    "mix_3_line_pt_line",
    "mix_3_mline_mpoly_mline",
    "mix_3_mline_mpt_mline",
    "mix_3_mline_poly_mline",
    "mix_3_mline_polyh_mline",
    "mix_3_mline_pt_mline",
    "mix_3_mpoly_line_mpoly",
    "mix_3_mpoly_mline_mpoly",
    "mix_3_mpoly_pt_mpoly",
    "mix_3_mpt_line_mpt",
    "mix_3_mpt_mline_mpoly",
    "mix_3_mpt_mline_mpt",
    "mix_3_mpt_mpoly_mpt",
    "mix_3_mpt_poly_mpt",
    "mix_3_mpt_polyh_mpt",
    "mix_3_mpt_pt_mpt",
    "mix_3_poly_line_poly",
    "mix_3_poly_mline_mpoly",
    "mix_3_poly_mline_poly",
    "mix_3_poly_mpoly_poly",
    "mix_3_poly_mpt_mline",
    "mix_3_poly_mpt_mpoly",
    "mix_3_poly_mpt_poly",
    "mix_3_poly_polyh_mline",
    "mix_3_poly_polyh_mpoly",
    "mix_3_poly_polyh_mpt",
    "mix_3_poly_polyh_poly",
    "mix_3_poly_pt_poly",
    "mix_3_polyh_line_polyh",
    "mix_3_polyh_mline_mpoly",
    "mix_3_polyh_mline_polyh",
    "mix_3_polyh_mpt_mline",
    "mix_3_polyh_mpt_mpoly",
    "mix_3_polyh_mpt_polyh",
    "mix_3_polyh_pt_polyh",
    "mix_3_pt_line_mline",
    "mix_3_pt_line_mpoly",
    "mix_3_pt_line_mpt",
    "mix_3_pt_line_poly",
    "mix_3_pt_line_polyh",
    "mix_3_pt_line_pt",
    "mix_3_pt_mline_mpoly",
    "mix_3_pt_mline_pt",
    "mix_3_pt_mpoly_pt",
    "mix_3_pt_mpt_mline",
    "mix_3_pt_mpt_mpoly",
    "mix_3_pt_mpt_pt",
    "mix_3_pt_poly_mline",
    "mix_3_pt_poly_mpoly",
    "mix_3_pt_poly_mpt",
    "mix_3_pt_poly_polyh",
    "mix_3_pt_poly_pt",
    "mix_3_pt_polyh_mline",
    "mix_3_pt_polyh_mpoly",
    "mix_3_pt_polyh_mpt",
    "mix_3_pt_polyh_pt",
    "mix_4_line_mpt_mline_mpoly",
    "mix_4_line_poly_mline_mpoly",
    "mix_4_line_poly_mpt_mline",
    "mix_4_line_poly_mpt_mpoly",
    "mix_4_line_poly_polyh_mline",
    "mix_4_line_poly_polyh_mpoly",
    "mix_4_line_poly_polyh_mpt",
    "mix_4_line_polyh_mline_mpoly",
    "mix_4_line_polyh_mpt_mline",
    "mix_4_line_polyh_mpt_mpoly",
    "mix_4_poly_mpt_mline_mpoly",
    "mix_4_poly_polyh_mline_mpoly",
    "mix_4_poly_polyh_mpt_mline",
    "mix_4_poly_polyh_mpt_mpoly",
    "mix_4_polyh_mpt_mline_mpoly",
    "mix_4_pt_line_mline_mpoly",
    "mix_4_pt_line_mpt_mline",
    "mix_4_pt_line_mpt_mpoly",
    "mix_4_pt_line_poly_mline",
    "mix_4_pt_line_poly_mpoly",
    "mix_4_pt_line_poly_mpt",
    "mix_4_pt_line_poly_polyh",
    "mix_4_pt_line_polyh_mline",
    "mix_4_pt_line_polyh_mpoly",
    "mix_4_pt_line_polyh_mpt",
    "mix_4_pt_mpt_mline_mpoly",
    "mix_4_pt_poly_mline_mpoly",
    "mix_4_pt_poly_mpt_mline",
    "mix_4_pt_poly_mpt_mpoly",
    "mix_4_pt_poly_polyh_mline",
    "mix_4_pt_poly_polyh_mpoly",
    "mix_4_pt_poly_polyh_mpt",
    "mix_4_pt_polyh_mline_mpoly",
    "mix_4_pt_polyh_mpt_mline",
    "mix_4_pt_polyh_mpt_mpoly",
    "mix_5_line_poly_mpt_mline_mpoly",
    "mix_5_line_poly_polyh_mline_mpoly",
    "mix_5_line_poly_polyh_mpt_mline",
    "mix_5_line_poly_polyh_mpt_mpoly",
    "mix_5_line_polyh_mpt_mline_mpoly",
    "mix_5_poly_polyh_mpt_mline_mpoly",
    "mix_5_pt_line_mpt_mline_mpoly",
    "mix_5_pt_line_poly_mline_mpoly",
    "mix_5_pt_line_poly_mpt_mline",
    "mix_5_pt_line_poly_mpt_mpoly",
    "mix_5_pt_line_poly_polyh_mline",
    "mix_5_pt_line_poly_polyh_mpoly",
    "mix_5_pt_line_poly_polyh_mpt",
    "mix_5_pt_line_polyh_mline_mpoly",
    "mix_5_pt_line_polyh_mpt_mline",
    "mix_5_pt_line_polyh_mpt_mpoly",
    "mix_5_pt_poly_mpt_mline_mpoly",
    "mix_5_pt_poly_polyh_mline_mpoly",
    "mix_5_pt_poly_polyh_mpt_mline",
    "mix_5_pt_poly_polyh_mpt_mpoly",
    "mix_5_pt_polyh_mpt_mline_mpoly",
    "mix_6_line_poly_polyh_mpt_mline_mpoly",
    "mix_6_pt_line_poly_mpt_mline_mpoly",
    "mix_6_pt_line_poly_polyh_mline_mpoly",
    "mix_6_pt_line_poly_polyh_mpt_mline",
    "mix_6_pt_line_poly_polyh_mpt_mpoly",
    "mix_6_pt_line_polyh_mpt_mline_mpoly",
    "mix_6_pt_poly_polyh_mpt_mline_mpoly",
    "mix_7_pt_line_poly_polyh_mpt_mline_mpoly",
    "mix_line_mpt_polyh_pt_run_aligned",
    "mix_mpt_empty_line_pt_run_aligned",
    "mix_pt_line_polyh_predicted",
    "multiline",
    "multiline_predicted",
    "multipoint",
    "none_with_byte_length",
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
    "presence_padding_bits_set",
    "presence_padding_bits_set_u32",
    "prop_bool",
    "prop_bool_false",
    "prop_bool_false_np",
    "prop_bool_false_null",
    "prop_bool_np",
    "prop_bool_null_false",
    "prop_bool_null_true",
    "prop_bool_true_null",
    "prop_empty_name",
    "prop_empty_name_np",
    "prop_i32",
    "prop_i32_max",
    "prop_i32_max_np",
    "prop_i32_min",
    "prop_i32_min_np",
    "prop_i32_neg",
    "prop_i32_neg_np",
    "prop_i32_np",
    "prop_i32_null_val",
    "prop_i32_plain_np",
    "prop_i32_val_null",
    "prop_i8",
    "prop_i8_max",
    "prop_i8_max_np",
    "prop_i8_min",
    "prop_i8_min_np",
    "prop_i8_neg",
    "prop_i8_neg_np",
    "prop_i8_np",
    "prop_i8_null_val",
    "prop_i8_plain_np",
    "prop_i8_val_null",
    "prop_special_name",
    "prop_special_name_np",
    "prop_u32",
    "prop_u32_all_null",
    "prop_u32_max",
    "prop_u32_max_np",
    "prop_u32_min",
    "prop_u32_min_np",
    "prop_u32_np",
    "prop_u32_null_val",
    "prop_u32_plain_np",
    "prop_u32_utf8_name",
    "prop_u32_val_null",
    "prop_u8",
    "prop_u8_max",
    "prop_u8_max_np",
    "prop_u8_min",
    "prop_u8_min_np",
    "prop_u8_np",
    "prop_u8_null_val",
    "prop_u8_plain_np",
    "prop_u8_val_null",
    "props_bom_name",
    "props_i32",
    "props_i32_np",
    "props_sp",
    "props_sp_id",
    "props_u32",
    "props_u32_np",
    "shared_presence_flag_all_bitmap",
    "shared_presence_no_user",
    "shared_presence_one_user",
    "shared_presence_padding_bits_set",
    "shared_presence_rle_where_bitmap_smaller",
    "vertex_delta_wraps",
]);

const GROUPED_BY_WINDING_IN_GEOJSON = [
    "empty_mpoly_gap_alone",
    "empty_mpoly_gap_mid",
    "empty_mpoly_gap_mid_run_aligned",
];

/**
 * Supported tiles that the encoder cannot reproduce byte for byte, and why.
 * Their round trip compares features instead.
 */
const NOT_CANONICAL = new Map([
    ["explicit_count_equal_to_implied", "writes an explicit count equal to the implied one"],
    ["id_explicit_count_equal_to_implied", "writes an explicit count equal to the implied one"],
    ["none_with_byte_length", "writes a byte length on a raw stream, which physical 0b00 leaves out"],
    ["presence_padding_bits_set", "sets the padding bits of an inline field, which decode as nothing"],
    ["presence_padding_bits_set_u32", "sets the padding bits of an inline field, which decode as nothing"],
    ["shared_presence_flag_all_bitmap", "sets the shared encoding flag though every shared field is a bitmap"],
    ["shared_presence_padding_bits_set", "sets the padding bits of a shared field, which decode as nothing"],
    ["shared_presence_rle_where_bitmap_smaller", "stores a shared field as Boolean RLE where the bitmap is smaller"],
]);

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
    const canonical = [...SUPPORTED, ...GROUPED_BY_WINDING_IN_GEOJSON].filter((name) => !NOT_CANONICAL.has(name));
    it.each(canonical)("writes the layers of %s back byte for byte", (name) => {
        const bodies = v2LayerBodies(readSynthetic(`${name}.mlt`));
        expect(bodies.map(reencode)).toEqual(bodies);
    });

    it.each([...NOT_CANONICAL])("writes the layers of %s back to the same features, since it %s", (name) => {
        const bodies = v2LayerBodies(readSynthetic(`${name}.mlt`));
        expect(toFeatures(bodies.map(reencode))).toEqual(toFeatures(bodies));
    });

    it("lists only supported tiles as not canonical", () => {
        expect([...NOT_CANONICAL.keys()].filter((name) => !SUPPORTED.has(name))).toEqual([]);
    });
});

function toFeatures(bodies: Uint8Array[]) {
    return featureTablesToFeatureCollection(bodies.map((body) => toFeatureTable(decodeLayer02(body))));
}

function reencode(body: Uint8Array): Uint8Array {
    const { header, sharedPresence, geometry, columns, columnEncodings } = decodeLayer02(body);
    return encodeLayer02(
        header,
        geometry,
        geometryEncodingOf(body),
        sharedPresence.map(bitsOf),
        columns,
        columnEncodings,
    );
}

function geometryEncodingOf(body: Uint8Array): GeometryEncoding02 {
    const { header, rest } = decodeLayerHeader02(body);
    const offset = new IntWrapper(0);
    const typesStream =
        header.uniformGeometryType === null
            ? decodeStream02(rest, offset, StreamFamily02.Int32, header.featureCount).header
            : undefined;
    const lengthStreams = LAYOUT_LEVELS[header.geometryLayout].map(
        () => decodeStream02(rest, offset, StreamFamily02.Int32, header.featureCount).header,
    );
    const { payload } = decodeStream02(rest, offset, StreamFamily02.Vertex, header.featureCount);
    const first = lengthStreams[0];
    return {
        predicted: decodePredictedHeader02(payload[0]),
        types: typesStream !== undefined && "physical" in typesStream ? typesStream.physical : Physical02.VarInt,
        lengths: first !== undefined && "physical" in first ? first.physical : Physical02.VarInt,
    };
}

async function decodeV2(mltFilePath: string) {
    const tile = new Uint8Array(await readFile(mltFilePath));
    return toFeatures(v2LayerBodies(tile)) as unknown as Record<string, unknown>;
}

function toFeatureTable({ header, sharedPresence, geometry, columns }: Layer02): FeatureTable {
    const vector = createFlatGeometryVector(Uint32Array.from(geometry.types), geometry, undefined, geometry.vertices);
    let ids: Int32FlatVector | undefined;
    const properties: Vector[] = [];
    for (const column of columns) {
        if (column.type === DataType02.Bool) {
            properties.push(toBooleanFlatVector(column, header.featureCount, sharedPresence));
            continue;
        }
        const flat = toFlatVector(column, header.featureCount, sharedPresence);
        if (column.type === DataType02.Id) {
            ids = flat;
        } else {
            properties.push(flat);
        }
    }
    return new FeatureTable(header.name, vector, ids, properties, header.extent);
}

/** Which features have a value, or `null` when every feature has one. */
function presentField(presence: ColumnPresence02, sharedPresence: readonly BitVector[]): BitVector | null {
    return presence.kind === "all" ? null : presence.kind === "inline" ? presence.bits : sharedPresence[presence.index];
}

/** Expands a column to one value per feature. A feature without a value gets `0`. */
function toFlatVector(
    column: IntColumn02,
    featureCount: number,
    sharedPresence: readonly BitVector[],
): Int32FlatVector {
    const present = presentField(column.presence, sharedPresence);
    const signed = column.type === DataType02.Int8 || column.type === DataType02.Int32;
    const values = signed ? Int32Array.from(column.values) : Uint32Array.from(column.values);
    return new Int32FlatVector(column.name, unpackNullable(values, present, 0), present ?? featureCount);
}

/** Expands a bool column to one bit per feature. A feature without a value gets `false`. */
function toBooleanFlatVector(
    column: BoolColumn02,
    featureCount: number,
    sharedPresence: readonly BitVector[],
): BooleanFlatVector {
    const present = presentField(column.presence, sharedPresence);
    const bits = unpackNullableBoolean(column.values.getBuffer(), column.values.size(), present);
    return new BooleanFlatVector(column.name, new BitVector(bits, featureCount), present ?? featureCount);
}
