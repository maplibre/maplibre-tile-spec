//! Malformed property tiles: presence, strings, dictionaries and FSST.

use super::Case;
use crate::edit::Editor as _;

pub fn cases() -> Vec<Case> {
    vec![
        Case::new(
            "0x01/present_stream_missing",
            "0x01/prop_i32",
            "A nullable `OptI32` column without a `Present` stream",
        )
        .delete("layer[0]/column[1]/present"),
        Case::new(
            "0x01/present_stream_on_non_nullable",
            "0x01/prop_i32",
            "A `Present` stream on a non-nullable `I32` column",
        )
        .set_byte("layer[0]/column_schema[1]/type", 0x10),
        Case::new(
            "0x01/data_count_mismatch_present",
            "0x01/prop_i32",
            "2 values for 1 present bit",
        )
        .set_varint("layer[0]/column[1]/data/num_values", 2)
        .insert_after("layer[0]/column[1]/data/data", &[0]),
        Case::new(
            "0x02/data_count_mismatch_present",
            "0x02/props_sp",
            "3 values for 2 present bits in a shared-presence column",
        )
        .set_bytes(
            "layer[0]/column[0]/data",
            &[0x88, 0x03, 0x03, 0x00, 0x02, 0x04],
        ),
        Case::new(
            "0x02/presence_rle_overrun",
            "0x02/presence_rle",
            "A Boolean RLE run of 130 bytes in 250 presence bytes for 2,000 features",
        )
        .set_bytes_at("layer[0]/column[0]/present", 0, &[0x7f]),
        Case::new(
            "0x02/shared_presence_encoding_byte_reserved",
            "0x02/presence_shared_rle",
            "A shared presence coding byte of `0x11`",
        )
        .set_byte("layer[0]/shared_presence/coding", 0x11),
        Case::new(
            "0x02/shared_presence_rle_overrun",
            "0x02/presence_shared_rle",
            "A shared Boolean RLE run of 130 bytes in 25 presence bytes for 200 features",
        )
        .set_bytes_at("layer[0]/shared_presence/present[0]", 0, &[0x7f]),
        Case::new(
            "0x02/layer_ends_before_shared_presence_byte",
            "0x02/point",
            "1 RLE shared presence field in a layer that ends after the layout byte",
        )
        .set_byte("layer[0]/layout", 0x90)
        .delete("layer[0]/geometry")
        .delete("layer[0]/column_count"),
        Case::new(
            "0x02/shared_presence_bitmap_past_layer_end",
            "0x02/presence_shared_bitmap",
            "A shared presence bitmap of 9 features with 1 byte left in the layer",
        )
        .set_varint("layer[0]/feature_count", 9)
        .delete("layer[0]/geometry")
        .delete("layer[0]/column_count")
        .delete("layer[0]/column[0]")
        .delete("layer[0]/column[1]"),
        Case::new(
            "0x02/shared_presence_rle_cut_by_layer_end",
            "0x02/presence_shared_rle",
            "A shared Boolean RLE run cut by the layer end before its value byte",
        )
        .truncate("layer[0]/shared_presence/present[0]", 9)
        .delete("layer[0]/geometry")
        .delete("layer[0]/column_count")
        .delete("layer[0]/column[0]")
        .delete("layer[0]/column[1]"),
        Case::new(
            "0x02/bool_bitmap_past_layer_end",
            "0x02/prop_bool_np",
            "A `Bool` column of 1 value without a bitmap byte",
        )
        .truncate("layer[0]/column[0]/data/data", 1),
        Case::new(
            "0x01/string_stream_count_unsupported",
            "0x01/props_str",
            "A string column of 1 stream besides `Present`: lengths without string data",
        )
        .set_varint("layer[0]/column[1]/stream_count", 2)
        .delete("layer[0]/column[1]/stream[1]"),
        Case::new(
            "0x01/string_stream_type_wrong",
            "0x01/props_str",
            "A plain string column with a `Length/Dictionary` stream",
        )
        .set_byte("layer[0]/column[1]/stream[0]/stream_type", 0x36),
        Case::new(
            "0x01/string_invalid_utf8",
            "0x01/props_str",
            "A plain string with a `0xff` byte",
        )
        .set_bytes_at("layer[0]/column[1]/stream[1]/data", 0, &[0xff]),
        Case::new(
            "0x02/string_invalid_utf8",
            "0x02/props_str_plain_np",
            "A plain string with a `0xff` byte",
        )
        .set_bytes_at("layer[0]/column[0]/values/data", 0, &[0xff]),
        Case::new(
            "0x02/string_invalid_utf8_past_last_string",
            "0x02/prop_str_ascii_np",
            "A `0xff` byte after the last plain string",
        )
        .set_bytes("layer[0]/column[0]/values/data", b"42\xff"),
        Case::new(
            "0x02/string_dict_entry_invalid_utf8",
            "0x02/props_str_dict",
            "A dictionary string with a `0xff` byte",
        )
        .set_bytes_at("layer[0]/column[0]/dict_values/data", 0, &[0xff]),
        Case::new(
            "0x02/front_coded_entry_invalid_utf8",
            "0x02/props_str_front_dict_np",
            "A front-coded dictionary string with a `0xff` byte",
        )
        .set_bytes_at("layer[0]/column[0]/dict_values/data", 0, &[0xff]),
        Case::new(
            "0x01/fsst_invalid_utf8",
            "0x01/props_str_fsst",
            "An FSST string with a symbol of byte `0xff`",
        )
        .set_bytes_at("layer[0]/column[1]/stream[1]/data", 0, &[0xff]),
        Case::new(
            "0x02/fsst_invalid_utf8",
            "0x02/props_str_fsst",
            "An FSST string with a symbol of byte `0xff`",
        )
        .set_bytes_at("layer[0]/column[0]/symbol_table/data", 0, &[0xff]),
        Case::new(
            "0x01/string_dict_code_past_end",
            "0x01/props_offset_str",
            "Dictionary code 2 into a dictionary of 1 entry",
        )
        .set_bytes("layer[0]/column[1]/stream[1]/data", &[2, 2]),
        Case::new(
            "0x02/string_dict_code_past_end",
            "0x02/props_str_front_dict_np",
            "Dictionary code 3 into a dictionary of 3 entries",
        )
        .set_bytes_at("layer[0]/column[0]/codes/data", 5, &[3]),
        Case::new(
            "0x01/string_dict_entry_past_corpus",
            "0x01/props_offset_str",
            "A dictionary entry of 31 bytes in a corpus of 30 bytes",
        )
        .set_bytes("layer[0]/column[1]/stream[0]/data", &[0x1f]),
        Case::new(
            "0x02/string_dict_entry_past_corpus",
            "0x02/props_str_dict",
            "A dictionary entry of 31 bytes in a corpus of 30 bytes",
        )
        .set_bytes("layer[0]/column[0]/dict_lengths/data", &[0x1f]),
        Case::new(
            "0x01/fsst_symbol_code_missing",
            "0x01/props_str_fsst",
            "FSST symbol code 15 with a symbol table of 15 symbols",
        )
        .set_bytes_at("layer[0]/column[1]/stream[3]/data", 0, &[0x0f]),
        Case::new(
            "0x02/fsst_symbol_code_missing",
            "0x02/props_str_fsst_np",
            "FSST symbol code 254 with a symbol table of 21 symbols",
        )
        .set_bytes_at("layer[0]/column[0]/corpus/data", 0, &[0xfe]),
        Case::new(
            "0x01/fsst_corpus_ends_on_escape",
            "0x01/props_str_fsst",
            "An FSST corpus that ends on the escape byte `0xff`",
        )
        .truncate("layer[0]/column[1]/stream[3]/data", 1),
        Case::new(
            "0x02/fsst_corpus_ends_on_escape",
            "0x02/props_str_fsst_np",
            "An FSST corpus that ends on the escape byte `0xff`",
        )
        .truncate("layer[0]/column[0]/corpus/data", 1),
        Case::new(
            "0x01/fsst_symbol_lengths_exceed_table",
            "0x01/props_str_fsst",
            "FSST symbols of 29 bytes in all in a symbol table of 27 bytes",
        )
        .set_bytes_at("layer[0]/column[1]/stream[0]/data", 3, &[0x08]),
        Case::new(
            "0x02/fsst_symbol_lengths_exceed_table",
            "0x02/props_str_fsst_np",
            "FSST symbols of 47 bytes in all in a symbol table of 46 bytes",
        )
        .set_bytes_at("layer[0]/column[0]/symbol_lengths/data", 0, &[3]),
        Case::new(
            "0x01/fsst_symbol_length_out_of_range",
            "0x01/props_str_fsst",
            "An FSST symbol length of 9 bytes",
        )
        .set_bytes_at("layer[0]/column[1]/stream[0]/data", 3, &[5, 9]),
        Case::new(
            "0x02/fsst_symbol_length_out_of_range",
            "0x02/props_str_fsst",
            "An FSST symbol length of 9 bytes",
        )
        .set_bytes_at("layer[0]/column[0]/symbol_lengths/data", 10, &[9, 3]),
        Case::new(
            "0x01/fsst_too_many_symbols",
            "0x01/props_str_fsst",
            "An FSST symbol table of 256 symbols",
        )
        .set_varint("layer[0]/column[1]/stream[0]/num_values", 8)
        .set_varint("layer[0]/column[1]/stream[0]/runs", 4)
        .set_varint("layer[0]/column[1]/stream[0]/num_rle_values", 256)
        .set_bytes(
            "layer[0]/column[1]/stream[0]/data",
            &[0x01, 0x01, 0x0d, 0xf1, 0x01, 0x06, 0x08, 0x01, 0x01],
        )
        .set_varint("layer[0]/column[1]/stream[1]/num_values", 256)
        .insert_after("layer[0]/column[1]/stream[1]/data", &[b'a'; 241]),
        Case::new(
            "0x02/fsst_too_many_symbols",
            "0x02/props_str_fsst_np",
            "An FSST symbol table of 256 symbols",
        )
        .set_varint("layer[0]/column[0]/symbol_lengths/num_values", 256)
        .insert_after("layer[0]/column[0]/symbol_lengths/data", &[1; 235])
        .insert_after("layer[0]/column[0]/symbol_table/data", &[b'a'; 235]),
        Case::new(
            "0x01/string_fsst_without_dictionary",
            "0x01/props_str_fsst",
            "An FSST string column with a symbol table and no corpus, lengths or offsets",
        )
        .set_varint("layer[0]/column[1]/stream_count", 3)
        .delete("layer[0]/column[1]/stream[2]")
        .delete("layer[0]/column[1]/stream[3]")
        .delete("layer[0]/column[1]/stream[4]"),
        Case::new(
            "0x01/string_dictionary_without_offsets",
            "0x01/props_offset_str",
            "A dictionary string column without an `Offset/String` stream",
        )
        .set_bytes("layer[0]/column[1]/present/data", &[0xff, 0x01])
        .set_varint("layer[0]/column[1]/stream_count", 3)
        .delete("layer[0]/column[1]/stream[1]"),
        Case::new(
            "0x01/string_dictionary_lengths_varbinary",
            "0x01/props_offset_str",
            "A dictionary string column with a `Length/VarBinary` stream",
        )
        .set_byte("layer[0]/column[1]/stream[0]/stream_type", 0x30),
        Case::new(
            "0x01/string_dictionary_data_none",
            "0x01/props_offset_str",
            "A dictionary string column with a `Data/None` stream",
        )
        .set_byte("layer[0]/column[1]/stream[2]/stream_type", 0x10),
        Case::new(
            "0x01/shared_dict_child_type_unassigned",
            "0x01/props_shared_dict",
            "A shared dictionary child of type code 5, unassigned in v1",
        )
        .set_byte("layer[0]/column_schema[1]/column_schema[0]/type", 0x05),
        Case::new(
            "0x01/shared_dict_stream_count_wrong",
            "0x01/props_shared_dict",
            "A shared dictionary of 8 streams and only 6 in the tile",
        )
        .set_varint("layer[0]/column[1]/stream_count", 8),
        Case::new(
            "0x01/shared_dict_child_stream_count_wrong",
            "0x01/props_shared_dict",
            "A nullable shared dictionary child of 3 streams and only 2 in the tile",
        )
        .set_varint("layer[0]/column[1]/child[0]/stream_count", 3),
        Case::new(
            "0x01/shared_dict_without_dictionary_lengths",
            "0x01/props_shared_dict",
            "A shared dictionary without a `Length/Dictionary` stream",
        )
        .set_varint("layer[0]/column[1]/stream_count", 5)
        .delete("layer[0]/column[1]/dict_stream[0]"),
        Case::new(
            "0x01/shared_dict_fsst_without_symbol_lengths",
            "0x01/props_shared_dict_fsst",
            "An FSST shared dictionary without a `Length/Symbol` stream",
        )
        .set_varint("layer[0]/column[1]/stream_count", 7)
        .delete("layer[0]/column[1]/dict_stream[0]"),
        Case::new(
            "0x01/shared_dict_code_past_end",
            "0x01/props_shared_dict",
            "Shared dictionary code 1 into a dictionary of 1 entry",
        )
        .set_bytes("layer[0]/column[1]/child[0]/data/data", &[1]),
        Case::new(
            "0x01/shared_dict_child_count_overflow",
            "0x01/props_shared_dict_one_child",
            "A shared dictionary of 2,147,483,647 children and only 1 in the tile",
        )
        .set_varint("layer[0]/column_schema[2]/child_count", 0x7fff_ffff),
        Case::new(
            "0x01/shared_dict_child_not_string",
            "0x01/props_shared_dict",
            "A shared dictionary child of type `OptI32`",
        )
        .set_byte("layer[0]/column_schema[1]/column_schema[0]/type", 0x11),
        Case::new(
            "0x01/shared_dict_nesting_too_deep",
            "0x01/props_shared_dict",
            "Shared dictionary children nested 1,000 levels deep",
        )
        .set_bytes(
            "layer[0]/column_schema[1]/column_schema[0]",
            &[0x1e, 0x00, 0x01].repeat(1000),
        ),
        Case::new(
            "0x01/string_lengths_exceed_data",
            "0x01/props_str",
            "6 strings of 265 bytes in all in 169 bytes of string data",
        )
        .set_bytes_at("layer[0]/column[1]/stream[0]/data", 0, &[0x7f]),
        Case::new(
            "0x02/string_lengths_exceed_data",
            "0x02/props_str_plain_np",
            "6 strings of 265 bytes in all in 169 bytes of string data",
        )
        .set_bytes_at("layer[0]/column[0]/lengths/data", 0, &[0x7f]),
        Case::new(
            "0x02/fsst_decoded_length_mismatch",
            "0x02/props_str_fsst_np",
            "6 FSST strings of 265 bytes in all from a corpus that expands to 169 bytes",
        )
        .set_bytes_at("layer[0]/column[0]/lengths/data", 0, &[0x7f]),
        Case::new(
            "0x01/shared_dict_entry_past_corpus",
            "0x01/props_shared_dict",
            "A shared dictionary entry of 31 bytes in a corpus of 30 bytes",
        )
        .set_bytes("layer[0]/column[1]/dict_stream[0]/data", &[0x1f]),
        Case::new(
            "0x02/shared_dict_entry_past_corpus",
            "0x02/shared_dict_name_equals_column",
            "A shared dictionary entry of 7 bytes in a corpus of 6 bytes",
        )
        .set_bytes("layer[0]/column[1]/dict_lengths/data", &[0x07]),
        Case::new(
            "0x01/string_splits_char",
            "0x01/prop_str_unicode",
            "A string that ends inside a 2-byte character",
        )
        .set_bytes("layer[0]/column[1]/stream[0]/data", &[0x02]),
        Case::new(
            "0x02/string_splits_char",
            "0x02/prop_str_unicode_np",
            "A string that ends inside a 2-byte character",
        )
        .set_bytes("layer[0]/column[0]/lengths/data", &[0x02]),
        Case::new(
            "0x01/string_lengths_fewer_than_present",
            "0x01/prop_str_val_null",
            "1 string length for 2 present bits",
        )
        .set_bytes("layer[0]/column[1]/present/data", &[0xff, 0x03]),
        Case::new(
            "0x01/string_lengths_more_than_present",
            "0x01/prop_str_val_null",
            "2 string lengths for 1 present bit",
        )
        .set_varint("layer[0]/column[1]/stream[0]/num_values", 2)
        .set_bytes("layer[0]/column[1]/stream[0]/data", &[1, 1]),
        Case::new(
            "0x02/string_lengths_more_than_present",
            "0x02/prop_str_val_null",
            "2 string lengths for 1 present bit",
        )
        .set_encoding("layer[0]/column[0]/lengths", 0x88)
        .set_bytes("layer[0]/column[0]/lengths/byte_length", &[0x02, 0x02])
        .set_bytes("layer[0]/column[0]/lengths/data", &[1, 1]),
        Case::new(
            "0x01/string_dict_codes_fewer_than_present",
            "0x01-rust/props_offset_str_nulls",
            "4 dictionary codes for 6 present bits",
        )
        .set_bytes("layer[0]/column[1]/present/data", &[0xff, 0x3f]),
        Case::new(
            "0x01/string_dict_codes_more_than_present",
            "0x01-rust/props_offset_str_nulls",
            "4 dictionary codes for 3 present bits",
        )
        .set_bytes("layer[0]/column[1]/present/data", &[0xff, 0x16]),
        Case::new(
            "0x01/string_optional_without_streams",
            "0x01/props_str_fsst",
            "A nullable string column of 0 streams",
        )
        .set_varint("layer[0]/column[1]/stream_count", 0),
        Case::new(
            "0x01/string_stream_count_above_5",
            "0x01/props_str_fsst",
            "A nullable string column of 7 streams",
        )
        .set_varint("layer[0]/column[1]/stream_count", 7),
        Case::new(
            "0x01/fsst_dictionary_offsets_not_string",
            "0x01/props_str_fsst",
            "An FSST dictionary with `Offset/Index` offsets",
        )
        .set_byte("layer[0]/column[1]/stream[4]/stream_type", 0x21),
        Case::new(
            "0x01/string_fsst_without_offsets",
            "0x01/props_str_fsst",
            "An FSST string column of 4 streams, without `Offset/String`",
        )
        .set_varint("layer[0]/column[1]/stream_count", 5)
        .delete("layer[0]/column[1]/stream[4]"),
        Case::new(
            "0x01/shared_dict_child_row_count_mismatch",
            "0x01/props_shared_dict",
            "A shared-dictionary child of 2 rows in a 1-feature layer",
        )
        .set_varint("layer[0]/column[1]/child[1]/present/num_values", 2),
        Case::new(
            "0x01/shared_dict_five_streams_before_corpus",
            "0x01/props_shared_dict",
            "5 dictionary streams before the corpus stream",
        )
        .duplicate("layer[0]/column[1]/dict_stream[0]")
        .duplicate("layer[0]/column[1]/dict_stream[0]")
        .duplicate("layer[0]/column[1]/dict_stream[0]")
        .duplicate("layer[0]/column[1]/dict_stream[0]"),
        Case::new(
            "0x02/shared_presence_coding_explicit_count",
            "0x02/presence_shared_rle",
            "A shared presence coding byte with the explicit-count bit set",
        )
        .set_byte("layer[0]/shared_presence/coding", 0x90),
        Case::new(
            "0x02/shared_presence_rle_literal_cut_by_layer_end",
            "0x02/presence_shared_rle",
            "A shared Boolean RLE literal of 2 bytes cut by the layer end after 1",
        )
        .set_bytes_at("layer[0]/shared_presence/present[0]", 2, &[0xfe])
        .truncate("layer[0]/shared_presence/present[0]", 6)
        .delete("layer[0]/geometry")
        .delete("layer[0]/column_count")
        .delete("layer[0]/column[0]")
        .delete("layer[0]/column[1]"),
    ]
}
