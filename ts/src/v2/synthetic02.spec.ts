import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import {
    compareWithTolerance,
    expectUnsupported,
    getTestCases,
    writeActualOutput,
} from "../../../test/synthetic/synthetic-test-utils/index.ts";
import { featureTablesToFeatureCollection } from "../vector/featureTablesToGeoJson.ts";
import { decodeLayer02 } from "./layerDecoder.ts";
import { encodeLayer02 } from "./layerEncoder.ts";
import { toFeatureTable02 } from "./layerToFeatureTable.ts";
import { readSynthetic, toBooleans, V2_SYNTHETICS, v2LayerBodies } from "./v2TestUtils.ts";

/** Tiles with a part of v2 the TypeScript decoder does not support yet. */
const NOT_SUPPORTED_YET = new Set([
    "bitpack_padding_bits_set",
    "empty_all_forward_dict",
    "empty_all_reverse_dict",
    "empty_all_spaced_dict",
    "empty_line_first_dict",
    "empty_line_mid_dict",
    "empty_mline_first_dict",
    "empty_mline_gap_mid_dict",
    "empty_mline_mid_dict",
    "empty_mpoly_first_tes",
    "empty_mpoly_first_tri",
    "empty_mpoly_gap_mid_dict",
    "empty_mpoly_gap_mid_tes",
    "empty_mpoly_last_tes",
    "empty_mpoly_last_tri",
    "empty_mpoly_mid_tes",
    "empty_mpoly_mid_tri",
    "empty_mpt_first_dict",
    "empty_mpt_mid_dict",
    "empty_poly_first_dict",
    "empty_poly_first_tes",
    "empty_poly_first_tri",
    "empty_poly_gap_mid_dict",
    "empty_poly_gap_mid_tes",
    "empty_poly_last_tes",
    "empty_poly_last_tri",
    "empty_poly_mid_dict",
    "empty_poly_mid_tes",
    "empty_poly_mid_tri",
    "front_coding_on_plain_values",
    "front_coding_prefix_splits_utf8",
    "fsst_symbol_spans_values",
    "id64_max_delta",
    "id64_max_delta_rle",
    "id64_max_rle",
    "id_delta2_wraps",
    "id_delta_wraps",
    "id_max_delta",
    "id_max_delta_rle",
    "id_max_rle",
    "ids64_53bit_delta",
    "ids64_bp",
    "ids64_delta",
    "ids64_delta2",
    "ids64_delta2_plain",
    "ids64_delta_rle",
    "ids64_fpf",
    "ids64_minmax_delta",
    "ids64_minmax_delta2",
    "ids64_opt_delta",
    "ids64_rle",
    "ids64_wrap_delta_rle",
    "ids_delta",
    "ids_delta2",
    "ids_delta2_fpf",
    "ids_delta2_plain",
    "ids_delta_fpf",
    "ids_delta_plain",
    "ids_delta_rle",
    "ids_opt_delta",
    "ids_rle",
    "line_copy_junction_predicted",
    "line_junction_predicted",
    "line_morton_curve_morton",
    "line_ref_other_slot",
    "mesh_duplicate_vertex",
    "mesh_height_ground",
    "mesh_mvalues_both",
    "mesh_mvalues_triangle",
    "mesh_mvalues_vertex",
    "mesh_order_permuted",
    "mesh_repeated_corner",
    "mesh_roof_wall",
    "mesh_triangle",
    "mesh_unused_vertex",
    "mix_2_line_mpoly_tes",
    "mix_2_line_poly_tes",
    "mix_2_line_polyh_tes",
    "mix_2_mline_mpoly_tes",
    "mix_2_mpoly_mpoly_tes",
    "mix_2_mpoly_mpoly_tri",
    "mix_2_poly_mline_tes",
    "mix_2_poly_mpoly_tes",
    "mix_2_poly_mpoly_tri",
    "mix_2_poly_poly_tes",
    "mix_2_poly_poly_tri",
    "mix_2_poly_polyh_tes",
    "mix_2_poly_polyh_tri",
    "mix_2_polyh_mline_tes",
    "mix_2_polyh_mpoly_tes",
    "mix_2_polyh_mpoly_tri",
    "mix_2_polyh_polyh_tes",
    "mix_2_polyh_polyh_tri",
    "mix_3_line_mline_mpoly_tes",
    "mix_3_line_mpoly_line_tes",
    "mix_3_line_poly_line_tes",
    "mix_3_line_poly_mline_tes",
    "mix_3_line_poly_mpoly_tes",
    "mix_3_line_poly_polyh_tes",
    "mix_3_line_polyh_line_tes",
    "mix_3_line_polyh_mline_tes",
    "mix_3_line_polyh_mpoly_tes",
    "mix_3_mline_mpoly_mline_tes",
    "mix_3_mline_poly_mline_tes",
    "mix_3_mline_polyh_mline_tes",
    "mix_3_mpoly_line_mpoly_tes",
    "mix_3_mpoly_mline_mpoly_tes",
    "mix_3_mpoly_poly_mpoly_tes",
    "mix_3_mpoly_poly_mpoly_tri",
    "mix_3_mpoly_polyh_mpoly_tes",
    "mix_3_mpoly_polyh_mpoly_tri",
    "mix_3_poly_line_poly_tes",
    "mix_3_poly_mline_mpoly_tes",
    "mix_3_poly_mline_poly_tes",
    "mix_3_poly_mpoly_poly_tes",
    "mix_3_poly_mpoly_poly_tri",
    "mix_3_poly_polyh_mline_tes",
    "mix_3_poly_polyh_mpoly_tes",
    "mix_3_poly_polyh_mpoly_tri",
    "mix_3_poly_polyh_poly_tes",
    "mix_3_poly_polyh_poly_tri",
    "mix_3_polyh_line_polyh_tes",
    "mix_3_polyh_mline_mpoly_tes",
    "mix_3_polyh_mline_polyh_tes",
    "mix_3_polyh_mpoly_polyh_tes",
    "mix_3_polyh_mpoly_polyh_tri",
    "mix_3_polyh_poly_polyh_tes",
    "mix_3_polyh_poly_polyh_tri",
    "mix_4_line_poly_mline_mpoly_tes",
    "mix_4_line_poly_polyh_mline_tes",
    "mix_4_line_poly_polyh_mpoly_tes",
    "mix_4_line_polyh_mline_mpoly_tes",
    "mix_4_poly_polyh_mline_mpoly_tes",
    "mix_5_line_poly_polyh_mline_mpoly_tes",
    "mixed_v1_v2_layers",
    "multiline_morton",
    "multipoint_morton_dictionary",
    "mvalues",
    "mvalues_15props_7cols",
    "mvalues_16props",
    "mvalues_8cols",
    "mvalues_all_null",
    "mvalues_bool",
    "mvalues_delta_rle",
    "mvalues_f32",
    "mvalues_f64",
    "mvalues_f64_alp",
    "mvalues_fpf",
    "mvalues_i32",
    "mvalues_i64",
    "mvalues_i8",
    "mvalues_line_dict",
    "mvalues_mline",
    "mvalues_mline_dict",
    "mvalues_mpoint",
    "mvalues_mpoint_dict",
    "mvalues_mpoly",
    "mvalues_mpoly_dict",
    "mvalues_plain",
    "mvalues_poly",
    "mvalues_poly_dict",
    "mvalues_poly_hole",
    "mvalues_rle",
    "mvalues_sp",
    "mvalues_sp_prop",
    "mvalues_str_dict",
    "mvalues_str_fsst",
    "mvalues_str_plain",
    "mvalues_tes",
    "mvalues_u32",
    "mvalues_u64",
    "mvalues_u8",
    "point_morton_dictionary",
    "point_morton_dictionary_16_bits",
    "poly_fpf_tes",
    "poly_hole_fpf_tes",
    "poly_hole_tes",
    "poly_hole_touching_fpf_tes",
    "poly_hole_touching_tes",
    "poly_hole_touching_tri",
    "poly_hole_tri",
    "poly_morton_hole_morton",
    "poly_morton_ring_morton",
    "poly_morton_ring_morton_tes",
    "poly_multi",
    "poly_multi_morton_hole_morton",
    "poly_multi_morton_ring_morton",
    "poly_multi_morton_ring_no_morton",
    "poly_multi_tes",
    "poly_multi_tri",
    "poly_run_aligned_tri",
    "poly_saw_tri",
    "poly_self_intersect_fpf_tes",
    "poly_self_intersect_tes",
    "poly_self_intersect_tri",
    "poly_tes",
    "poly_tri",
    "prop_f32_alp",
    "prop_f32_alp_np",
    "prop_f32_alp_whole_np",
    "prop_f64_alp",
    "prop_f64_alp_np",
    "prop_f64_alp_offset_np",
    "prop_f64_alp_whole_np",
    "prop_i32_delta",
    "prop_i32_delta_np",
    "prop_i32_delta_rle",
    "prop_i32_delta_rle_np",
    "prop_i32_rle",
    "prop_i32_rle_np",
    "prop_i64_delta",
    "prop_i64_delta_np",
    "prop_i64_delta_rle",
    "prop_i64_delta_rle_np",
    "prop_i64_rle",
    "prop_i64_rle_np",
    "prop_i8_delta",
    "prop_i8_delta_np",
    "prop_i8_delta_rle",
    "prop_i8_delta_rle_np",
    "prop_i8_rle",
    "prop_i8_rle_np",
    "prop_u32_delta",
    "prop_u32_delta_np",
    "prop_u32_delta_rle",
    "prop_u32_delta_rle_np",
    "prop_u32_rle",
    "prop_u32_rle_np",
    "prop_u64_delta",
    "prop_u64_delta_np",
    "prop_u64_delta_rle",
    "prop_u64_delta_rle_np",
    "prop_u64_rle",
    "prop_u64_rle_np",
    "prop_u8_delta",
    "prop_u8_delta_np",
    "prop_u8_delta_rle",
    "prop_u8_delta_rle_np",
    "prop_u8_rle",
    "prop_u8_rle_np",
    "props_i32_bp_np",
    "props_i32_delta",
    "props_i32_delta2",
    "props_i32_delta2_np",
    "props_i32_delta_np",
    "props_i32_delta_rle",
    "props_i32_delta_rle_np",
    "props_i32_minmax_delta2_np",
    "props_i32_rle",
    "props_i32_rle_np",
    "props_i64_bp_np",
    "props_i64_delta2_fpf_np",
    "props_i64_delta2_np",
    "props_i64_delta_fpf_np",
    "props_i64_minmax_delta2_np",
    "props_i8_delta_rle_np",
    "props_i8_rle_np",
    "props_shared_dict_bp",
    "props_shared_dict_sp",
    "props_shared_dict_sp_lonely",
    "props_shared_dict_sp_mixed",
    "props_str_dict",
    "props_str_dict_bp",
    "props_str_dict_bp_np",
    "props_str_dict_np",
    "props_str_dict_nulls",
    "props_str_front_dict",
    "props_str_front_dict_np",
    "props_str_front_dict_nulls",
    "props_str_fsst",
    "props_str_fsst_dict",
    "props_str_fsst_dict_np",
    "props_str_fsst_dict_nulls",
    "props_str_fsst_front_dict",
    "props_str_fsst_front_dict_np",
    "props_str_fsst_front_dict_nulls",
    "props_str_fsst_np",
    "props_str_fsst_nulls",
    "props_str_plain_delta_lengths",
    "props_u32_delta",
    "props_u32_delta2_np",
    "props_u32_delta_np",
    "props_u32_delta_rle",
    "props_u32_delta_rle_np",
    "props_u32_rle",
    "props_u32_rle_np",
    "props_u64_bp_np",
    "props_u64_delta",
    "props_u64_delta2_np",
    "props_u64_delta_np",
    "props_u64_delta_rle",
    "props_u64_delta_rle_np",
    "props_u64_fpf_exception_array_np",
    "props_u64_fpf_exceptions_np",
    "props_u64_fpf_tail_np",
    "props_u64_fpf_wide_np",
    "props_u64_rle",
    "props_u64_rle_np",
    "props_u8_bp_np",
    "props_u8_delta_np",
    "props_u8_rle_np",
    "shared_dict_name_equals_column",
    "shared_dict_no_children",
    "z_height_absolute",
    "z_height_ground",
    "z_line",
    "z_line_cliff_predicted",
    "z_line_flat_predicted",
    "z_line_fpf",
    "z_line_junction_predicted",
    "z_lines_scribble_predicted",
    "z_mix",
    "z_mvalues",
    "z_point",
    "z_points",
    "z_poly_hole",
    "z_poly_hole_tes",
    "z_poly_hole_tri",
    "z_step_coarsest",
    "z_step_finest",
]);

