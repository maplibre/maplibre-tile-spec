use std::path::Path;

use insta::assert_snapshot;
use mlt_core::{Decoder, MltResult, Parser};
use test_each_file::test_each_path;

test_each_path! { for ["mlt"] in "../test/malformed" as malformed => is_rejected }

const REJECTED_WHEN_BUILT: &[&str] = &[
    "0x01/polygon_without_rings",
    "0x02/polygon_without_rings",
    "0x02/types_stream_multiline_in_multipoints_dict",
    "0x02/types_stream_type_outside_layout",
];

fn is_rejected([path]: [&Path; 1]) {
    let data = std::fs::read(path).unwrap();
    let name = fixture_name(path);
    let err = if REJECTED_WHEN_BUILT.contains(&name.as_str()) {
        build_tile(&data).unwrap_err()
    } else {
        decode_tile(&data).unwrap_err()
    };
    match name.as_str() {
        "0x01/bool_bitmap_short" => assert_snapshot!(err, @"a 0-byte stream cannot hold 1 values"),
        "0x01/bool_stream_delta_rle" => {
            assert_snapshot!(err, @"logical encoding DeltaRle is not one a Bool stream has");
        }
        "0x01/bool_stream_varint" => {
            assert_snapshot!(err, @"not implemented: unsupported bool stream encoding");
        }
        "0x01/boolean_rle_bit_count_overflow" => {
            assert_snapshot!(err, @"a 2-byte stream cannot hold 4294967295 values");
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
        "0x01/byte_rle_repeat_value_missing" => {
            assert_snapshot!(err, @"buffer underflow: needed 1 bytes, but only 0 remain");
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
        "0x01/column_type_31" => {
            assert_snapshot!(err, @"error parsing column type: code=31");
        }
        "0x01/column_type_int8" => {
            assert_snapshot!(err, @"error parsing column type: code=13");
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
        "0x01/duplicate_property_name" => {
            assert_snapshot!(err, @"duplicate column name active: the property column repeats the property column");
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
            assert_snapshot!(err, @"a 4-byte stream cannot hold 1280 values");
        }
        "0x01/fastpfor_payload_not_word_aligned" => {
            assert_snapshot!(err, @"FastPFor data byte length expected multiple of 4, got 83");
        }
        "0x01/fastpfor_payload_truncated" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_unused_packed_words" => {
            assert_snapshot!(err, @"FastPFor error: Not enough data in the input buffer");
        }
        "0x01/fastpfor_value_count_mismatch" => {
            assert_snapshot!(err, @"FastPFor error: Decoded 256 elements, expected 257");
        }
        "0x01/fastpfor_value_count_overflow" => {
            assert_snapshot!(err, @"a 84-byte stream cannot hold 4294967295 values");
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
        "0x01/float_stream_fastpfor" => {
            assert_snapshot!(err, @"unsupported physical encoding: FastPFOR floats");
        }
        "0x01/float_stream_varint" => {
            assert_snapshot!(err, @"unsupported physical encoding: varint floats");
        }
        "0x01/frame_size_varint_overlong" => {
            assert_snapshot!(err, @"varint uses more bytes than necessary (non-canonical encoding)");
        }
        "0x01/frame_size_varint_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x01/frame_size_zero" => assert_snapshot!(err, @"layer has zero size"),
        "0x01/fsst_corpus_ends_on_escape" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: corpus ends on an escape marker");
        }
        "0x01/fsst_dictionary_offsets_not_string" => {
            assert_snapshot!(err, @"unexpected stream type Offset(Index), expected StreamType::Offset(OffsetType::String) for offsets");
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
        "0x01/fsst_too_many_symbols" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: the symbol table holds more than 255 symbols");
        }
        "0x01/geometries_stream_too_short" => {
            assert_snapshot!(err, @"geometry[1]: index out of bounds");
        }
        "0x01/geometry_duplicate_stream" => {
            assert_snapshot!(err, @"duplicate value found where unique required");
        }
        "0x01/geometry_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 2 lengths, but the geometry reads 1 of them");
        }
        "0x01/geometry_stream_count_overflow" => {
            assert_snapshot!(err, @"buffer underflow: needed 4294967295 bytes, but only 11 remain");
        }
        "0x01/geometry_stream_count_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x01/geometry_stream_data_none" => {
            assert_snapshot!(err, @"unexpected stream type Data(None)");
        }
        "0x01/geometry_stream_string_offsets" => {
            assert_snapshot!(err, @"unexpected stream type Offset(String)");
        }
        "0x01/geometry_stream_varbinary_lengths" => {
            assert_snapshot!(err, @"unexpected stream type Length(VarBinary)");
        }
        "0x01/geometry_type_unassigned" => {
            assert_snapshot!(err, @"num_enum conversion error: No discriminant in enum `GeometryType` matches the value `9`");
        }
        "0x01/geometry_without_streams" => {
            assert_snapshot!(err, @"geometry requires at least 1 stream, got 0");
        }
        "0x01/geometry_without_vertex_stream" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 1, but the layer holds 0 vertices");
        }
        "0x01/id_count_mismatch_features" => {
            assert_snapshot!(err, @"column id holds 2 values, but the layer has 1 features");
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
        "0x01/layer_trailing_bytes" => {
            assert_snapshot!(err, @"found 1 bytes after the expected end of layer");
        }
        "0x01/length_prefix_sum_wraps" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/linestring_vertex_count_overflow" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 2000000000, but the layer holds 1 vertices");
        }
        "0x01/linestring_without_parts_stream" => {
            assert_snapshot!(err, @"geometry[0]: LineString requires part_offsets");
        }
        "0x01/logical_combination_invalid" => {
            assert_snapshot!(err, @"invalid combination of logical encodings: Morton + None");
        }
        "0x01/long_id_count_overflow" => {
            assert_snapshot!(err, @"a 5-byte stream cannot hold 4294967295 values");
        }
        "0x01/long_id_varint_too_long" => {
            assert_snapshot!(err, @"varint does not fit in 64 bits");
        }
        "0x01/long_id_varint_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 4 bytes, but only 3 remain");
        }
        "0x01/morton_bits_above_16" => {
            assert_snapshot!(err, @"Morton stream uses 17 bits, but at most 16 bits are supported");
        }
        "0x01/morton_delta_on_plain_vertex_stream" => {
            assert_snapshot!(err, @"MortonDelta codes belong in a Data(Morton) stream, not Data(Vertex)");
        }
        "0x01/morton_dictionary_without_offsets" => {
            assert_snapshot!(err, @"a Morton vertex dictionary needs an Offset(Vertex) stream to index it");
        }
        "0x01/morton_shift_overflow" => {
            assert_snapshot!(err, @"Morton stream shifts by 2147483648, but the shift is at most 2^31 - 1");
        }
        "0x01/morton_stream_not_morton_delta" => {
            assert_snapshot!(err, @"a Data(Morton) stream holds Vertex(ComponentwiseDelta) values, but a Morton dictionary holds MortonDelta codes");
        }
        "0x01/multiline_part_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 3 lengths, but the geometry reads 2 of them");
        }
        "0x01/multiline_parts_stream_too_short" => {
            assert_snapshot!(err, @"geometry[2]: index out of bounds");
        }
        "0x01/multipoint_point_count_overflow" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 4294967295, but the layer holds 3 vertices");
        }
        "0x01/multipoint_without_geometries_stream" => {
            assert_snapshot!(err, @"geometry[0]: MultiPoint requires geometry_offsets");
        }
        "0x01/multipolygon_polygon_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/multipolygon_ring_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 3 lengths, but the geometry reads 2 of them");
        }
        "0x01/multipolygon_without_rings_stream" => {
            assert_snapshot!(err, @"geometry[0]: MultiPolygon requires ring_offsets");
        }
        "0x01/no_geometry_column" => {
            assert_snapshot!(err, @"missing geometry column in feature table");
        }
        "0x01/parts_stream_too_short" => assert_snapshot!(err, @"geometry[1]: index out of bounds"),
        "0x01/physical_code_11" => {
            assert_snapshot!(err, @"error parsing physical encoding: code=3");
        }
        "0x01/point_feature_count_overflow" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 2000000000, but the layer holds 1 vertices");
        }
        "0x01/point_vertex_offset_unreferenced" => {
            assert_snapshot!(err, @"16 features without offsets or triangles need 16 vertices, but the layer holds 17");
        }
        "0x01/point_vertex_unreferenced" => {
            assert_snapshot!(err, @"1 features without offsets or triangles need 1 vertices, but the layer holds 2");
        }
        "0x01/polygon_ring_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/polygon_rings_stream_too_short" => {
            assert_snapshot!(err, @"geometry[2]: index out of bounds");
        }
        "0x01/polygon_without_rings" => assert_snapshot!(err, @"geometry[0]: polygon has no rings"),
        "0x01/polygon_without_rings_stream" => {
            assert_snapshot!(err, @"geometry[0]: Polygon requires ring_offsets");
        }
        "0x01/polygon_without_topology_streams" => {
            assert_snapshot!(err, @"geometry[0]: Polygon requires part_offsets");
        }
        "0x01/present_count_mismatch_features" => {
            assert_snapshot!(err, @"column val holds 2 values, but the layer has 1 features");
        }
        "0x01/present_stream_missing" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x01/present_stream_on_non_nullable" => {
            assert_snapshot!(err, @"found 2 bytes after the expected end of layer");
        }
        "0x01/raw_int_stream_shorter_than_count" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 1");
        }
        "0x01/ring_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 2 lengths, but the geometry reads 1 of them");
        }
        "0x01/ring_lengths_without_part_lengths" => {
            assert_snapshot!(err, @"geometry: ring lengths without part lengths");
        }
        "0x01/ring_vertex_count_past_end" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 8, but the layer holds 6 vertices");
        }
        "0x01/rings_stream_too_short" => assert_snapshot!(err, @"geometry[2]: index out of bounds"),
        "0x01/rle_raw_run_lengths_overflow" => {
            assert_snapshot!(err, @"invalid RLE run length (cannot convert to usize): value=2");
        }
        "0x01/rle_raw_runs_sum_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 3, got 4");
        }
        "0x01/rle_run_length_overflow" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 4294967295");
        }
        "0x01/rle_runs_header_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 2");
        }
        "0x01/rle_runs_sum_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 5");
        }
        "0x01/rle_value_count_overflow" => {
            assert_snapshot!(err, @"decodable stream size expected 2147483647, got 4");
        }
        "0x01/second_layer_size_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x01/shared_dict_child_count_overflow" => {
            assert_snapshot!(err, @"buffer underflow: needed 2147483647 bytes, but only 112 remain");
        }
        "0x01/shared_dict_child_not_string" => {
            assert_snapshot!(err, @"a shared dictionary child of type OptI32 is not a string column");
        }
        "0x01/shared_dict_child_row_count_mismatch" => {
            assert_snapshot!(err, @"column name:en holds 2 values, but the layer has 1 features");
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
        "0x01/shared_dict_entry_past_corpus" => {
            assert_snapshot!(err, @"string 0 ends at byte 31, past the 30-byte corpus");
        }
        "0x01/shared_dict_five_streams_before_corpus" => {
            assert_snapshot!(err, @"unsupported string stream count (expected between 2 and 5): 6");
        }
        "0x01/shared_dict_fsst_without_symbol_lengths" => {
            assert_snapshot!(err, @"shared dictionary requires at least 2 streams, got 3");
        }
        "0x01/shared_dict_nesting_too_deep" => {
            assert_snapshot!(err, @"a shared dictionary child of type SharedDict is not a string column");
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
        "0x01/string_dict_codes_fewer_than_present" => {
            assert_snapshot!(err, @"presence stream has 6 bits set but 4 values provided");
        }
        "0x01/string_dict_codes_more_than_present" => {
            assert_snapshot!(err, @"presence stream has 3 bits set but 4 values provided");
        }
        "0x01/string_dict_entry_past_corpus" => {
            assert_snapshot!(err, @"string 0 ends at byte 31, past the 30-byte corpus");
        }
        "0x01/string_dictionary_data_none" => {
            assert_snapshot!(err, @"unexpected stream type Data(None), expected StreamType::Data(DictionaryType::Single) for data");
        }
        "0x01/string_dictionary_lengths_varbinary" => {
            assert_snapshot!(err, @"unexpected stream type Length(VarBinary), expected StreamType::Length(LengthType::Dictionary) for lengths");
        }
        "0x01/string_dictionary_without_offsets" => {
            assert_snapshot!(err, @"unexpected stream type Data(Single), expected StreamType::Data(DictionaryType::None) for data");
        }
        "0x01/string_fsst_without_dictionary" => {
            assert_snapshot!(err, @"unexpected stream type Data(Fsst), expected StreamType::Data(DictionaryType::None) for data");
        }
        "0x01/string_fsst_without_offsets" => {
            assert_snapshot!(err, @"v1 FSST string column of 4 streams has no `Offset/String` stream");
        }
        "0x01/string_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x01/string_lengths_exceed_data" => {
            assert_snapshot!(err, @"string 2 ends at byte 186, past the 169-byte corpus");
        }
        "0x01/string_lengths_fewer_than_present" => {
            assert_snapshot!(err, @"presence stream has 2 bits set but 1 values provided");
        }
        "0x01/string_lengths_more_than_present" => {
            assert_snapshot!(err, @"presence stream has 1 bits set but 2 values provided");
        }
        "0x01/string_optional_without_streams" => {
            assert_snapshot!(err, @"unsupported string stream count (expected between 2 and 5): 0");
        }
        "0x01/string_splits_char" => {
            assert_snapshot!(err, @"string 0 ends at byte 2, inside a character");
        }
        "0x01/string_stream_count_above_5" => {
            assert_snapshot!(err, @"unsupported string stream count (expected between 2 and 5): 6");
        }
        "0x01/string_stream_count_unsupported" => {
            assert_snapshot!(err, @"unsupported string stream count (expected between 2 and 5): 1");
        }
        "0x01/string_stream_type_wrong" => {
            assert_snapshot!(err, @"unexpected stream type Length(Dictionary), expected StreamType::Length(LengthType::VarBinary) for lengths");
        }
        "0x01/tessellated_points_without_outlines" => {
            assert_snapshot!(err, @"not implemented: v1 triangles without outline topology");
        }
        "0x01/tessellated_polygon_without_outlines" => {
            assert_snapshot!(err, @"geometry[0]: Polygon requires part_offsets");
        }
        "0x01/tessellation_index_count_not_3x_triangles" => {
            assert_snapshot!(err, @"2 triangles need 6 indices, but the index stream holds 3");
        }
        "0x01/tessellation_index_past_feature_vertices" => {
            assert_snapshot!(err, @"geometry[0]: triangle index 9 is past the feature's 3 vertices");
        }
        "0x01/tessellation_index_without_triangles" => {
            assert_snapshot!(err, @"triangle counts and a triangle index come as a pair");
        }
        "0x01/tessellation_triangles_without_index" => {
            assert_snapshot!(err, @"triangle counts and a triangle index come as a pair");
        }
        "0x01/triangle_count_overflow" => {
            assert_snapshot!(err, @"4294967295 triangles need 12884901885 indices, but the index stream holds 3");
        }
        "0x01/triangle_index_buffer_longer_than_triangles" => {
            assert_snapshot!(err, @"1 triangles need 3 indices, but the index stream holds 6");
        }
        "0x01/triangle_lengths_fewer_than_polygons" => {
            assert_snapshot!(err, @"1 triangle lengths for 2 polygon or mesh features, which hold one each");
        }
        "0x01/triangle_lengths_sum_wraps" => {
            assert_snapshot!(err, @"Integer overflow");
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
        "0x01/unreferenced_vertices" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 4, but the layer holds 6 vertices");
        }
        "0x01/varint_not_canonical" => {
            assert_snapshot!(err, @"varint uses more bytes than necessary (non-canonical encoding)");
        }
        "0x01/varint_payload_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x01/varint_stream_value_count_exceeds_bytes" => {
            assert_snapshot!(err, @"a 1-byte stream cannot hold 2 values");
        }
        "0x01/varint_stream_value_count_overflow" => {
            assert_snapshot!(err, @"a 1-byte stream cannot hold 4294967295 values");
        }
        "0x01/vertex_encoding_unassigned" => {
            assert_snapshot!(err, @"error parsing logical technique: code=160");
        }
        "0x01/vertex_offset_past_dictionary" => {
            assert_snapshot!(err, @"dictionary index 63 out of bounds (len=16)");
        }
        "0x01/vertex_offset_stream_longer_than_topology" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 15, but the layer holds 16 vertices");
        }
        "0x01/vertex_offset_stream_shorter_than_topology" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 16, but the layer holds 15 vertices");
        }
        "0x01/vertex_stream_odd_word_count" => {
            assert_snapshot!(err, @"a vertex stream of 3 words does not hold whole vertices of 2 words");
        }
        "0x02/alp_base_above_64_bits" => {
            assert_snapshot!(err, @"varint does not fit in 64 bits");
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
        "0x02/bitpack_width_above_8" => {
            assert_snapshot!(err, @"bit-packed stream width 9 is outside 1..=8");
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
        "0x02/column_count_overflow" => {
            assert_snapshot!(err, @"buffer underflow: needed 4294967295 bytes, but only 0 remain");
        }
        "0x02/column_count_past_columns" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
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
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x10");
        }
        "0x02/duplicate_layer_name" => assert_snapshot!(err, @"two v2 layers are named layer1"),
        "0x02/duplicate_m_value_name" => {
            assert_snapshot!(err, @"duplicate column name m0: the m-value column repeats the m-value column");
        }
        "0x02/duplicate_property_name" => {
            assert_snapshot!(err, @"duplicate column name a: the property column repeats the property column");
        }
        "0x02/explicit_count_above_implied" => {
            assert_snapshot!(err, @"column val holds 2 values, but the layer has 1 features");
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
            assert_snapshot!(err, @"a 4-byte stream cannot hold 1152 values");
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
        "0x02/feature_count_above_i32_max" => {
            assert_snapshot!(err, @"feature count 2147483648 is above the 2^31 - 1 features a layer can hold");
        }
        "0x02/feature_count_overflow" => {
            assert_snapshot!(err, @"a 3-byte stream cannot hold 2000000000 values");
        }
        "0x02/float_alp_without_physical" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x10");
        }
        "0x02/float_family_code_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x28");
        }
        "0x02/frame_size_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 16 bytes)");
        }
        "0x02/frame_size_varint_overlong" => {
            assert_snapshot!(err, @"varint uses more bytes than necessary (non-canonical encoding)");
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
        "0x02/fsst_decoded_length_mismatch" => {
            assert_snapshot!(err, @"string 2 ends at byte 186, past the 169-byte corpus");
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
        "0x02/fsst_too_many_symbols" => {
            assert_snapshot!(err, @"FSST-compressed data is malformed: the symbol table holds more than 255 symbols");
        }
        "0x02/geometry_layout_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 geometry layout: code=15");
        }
        "0x02/geometry_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 2 lengths, but the geometry reads 1 of them");
        }
        "0x02/geometry_type_unassigned" => {
            assert_snapshot!(err, @"num_enum conversion error: No discriminant in enum `GeometryType` matches the value `7`");
        }
        "0x02/id_and_long_id_columns" => {
            assert_snapshot!(err, @"duplicate value found where unique required");
        }
        "0x02/id_explicit_count_above_implied" => {
            assert_snapshot!(err, @"column id holds 2 values, but the layer has 1 features");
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
        "0x02/m_value_count_mismatch_geometry" => {
            assert_snapshot!(err, @"m-value column val holds 7 values, but needs 8: one per vertex, or per triangle when triangle-scoped");
        }
        "0x02/m_value_count_overflow" => {
            assert_snapshot!(err, @"buffer underflow: needed 4294967295 bytes, but only 28 remain");
        }
        "0x02/m_value_name_repeats_property" => {
            assert_snapshot!(err, @"duplicate column name prop: the m-value column repeats the property column");
        }
        "0x02/m_value_scope_reserved" => {
            assert_snapshot!(err, @"m-value scope byte 2 is reserved: only 0 (vertex) and 1 (triangle) are defined");
        }
        "0x02/m_value_section_empty" => {
            assert_snapshot!(err, @"the v2 layer header byte claims an m-value section, but it holds no columns");
        }
        "0x02/m_value_shared_presence_out_of_range" => {
            assert_snapshot!(err, @"error parsing column type: code=70");
        }
        "0x02/m_value_stream_without_count" => {
            assert_snapshot!(err, @"m-value column val has no implied count, so its leading stream must write one: encoding byte 0x08");
        }
        "0x02/m_value_type_id" => assert_snapshot!(err, @"error parsing column type: code=0"),
        "0x02/m_value_type_shared_dict" => {
            assert_snapshot!(err, @"error parsing column type: code=15");
        }
        "0x02/m_value_type_struct" => assert_snapshot!(err, @"error parsing column type: code=12"),
        "0x02/m_value_varint_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 6 bytes, but only 5 remain");
        }
        "0x02/m_values_on_points_layout" => {
            assert_snapshot!(err, @"v2 geometry layout Points gives no per-feature vertex count, so it cannot carry m-values");
        }
        "0x02/m_values_on_tess_polygons_layout" => {
            assert_snapshot!(err, @"v2 geometry layout TessPolygons gives no per-feature vertex count, so it cannot carry m-values");
        }
        "0x02/mesh_corner_outside_feature_run" => {
            assert_snapshot!(err, @"a triangle of mesh feature 0 names vertex 5, outside the feature's run 0..4");
        }
        "0x02/mesh_geo_lengths_fewer_than_features" => {
            assert_snapshot!(err, @"a Meshes layer of 2 features holds 1 geo lengths, not one per feature");
        }
        "0x02/mesh_geo_lengths_sum_mismatch" => {
            assert_snapshot!(err, @"the geo lengths of a Meshes layer sum to 4 vertices, but its vertex stream holds 3");
        }
        "0x02/mesh_geo_lengths_sum_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x02/mesh_index_past_vertex_count" => {
            assert_snapshot!(err, @"triangle tree names vertex 3 of a layer with 3 vertices");
        }
        "0x02/mesh_tri_lengths_sum_mismatch" => {
            assert_snapshot!(err, @"triangle trees are malformed: triangle lengths do not sum to the symbol count");
        }
        "0x02/mesh_triangle_lengths_fewer_than_features" => {
            assert_snapshot!(err, @"1 triangle lengths for 2 polygon or mesh features, which hold one each");
        }
        "0x02/mesh_triangles_without_vertices" => {
            assert_snapshot!(err, @"a triangle of mesh feature 0 names vertex 0, outside the feature's run 0..0");
        }
        "0x02/mesh_vertices_without_z" => {
            assert_snapshot!(err, @"a mesh needs (x, y, z) vertices, so its layer needs a z step");
        }
        "0x02/meshes_layout_with_other_uniform_type" => {
            assert_snapshot!(err, @"uniform geometry type Some(Polygon) cannot go with geometry layout Meshes: a Mesh needs the Meshes layout, which holds nothing else");
        }
        "0x02/meshes_layout_with_types_stream" => {
            assert_snapshot!(err, @"uniform geometry type None cannot go with geometry layout Meshes: a Mesh needs the Meshes layout, which holds nothing else");
        }
        "0x02/morton_shift_overflow" => {
            assert_snapshot!(err, @"Morton stream shifts by 2147483648, but the shift is at most 2^31 - 1");
        }
        "0x02/multiline_part_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 3 lengths, but the geometry reads 2 of them");
        }
        "0x02/multipoint_point_count_overflow" => {
            assert_snapshot!(err, @"the geometry offsets end at vertex 4294967295, but the layer holds 3 vertices");
        }
        "0x02/multipolygon_ring_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 3 lengths, but the geometry reads 2 of them");
        }
        "0x02/nested_leaf_below_list_without_count" => {
            assert_snapshot!(err, @"nested node items.id has no implied count, so its leading stream must write one: encoding byte 0x08");
        }
        "0x02/nested_leaf_count_above_present" => {
            assert_snapshot!(err, @"presence stream has 2 bits set but 3 values provided");
        }
        "0x02/nested_leaf_presence_overcount" => {
            assert_snapshot!(err, @"presence stream has 9 bits set but 8 values provided");
        }
        "0x02/nested_list_length_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x02/nested_list_lengths_disagree" => {
            assert_snapshot!(err, @"a nested lengths stream sums to 4, but the node below it holds 3");
        }
        "0x02/nested_list_lengths_sum_wraps" => assert_snapshot!(err, @"Integer overflow"),
        "0x02/nested_list_lengths_without_count" => {
            assert_snapshot!(err, @"nested node items has no implied count, so its leading stream must write one: encoding byte 0x08");
        }
        "0x02/nested_map_keys_without_count" => {
            assert_snapshot!(err, @"nested node tags has no implied count, so its leading stream must write one: encoding byte 0x09");
        }
        "0x02/nested_map_lengths_disagree" => {
            assert_snapshot!(err, @"a nested lengths stream sums to 5, but the node below it holds 4");
        }
        "0x02/nested_map_presence_overcount" => {
            assert_snapshot!(err, @"presence stream has 4 bits set but 3 values provided");
        }
        "0x02/nested_name_repeats_property" => {
            assert_snapshot!(err, @"duplicate column name obj: the property column repeats the nested column");
        }
        "0x02/nested_node_presence_reserved" => {
            assert_snapshot!(err, @"error parsing column type: code=43");
        }
        "0x02/nested_node_type_id" => assert_snapshot!(err, @"error parsing column type: code=0"),
        "0x02/nested_node_type_shared_dict" => {
            assert_snapshot!(err, @"error parsing column type: code=15");
        }
        "0x02/nested_presence_below_list_without_count" => {
            assert_snapshot!(err, @"nested node items has no implied count, so its leading stream must write one: encoding byte 0x00");
        }
        "0x02/nested_presence_count_above_parent" => {
            assert_snapshot!(err, @"a nested lengths stream sums to 3, but the node below it holds 4");
        }
        "0x02/nested_root_presence_overcount" => {
            assert_snapshot!(err, @"nested column items runs over 4 values, but its root holds 3");
        }
        "0x02/nested_struct_duplicate_field_name" => {
            assert_snapshot!(err, @"duplicate field name in a struct node: name");
        }
        "0x02/nested_struct_ends_before_field" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x02/nested_struct_field_count_past_end" => {
            assert_snapshot!(err, @"buffer underflow: needed 100 bytes, but only 31 remain");
        }
        "0x02/nested_struct_without_fields" => {
            assert_snapshot!(err, @"a struct node holds no fields");
        }
        "0x02/nested_too_deep" => {
            assert_snapshot!(err, @"a nested column is 9 levels deep, more than the 8 the format allows");
        }
        "0x02/polygon_without_rings" => assert_snapshot!(err, @"geometry[0]: polygon has no rings"),
        "0x02/predicted_bit_data_ends_in_codeword" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice bits are cut short");
        }
        "0x02/predicted_bit_data_missing" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice bits are cut short");
        }
        "0x02/predicted_bit_data_trailing_byte" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: bytes after the last rice value");
        }
        "0x02/predicted_byte_len_not_minimal" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: bytes after the last rice value");
        }
        "0x02/predicted_byte_len_past_payload" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice bits are cut short");
        }
        "0x02/predicted_copy_backward_past_vertex_0" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: copy source out of range");
        }
        "0x02/predicted_copy_dist_past_start" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: copy source out of range");
        }
        "0x02/predicted_copy_dist_zero" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: copy source out of range");
        }
        "0x02/predicted_copy_op_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 1 bytes, but only 0 remain");
        }
        "0x02/predicted_copy_past_last_vertex" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: copy past the last vertex");
        }
        "0x02/predicted_copy_single_backward" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: a one-vertex copy has a direction");
        }
        "0x02/predicted_copy_source_not_decoded" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: copy reads a vertex not yet decoded");
        }
        "0x02/predicted_count_varint_not_minimal" => {
            assert_snapshot!(err, @"varint uses more bytes than necessary (non-canonical encoding)");
        }
        "0x02/predicted_empty_payload" => {
            assert_snapshot!(err, @"a 0-byte stream cannot hold 1 values");
        }
        "0x02/predicted_escape_bits_cut_short" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice bits are cut short");
        }
        "0x02/predicted_escape_value_above_u32" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice value exceeds 32 bits");
        }
        "0x02/predicted_escape_width_above_32" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice escape wider than 32 bits");
        }
        "0x02/predicted_line_guess_3" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: unknown line guess");
        }
        "0x02/predicted_line_ref_byte_left_over" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: bytes after the last reference bit");
        }
        "0x02/predicted_line_ref_index_past_slots" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: reference index past the slots");
        }
        "0x02/predicted_line_ref_missing_bit" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: reference bits are cut short");
        }
        "0x02/predicted_line_ref_padding_bit_set" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: bytes after the last reference bit");
        }
        "0x02/predicted_ops_len_past_payload" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: copy ops are cut short");
        }
        "0x02/predicted_padding_bit_set" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice padding bit is set");
        }
        "0x02/predicted_parameter_byte_missing" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice parameters are cut short");
        }
        "0x02/predicted_run_alignment_padding_set" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice padding bit is set");
        }
        "0x02/predicted_shared_count_above_class" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: more shared vertices than vertices in a stream");
        }
        "0x02/predicted_shared_count_below_copies" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: shared vertices disagree with the stream lengths");
        }
        "0x02/predicted_shared_count_without_copy" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: shared vertices disagree with the stream lengths");
        }
        "0x02/predicted_shared_start_without_copy" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: shared vertices disagree with the stream lengths");
        }
        "0x02/predicted_z_escape_width_above_32" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: rice escape wider than 32 bits");
        }
        "0x02/predicted_z_param_reserved_bits" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: reserved z parameter bit set");
        }
        "0x02/predicted_z_zero_flag_with_k" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: z parameter with the zero flag has a nonzero k");
        }
        "0x02/presence_nibble_above_shared_range" => {
            assert_snapshot!(err, @"error parsing column type: code=182");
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
        "0x02/ring_lengths_unread" => {
            assert_snapshot!(err, @"a length stream holds 2 lengths, but the geometry reads 1 of them");
        }
        "0x02/ring_vertex_count_past_end" => {
            assert_snapshot!(err, @"predicted vertex stream is malformed: a run ends past the last vertex");
        }
        "0x02/rle_byte_value_missing" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x02/rle_odd_varint_count" => {
            assert_snapshot!(err, @"invalid RLE run length (cannot convert to usize): value=3");
        }
        "0x02/rle_physical_nonzero" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x29");
        }
        "0x02/rle_run_length_overflow" => {
            assert_snapshot!(err, @"decodable stream size expected 1, got 4294967295");
        }
        "0x02/rle_runs_sum_mismatch" => {
            assert_snapshot!(err, @"decodable stream size expected 2, got 1");
        }
        "0x02/rle_value_count_overflow" => {
            assert_snapshot!(err, @"decodable stream size expected 4294967295, got 1");
        }
        "0x02/shared_dict_child_count_past_layer_end" => {
            assert_snapshot!(err, @"buffer underflow: needed 18800635 bytes, but only 69 remain");
        }
        "0x02/shared_dict_child_names_duplicate" => {
            assert_snapshot!(err, @"duplicate column name name:de: the property column repeats the property column");
        }
        "0x02/shared_dict_child_nested" => {
            assert_snapshot!(err, @"error parsing column type: code=12");
        }
        "0x02/shared_dict_child_not_string" => {
            assert_snapshot!(err, @"error parsing column type: code=5");
        }
        "0x02/shared_dict_code_past_end" => {
            assert_snapshot!(err, @"dictionary index 3 out of bounds (len=3)");
        }
        "0x02/shared_dict_entry_past_corpus" => {
            assert_snapshot!(err, @"string 0 ends at byte 7, past the 6-byte corpus");
        }
        "0x02/shared_dict_corpus_without_count" => {
            assert_snapshot!(err, @"a v2 Length(Dictionary) stream carries no value count, and nothing in its context implies one: encoding byte 0x08");
        }
        "0x02/shared_dict_kind_reserved" => {
            assert_snapshot!(err, @"error parsing column type: code=47");
        }
        "0x02/shared_presence_bitmap_past_layer_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 2 bytes)");
        }
        "0x02/shared_presence_coding_explicit_count" => {
            assert_snapshot!(err, @"unknown presence coding byte: 0x90");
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
        "0x02/shared_presence_rle_feature_count_overflow" => {
            assert_snapshot!(err, @"2147483647 byte-RLE presence bits need more than the 277 bytes left");
        }
        "0x02/shared_presence_rle_literal_cut_by_layer_end" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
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
            assert_snapshot!(err, @"string 0 ends at byte 31, past the 30-byte corpus");
        }
        "0x02/string_invalid_utf8" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 0");
        }
        "0x02/string_invalid_utf8_past_last_string" => {
            assert_snapshot!(err, @"UTF-8 decode error: invalid utf-8 sequence of 1 bytes from index 2");
        }
        "0x02/string_lengths_exceed_data" => {
            assert_snapshot!(err, @"string 2 ends at byte 186, past the 169-byte corpus");
        }
        "0x02/string_lengths_more_than_present" => {
            assert_snapshot!(err, @"presence stream has 1 bits set but 2 values provided");
        }
        "0x02/string_splits_char" => {
            assert_snapshot!(err, @"string 0 ends at byte 2, inside a character");
        }
        "0x02/tess_outlines_tri_lengths_count_wrong" => {
            assert_snapshot!(err, @"2 triangle lengths for 1 polygon or mesh features, which hold one each");
        }
        "0x02/tess_polygons_non_polygon_feature" => {
            assert_snapshot!(err, @"geometry[0]: LineString requires outlines, which a triangles-only layer does not store");
        }
        "0x02/tree_cycles_count_mismatch" => {
            assert_snapshot!(err, @"triangle trees are malformed: cycles hold more entries than the trees take");
        }
        "0x02/tree_cycles_end_inside_tree" => {
            assert_snapshot!(err, @"triangle trees are malformed: cycles end inside a tree");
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
            assert_snapshot!(err, @"0 triangle lengths for 1 polygon or mesh features, which hold one each");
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
        "0x02/types_stream_multiline_in_multipoints_dict" => {
            assert_snapshot!(err, @"geometry[0]: MultiLineString requires part_offsets");
        }
        "0x02/types_stream_type_outside_layout" => {
            assert_snapshot!(err, @"geometry[0]: Polygon requires ring_offsets");
        }
        "0x02/uint8_stream_fastpfor" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x0C");
        }
        "0x02/uint8_stream_varint" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x08");
        }
        "0x02/uniform_mesh_outside_meshes_layout" => {
            assert_snapshot!(err, @"uniform geometry type Some(Mesh) cannot go with geometry layout Points: a Mesh needs the Meshes layout, which holds nothing else");
        }
        "0x02/uniform_type_disagrees_with_layout" => {
            assert_snapshot!(err, @"uniform geometry type Polygon needs topology streams the Points layout does not have");
        }
        "0x02/value_count_above_32_bits" => {
            assert_snapshot!(err, @"varint does not fit in 32 bits");
        }
        "0x02/varint_not_canonical" => {
            assert_snapshot!(err, @"varint uses more bytes than necessary (non-canonical encoding)");
        }
        "0x02/varint_payload_truncated" => {
            assert_snapshot!(err, @"buffer underflow: needed 2 bytes, but only 1 remain");
        }
        "0x02/varint_stream_value_count_overflow" => {
            assert_snapshot!(err, @"a 1-byte stream cannot hold 4294967295 values");
        }
        "0x02/vertex_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x02/vertex_extension_bit_1" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x0A");
        }
        "0x02/vertex_offset_past_dictionary" => {
            assert_snapshot!(err, @"dictionary index 63 out of bounds (len=16)");
        }
        "0x02/xyz_vertex_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x02/z_axis_reserved_bits" => assert_snapshot!(err, @"z byte 18 sets a bit above bit 3"),
        "0x02/z_with_morton" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x09");
        }
        name => panic!(r#"you need to add "{name}" => assert_snapshot!(err, @"{err}"),"#),
    }
}

fn decode_tile(data: &[u8]) -> MltResult<()> {
    Decoder::default().decode_all(Parser::default().parse_layers(data)?)?;
    Ok(())
}

fn build_tile(data: &[u8]) -> MltResult<()> {
    decode_tile(data).expect("a tile on REJECTED_WHEN_BUILT decodes");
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
