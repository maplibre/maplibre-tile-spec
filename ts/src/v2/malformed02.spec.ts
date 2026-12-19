import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeLayer02 } from "./layerDecoder.ts";
import { v2LayerBodies } from "./v2TestUtils.ts";

const MALFORMED_DIR = path.resolve(import.meta.dirname, "../../../test/malformed/0x02");

const KNOWN_ACCEPTED = new Set([
    "duplicate_layer_name.mlt",
    "frame_size_varint_overlong.mlt",
    "frame_size_varint_truncated.mlt",
    "frame_size_zero.mlt",
]);

const NOT_SUPPORTED_YET = new Set([
    "alp_base_above_64_bits.mlt",
    "alp_scale_above_189.mlt",
    "bitpack_payload_length_mismatch.mlt",
    "bitpack_width_above_32.mlt",
    "bitpack_width_zero.mlt",
    "bitpacked_physical_nonzero.mlt",
    "bool_bitmap_past_layer_end.mlt",
    "bool_family_code_unassigned.mlt",
    "bool_stream_physical_nonzero.mlt",
    "byte_blob_explicit_count.mlt",
    "byte_blob_physical_not_01.mlt",
    "bytes_family_code_unassigned.mlt",
    "column_count_overflow.mlt",
    "column_count_past_columns.mlt",
    "column_name_invalid_utf8.mlt",
    "column_name_length_past_end.mlt",
    "data_count_mismatch_present.mlt",
    "dict_layout_vertices_not_morton.mlt",
    "duplicate_m_value_name.mlt",
    "duplicate_property_name.mlt",
    "explicit_count_above_implied.mlt",
    "extension_bits_on_plain_stream.mlt",
    "fastpfor_block_byte_count_overflow.mlt",
    "fastpfor_block_values_not_multiple.mlt",
    "fastpfor_block_width_above_32.mlt",
    "fastpfor_byte_length_past_layer_end.mlt",
    "fastpfor_exception_array_short.mlt",
    "fastpfor_exception_array_too_long.mlt",
    "fastpfor_exception_position_outside_block.mlt",
    "fastpfor_max_width_not_above_width.mlt",
    "fastpfor_meta_offset_past_payload.mlt",
    "fastpfor_more_values_than_1024_per_word.mlt",
    "fastpfor_payload_not_word_aligned.mlt",
    "fastpfor_payload_truncated.mlt",
    "fastpfor_value_count_mismatch.mlt",
    "fastpfor_zero_values_with_payload.mlt",
    "float_alp_without_physical.mlt",
    "float_family_code_unassigned.mlt",
    "front_coded_entry_invalid_utf8.mlt",
    "front_coding_first_prefix_nonzero.mlt",
    "front_coding_leftover_suffix.mlt",
    "front_coding_odd_length_count.mlt",
    "front_coding_prefix_too_long.mlt",
    "front_coding_suffix_past_blob.mlt",
    "fsst_corpus_ends_on_escape.mlt",
    "fsst_decoded_length_mismatch.mlt",
    "fsst_invalid_utf8.mlt",
    "fsst_symbol_code_missing.mlt",
    "fsst_symbol_length_out_of_range.mlt",
    "fsst_symbol_lengths_exceed_table.mlt",
    "fsst_too_many_symbols.mlt",
    "id_and_long_id_columns.mlt",
    "id_explicit_count_above_implied.mlt",
    "implicit_length_on_delta.mlt",
    "int8_value_above_127.mlt",
    "int8_value_below_minus_128.mlt",
    "int_encoding_unassigned.mlt",
    "layer_ends_before_stream.mlt",
    "layer_ends_inside_value_count.mlt",
    "m_value_count_mismatch_geometry.mlt",
    "m_value_name_repeats_property.mlt",
    "m_value_scope_reserved.mlt",
    "m_value_section_empty.mlt",
    "m_value_shared_presence_out_of_range.mlt",
    "m_value_stream_without_count.mlt",
    "m_value_type_id.mlt",
    "m_value_type_shared_dict.mlt",
    "m_value_type_struct.mlt",
    "m_value_varint_truncated.mlt",
    "mesh_corner_outside_feature_run.mlt",
    "mesh_geo_lengths_fewer_than_features.mlt",
    "mesh_geo_lengths_sum_mismatch.mlt",
    "mesh_geo_lengths_sum_overflow.mlt",
    "mesh_index_past_vertex_count.mlt",
    "mesh_tri_lengths_sum_mismatch.mlt",
    "mesh_triangle_lengths_fewer_than_features.mlt",
    "mesh_triangles_without_vertices.mlt",
    "mesh_vertices_without_z.mlt",
    "morton_bits_above_16.mlt",
    "nested_leaf_below_list_without_count.mlt",
    "nested_leaf_presence_overcount.mlt",
    "nested_list_length_overflow.mlt",
    "nested_list_lengths_disagree.mlt",
    "nested_list_lengths_without_count.mlt",
    "nested_map_keys_without_count.mlt",
    "nested_map_lengths_disagree.mlt",
    "nested_map_presence_overcount.mlt",
    "nested_name_repeats_property.mlt",
    "nested_node_presence_reserved.mlt",
    "nested_node_type_id.mlt",
    "nested_node_type_shared_dict.mlt",
    "nested_root_presence_overcount.mlt",
    "nested_struct_duplicate_field_name.mlt",
    "nested_struct_field_count_past_end.mlt",
    "nested_struct_without_fields.mlt",
    "nested_too_deep.mlt",
    "predicted_byte_len_not_minimal.mlt",
    "predicted_byte_len_past_payload.mlt",
    "predicted_copy_backward_past_vertex_0.mlt",
    "predicted_copy_dist_past_start.mlt",
    "predicted_copy_dist_zero.mlt",
    "predicted_copy_op_truncated.mlt",
    "predicted_copy_past_last_vertex.mlt",
    "predicted_copy_single_backward.mlt",
    "predicted_copy_source_not_decoded.mlt",
    "predicted_count_varint_not_minimal.mlt",
    "predicted_line_ref_byte_left_over.mlt",
    "predicted_line_ref_index_past_slots.mlt",
    "predicted_line_ref_missing_bit.mlt",
    "predicted_line_ref_padding_bit_set.mlt",
    "predicted_ops_len_past_payload.mlt",
    "predicted_shared_count_above_class.mlt",
    "predicted_shared_count_below_copies.mlt",
    "predicted_shared_count_without_copy.mlt",
    "predicted_shared_start_without_copy.mlt",
    "predicted_z_escape_width_above_32.mlt",
    "predicted_z_param_reserved_bits.mlt",
    "predicted_z_zero_flag_with_k.mlt",
    "presence_nibble_above_shared_range.mlt",
    "presence_nibble_reserved.mlt",
    "presence_rle_overrun.mlt",
    "raw_float_physical_varint.mlt",
    "raw_u32_byte_length_not_4n.mlt",
    "rle_odd_varint_count.mlt",
    "rle_physical_nonzero.mlt",
    "rle_run_length_overflow.mlt",
    "rle_runs_sum_mismatch.mlt",
    "rle_value_count_overflow.mlt",
    "shared_dict_child_count_past_layer_end.mlt",
    "shared_dict_child_names_duplicate.mlt",
    "shared_dict_child_nested.mlt",
    "shared_dict_child_not_string.mlt",
    "shared_dict_code_past_end.mlt",
    "shared_dict_corpus_without_count.mlt",
    "shared_dict_entry_past_corpus.mlt",
    "shared_dict_kind_reserved.mlt",
    "shared_presence_ref_past_count.mlt",
    "string_dict_code_past_end.mlt",
    "string_dict_entry_invalid_utf8.mlt",
    "string_dict_entry_past_corpus.mlt",
    "string_invalid_utf8.mlt",
    "string_lengths_exceed_data.mlt",
    "tess_outlines_tri_lengths_count_wrong.mlt",
    "tess_polygons_non_polygon_feature.mlt",
    "tree_cycles_count_mismatch.mlt",
    "tree_cycles_end_inside_tree.mlt",
    "tree_symbol_above_3.mlt",
    "tree_symbols_end_inside_tree.mlt",
    "tri_index_past_layer_vertices.mlt",
    "tri_lengths_sum_not_symbol_count.mlt",
    "triangle_counts_fewer_than_features.mlt",
    "triangles_only_layout_with_point_type.mlt",
    "two_id_columns.mlt",
    "types_stream_multiline_in_multipoints_dict.mlt",
    "types_stream_type_outside_layout.mlt",
    "uint8_value_above_255.mlt",
    "value_count_above_32_bits.mlt",
    "varint_not_canonical.mlt",
    "varint_payload_truncated.mlt",
    "varint_stream_value_count_overflow.mlt",
    "vertex_offset_past_dictionary.mlt",
    "xyz_vertex_count_overflow.mlt",
    "z_with_morton.mlt",
]);

function decode(file: string) {
    const tile = new Uint8Array(readFileSync(path.join(MALFORMED_DIR, file)));
    return v2LayerBodies(tile).map((body) => decodeLayer02(body));
}

describe("v2 malformed tiles", () => {
    const files = readdirSync(MALFORMED_DIR).filter((file) => file.endsWith(".mlt"));
    const rejected = files.filter((file) => !KNOWN_ACCEPTED.has(file) && !NOT_SUPPORTED_YET.has(file));

    it("finds the fixtures", () => {
        expect(files.length).toBeGreaterThan(0);
    });

    it("lists only existing tiles as known gaps", () => {
        expect([...KNOWN_ACCEPTED, ...NOT_SUPPORTED_YET].filter((file) => !files.includes(file))).toEqual([]);
    });

    it.each(rejected)("rejects %s", (file) => {
        expect(() => decode(file)).toThrowErrorMatchingSnapshot();
    });

    it.each([...KNOWN_ACCEPTED])("still accepts %s", (file) => {
        expect(() => decode(file)).not.toThrow();
    });

    it.each([...NOT_SUPPORTED_YET])("reaches a part not supported yet before the defect of %s", (file) => {
        expect(() => decode(file)).toThrow("not supported yet");
    });
});