/** Supported tiles whose expected GeoJSON groups polygons by winding, so only their round trip runs. */
const GROUPED_BY_WINDING_IN_GEOJSON = [
    "empty_mpoly_gap_alone",
    "empty_mpoly_gap_mid",
    "empty_mpoly_gap_mid_run_aligned",
    "empty_mpoly_gap_own_around",
];

const SUPPORTED = readdirSync(V2_SYNTHETICS)
    .filter((file) => file.endsWith(".mlt"))
    .map((file) => file.replace(/\.mlt$/, ""))
    .filter((name) => !NOT_SUPPORTED_YET.has(name));

/**
 * Supported tiles that the encoder cannot reproduce byte for byte, and why.
 * Their round trip compares features instead.
 */
const NOT_CANONICAL = new Map([
    ["explicit_count_equal_to_implied", "writes an explicit count equal to the implied one"],
    ["id_explicit_count_equal_to_implied", "writes an explicit count equal to the implied one"],
    ["nested_explicit_count_where_implied", "writes an explicit count equal to the implied one"],
    ["none_with_byte_length", "writes a byte length on a raw stream, which physical 0b00 leaves out"],
    ["presence_padding_bits_set", "sets the padding bits of an inline field, which decode as nothing"],
    ["presence_padding_bits_set_u32", "sets the padding bits of an inline field, which decode as nothing"],
    ["prop_str_bytes_past_last_string", "stores bytes past the last string, which decode as nothing"],
    ["shared_presence_flag_all_bitmap", "sets the shared encoding flag though every shared field is a bitmap"],
    ["shared_presence_padding_bits_set", "sets the padding bits of a shared field, which decode as nothing"],
    ["shared_presence_rle_where_bitmap_smaller", "stores a shared field as Boolean RLE where the bitmap is smaller"],
]);

