//! Malformed logical and physical techniques, `FastPFOR` payloads inside a tile, and id columns.

use super::Case;
use crate::edit::Editor as _;

/// A `FastPFOR` payload from `test/fixtures/fastpfor/`.
macro_rules! fastpfor {
    ($version:literal, $name:literal) => {
        include_bytes!(concat!(
            "../../../../../test/fixtures/fastpfor/",
            $version,
            "/",
            $name,
            ".bin"
        ))
    };
}

const FPF_V1_BASE: &str = "0x01/props_u32_fpf_256";
const FPF_V1_DATA: &str = "layer[0]/column[1]/data/data";
const FPF_V1_COUNT: &str = "layer[0]/column[1]/data/num_values";

const FPF_V2_BASE: &str = "0x02/props_u64_fpf_exceptions_np";
const FPF_V2_TYPE: &str = "layer[0]/column[0]/type";
const FPF_V2_DATA: &str = "layer[0]/column[0]/data/data";
const FPF_V2_U32: u8 = 0x06;

const IDS_FPF_V2_DATA: &str = "layer[0]/column[0]/data/data";

/// The `UInt8` data stream, header included, of `0x02/prop_u8_np` and `0x02/prop_u8_rle_np`.
const BYTE_STREAM: &str = "layer[0]/column[0]/data";

impl Case {
    /// Replace the payload and value count of the `u32` column of [`FPF_V1_BASE`].
    fn fastpfor_v1(self, payload: &[u8], num_values: u64) -> Self {
        self.set_bytes(FPF_V1_DATA, payload)
            .set_varint(FPF_V1_COUNT, num_values)
    }

    /// Turn the `u64` column of [`FPF_V2_BASE`] into a `u32` column, and replace its payload.
    fn fastpfor_v2(self, payload: &[u8]) -> Self {
        self.set_byte(FPF_V2_TYPE, FPF_V2_U32)
            .set_bytes(FPF_V2_DATA, payload)
    }
}

