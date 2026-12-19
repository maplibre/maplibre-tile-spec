//! Tiles that break the frame, layer header, column header or stream header.

use super::Case;
use crate::edit::Editor as _;

pub fn cases() -> Vec<Case> {
    vec![
        Case::new(
            "0x02/frame_size_past_end",
            "0x02/point",
            "A layer `size` 1 byte past the end of the tile",
        )
        .truncate("layer[0]", 1)
        .keep_lengths(),
        Case::new(
            "0x01/second_layer_size_past_end",
            "0x01/id",
            "A second frame of `size` 2 with only its tag byte left",
        )
        .insert_after("layer[0]", &[0x02, 0x01])
        .keep_lengths(),
        Case::new(
            "0x01/unknown_tag_size_past_end",
            "0x01/point",
            "A frame of tag `0x7F` and `size` 3 with 2 bytes left",
        )
        .insert_after("layer[0]", &[0x03, 0x7f, 0x00])
        .keep_lengths(),
        Case::new(
            "0x01/frame_size_zero",
            "0x01/point",
            "A second frame of `size` 0, followed by a tag byte",
        )
        .insert_after("layer[0]", &[0x00, 0x00])
        .keep_lengths(),
        Case::new(
            "0x02/frame_size_zero",
            "0x02/point",
            "A second frame of `size` 0, followed by a tag byte",
        )
        .insert_after("layer[0]", &[0x00, 0x00])
        .keep_lengths(),
        Case::new(
            "0x01/frame_size_varint_truncated",
            "0x01/point",
            "A second frame `size` varint cut after `80` by the end of the tile",
        )
        .insert_after("layer[0]", &[0x80])
        .keep_lengths(),
        Case::new(
            "0x02/frame_size_varint_truncated",
            "0x02/point",
            "A second frame `size` varint cut after `80` by the end of the tile",
        )
        .insert_after("layer[0]", &[0x80])
        .keep_lengths(),
        Case::new(
            "0x01/layer_body_truncated",
            "0x01/point",
            "A vertex stream 1 byte past the end of its layer and the tile",
        )
        .set_varint("layer[0]/size", 22)
        .truncate("layer[0]", 1)
        .keep_lengths(),
        Case::new(
            "0x02/layer_body_truncated",
            "0x02/point",
            "A column count 1 byte past the end of its layer and the tile",
        )
        .set_varint("layer[0]/size", 17)
        .truncate("layer[0]", 1)
        .keep_lengths(),
        Case::new("0x02/layer_name_empty", "0x02/point", "An empty layer name")
            .set_bytes("layer[0]/name", &[0]),
        Case::new(
            "0x01/layer_name_invalid_utf8",
            "0x01/point",
            "A layer name with a `0xFF` byte",
        )
        .set_bytes("layer[0]/name", b"\x06\xffayer1"),
        Case::new(
            "0x02/layer_name_invalid_utf8",
            "0x02/point",
            "A layer name with a `0xFF` byte",
        )
        .set_bytes("layer[0]/name", b"\x06\xffayer1"),
        Case::new(
            "0x01/layer_name_length_past_end",
            "0x01/point",
            "A layer name of 127 bytes in a 23-byte layer",
        )
        .set_bytes("layer[0]/name", b"\x7flayer1"),
        Case::new(
            "0x02/layer_name_length_past_end",
            "0x02/point",
            "A layer name of 127 bytes in an 18-byte layer",
        )
        .set_bytes("layer[0]/name", b"\x7flayer1"),
        Case::new("0x01/extent_zero", "0x01/point", "A layer `extent` of 0")
            .set_varint("layer[0]/extent", 0),
        Case::new(
            "0x01/column_count_overflow",
            "0x01/point",
            "A column count of 4,294,967,295 and no columns",
        )
        .set_varint("layer[0]/column_count", 0xffff_ffff)
        .delete("layer[0]/column_schema[0]")
        .delete("layer[0]/column[0]"),
        Case::new(
            "0x02/feature_count_above_i32_max",
            "0x02/point",
            "A layer of 2,147,483,648 features and 1 vertex",
        )
        .set_varint("layer[0]/feature_count", 0x8000_0000),
        Case::new(
            "0x02/uniform_type_disagrees_with_layout",
            "0x02/point",
            "A uniform `Polygon` type on the `Points` layout",
        )
        .set_bits("layer[0]/header", 0x70, 3),
        Case::new(
            "0x02/shared_presence_flag_without_fields",
            "0x02/point",
            "The shared presence flag with 0 shared fields",
        )
        .set_byte("layer[0]/layout", 0x80),
        Case::new(
            "0x01/two_geometry_columns",
            "0x01/point",
            "A layer of 2 `Geometry` columns",
        )
        .set_varint("layer[0]/column_count", 2)
        .duplicate("layer[0]/column_schema[0]")
        .duplicate("layer[0]/column[0]"),
        Case::new(
            "0x01/column_type_out_of_range",
            "0x01/prop_i32",
            "A column of type code 32, unassigned in v1",
        )
        .set_byte("layer[0]/column_schema[1]/type", 0x20),
        Case::new(
            "0x01/column_type_31",
            "0x01/prop_i32",
            "A column of type code 31, unassigned in v1 and a map column in other decoders",
        )
        .set_byte("layer[0]/column_schema[1]/type", 0x1f),
        Case::new(
            "0x01/column_name_invalid_utf8",
            "0x01/prop_i32",
            "A column name with a `0xFF` byte",
        )
        .set_bytes("layer[0]/column_schema[1]/name", b"\x03\xffal"),
        Case::new(
            "0x02/column_name_invalid_utf8",
            "0x02/prop_u32_np",
            "A column name with a `0xFF` byte",
        )
        .set_bytes("layer[0]/column[0]/name", b"\x03\xffal"),
        Case::new(
            "0x01/column_name_length_past_end",
            "0x01/prop_i32",
            "A column name of 127 bytes in a 39-byte layer",
        )
        .set_bytes("layer[0]/column_schema[1]/name", b"\x7fval"),
        Case::new(
            "0x02/column_name_length_past_end",
            "0x02/prop_u32_np",
            "A column name of 16,383 bytes in a 27-byte layer",
        )
        .set_bytes("layer[0]/column[0]/name", b"\xff\x7fval"),
        Case::new(
            "0x02/duplicate_property_name",
            "0x02/id_between_props",
            "2 property columns named `a`, with an id column between them",
        )
        .set_bytes("layer[0]/column[2]/name", b"\x01a"),
        Case::new(
            "0x02/duplicate_m_value_name",
            "0x02/mvalues_8cols",
            "2 m-value columns named `m0`",
        )
        .set_bytes("layer[0]/m_value[1]/name", b"\x02m0"),
        Case::new(
            "0x02/m_value_name_repeats_property",
            "0x02/mvalues_sp_prop",
            "An m-value column named `prop`, like a property column",
        )
        .set_bytes("layer[0]/m_value[0]/name", b"\x04prop"),
        Case::new(
            "0x02/nested_name_repeats_property",
            "0x02/nested_struct",
            "A `Bool` property column named `obj`, like a nested column",
        )
        .set_varint("layer[0]/column_count", 2)
        .insert_after("layer[0]/column[0]", b"\x02\x03obj\x00\x05"),
        Case::new(
            "0x02/presence_nibble_reserved",
            "0x02/props_sp",
            "A column of presence code 3, unassigned in v2",
        )
        .set_byte("layer[0]/column[0]/type", 0x36),
        Case::new(
            "0x02/presence_nibble_above_shared_range",
            "0x02/props_sp",
            "A column of presence code 11, unassigned in v2",
        )
        .set_byte("layer[0]/column[0]/type", 0xb6),
        Case::new(
            "0x02/shared_presence_ref_past_count",
            "0x02/props_sp",
            "A column on shared presence field 1, with only field 0 in the layer",
        )
        .set_byte("layer[0]/column[0]/type", 0x56),
        Case::new(
            "0x01/stream_category_unassigned",
            "0x01/point",
            "A stream of category 4, unassigned in v1",
        )
        .set_byte("layer[0]/column[0]/stream[0]/stream_type", 0x43),
        Case::new(
            "0x01/stream_subtype_unassigned",
            "0x01/point",
            "A `Data` stream of subtype 7, unassigned in v1",
        )
        .set_byte("layer[0]/column[0]/stream[0]/stream_type", 0x17),
        Case::new(
            "0x01/logical_combination_invalid",
            "0x01/prop_u32",
            "An integer stream of logical `Morton` + `None`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x82),
        Case::new(
            "0x01/physical_code_11",
            "0x01/point",
            "A vertex stream of physical technique `0b11`, unassigned in v1",
        )
        .set_encoding("layer[0]/column[0]/stream[0]", 0x43),
        Case::new(
            "0x01/int_stream_componentwise_delta",
            "0x01/prop_i32",
            "An `i32` property stream with `ComponentwiseDelta`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x42),
        Case::new(
            "0x01/float_stream_delta",
            "0x01/prop_f32",
            "An `f32` stream with `Delta`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x20),
        Case::new(
            "0x01/int_stream_morton",
            "0x01/prop_u64",
            "A `u64` property stream with `Morton` + `Delta`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x86)
        .insert_after("layer[0]/column[1]/data/byte_length", &[0x10, 0x00]),
        Case::new(
            "0x01/float_stream_varint",
            "0x01/prop_f32",
            "An `f32` stream of physical technique `VarInt` with 4 raw float bytes",
        )
        .set_encoding("layer[0]/column[1]/data", 0x02),
        Case::new(
            "0x01/bool_stream_varint",
            "0x01/prop_bool",
            "A `bool` stream of physical technique `VarInt`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x02)
        .set_bytes("layer[0]/column[1]/data/data", &[0x01]),
        Case::new(
            "0x01/byte_length_past_end",
            "0x01/point",
            "A vertex stream of 127 bytes with 2 bytes left in the layer",
        )
        .set_varint("layer[0]/column[0]/stream[0]/byte_length", 0x7f),
        Case::new(
            "0x02/byte_length_past_end",
            "0x02/point",
            "A vertex stream of 127 bytes with 5 bytes left in the layer",
        )
        .set_varint("layer[0]/geometry/vertices/byte_length", 0x7f),
        Case::new(
            "0x01/varint_stream_value_count_exceeds_bytes",
            "0x01/prop_u32",
            "A `VarInt` stream of 2 values in 1 byte",
        )
        .set_varint("layer[0]/column[1]/data/num_values", 2),
        Case::new(
            "0x01/varint_payload_truncated",
            "0x01/prop_u32",
            "A 1-byte `VarInt` stream with its continuation bit set",
        )
        .set_byte("layer[0]/column[1]/data/data", 0xaa),
        Case::new(
            "0x02/varint_payload_truncated",
            "0x02/id",
            "A 1-byte `VarInt` stream with its continuation bit set",
        )
        .set_byte("layer[0]/column[0]/data/data", 0xe4),
        Case::new(
            "0x01/raw_int_stream_shorter_than_count",
            "0x01/prop_u32",
            "A raw `u32` stream of 1 value in 1 byte",
        )
        .set_encoding("layer[0]/column[1]/data", 0x00),
        Case::new(
            "0x02/raw_u32_byte_length_not_4n",
            "0x02/prop_u32_plain_np",
            "A raw `u32` stream of 3 bytes",
        )
        .set_bytes("layer[0]/column[0]/data", &[0x04, 0x03, 0x78, 0x56, 0x34]),
        Case::new(
            "0x02/layer_ends_before_stream",
            "0x02/prop_u32_np",
            "A layer that ends after the name of its `u32` column",
        )
        .delete("layer[0]/column[0]/data"),
        Case::new(
            "0x02/layer_ends_inside_value_count",
            "0x02/prop_u32_np",
            "A layer that ends after a stream's encoding byte, before its explicit value count",
        )
        .set_bytes("layer[0]/column[0]/data", &[0x88]),
        Case::new(
            "0x02/extension_bits_on_plain_stream",
            "0x02/id",
            "Extension bits `01` on a plain integer stream",
        )
        .set_encoding("layer[0]/column[0]/data", 0x09),
        Case::new(
            "0x02/bool_family_code_unassigned",
            "0x02/prop_bool_np",
            "A `bool` stream of logical code 2, unassigned for booleans",
        )
        .set_encoding("layer[0]/column[0]/data", 0x20),
        Case::new(
            "0x02/float_family_code_unassigned",
            "0x02/prop_f64_alp",
            "A float stream of logical code 2, unassigned for floats",
        )
        .set_encoding("layer[0]/column[0]/data", 0x28),
        Case::new(
            "0x02/vertex_family_code_unassigned",
            "0x02/point",
            "A vertex stream of logical code 2, unassigned for vertices",
        )
        .set_encoding("layer[0]/geometry/vertices", 0x20),
        Case::new(
            "0x02/bytes_family_code_unassigned",
            "0x02/props_str_dict",
            "A byte blob of logical code 2, unassigned for byte blobs",
        )
        .set_encoding("layer[0]/column[0]/dict_values", 0x24),
        Case::new(
            "0x02/byte_blob_explicit_count",
            "0x02/props_str_dict",
            "A byte blob with an explicit value count",
        )
        .set_bytes("layer[0]/column[0]/dict_values/encoding", &[0x84, 0x1e]),
        Case::new(
            "0x02/byte_blob_physical_not_01",
            "0x02/props_str_dict",
            "A byte blob of physical technique `00`, without a `byte_length`",
        )
        .set_encoding("layer[0]/column[0]/dict_values", 0x00)
        .delete("layer[0]/column[0]/dict_values/byte_length"),
        Case::new(
            "0x02/implicit_length_on_delta",
            "0x02/id",
            "A `Delta` stream of physical technique `00`, without a `byte_length`",
        )
        .set_encoding("layer[0]/column[0]/data", 0x10),
        Case::new(
            "0x02/rle_physical_nonzero",
            "0x02/props_str_dict",
            "An `Rle` stream of physical technique `10`",
        )
        .set_encoding("layer[0]/column[0]/codes", 0x29),
        Case::new(
            "0x02/bitpacked_physical_nonzero",
            "0x02/props_i32_bp_np",
            "A `BitPacked` stream of physical technique `10`",
        )
        .set_encoding("layer[0]/column[0]/data", 0x48),
        Case::new(
            "0x02/predicted_physical_nonzero",
            "0x02/point",
            "A `Predicted` vertex stream of physical technique `01`",
        )
        .set_encoding("layer[0]/geometry/vertices", 0x14),
        Case::new(
            "0x02/raw_float_physical_varint",
            "0x02/prop_f64",
            "A raw `f64` stream of physical technique `VarInt`",
        )
        .set_encoding("layer[0]/column[0]/data", 0x08),
        Case::new(
            "0x02/float_alp_without_physical",
            "0x02/prop_f64",
            "An `Alp` stream of physical technique `00`",
        )
        .set_encoding("layer[0]/column[0]/data", 0x10),
        Case::new(
            "0x02/bool_stream_physical_nonzero",
            "0x02/prop_bool_np",
            "A `Bitmap` stream of physical technique `01`",
        )
        .set_encoding("layer[0]/column[0]/data", 0x04),
        Case::new(
            "0x02/value_count_above_32_bits",
            "0x02/prop_u32_np",
            "A `u32` value count of 4,563,402,751",
        )
        .set_bytes(
            "layer[0]/column[0]/data/encoding",
            &[0x88, 0xff, 0xff, 0xff, 0xff, 0x10],
        ),
        Case::new(
            "0x01/column_type_int8",
            "0x01/prop_u32",
            "A column of type code 13, unassigned in v1 and nullable `Int8` in other decoders",
        )
        .set_byte("layer[0]/column_schema[1]/type", 0x0d),
        Case::new(
            "0x01/frame_size_varint_overlong",
            "0x01/point",
            "A layer `size` of 23 written in 2 bytes, `97 00`",
        )
        .set_bytes("layer[0]/size", &[0x97, 0x00])
        .keep_lengths(),
        Case::new(
            "0x02/frame_size_varint_overlong",
            "0x02/point",
            "A layer `size` of 18 written in 2 bytes, `92 00`",
        )
        .set_bytes("layer[0]/size", &[0x92, 0x00])
        .keep_lengths(),
        Case::new(
            "0x01/varint_not_canonical",
            "0x01/prop_u32",
            "A `VarInt` value of 42 written in 2 bytes, `AA 00`",
        )
        .set_bytes("layer[0]/column[1]/data/data", &[0xaa, 0x00]),
        Case::new(
            "0x02/varint_not_canonical",
            "0x02/prop_u32_np",
            "A stream `byte_length` of 1 written in 2 bytes, `81 00`",
        )
        .set_bytes("layer[0]/column[0]/data/byte_length", &[0x81, 0x00]),
        Case::new(
            "0x01/duplicate_property_name",
            "0x01/props_mixed",
            "2 property columns named `active`",
        )
        .set_bytes("layer[0]/column_schema[3]/name", b"\x06active"),
        Case::new(
            "0x02/duplicate_layer_name",
            "0x02/point",
            "2 layers named `layer1`",
        )
        .duplicate("layer[0]"),
        Case::new(
            "0x01/present_count_mismatch_features",
            "0x01/prop_i32",
            "A present stream of 2 bits in a layer of 1 feature",
        )
        .set_varint("layer[0]/column[1]/present/num_values", 2),
        Case::new(
            "0x01/id_count_mismatch_features",
            "0x01/id",
            "2 ids in a layer of 1 feature",
        )
        .set_varint("layer[0]/column[0]/id/num_values", 2)
        .set_bytes("layer[0]/column[0]/id/data", &[0x64, 0x65]),
        Case::new(
            "0x02/explicit_count_above_implied",
            "0x02/prop_u32_np",
            "A `u32` column of 2 values in a layer of 1 feature",
        )
        .set_encoding("layer[0]/column[0]/data", 0x88)
        .set_bytes("layer[0]/column[0]/data/byte_length", &[0x02, 0x02])
        .set_bytes("layer[0]/column[0]/data/data", &[0x2a, 0x2b]),
        Case::new(
            "0x02/id_explicit_count_above_implied",
            "0x02/id",
            "An id column of 2 values in a layer of 1 feature",
        )
        .set_encoding("layer[0]/column[0]/data", 0x88)
        .set_bytes("layer[0]/column[0]/data/byte_length", &[0x02, 0x02])
        .set_bytes("layer[0]/column[0]/data/data", &[0x64, 0x65]),
        Case::new(
            "0x01/float_stream_fastpfor",
            "0x01/prop_f32",
            "An `f32` stream of physical technique `FastPFOR`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x01),
        Case::new(
            "0x01/bool_stream_delta_rle",
            "0x01/prop_bool",
            "A `bool` stream of logical technique `DeltaRle`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x2c),
        Case::new(
            "0x01/geometry_stream_count_overflow",
            "0x01/point",
            "A geometry column of 4,294,967,295 streams",
        )
        .set_varint("layer[0]/column[0]/stream_count", 0xffff_ffff),
        Case::new(
            "0x02/column_count_overflow",
            "0x02/point",
            "A column count of 4,294,967,295 and no columns",
        )
        .set_varint("layer[0]/column_count", 0xffff_ffff),
    ]
}