const UNSUPPORTED = [
    "0x01",
    "0x01-rust",
    ...[...NOT_SUPPORTED_YET, ...GROUPED_BY_WINDING_IN_GEOJSON].map((name) => `0x02/${name}`),
];

describe("MLT v2 decoder - synthetic tests", () => {
    expect.addEqualityTesters([compareWithTolerance]);
    const testCases = getTestCases(UNSUPPORTED);
    for (const { name, content, fileName } of testCases.active) {
        it(name, async () => {
            const actual = await decodeV2(fileName);
            writeActualOutput(fileName, actual);
            expect(actual).toEqual(withoutNullProperties(content as GeoJSON.FeatureCollection));
        });
    }

    for (const { name, content, fileName } of testCases.skipped) {
        it(`${name} (unsupported)`, () => expectUnsupported(() => decodeV2(fileName), content));
    }
});

describe("MLT v2 encoder - synthetic round trips", () => {
    const canonical = SUPPORTED.filter((name) => !NOT_CANONICAL.has(name));
    it.each(canonical)("writes the layers of %s back byte for byte", (name) => {
        const bodies = v2LayerBodies(readSynthetic(`${name}.mlt`));
        expect(bodies.map(reencode)).toEqual(bodies);
    });

    it.each([...NOT_CANONICAL])("writes the layers of %s back to the same features, since it %s", (name) => {
        const bodies = v2LayerBodies(readSynthetic(`${name}.mlt`));
        expect(toFeatures(bodies.map(reencode))).toEqual(toFeatures(bodies));
    });

    it("lists only supported tiles as not canonical", () => {
        expect([...NOT_CANONICAL.keys()].filter((name) => !SUPPORTED.includes(name))).toEqual([]);
    });

    it("lists only supported tiles as grouped by winding", () => {
        expect(GROUPED_BY_WINDING_IN_GEOJSON.filter((name) => !SUPPORTED.includes(name))).toEqual([]);
    });
});

/** Drops the `null` that the fixtures give a feature without a nested property, which `FeatureTable` leaves out. */
function withoutNullProperties(collection: GeoJSON.FeatureCollection): GeoJSON.FeatureCollection {
    const features = collection.features.map((feature) => ({
        ...feature,
        properties: Object.fromEntries(Object.entries(feature.properties).filter(([, value]) => value !== null)),
    }));
    return { ...collection, features };
}

function toFeatures(bodies: Uint8Array[]) {
    return featureTablesToFeatureCollection(bodies.map((body) => toFeatureTable02(decodeLayer02(body))));
}

function reencode(body: Uint8Array): Uint8Array {
    const { header, sharedPresence, geometry, geometryEncoding, columns, columnEncodings } = decodeLayer02(body);
    return encodeLayer02(header, geometry, geometryEncoding, sharedPresence.map(toBooleans), columns, columnEncodings);
}

async function decodeV2(mltFilePath: string) {
    const tile = new Uint8Array(await readFile(mltFilePath));
    return toFeatures(v2LayerBodies(tile)) as unknown as Record<string, unknown>;
}
