import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { compareWithTolerance, getTestCases } from "../../../test/synthetic/synthetic-test-utils/index.ts";
import decodeTile from "../mltDecoder.ts";
import { featureTablesToFeatureCollection, getGeometry } from "../vector/featureTablesToGeoJson.ts";
import type FeatureTable from "../vector/featureTable.ts";
import { encodeTile, type Feature, type FeatureGeometry, type Layer, type PropertyValue } from "./mltEncoder.ts";

/**
 * Fixtures that cannot survive this round trip. Each is checked below to still *fail*, so an entry
 * that starts working fails the suite until it is removed from this list.
 */
const UNSUPPORTED: string[] = [
    "0x02/bitpack_padding_bits_set",
    "0x02/empty_all_forward_dict",
    "0x02/empty_all_reverse_dict",
    "0x02/empty_all_spaced_dict",
    "0x02/empty_line_first_dict",
    "0x02/empty_line_mid_dict",
    "0x02/empty_mline_first_dict",
    "0x02/empty_mline_gap_mid_dict",
    "0x02/empty_mline_mid_dict",
    "0x02/empty_mpoly_first_tes",
    "0x02/empty_mpoly_first_tri",
    "0x02/empty_mpoly_gap_alone",
    "0x02/empty_mpoly_gap_mid",
    "0x02/empty_mpoly_gap_mid_dict",
    "0x02/empty_mpoly_gap_mid_run_aligned",
    "0x02/empty_mpoly_gap_mid_tes",
    "0x02/empty_mpoly_gap_own_around",
    "0x02/empty_mpoly_last_tes",
    "0x02/empty_mpoly_last_tri",
    "0x02/empty_mpoly_mid_tes",
    "0x02/empty_mpoly_mid_tri",
    "0x02/empty_mpt_first_dict",
    "0x02/empty_mpt_mid_dict",
    "0x02/empty_poly_first_dict",
    "0x02/empty_poly_first_tes",
    "0x02/empty_poly_first_tri",
    "0x02/empty_poly_gap_mid_dict",
    "0x02/empty_poly_gap_mid_tes",
    "0x02/empty_poly_last_tes",
    "0x02/empty_poly_last_tri",
    "0x02/empty_poly_mid_dict",
    "0x02/empty_poly_mid_tes",
    "0x02/empty_poly_mid_tri",
    "0x02/front_coding_on_plain_values",
    "0x02/front_coding_prefix_splits_utf8",
    "0x02/fsst_symbol_spans_values",
    "0x02/id64_max_delta_rle",
    "0x02/id64_max_rle",
    "0x02/id_delta2_wraps",
    "0x02/id_max_delta_rle",
    "0x02/id_max_rle",
    "0x02/ids64_bp",
    "0x02/ids64_delta2",
    "0x02/ids64_delta2_plain",
    "0x02/ids64_delta_rle",
    "0x02/ids64_fpf",
    "0x02/ids64_minmax_delta2",
    "0x02/ids64_rle",
    "0x02/ids64_wrap_delta_rle",
    "0x02/ids_delta2",
    "0x02/ids_delta2_fpf",
    "0x02/ids_delta2_plain",
    "0x02/ids_delta_rle",
    "0x02/ids_rle",
    "0x02/line_copy_junction_predicted",
    "0x02/line_junction_predicted",
    "0x02/line_morton_curve_morton",
    "0x02/line_ref_other_slot",
    "0x02/mesh_duplicate_vertex",
    "0x02/mesh_height_ground",
    "0x02/mesh_mvalues_both",
    "0x02/mesh_mvalues_triangle",
    "0x02/mesh_mvalues_vertex",
    "0x02/mesh_order_permuted",
    "0x02/mesh_repeated_corner",
    "0x02/mesh_roof_wall",
    "0x02/mesh_triangle",
    "0x02/mesh_unused_vertex",
    "0x02/mix_2_line_mpoly_tes",
    "0x02/mix_2_line_poly_tes",
    "0x02/mix_2_line_polyh_tes",
    "0x02/mix_2_mline_mpoly_tes",
    "0x02/mix_2_mpoly_mpoly_tes",
    "0x02/mix_2_mpoly_mpoly_tri",
    "0x02/mix_2_poly_mline_tes",
    "0x02/mix_2_poly_mpoly_tes",
    "0x02/mix_2_poly_mpoly_tri",
    "0x02/mix_2_poly_poly_tes",
    "0x02/mix_2_poly_poly_tri",
    "0x02/mix_2_poly_polyh_tes",
    "0x02/mix_2_poly_polyh_tri",
    "0x02/mix_2_polyh_mline_tes",
    "0x02/mix_2_polyh_mpoly_tes",
    "0x02/mix_2_polyh_mpoly_tri",
    "0x02/mix_2_polyh_polyh_tes",
    "0x02/mix_2_polyh_polyh_tri",
    "0x02/mix_3_line_mline_mpoly_tes",
    "0x02/mix_3_line_mpoly_line_tes",
    "0x02/mix_3_line_poly_line_tes",
    "0x02/mix_3_line_poly_mline_tes",
    "0x02/mix_3_line_poly_mpoly_tes",
    "0x02/mix_3_line_poly_polyh_tes",
    "0x02/mix_3_line_polyh_line_tes",
    "0x02/mix_3_line_polyh_mline_tes",
    "0x02/mix_3_line_polyh_mpoly_tes",
    "0x02/mix_3_mline_mpoly_mline_tes",
    "0x02/mix_3_mline_poly_mline_tes",
    "0x02/mix_3_mline_polyh_mline_tes",
    "0x02/mix_3_mpoly_line_mpoly_tes",
    "0x02/mix_3_mpoly_mline_mpoly_tes",
    "0x02/mix_3_mpoly_poly_mpoly_tes",
    "0x02/mix_3_mpoly_poly_mpoly_tri",
    "0x02/mix_3_mpoly_polyh_mpoly_tes",
    "0x02/mix_3_mpoly_polyh_mpoly_tri",
    "0x02/mix_3_poly_line_poly_tes",
    "0x02/mix_3_poly_mline_mpoly_tes",
    "0x02/mix_3_poly_mline_poly_tes",
    "0x02/mix_3_poly_mpoly_poly_tes",
    "0x02/mix_3_poly_mpoly_poly_tri",
    "0x02/mix_3_poly_polyh_mline_tes",
    "0x02/mix_3_poly_polyh_mpoly_tes",
    "0x02/mix_3_poly_polyh_mpoly_tri",
    "0x02/mix_3_poly_polyh_poly_tes",
    "0x02/mix_3_poly_polyh_poly_tri",
    "0x02/mix_3_polyh_line_polyh_tes",
    "0x02/mix_3_polyh_mline_mpoly_tes",
    "0x02/mix_3_polyh_mline_polyh_tes",
    "0x02/mix_3_polyh_mpoly_polyh_tes",
    "0x02/mix_3_polyh_mpoly_polyh_tri",
    "0x02/mix_3_polyh_poly_polyh_tes",
    "0x02/mix_3_polyh_poly_polyh_tri",
    "0x02/mix_4_line_poly_mline_mpoly_tes",
    "0x02/mix_4_line_poly_polyh_mline_tes",
    "0x02/mix_4_line_poly_polyh_mpoly_tes",
    "0x02/mix_4_line_polyh_mline_mpoly_tes",
    "0x02/mix_4_poly_polyh_mline_mpoly_tes",
    "0x02/mix_5_line_poly_polyh_mline_mpoly_tes",
    "0x02/multiline_morton",
    "0x02/multipoint_morton_dictionary",
    "0x02/mvalues",
    "0x02/mvalues_15props_7cols",
    "0x02/mvalues_16props",
    "0x02/mvalues_8cols",
    "0x02/mvalues_all_null",
    "0x02/mvalues_bool",
    "0x02/mvalues_delta_rle",
    "0x02/mvalues_f32",
    "0x02/mvalues_f64",
    "0x02/mvalues_f64_alp",
    "0x02/mvalues_fpf",
    "0x02/mvalues_i32",
    "0x02/mvalues_i64",
    "0x02/mvalues_i8",
    "0x02/mvalues_line_dict",
    "0x02/mvalues_mline",
    "0x02/mvalues_mline_dict",
    "0x02/mvalues_mpoint",
    "0x02/mvalues_mpoint_dict",
    "0x02/mvalues_mpoly",
    "0x02/mvalues_mpoly_dict",
    "0x02/mvalues_plain",
    "0x02/mvalues_poly",
    "0x02/mvalues_poly_dict",
    "0x02/mvalues_poly_hole",
    "0x02/mvalues_rle",
    "0x02/mvalues_sp",
    "0x02/mvalues_sp_prop",
    "0x02/mvalues_str_dict",
    "0x02/mvalues_str_fsst",
    "0x02/mvalues_str_plain",
    "0x02/mvalues_tes",
    "0x02/mvalues_u32",
    "0x02/mvalues_u64",
    "0x02/mvalues_u8",
    "0x02/nested_list_map",
    "0x02/point_morton_dictionary",
    "0x02/point_morton_dictionary_16_bits",
    "0x02/poly_fpf_tes",
    "0x02/poly_hole_fpf_tes",
    "0x02/poly_hole_tes",
    "0x02/poly_hole_touching_fpf_tes",
    "0x02/poly_hole_touching_tes",
    "0x02/poly_hole_touching_tri",
    "0x02/poly_hole_tri",
    "0x02/poly_morton_hole_morton",
    "0x02/poly_morton_ring_morton",
    "0x02/poly_morton_ring_morton_tes",
    "0x02/poly_multi",
    "0x02/poly_multi_morton_hole_morton",
    "0x02/poly_multi_morton_ring_morton",
    "0x02/poly_multi_morton_ring_no_morton",
    "0x02/poly_multi_tes",
    "0x02/poly_multi_tri",
    "0x02/poly_run_aligned_tri",
    "0x02/poly_saw_tri",
    "0x02/poly_self_intersect_fpf_tes",
    "0x02/poly_self_intersect_tes",
    "0x02/poly_self_intersect_tri",
    "0x02/poly_tes",
    "0x02/poly_tri",
    "0x02/prop_f32_alp",
    "0x02/prop_f32_alp_np",
    "0x02/prop_f32_alp_whole_np",
    "0x02/prop_f64_alp",
    "0x02/prop_f64_alp_np",
    "0x02/prop_f64_alp_offset_np",
    "0x02/prop_f64_alp_whole_np",
    "0x02/prop_i32_delta_rle",
    "0x02/prop_i32_delta_rle_np",
    "0x02/prop_i32_rle",
    "0x02/prop_i32_rle_np",
    "0x02/prop_i64_delta_rle",
    "0x02/prop_i64_delta_rle_np",
    "0x02/prop_i64_rle",
    "0x02/prop_i64_rle_np",
    "0x02/prop_i8_delta",
    "0x02/prop_i8_delta_np",
    "0x02/prop_i8_delta_rle",
    "0x02/prop_i8_delta_rle_np",
    "0x02/prop_i8_rle",
    "0x02/prop_i8_rle_np",
    "0x02/prop_u32_delta_rle",
    "0x02/prop_u32_delta_rle_np",
    "0x02/prop_u32_rle",
    "0x02/prop_u32_rle_np",
    "0x02/prop_u64_delta_rle",
    "0x02/prop_u64_delta_rle_np",
    "0x02/prop_u64_rle",
    "0x02/prop_u64_rle_np",
    "0x02/prop_u8_delta",
    "0x02/prop_u8_delta_np",
    "0x02/prop_u8_delta_rle",
    "0x02/prop_u8_delta_rle_np",
    "0x02/prop_u8_rle",
    "0x02/prop_u8_rle_np",
    "0x02/props_i32_bp_np",
    "0x02/props_i32_delta2",
    "0x02/props_i32_delta2_np",
    "0x02/props_i32_delta_rle",
    "0x02/props_i32_delta_rle_np",
    "0x02/props_i32_minmax_delta2_np",
    "0x02/props_i32_rle",
    "0x02/props_i32_rle_np",
    "0x02/props_i64_bp_np",
    "0x02/props_i64_delta2_fpf_np",
    "0x02/props_i64_delta2_np",
    "0x02/props_i64_delta_fpf_np",
    "0x02/props_i64_minmax_delta2_np",
    "0x02/props_i8_delta_rle_np",
    "0x02/props_i8_rle_np",
    "0x02/props_shared_dict_bp",
    "0x02/props_shared_dict_sp",
    "0x02/props_shared_dict_sp_lonely",
    "0x02/props_shared_dict_sp_mixed",
    "0x02/props_str_dict",
    "0x02/props_str_dict_bp",
    "0x02/props_str_dict_bp_np",
    "0x02/props_str_dict_np",
    "0x02/props_str_dict_nulls",
    "0x02/props_str_front_dict",
    "0x02/props_str_front_dict_np",
    "0x02/props_str_front_dict_nulls",
    "0x02/props_str_fsst",
    "0x02/props_str_fsst_dict",
    "0x02/props_str_fsst_dict_np",
    "0x02/props_str_fsst_dict_nulls",
    "0x02/props_str_fsst_front_dict",
    "0x02/props_str_fsst_front_dict_np",
    "0x02/props_str_fsst_front_dict_nulls",
    "0x02/props_str_fsst_np",
    "0x02/props_str_fsst_nulls",
    "0x02/props_u32_delta2_np",
    "0x02/props_u32_delta_rle",
    "0x02/props_u32_delta_rle_np",
    "0x02/props_u32_rle",
    "0x02/props_u32_rle_np",
    "0x02/props_u64_bp_np",
    "0x02/props_u64_delta2_np",
    "0x02/props_u64_delta_rle",
    "0x02/props_u64_delta_rle_np",
    "0x02/props_u64_fpf_exception_array_np",
    "0x02/props_u64_fpf_exceptions_np",
    "0x02/props_u64_fpf_tail_np",
    "0x02/props_u64_fpf_wide_np",
    "0x02/props_u64_rle",
    "0x02/props_u64_rle_np",
    "0x02/props_u8_bp_np",
    "0x02/props_u8_delta_np",
    "0x02/props_u8_rle_np",
    "0x02/shared_dict_name_equals_column",
    "0x02/shared_dict_no_children",
    "0x02/z_height_absolute",
    "0x02/z_height_ground",
    "0x02/z_line",
    "0x02/z_line_cliff_predicted",
    "0x02/z_line_flat_predicted",
    "0x02/z_line_fpf",
    "0x02/z_line_junction_predicted",
    "0x02/z_lines_scribble_predicted",
    "0x02/z_mix",
    "0x02/z_mvalues",
    "0x02/z_point",
    "0x02/z_points",
    "0x02/z_poly_hole",
    "0x02/z_poly_hole_tes",
    "0x02/z_poly_hole_tri",
    "0x02/z_step_coarsest",
    "0x02/z_step_finest",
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
    const { active, skipped } = getTestCases(UNSUPPORTED);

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

/** Reads a reference tile, re-encodes what it decodes to, and decodes that back to GeoJSON. */
async function reEncode(mltFile: string): Promise<GeoJSON.FeatureCollection> {
    const reference = decodeTile(new Uint8Array(await readFile(mltFile)), undefined, false);
    return featureTablesToFeatureCollection(decodeTile(encodeTile(toLayers(reference)), undefined, false));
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
