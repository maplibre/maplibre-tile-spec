use std::path::Path;

use insta::assert_snapshot;
use mlt_core::{Decoder, MltResult, Parser};
use test_each_file::test_each_path;

test_each_path! { for ["mlt"] in "../test/malformed" as malformed => is_rejected }

const KNOWN_ACCEPTED: &[&str] = &[];

fn is_rejected([path]: [&Path; 1]) {
    let data = std::fs::read(path).unwrap();
    let name = fixture_name(path);
    if KNOWN_ACCEPTED.contains(&name.as_str()) {
        decode_tile(&data).expect("listed in KNOWN_ACCEPTED so it should decode, remove this");
        return;
    }
    let err = decode_tile(&data).unwrap_err();
    match name.as_str() {
        "0x01/bool_stream_varint" => {
            assert_snapshot!(err, @"not implemented: unsupported bool stream encoding");
        }
        "0x01/byte_length_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 127 bytes)");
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
        "0x01/extent_zero" => assert_snapshot!(err, @"invalid extent: 0"),
        "0x01/f32_stream_shorter_than_count" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 3");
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
        "0x01/linestring_vertex_count_overflow" => {
            assert_snapshot!(err, @"geometry[0]: vertex 1 out of bounds (count=1)");
        }
        "0x01/logical_combination_invalid" => {
            assert_snapshot!(err, @"invalid combination of logical encodings: Morton + None");
        }
        "0x01/no_geometry_column" => {
            assert_snapshot!(err, @"missing geometry column in feature table");
        }
        "0x01/physical_code_11" => {
            assert_snapshot!(err, @"error parsing physical encoding: code=3");
        }
        "0x01/point_feature_count_overflow" => {
            assert_snapshot!(err, @"memory limit exceeded: limit=67108864, used=0, requested=480000000");
        }
        "0x01/polygon_ring_count_overflow" => assert_snapshot!(err, @"Integer overflow"),
        "0x01/polygon_without_rings" => assert_snapshot!(err, @"geometry[0]: polygon has no rings"),
        "0x01/raw_int_stream_shorter_than_count" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 1");
        }
        "0x01/second_layer_size_past_end" => {
            assert_snapshot!(err, @"unexpected end of input (unable to take 1 bytes)");
        }
        "0x01/stream_category_unassigned" => {
            assert_snapshot!(err, @"error parsing stream type: code=67");
        }
        "0x01/stream_subtype_unassigned" => {
            assert_snapshot!(err, @"error parsing stream type: code=23");
        }
        "0x01/two_geometry_columns" => {
            assert_snapshot!(err, @"multiple geometry columns found (only one allowed)");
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
        "0x02/bitpacked_physical_nonzero" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x48");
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
        "0x02/duplicate_m_value_name" => {
            assert_snapshot!(err, @"duplicate column name m0: the m-value column repeats the m-value column");
        }
        "0x02/duplicate_property_name" => {
            assert_snapshot!(err, @"duplicate column name a: the property column repeats the property column");
        }
        "0x02/extension_bits_on_plain_stream" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x09");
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
        "0x02/geometry_layout_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 geometry layout: code=15");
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
        "0x02/m_value_name_repeats_property" => {
            assert_snapshot!(err, @"duplicate column name prop: the m-value column repeats the property column");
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
        "0x02/raw_float_physical_varint" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x08");
        }
        "0x02/raw_u32_byte_length_not_4n" => {
            assert_snapshot!(err, @"decodable stream size expected 4, got 3");
        }
        "0x02/rle_physical_nonzero" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x29");
        }
        "0x02/shared_presence_flag_without_fields" => {
            assert_snapshot!(err, @"error parsing v2 layer layout byte: 0x80");
        }
        "0x02/shared_presence_ref_past_count" => {
            assert_snapshot!(err, @"error parsing column type: code=86");
        }
        "0x02/two_id_columns" => {
            assert_snapshot!(err, @"duplicate value found where unique required");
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
        "0x02/vertex_family_code_unassigned" => {
            assert_snapshot!(err, @"error parsing v2 stream encoding byte: 0x20");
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
