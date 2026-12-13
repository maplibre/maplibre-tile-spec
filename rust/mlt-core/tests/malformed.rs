use std::path::Path;

use insta::assert_snapshot;
use mlt_core::{Decoder, MltResult, Parser};
use test_each_file::test_each_path;

test_each_path! { for ["mlt"] in "../test/malformed" as malformed => is_rejected }

const KNOWN_ACCEPTED: &[&str] = &[
    "0x01/fsst_too_many_symbols",
    "0x01/morton_dictionary_without_offsets",
    "0x01/string_dictionary_without_offsets",
    "0x01/string_stream_type_wrong",
    "0x01/tessellation_index_past_feature_vertices",
    "0x01/tessellation_triangles_without_index",
    "0x02/fsst_too_many_symbols",
    "0x02/plain_layout_vertices_not_predicted",
];

fn is_rejected([path]: [&Path; 1]) {
    let data = std::fs::read(path).unwrap();
    let name = fixture_name(path);
    if KNOWN_ACCEPTED.contains(&name.as_str()) {
        decode_tile(&data).expect("listed in KNOWN_ACCEPTED so it should decode, remove this");
        return;
    }
    let err = decode_tile(&data).unwrap_err();
    match name.as_str() {
        "0x01/bool_bitmap_short" => {
            assert_snapshot!(err, @"decodable stream size expected 1, got 0");
        }
        "0x01/bool_stream_varint" => {
            assert_snapshot!(err, @"not implemented: unsupported bool stream encoding");
        }
        "0x01/boolean_rle_ends_early" => {
            assert_snapshot!(err, @"decodable stream size expected 2, got 1");
        }
        "0x01/boolean_rle_overrun" => {
            assert_snapshot!(err, @"decodable stream size expected 1, got 3");
        }
        "0x01/byte_length_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 127 bytes)");
        }
        "0x01/byte_rle_literal_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x01/column_count_overflow" => {
            assert_snapshot!(err, @"buffer underflow: needed 4294967295 bytes, but only 0 remain");
        }
        "0x01/column_name_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x01/column_name_length_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 127 bytes)");
        }
        "0x01/column_type_out_of_range" => {
            assert_snapshot!(err, @"error parsing column type: code=32");
        }
        "0x01/column_type_unassigned" => {
            assert_snapshot!(err, @"error parsing column type: code=5");
        }
        "0x01/data_count_mismatch_present" => {
            assert_snapshot!(err, @"presence stream has 1 bits set but 2 values provided");
        }
        "0x01/extent_zero" => assert_snapshot!(err, @"invalid extent: 0"),
        "0x01/f32_stream_shorter_than_count" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 3");
        }
        "0x01/fastpfor_64bit_stream" => {
            assert_snapshot!(err, @"unsupported physical encoding: v1 FastPFOR of u64");
        }
        "0x01/fastpfor_block_byte_count_overflow" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_block_header_truncated" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_block_values_not_multiple" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_block_width_above_32" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_byte_length_past_layer_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 88 bytes)");
        }
        "0x01/fastpfor_exception_array_short" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_exception_array_too_long" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_exception_list_missing" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_exception_positions_missing" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_max_width_not_above_width" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_meta_offset_past_payload" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_more_values_than_1024_per_word" => {
            assert_snapshot!(err, @"FastPFor error: Expected element count 1280 exceeds maximum 1024");
        }
        "0x01/fastpfor_payload_not_word_aligned" => {
            assert_snapshot!(err, @"FastPFor data byte length expected multiple of 4, got 83");
        }
        "0x01/fastpfor_payload_truncated" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_value_count_mismatch" => {
            assert_snapshot!(err, @"FastPFor error: Decoded 256 elements, expected 257");
        }
        "0x01/fastpfor_vbyte_unterminated" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_zero_values_with_payload" => {
            assert_snapshot!(err, @"FastPFor data byte length expected multiple of 4, got 0");
        }
        "0x01/float_stream_delta" => {
            assert_snapshot!(err, @"logical encoding Delta is not one a Float stream has");
        }
        "0x01/float_stream_varint" => {
            assert_snapshot!(err, @"unsupported physical encoding: varint floats");
        }
        "0x01/frame_size_varint_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x01/frame_size_zero" => assert_snapshot!(err, @"layer has zero size"),
        "0x01/fsst_corpus_ends_on_escape" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: corpus ends on an escape marker");
        }
        "0x01/fsst_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 11");
        }
        "0x01/fsst_symbol_code_missing" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: corpus references a symbol the symbol table does not have");
        }
        "0x01/fsst_symbol_length_out_of_range" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: a symbol is longer than eight bytes");
        }
        "0x01/fsst_symbol_lengths_exceed_table" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: symbol lengths overrun the symbol table");
        }
        "0x01/geometries_stream_too_short" => {
            assert_snapshot!(err, @"geometry[1]: index out of bounds");
        }
        "0x01/geometry_duplicate_stream" => {
            assert_snapshot!(err, @"duplicate value found where unique required");
        }
        "0x01/geometry_stream_count_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x01/geometry_type_unassigned" => {
            assert_snapshot!(err, @"num_enum conversion error: No discriminant in enum `GeometryType` matches the value `9`");
        }
        "0x01/geometry_without_streams" => {
            assert_snapshot!(err, @"geometry requires at least 1 stream, got 0");
        }
        "0x01/geometry_without_vertex_stream" => {
            assert_snapshot!(err, @"geometry[0]: vertex 0 out of bounds (count=0)");
        }
        "0x01/int_stream_componentwise_delta" => {
            assert_snapshot!(err, @"logical encoding ComponentwiseDelta is not one a Int stream has");
        }
        "0x01/int_stream_morton" => {
            assert_snapshot!(err, @"logical encoding MortonDelta is not one a Int stream has");
        }
        "0x01/layer_body_truncated" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 2 bytes)");
        }
        "0x01/layer_name_empty" => assert_snapshot!(err, @"missing layer name"),
        "0x01/layer_name_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x01/layer_name_length_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 127 bytes)");
        }
        "0x01/layer_size_past_tile_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 22 bytes)");
        }
        "0x01/length_prefix_sum_wraps" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/linestring_vertex_count_overflow" => {
            assert_snapshot!(err, @"geometry[0]: vertex 1 out of bounds (count=1)");
        }
        "0x01/logical_combination_invalid" => {
            assert_snapshot!(err, @"invalid combination of logical encodings: Morton + None");
        }
        "0x01/long_id_varint_too_long" => {
            assert_snapshot!(err, @"buffer underflow: needed 12 bytes, but only 11 remain");
        }
        "0x01/long_id_varint_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 4 bytes, but only 3 remain");
        }
        "0x01/morton_bits_above_16" => {
            assert_snapshot!(err, @"Morton stream uses 17 bits, but at most 16 bits are supported");
        }
        "0x01/multipolygon_polygon_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/no_geometry_column" => {
            assert_snapshot!(err, @"missing geometry column in feature table");
        }
        "0x01/parts_stream_too_short" => assert_snapshot!(err, @"geometry[1]: index out of bounds"),
        "0x01/physical_code_11" => {
            assert_snapshot!(err, @"error parsing physical encoding: code=3");
        }
        "0x01/point_feature_count_overflow" => {
            assert_snapshot!(err, @"memory limit exceeded: limit=67108864, used=0, requested=480000000");
        }
        "0x01/polygon_ring_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/polygon_without_rings" => assert_snapshot!(err, @"geometry[0]: polygon has no rings"),
        "0x01/present_stream_missing" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x01/present_stream_on_non_nullable" => {
            assert_snapshot!(err, @"found 2 bytes after the expected end of layer");
        }
        "0x01/raw_int_stream_shorter_than_count" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 1");
        }
        "0x01/ring_vertex_count_past_end" => {
            assert_snapshot!(err, @"geometry[0]: vertex 6 out of bounds (count=6)");
        }
        "0x01/rings_stream_too_short" => assert_snapshot!(err, @"geometry[2]: index out of bounds"),
        "0x01/rle_run_length_overflow" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 4294967295");
        }
        "0x01/rle_runs_header_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 2");
        }
        "0x01/rle_runs_sum_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 5");
        }
        "0x01/second_layer_size_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x01/shared_dict_child_count_overflow" => {
            assert_snapshot!(err, @"buffer underflow: needed 2147483647 bytes, but only 112 remain");
        }
        "0x01/shared_dict_child_stream_count_wrong" => {
            assert_snapshot!(err, @"struct child data streams expected exactly 1 value, got 2");
        }
        "0x01/shared_dict_child_type_unassigned" => {
            assert_snapshot!(err, @"error parsing column type: code=5");
        }
        "0x01/shared_dict_code_past_end" => {
            assert_snapshot!(err, @"dictionary index 1 out of bounds (len=1)");
        }
        "0x01/shared_dict_fsst_without_symbol_lengths" => {
            assert_snapshot!(err, @"shared dictionary requires at least 2 streams, got 3");
        }
        "0x01/shared_dict_stream_count_wrong" => {
            assert_snapshot!(err, @"SharedDict stream count is 8, expected 6");
        }
        "0x01/shared_dict_without_dictionary_lengths" => {
            assert_snapshot!(err, @"shared dictionary requires at least 2 streams, got 1");
        }
        "0x01/stream_category_unassigned" => {
            assert_snapshot!(err, @"error parsing stream type: code=67");
        }
        "0x01/stream_subtype_unassigned" => {
            assert_snapshot!(err, @"error parsing stream type: code=23");
        }
        "0x01/string_dict_code_past_end" => {
            assert_snapshot!(err, @"dictionary index 2 out of bounds (len=1)");
        }
        "0x01/string_dict_entry_past_corpus" => {
            assert_snapshot!(err, @"buffer underflow: needed 31 bytes, but only 30 remain");
        }
        "0x01/string_fsst_without_dictionary" => {
            assert_snapshot!(err, @"unexpected stream type Length(Symbol), expected StreamType::Length(LengthType::VarBinary | LengthType::Dictionary) for lengths");
        }
        "0x01/string_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x01/string_stream_count_unsupported" => {
            assert_snapshot!(err, @"unsupported string stream count (expected between 2 and 5): 1");
        }
        "0x01/tessellation_index_count_not_3x_triangles" => {
            assert_snapshot!(err, @"geometry[6]: index out of bounds");
        }
        "0x01/tessellation_index_without_triangles" => {
            assert_snapshot!(err, @"geometry[0]: index out of bounds");
        }
        "0x01/triangle_count_overflow" => {
            assert_snapshot!(err, @"geometry[12884901885]: index out of bounds");
        }
        "0x01/two_geometry_columns" => {
            assert_snapshot!(err, @"multiple geometry columns found (only one allowed)");
        }
        "0x01/two_id_columns" => {
            assert_snapshot!(err, @"multiple ID columns found (only one allowed)");
        }
        "0x01/types_stream_holds_mesh" => {
            assert_snapshot!(err, @"a types stream names geometry type Mesh for feature 1, which only a Meshes layer's header byte may name");
        }
        "0x01/unknown_tag_size_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 2 bytes)");
        }
        "0x01/varint_payload_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x01/varint_stream_value_count_exceeds_bytes" => {
            assert_snapshot!(err, @"buffer underflow: needed 1 bytes, but only 0 remain");
        }
        "0x01/vertex_encoding_unassigned" => {
            assert_snapshot!(err, @"error parsing logical technique: code=160");
        }
        "0x01/vertex_offset_past_dictionary" => {
            assert_snapshot!(err, @"dictionary index 63 out of bounds (len=16)");
        }
        "0x01/vertex_offset_stream_shorter_than_topology" => {
            assert_snapshot!(err, @"geometry[0]: vertex 15 out of bounds (count=15)");
        }
        "0x01/vertex_stream_odd_word_count" => {
            assert_snapshot!(err, @"a vertex stream of 3 words does not hold whole vertices of 2 words");
        }
        "0x02/alp_base_above_64_bits" => {
            assert_snapshot!(err, @"buffer underflow: needed 18 bytes, but only 17 remain");
        }
        "0x02/alp_scale_above_189" => {
            assert_snapshot!(err, @"invalid Framed, Exception-Free ALP scale byte 190");
        }
        "0x02/bitpack_payload_length_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 7, got 8");
        }
        "0x02/bitpack_width_above_32" => {
            assert_snapshot!(err, @"bit-packed stream width 33 is outside 1..=32");
        }
        "0x02/bitpack_width_zero" => {
            assert_snapshot!(err, @"bit-packed stream width 0 is outside 1..=32");
        }
        "0x02/bitpacked_physical_nonzero" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x48");
        }
        "0x02/bool_bitmap_past_layer_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x02/bool_family_code_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x20");
        }
        "0x02/bool_stream_physical_nonzero" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x04");
        }
        "0x02/byte_blob_explicit_count" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x84");
        }
        "0x02/byte_blob_physical_not_01" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x00");
        }
        "0x02/byte_length_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 127 bytes)");
        }
        "0x02/bytes_family_code_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x24");
        }
        "0x02/column_name_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x02/column_name_length_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 16383 bytes)");
        }
        "0x02/data_count_mismatch_present" => {
            assert_snapshot!(err, @"presence stream has 2 bits set but 3 values provided");
        }
        "0x02/dict_layout_vertices_not_morton" => {
            assert_snapshot!(err, @"the vertex stream of a PointsDict layout must be Morton coded");
        }
        "0x02/duplicate_m_value_name" => {
            assert_snapshot!(err, @"duplicate column name m0: the m-value column repeats the m-value column");
        }
        "0x02/duplicate_property_name" => {
            assert_snapshot!(err, @"duplicate column name a: the property column repeats the property column");
        }
        "0x02/extension_bits_on_plain_stream" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x09");
        }
        "0x02/fastpfor_block_byte_count_overflow" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_block_values_not_multiple" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_block_width_above_32" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_byte_length_past_layer_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 116 bytes)");
        }
        "0x02/fastpfor_exception_array_short" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_exception_array_too_long" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_exception_position_outside_block" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_max_width_not_above_width" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_meta_offset_past_payload" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_more_values_than_1024_per_word" => {
            assert_snapshot!(err, @"FastPFor error: Expected element count 1152 exceeds maximum 1024");
        }
        "0x02/fastpfor_payload_not_word_aligned" => {
            assert_snapshot!(err, @"FastPFor data byte length expected multiple of 4, got 9");
        }
        "0x02/fastpfor_payload_truncated" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x02/fastpfor_value_count_mismatch" => {
            assert_snapshot!(err, @"FastPFor error: Decoded 3 elements, expected 4");
        }
        "0x02/fastpfor_zero_values_with_payload" => {
            assert_snapshot!(err, @"FastPFor data byte length expected multiple of 4, got 0");
        }
        "0x02/feature_count_above_i32_max" => assert_snapshot!(err, @"Integer overflow"),
        "0x02/feature_count_overflow" => {
            assert_snapshot!(err, @"memory limit exceeded: limit=67108864, used=0, requested=960000000");
        }
        "0x02/float_alp_without_physical" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x10");
        }
        "0x02/float_family_code_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x28");
        }
        "0x02/frame_size_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 17 bytes)");
        }
        "0x02/frame_size_varint_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x02/frame_size_zero" => assert_snapshot!(err, @"layer has zero size"),
        "0x02/front_coded_entry_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x02/front_coding_first_prefix_nonzero" => {
            assert_snapshot!(err, @"front-coded entry 0 shares 1 bytes with a predecessor of only 0");
        }
        "0x02/front_coding_leftover_suffix" => {
            assert_snapshot!(err, @"front-coded dictionary leaves 1 suffix bytes after its last entry");
        }
        "0x02/front_coding_odd_length_count" => {
            assert_snapshot!(err, @"front-coded lengths stream holds a prefix and a suffix length per entry, so its 5 values cannot be split in two");
        }
        "0x02/front_coding_prefix_too_long" => {
            assert_snapshot!(err, @"front-coded entry 1 shares 32 bytes with a predecessor of only 31");
        }
        "0x02/front_coding_suffix_past_blob" => {
            assert_snapshot!(err, @"front-coded entry 2 needs 2 suffix bytes, but 1 remain in the blob");
        }
        "0x02/fsst_corpus_ends_on_escape" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: corpus ends on an escape marker");
        }
        "0x02/fsst_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 52");
        }
        "0x02/fsst_symbol_code_missing" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: corpus references a symbol the symbol table does not have");
        }
        "0x02/fsst_symbol_length_out_of_range" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: a symbol is longer than eight bytes");
        }
        "0x02/fsst_symbol_lengths_exceed_table" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: symbol lengths overrun the symbol table");
        }
        "0x02/geometry_layout_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 geometry layout: code=15");
        }
        "0x02/geometry_type_unassigned" => {
            assert_snapshot!(err, @"num_enum conversion error: No discriminant in enum `GeometryType` matches the value `7`");
        }
        "0x02/implicit_length_on_delta" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x10");
        }
        "0x02/int_encoding_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x68");
        }
        "0x02/layer_body_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 1 bytes, but only 0 remain");
        }
        "0x02/layer_ends_before_shared_presence_byte" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x02/layer_ends_before_stream" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x02/layer_ends_inside_value_count" => {
            assert_snapshot!(err, @"buffer underflow: needed 1 bytes, but only 0 remain");
        }
        "0x02/layer_name_empty" => assert_snapshot!(err, @"missing layer name"),
        "0x02/layer_name_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x02/layer_name_length_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 127 bytes)");
        }
        "0x02/layer_trailing_bytes" => {
            assert_snapshot!(err, @"found 1 bytes after the expected end of layer");
        }
        "0x02/linestring_vertex_count_overflow" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: a run ends past the last vertex");
        }
        "0x02/m_value_name_repeats_property" => {
            assert_snapshot!(err, @"duplicate column name prop: the m-value column repeats the property column");
        }
        "0x02/morton_bits_above_16" => {
            assert_snapshot!(err, @"Morton stream uses 17 bits, but at most 16 bits are supported");
        }
        "0x02/nested_name_repeats_property" => {
            assert_snapshot!(err, @"duplicate column name obj: the property column repeats the nested column");
        }
        "0x02/predicted_physical_nonzero" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x14");
        }
        "0x02/presence_nibble_reserved" => {
            assert_snapshot!(err, @"error parsing column type: code=54");
        }
        "0x02/presence_rle_overrun" => {
            assert_snapshot!(err, @"presence runs overflow the 2000 features they cover");
        }
        "0x02/raw_float_physical_varint" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x08");
        }
        "0x02/raw_u32_byte_length_not_4n" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 3");
        }
        "0x02/ring_vertex_count_past_end" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: a run ends past the last vertex");
        }
        "0x02/rle_odd_varint_count" => {
            assert_snapshot!(err, @"invalid RLE run length (cannot convert to usize): value=3");
        }
        "0x02/rle_physical_nonzero" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x29");
        }
        "0x02/rle_run_length_overflow" => {
            assert_snapshot!(err, @"invalid RLE run length (cannot convert to usize): value=4294967295");
        }
        "0x02/rle_runs_sum_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 2, got 1");
        }
        "0x02/shared_presence_bitmap_past_layer_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 2 bytes)");
        }
        "0x02/shared_presence_encoding_byte_reserved" => {
            assert_snapshot!(err, @"unknown presence coding byte: 0x11");
        }
        "0x02/shared_presence_flag_without_fields" => {
            assert_snapshot!(err, @"error parsing v2 layer layout byte: 0x80");
        }
        "0x02/shared_presence_ref_past_count" => {
            assert_snapshot!(err, @"error parsing column type: code=86");
        }
        "0x02/shared_presence_rle_cut_by_layer_end" => {
            assert_snapshot!(err, @"buffer underflow: needed 1 bytes, but only 0 remain");
        }
        "0x02/shared_presence_rle_overrun" => {
            assert_snapshot!(err, @"presence runs overflow the 200 features they cover");
        }
        "0x02/string_dict_code_past_end" => {
            assert_snapshot!(err, @"dictionary index 3 out of bounds (len=3)");
        }
        "0x02/string_dict_entry_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x02/string_dict_entry_past_corpus" => {
            assert_snapshot!(err, @"buffer underflow: needed 31 bytes, but only 30 remain");
        }
        "0x02/string_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x02/tess_polygons_non_polygon_feature" => {
            assert_snapshot!(err, @"geometry[0]: LineString requires outlines, which a triangles-only layer does not store");
        }
        "0x02/tree_cycles_count_mismatch" => {
            assert_snapshot!(err, @"triangle trees are malformed: cycles hold more entries than the trees take");
        }
        "0x02/tree_symbol_above_3" => {
            assert_snapshot!(err, @"triangle trees are malformed: symbol above 3");
        }
        "0x02/tree_symbols_end_inside_tree" => {
            assert_snapshot!(err, @"triangle trees are malformed: symbols end inside a tree");
        }
        "0x02/tri_index_past_layer_vertices" => {
            assert_snapshot!(err, @"triangle tree names vertex 12 of a layer with 12 vertices");
        }
        "0x02/tri_lengths_sum_not_symbol_count" => {
            assert_snapshot!(err, @"triangle trees are malformed: triangle lengths do not sum to the symbol count");
        }
        "0x02/triangle_counts_fewer_than_features" => {
            assert_snapshot!(err, @"triangle trees are malformed: triangle lengths do not sum to the symbol count");
        }
        "0x02/triangles_only_layout_with_point_type" => {
            assert_snapshot!(err, @"geometry[0]: Point requires outlines, which a triangles-only layer does not store");
        }
        "0x02/two_id_columns" => {
            assert_snapshot!(err, @"duplicate value found where unique required");
        }
        "0x02/types_stream_holds_mesh" => {
            assert_snapshot!(err, @"a types stream names geometry type Mesh for feature 1, which only a Meshes layer's header byte may name");
        }
        "0x02/types_stream_type_outside_layout" => {
            assert_snapshot!(err, @"geometry[0]: Polygon requires ring_offsets");
        }
        "0x02/uniform_type_disagrees_with_layout" => {
            assert_snapshot!(err, @"geometry[0]: Polygon requires part_offsets");
        }
        "0x02/value_count_above_32_bits" => {
            assert_snapshot!(err, @"buffer underflow: needed 8 bytes, but only 7 remain");
        }
        "0x02/varint_payload_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x02/vertex_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x02/vertex_family_code_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x20");
        }
        "0x02/vertex_offset_past_dictionary" => {
            assert_snapshot!(err, @"dictionary index 63 out of bounds (len=16)");
        }
        name => panic!(r#"you need to add "{name}" => assert_snapshot!(err, @"{err}"),"#),
    }
}

fn decode_tile(data: &[u8]) -> MltResult<()> {
    let mut dec = Decoder::default();
    for layer in Parser::default().parse_layers(data)? {
        layer.into_tile(&mut dec)?;
    }
    Ok(())
}

fn fixture_name(path: &Path) -> String {
    let dir = path.parent().and_then(Path::file_name).unwrap();
    let stem = path.file_stem().unwrap();
    format!("{}/{}", dir.display(), stem.display())
}