pub fn cases() -> Vec<Case> {
    vec![
        Case::new(
            "0x01/rle_runs_sum_mismatch",
            "0x01/ids_rle",
            "An RLE id stream of `num_rle_values` 4 with one run of 5",
        )
        .set_bytes("layer[0]/column[0]/id/data", &[0x05, 0x67]),
        Case::new(
            "0x02/rle_runs_sum_mismatch",
            "0x02/props_str_dict",
            "An RLE stream of 2 values with one run of 1",
        )
        .set_bytes("layer[0]/column[0]/codes/data", &[0x01, 0x00]),
        Case::new(
            "0x02/rle_odd_varint_count",
            "0x02/props_str_dict",
            "An RLE stream of 3 varints, an odd count for (run, value) pairs",
        )
        .insert_after("layer[0]/column[0]/codes/data", &[0x00]),
        Case::new(
            "0x01/rle_runs_header_mismatch",
            "0x01/ids_rle",
            "An RLE id stream of 2 runs with 2 run lengths and no values",
        )
        .set_varint("layer[0]/column[0]/id/runs", 2)
        .set_bytes("layer[0]/column[0]/id/data", &[0x02, 0x02]),
        Case::new(
            "0x01/rle_run_length_overflow",
            "0x01/props_i32_rle",
            "An RLE `i32` stream of `num_rle_values` 4 with one run of 4,294,967,295",
        )
        .set_bytes(
            "layer[0]/column[1]/data/data",
            &[0xff, 0xff, 0xff, 0xff, 0x0f, 0x54],
        ),
        Case::new(
            "0x02/rle_run_length_overflow",
            "0x02/prop_u32_rle",
            "An RLE `u32` stream of 1 value with one run of 4,294,967,295",
        )
        .set_bytes(
            "layer[0]/column[0]/data/data",
            &[0xff, 0xff, 0xff, 0xff, 0x0f, 0x2a],
        ),
        Case::new(
            "0x02/bitpack_width_zero",
            "0x02/props_i32_bp_np",
            "A bit-packed stream of width 0",
        )
        .set_bytes(
            "layer[0]/column[0]/data/data",
            &[0x00, 0x05, 0x00, 0x00, 0x01, 0x9e, 0x0f, 0x7d],
        ),
        Case::new(
            "0x02/bitpack_width_above_32",
            "0x02/props_i32_bp_np",
            "A bit-packed `i32` stream of width 33",
        )
        .set_bytes(
            "layer[0]/column[0]/data/data",
            &[0x21, 0x05, 0x00, 0x00, 0x01, 0x9e, 0x0f, 0x7d],
        ),
        Case::new(
            "0x02/bitpack_payload_length_mismatch",
            "0x02/props_i32_bp_np",
            "5 values bit-packed at width 11 in 8 bytes, not 7",
        )
        .insert_after("layer[0]/column[0]/data/data", &[0x00]),
        Case::new(
            "0x02/bitpack_width_above_8",
            "0x02/prop_u8_np",
            "A bit-packed `UInt8` stream of width 9",
        )
        .set_bytes(BYTE_STREAM, &[0x40, 0x03, 0x09, 0x2a, 0x00]),
        Case::new(
            "0x02/uint8_stream_varint",
            "0x02/prop_u8_np",
            "A `UInt8` stream of physical technique `10`, VarInt",
        )
        .set_bytes(BYTE_STREAM, &[0x08, 0x01, 0x2a]),
        Case::new(
            "0x02/uint8_stream_fastpfor",
            "0x02/prop_u8_np",
            "A `UInt8` stream of physical technique `11`, FastPFOR",
        )
        .set_bytes(BYTE_STREAM, &[0x0c, 0x08, 0, 0, 0, 0, 0xaa, 0, 0, 0]),
        Case::new(
            "0x02/rle_byte_value_missing",
            "0x02/prop_u8_rle_np",
            "An RLE `UInt8` stream with a run length and no value byte",
        )
        .set_bytes(BYTE_STREAM, &[0x20, 0x01, 0x01]),
        Case::new(
            "0x02/alp_scale_above_189",
            "0x02/prop_f64_alp",
            "An ALP scale byte of 190",
        )
        .set_byte("layer[0]/column[0]/data/alp_scale", 0xbe),
        Case::new(
            "0x02/alp_base_above_64_bits",
            "0x02/prop_f32_alp",
            "A 10-byte ALP base varint with bit 64 set",
        )
        .set_bytes(
            "layer[0]/column[0]/data/alp_base",
            &[0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x02],
        ),
        Case::new(
            "0x01/morton_bits_above_16",
            "0x01-rust/point_morton_dictionary",
            "A Morton vertex dictionary of 17 bits per coordinate",
        )
        .set_byte("layer[0]/column[0]/stream[1]/bits", 0x11),
        Case::new(
            "0x01/morton_stream_not_morton_delta",
            "0x01-rust/point_morton_dictionary",
            "A `Data/Morton` vertex dictionary of `ComponentwiseDelta` vertices",
        )
        .set_encoding("layer[0]/column[0]/stream[1]", 0x42)
        .delete("layer[0]/column[0]/stream[1]/bits")
        .delete("layer[0]/column[0]/stream[1]/shift")
        .set_varint("layer[0]/column[0]/stream[1]/num_values", 32)
        .set_bytes("layer[0]/column[0]/stream[1]/data", &[0; 32]),
        Case::new(
            "0x01/morton_delta_on_plain_vertex_stream",
            "0x01/point",
            "Morton codes in a `Data/Vertex` vertex stream",
        )
        .set_encoding("layer[0]/column[0]/stream[0]", 0x86)
        .insert_after("layer[0]/column[0]/stream[0]/byte_length", &[0x05, 0x00])
        .set_varint("layer[0]/column[0]/stream[0]/num_values", 1)
        .set_bytes("layer[0]/column[0]/stream[0]/data", &[0x40]),
        Case::new(
            "0x02/front_coding_odd_length_count",
            "0x02/props_str_front_dict_np",
            "5 front-coded lengths, not a prefix and a suffix per entry",
        )
        .set_encoding("layer[0]/column[0]/dict_lengths", 0x88)
        .insert_after("layer[0]/column[0]/dict_lengths/encoding", &[0x05])
        .truncate("layer[0]/column[0]/dict_lengths/data", 1),
        Case::new(
            "0x02/front_coding_prefix_too_long",
            "0x02/props_str_front_dict_np",
            "A front-coded prefix of 32 bytes after an entry of 31 bytes",
        )
        .set_bytes(
            "layer[0]/column[0]/dict_lengths/data",
            &[0x00, 0x20, 0x1e, 0x1f, 0x01, 0x01],
        ),
        Case::new(
            "0x02/front_coding_suffix_past_blob",
            "0x02/props_str_front_dict",
            "Front-coded suffixes of 34 bytes in a 33-byte blob",
        )
        .set_bytes(
            "layer[0]/column[0]/dict_lengths/data",
            &[0x00, 0x1e, 0x1e, 0x1f, 0x01, 0x02],
        ),
        Case::new(
            "0x02/front_coding_leftover_suffix",
            "0x02/props_str_front_dict",
            "Front-coded suffixes of 32 bytes in a 33-byte blob",
        )
        .set_bytes(
            "layer[0]/column[0]/dict_lengths/data",
            &[0x00, 0x1e, 0x1e, 0x1e, 0x01, 0x01],
        ),
        Case::new(
            "0x02/front_coding_first_prefix_nonzero",
            "0x02/props_str_front_dict_np",
            "A prefix of 1 byte on the first front-coded entry",
        )
        .set_bytes(
            "layer[0]/column[0]/dict_lengths/data",
            &[0x01, 0x1e, 0x1e, 0x1f, 0x01, 0x01],
        ),
        Case::new(
            "0x01/boolean_rle_overrun",
            "0x01/prop_i32",
            "A present stream of 1 bit with a byte-RLE run of 3 bytes",
        )
        .set_bytes("layer[0]/column[1]/present/data", &[0x00, 0x01]),
        Case::new(
            "0x01/boolean_rle_ends_early",
            "0x01/prop_bool",
            "A `bool` stream of 9 values with byte RLE that expands to 1 byte",
        )
        .set_varint("layer[0]/column[1]/data/num_values", 9),
        Case::new(
            "0x01/byte_rle_literal_truncated",
            "0x01/prop_bool",
            "A byte-RLE literal run of 2 bytes with 1 byte left",
        )
        .set_bytes("layer[0]/column[1]/data/data", &[0xfe, 0x01]),
        Case::new(
            "0x01/bool_bitmap_short",
            "0x01/prop_bool",
            "A plain `bool` bitmap of 1 value in 0 bytes",
        )
        .set_encoding("layer[0]/column[1]/data", 0x00)
        .delete("layer[0]/column[1]/data/data"),
        Case::new(
            "0x01/fastpfor_payload_not_word_aligned",
            FPF_V1_BASE,
            "A `FastPFOR` stream of 83 bytes, not whole 4-byte words",
        )
        .truncate(FPF_V1_DATA, 1),
        Case::new(
            "0x02/fastpfor_payload_not_word_aligned",
            "0x02/ids_fpf",
            "A `FastPFOR` stream of 9 bytes, not whole 4-byte words",
        )
        .insert_after(IDS_FPF_V2_DATA, &[0x00]),
        Case::new(
            "0x01/fastpfor_value_count_mismatch",
            FPF_V1_BASE,
            "A `FastPFOR` stream of 257 values with a payload of 256",
        )
        .set_varint(FPF_V1_COUNT, 257),
        Case::new(
            "0x02/fastpfor_value_count_mismatch",
            "0x02/ids_fpf",
            "A `FastPFOR` id stream of 4 values with a tail of 3",
        )
        .set_bytes(
            IDS_FPF_V2_DATA,
            &[0x00, 0x00, 0x00, 0x00, 0xe7, 0xe7, 0xe7, 0x00],
        ),
        Case::new(
            "0x01/fastpfor_zero_values_with_payload",
            FPF_V1_BASE,
            "A `FastPFOR` stream of 0 values with a 4-byte payload",
        )
        .fastpfor_v1(fastpfor!("0x01", "zero_values_with_a_payload"), 0),
        Case::new(
            "0x02/fastpfor_zero_values_with_payload",
            "0x02/prop_u32_rle",
            "A `FastPFOR` stream of 0 values with a 4-byte payload",
        )
        .set_byte("layer[0]/column[0]/present", 0x00)
        .set_encoding("layer[0]/column[0]/data", 0x0c)
        .set_bytes(
            "layer[0]/column[0]/data/data",
            fastpfor!("0x02", "zero_values_with_a_payload"),
        ),
        Case::new(
            "0x01/fastpfor_block_width_above_32",
            FPF_V1_BASE,
            "A `FastPFOR` block of `u32` values at bit width 33",
        )
        .fastpfor_v1(fastpfor!("0x01", "block_width_33"), 256),
        Case::new(
            "0x02/fastpfor_block_width_above_32",
            FPF_V2_BASE,
            "A `FastPFOR` block of `u32` values at bit width 33",
        )
        .fastpfor_v2(fastpfor!("0x02", "block_width_33")),
        Case::new(
            "0x01/fastpfor_max_width_not_above_width",
            FPF_V1_BASE,
            "A `FastPFOR` block with exceptions and a `max_width` no wider than its `width`",
        )
        .fastpfor_v1(fastpfor!("0x01", "max_width_not_above_width"), 256),
        Case::new(
            "0x02/fastpfor_max_width_not_above_width",
            FPF_V2_BASE,
            "A `FastPFOR` block with exceptions and a `max_width` no wider than its `width`",
        )
        .fastpfor_v2(fastpfor!("0x02", "max_width_not_above_width")),
        Case::new(
            "0x02/fastpfor_exception_position_outside_block",
            FPF_V2_BASE,
            "A `FastPFOR` exception at position 128 or more in a 128-value block",
        )
        .fastpfor_v2(fastpfor!("0x02", "exception_position_outside_the_block")),
        Case::new(
            "0x01/fastpfor_exception_array_short",
            FPF_V1_BASE,
            "A `FastPFOR` exception array too short for its block's exceptions",
        )
        .fastpfor_v1(
            fastpfor!("0x01", "more_exceptions_than_the_array_holds"),
            256,
        ),
        Case::new(
            "0x02/fastpfor_exception_array_short",
            FPF_V2_BASE,
            "A `FastPFOR` exception array too short for its block's exceptions",
        )
        .fastpfor_v2(fastpfor!("0x02", "more_exceptions_than_the_array_holds")),
        Case::new(
            "0x01/fastpfor_exception_array_too_long",
            FPF_V1_BASE,
            "A `FastPFOR` exception array of more values than a page has",
        )
        .fastpfor_v1(fastpfor!("0x01", "exception_array_larger_than_a_page"), 256),
        Case::new(
            "0x02/fastpfor_exception_array_too_long",
            FPF_V2_BASE,
            "A `FastPFOR` exception array of more values than a page has",
        )
        .fastpfor_v2(fastpfor!("0x02", "exception_array_larger_than_a_page")),
        Case::new(
            "0x01/fastpfor_meta_offset_past_payload",
            FPF_V1_BASE,
            "A `FastPFOR` page metadata offset past the end of the payload",
        )
        .fastpfor_v1(fastpfor!("0x01", "meta_offset_past_the_payload"), 256),
        Case::new(
            "0x02/fastpfor_meta_offset_past_payload",
            FPF_V2_BASE,
            "A `FastPFOR` page metadata offset past the end of the payload",
        )
        .fastpfor_v2(fastpfor!("0x02", "meta_offset_past_the_payload")),
        Case::new(
            "0x01/fastpfor_payload_truncated",
            FPF_V1_BASE,
            "A `FastPFOR` payload that ends inside a page of one 256-value block",
        )
        .fastpfor_v1(
            fastpfor!("0x01", "packed_blocks_end_before_the_metadata"),
            256,
        ),
        Case::new(
            "0x02/fastpfor_payload_truncated",
            FPF_V2_BASE,
            "A `FastPFOR` payload that ends inside a page of one 128-value block",
        )
        .fastpfor_v2(fastpfor!("0x02", "packed_blocks_end_before_the_metadata")),
        Case::new(
            "0x01/fastpfor_block_header_truncated",
            FPF_V1_BASE,
            "A `FastPFOR` block metadata of 1 byte, too short for a width and an exception count",
        )
        .fastpfor_v1(fastpfor!("0x01", "metadata_read_past_its_size"), 256),
        Case::new(
            "0x01/fastpfor_block_byte_count_overflow",
            FPF_V1_BASE,
            "A `FastPFOR` block metadata of 4,294,967,295 bytes in a 16-byte payload",
        )
        .fastpfor_v1(fastpfor!("0x01", "metadata_size_near_4_gib"), 256),
        Case::new(
            "0x02/fastpfor_block_byte_count_overflow",
            FPF_V2_BASE,
            "A `FastPFOR` block metadata of 4,294,967,295 bytes in a 16-byte payload",
        )
        .fastpfor_v2(fastpfor!("0x02", "metadata_size_near_4_gib")),
        Case::new(
            "0x01/fastpfor_block_values_not_multiple",
            FPF_V1_BASE,
            "A `FastPFOR` page of 257 block values, not a multiple of 256",
        )
        .fastpfor_v1(
            fastpfor!("0x01", "block_count_not_a_multiple_of_the_block_size"),
            257,
        ),
        Case::new(
            "0x02/fastpfor_block_values_not_multiple",
            "0x02/ids_fpf",
            "A `FastPFOR` page of 5 block values, not a multiple of 128",
        )
        .set_bytes(
            IDS_FPF_V2_DATA,
            &[0x05, 0x00, 0x00, 0x00, 0xe7, 0xe7, 0xe7, 0xe7],
        ),
        Case::new(
            "0x01/fastpfor_exception_list_missing",
            FPF_V1_BASE,
            "A `FastPFOR` block of exceptions over 1 bit wide, without their exception array",
        )
        .fastpfor_v1(fastpfor!("0x01", "exception_array_not_in_the_bitmap"), 256),
        Case::new(
            "0x01/fastpfor_exception_positions_missing",
            FPF_V1_BASE,
            "A `FastPFOR` block of 2 exceptions with 1 position byte",
        )
        .fastpfor_v1(
            fastpfor!("0x01", "exception_position_past_the_payload"),
            1280,
        ),
        Case::new(
            "0x01/fastpfor_vbyte_unterminated",
            FPF_V1_BASE,
            "A `FastPFOR` tail of 1 value in variable bytes without an end bit",
        )
        .fastpfor_v1(fastpfor!("0x01", "tail_fifth_byte_without_end_bit"), 1),
        Case::new(
            "0x01/fastpfor_more_values_than_1024_per_word",
            FPF_V1_BASE,
            "A `FastPFOR` stream of 1280 values in a 4-byte payload",
        )
        .fastpfor_v1(fastpfor!("0x01", "more_values_than_1024_per_word"), 1280),
        Case::new(
            "0x02/fastpfor_more_values_than_1024_per_word",
            FPF_V2_BASE,
            "A `FastPFOR` stream of 1152 values in a 4-byte payload",
        )
        .set_varint("layer[0]/feature_count", 1152)
        .set_bits("layer[0]/geometry/vertices/encoding", 0x7e, 0x08)
        .set_bytes(
            "layer[0]/geometry/vertices/data",
            &[0xff, 0x08, 0x54, 0x02, 0x2a, 0x29, 0x01, 0x02, 0xfe, 0x08],
        )
        .set_byte(FPF_V2_TYPE, FPF_V2_U32)
        .set_bytes(
            FPF_V2_DATA,
            fastpfor!("0x02", "more_values_than_1024_per_word"),
        ),
        Case::new(
            "0x01/fastpfor_byte_length_past_layer_end",
            FPF_V1_BASE,
            "A `FastPFOR` stream of 88 bytes with 84 bytes left in the layer",
        )
        .set_varint("layer[0]/column[1]/data/byte_length", 88)
        .keep_lengths(),
        Case::new(
            "0x02/fastpfor_byte_length_past_layer_end",
            FPF_V2_BASE,
            "A `FastPFOR` stream of 116 bytes with 112 bytes left in the layer",
        )
        .set_varint("layer[0]/column[0]/data/byte_length", 116)
        .keep_lengths(),
        Case::new(
            "0x01/fastpfor_64bit_stream",
            "0x01/props_u64",
            "A `u64` stream with `FastPFOR`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x01),
        Case::new(
            "0x01/two_id_columns",
            "0x01/id",
            "A layer of 3 columns, 2 of them `Id` columns",
        )
        .set_varint("layer[0]/column_count", 3)
        .duplicate("layer[0]/column_schema[0]")
        .duplicate("layer[0]/column[0]"),
        Case::new(
            "0x01/long_id_varint_too_long",
            "0x01/id64",
            "An 11-byte `LongId` varint",
        )
        .set_bytes(
            "layer[0]/column[0]/id/data",
            &[
                0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x01,
            ],
        ),
        Case::new(
            "0x01/long_id_varint_truncated",
            "0x01/id64",
            "A `LongId` stream of 1 varint in 3 bytes that all continue",
        )
        .truncate("layer[0]/column[0]/id/data", 2),
        Case::new(
            "0x01/morton_shift_overflow",
            "0x01/line_morton_curve_morton",
            "A Morton vertex dictionary of `shift` 2,147,483,648",
        )
        .set_varint("layer[0]/column[0]/stream[2]/shift", 0x8000_0000),
        Case::new(
            "0x02/morton_shift_overflow",
            "0x02/point_morton_dictionary",
            "A Morton vertex dictionary of `shift` 2,147,483,648",
        )
        .set_varint("layer[0]/geometry/vertex_dict/morton_shift", 0x8000_0000),
        Case::new(
            "0x01/fastpfor_unused_packed_words",
            FPF_V1_BASE,
            "5 unread words between a `FastPFOR` block and its page metadata",
        )
        .set_bytes(
            FPF_V1_DATA,
            &hex::decode(
                "000001000000001624924924492492499249249224924924\
                         492492499249249224924924492492499249249224924924\
                         492492499249249224924924492492499249249224924924\
                         0000000000000000000000000000000000000000\
                         000000020000000200000000",
            )
            .unwrap(),
        ),
        Case::new(
            "0x01/long_id_count_overflow",
            "0x01/id64",
            "A `LongId` stream of 4,294,967,295 ids in 1 varint of 5 bytes",
        )
        .set_varint("layer[0]/column[0]/id/num_values", 0xffff_ffff),
        Case::new(
            "0x01/varint_stream_value_count_overflow",
            "0x01/prop_u32",
            "A `VarInt` stream of 4,294,967,295 values in 1 byte",
        )
        .set_varint("layer[0]/column[1]/data/num_values", 0xffff_ffff),
        Case::new(
            "0x02/varint_stream_value_count_overflow",
            "0x02/prop_u32_np",
            "A `VarInt` stream with an explicit count of 4,294,967,295 values in 1 byte",
        )
        .set_encoding("layer[0]/column[0]/data", 0x88)
        .set_bytes(
            "layer[0]/column[0]/data/byte_length",
            &[0xff, 0xff, 0xff, 0xff, 0x0f, 0x01],
        ),
        Case::new(
            "0x01/rle_value_count_overflow",
            "0x01/props_u32_rle",
            "An RLE `u32` stream of `num_rle_values` 2,147,483,647 with runs that sum to 4",
        )
        .set_varint("layer[0]/column[1]/data/num_rle_values", 0x7fff_ffff),
        Case::new(
            "0x02/rle_value_count_overflow",
            "0x02/prop_u32_rle",
            "An RLE `u32` stream with an explicit count of 4,294,967,295 and 1 run of 1 value",
        )
        .set_encoding("layer[0]/column[0]/data", 0xa0)
        .set_bytes(
            "layer[0]/column[0]/data/byte_length",
            &[0xff, 0xff, 0xff, 0xff, 0x0f, 0x02],
        ),
        Case::new(
            "0x01/boolean_rle_bit_count_overflow",
            "0x01/prop_bool_null_true",
            "A byte-RLE present stream of 4,294,967,295 bits in 2 bytes of runs",
        )
        .set_varint("layer[0]/column[1]/present/num_values", 0xffff_ffff),
        Case::new(
            "0x01/fastpfor_value_count_overflow",
            FPF_V1_BASE,
            "A `FastPFOR` stream of 4,294,967,295 values in 84 bytes that pack 256",
        )
        .set_varint(FPF_V1_COUNT, 0xffff_ffff),
        Case::new(
            "0x02/shared_presence_rle_feature_count_overflow",
            "0x02/presence_shared_rle",
            "A layer of 2,147,483,647 features with byte-RLE shared presence runs for 200",
        )
        .set_varint("layer[0]/feature_count", 0x7fff_ffff),
        Case::new(
            "0x01/rle_raw_runs_sum_mismatch",
            "0x01/props_u32_rle",
            "An RLE stream of raw words whose one run of 3 falls short of its 4 values",
        )
        .set_encoding("layer[0]/column[1]/data", 0x60)
        .set_varint("layer[0]/column[1]/data/num_values", 2)
        .set_bytes(
            "layer[0]/column[1]/data/data",
            &[0x03, 0x00, 0x00, 0x00, 0x28, 0x23, 0x00, 0x00],
        ),
        Case::new(
            "0x01/rle_raw_run_lengths_overflow",
            "0x01/props_u32_rle",
            "An RLE stream of raw words whose run lengths sum past `u32`",
        )
        .set_encoding("layer[0]/column[1]/data", 0x60)
        .set_varint("layer[0]/column[1]/data/runs", 2)
        .set_varint("layer[0]/column[1]/data/num_values", 4)
        .set_bytes(
            "layer[0]/column[1]/data/data",
            &[
                0xff, 0xff, 0xff, 0xff, 0x01, 0x00, 0x00, 0x00, 0x28, 0x23, 0x00, 0x00, 0x28, 0x23,
                0x00, 0x00,
            ],
        ),
        Case::new(
            "0x01/byte_rle_repeat_value_missing",
            "0x01/prop_bool",
            "A byte-RLE repeat run without its value byte",
        )
        .set_bytes("layer[0]/column[1]/data/data", &[0x00]),
    ]
}
