# Malformed MLT test fixtures

Each tile in this directory breaks one rule of the MLT wire format.
A decoder MUST
- reject every one with an error it can handle
- not panic,
- not hang, or
- not run out of memory.

Use these tiles to test that your decoder validates untrusted input.

The tiles have no expected `.json`, because the only correct result is an error.
For valid tiles and their decoded JSON, use [`../synthetic/`](../synthetic/).

| Directory | Contents |
|-----------|----------|
| `0x01/` | v1 layers (frame tag `0x01`) |
| `0x02/` | v2 layers (frame tag `0x02`). A decoder without v2 support skips these frames and returns an empty tile, so run only `0x01/`. |

## Test a decoder against these tiles

1. Read every `.mlt` file below this directory, including subdirectories added later.
2. Decode each tile completely, as a renderer does: every layer, every column, and the geometry and properties of every feature.
   Some defects only show up when features are built, so parsing the layers alone is not enough.
3. Expect an error. Pin the exact error per file where your test framework allows it.
   A pinned error shows in review when a tile is rejected for a different reason than its defect.

Several tiles give counts far larger than their bytes allow, for example a `LineString` of 2,000,000,000 vertices in a tile of 33 bytes.
A decoder that allocates from such a count runs out of memory.
Check each count against the bytes that remain before you allocate.

Run the existing runners from the repository root:

| Language | Runner | Command |
|----------|--------|---------|
| Rust | `rust/mlt-core/tests/malformed.rs` | `just rust::test-malformed` |
| TypeScript | `ts/src/malformedTile.spec.ts`, `0x01/` only | `just ts::test` |
| TypeScript | `ts/src/v2/malformed02.spec.ts`, `0x02/` layer by layer | `just ts::test` |

### A tile your decoder accepts

Keep the tile, and list it as a known gap of that decoder.
Do not delete it.

| Language | List | Effect |
|----------|------|--------|
| TypeScript | `KNOWN_ACCEPTED` in `ts/src/malformedTile.spec.ts` | asserts the tile still decodes |
| TypeScript | `KNOWN_CRASHES` in `ts/src/malformedTile.spec.ts` | skips a tile that hangs or runs out of memory |

When the decoder starts rejecting a listed tile, its test fails.
Remove the entry then, and pin the error.

## Add a tile

Every tile is generated. Do not edit an `.mlt` file by hand.
Most tiles start from a synthetic tile in `../synthetic/` and edit a few bytes of it.

1. List the labelled regions of the base tile:

   ```sh
   mlt hexdump test/synthetic/0x01/point.mlt
   ```

2. Add a case to `rust/mlt-synthetics/src/malformed/cases.rs`:

   ```rust
   Case::new(
       "0x01/layer_name_empty", // output path, without .mlt
       "0x01/point",            // base synthetic, without .mlt
       "An empty layer name",   // "Defect" column
   )
   .set_bytes("layer[0]/name", &[0]),
   ```

   A path joins region labels with `/`, for example `layer[0]/column[1]/data/byte_length`.
   A path segment matches a label exactly, or up to the label's first space.
   After the edits, the generator recomputes every layer `size` and stream `byte_length` that contains an edited byte.
   Call `.keep_lengths()` when the wrong length is the defect.
   For a tile no synthetic can be edited into, use `Case::raw(name, &hex!("..."), defect)` in `raw_cases()`.

3. Generate the tiles and the table below, from the repository root:

   ```sh
   just rust::generate-malformed-mlts
   ```

   The generator reports a case whose base tile does not decode, whose edits change nothing, whose edited tile stops parsing before the first edit, or whose bytes equal another tile.

4. Pin the error each decoder gives, and check that it names the defect:

   - Rust: `just rust::test-malformed` fails for the new tile and prints the match arm that pins its error.
     Add it to `rust/mlt-core/tests/malformed.rs`:

     ```text
     you need to add "0x01/layer_name_empty" => assert_snapshot!(err, @"missing layer name"),
     ```

   - TypeScript, `0x01/` tiles only: `just ts::test` fails for the new tile, and `just ts::bless` writes its error to `ts/src/__snapshots__/malformedTile.spec.ts.snap`.

   If a decoder accepts the tile, list it as a [known gap](#a-tile-your-decoder-accepts) instead.

## Tiles

<!-- cases:start -->
> [!TIP]
> `just rust::generate-malformed-mlts` writes this table from `rust/mlt-synthetics/src/malformed/`.
> Do not edit it by hand.

| File | Bytes | Defect |
|------|-------|--------|
| `0x01/bool_bitmap_short.mlt` | 39 | A plain `bool` bitmap of 1 value in 0 bytes |
| `0x01/bool_stream_delta_rle.mlt` | 41 | A `bool` stream of logical technique `DeltaRle` |
| `0x01/bool_stream_varint.mlt` | 40 | A `bool` stream of physical technique `VarInt` |
| `0x01/boolean_rle_bit_count_overflow.mlt` | 50 | A byte-RLE present stream of 4,294,967,295 bits in 2 bytes of runs |
| `0x01/boolean_rle_ends_early.mlt` | 41 | A `bool` stream of 9 values with byte RLE that expands to 1 byte |
| `0x01/boolean_rle_overrun.mlt` | 40 | A present stream of 1 bit with a byte-RLE run of 3 bytes |
| `0x01/byte_length_past_end.mlt` | 24 | A vertex stream of 127 bytes with 2 bytes left in the layer |
| `0x01/byte_rle_literal_truncated.mlt` | 41 | A byte-RLE literal run of 2 bytes with 1 byte left |
| `0x01/byte_rle_repeat_value_missing.mlt` | 40 | A byte-RLE repeat run without its value byte |
| `0x01/column_count_overflow.mlt` | 15 | A column count of 4,294,967,295 and no columns |
| `0x01/column_name_invalid_utf8.mlt` | 40 | A column name with a `0xFF` byte |
| `0x01/column_name_length_past_end.mlt` | 40 | A column name of 127 bytes in a 39-byte layer |
| `0x01/column_type_31.mlt` | 40 | A column of type code 31, unassigned in v1 and a map column in other decoders |
| `0x01/column_type_int8.mlt` | 40 | A column of type code 13, unassigned in v1 and nullable `Int8` in other decoders |
| `0x01/column_type_out_of_range.mlt` | 40 | A column of type code 32, unassigned in v1 |
| `0x01/column_type_unassigned.mlt` | 40 | A column of type code 5, unassigned in v1 |
| `0x01/data_count_mismatch_present.mlt` | 41 | 2 values for 1 present bit |
| `0x01/duplicate_property_name.mlt` | 202 | 2 property columns named `active` |
| `0x01/extent_zero.mlt` | 24 | A layer `extent` of 0 |
| `0x01/f32_stream_shorter_than_count.mlt` | 42 | An `f32` stream of 1 value in 3 bytes |
| `0x01/fastpfor_64bit_stream.mlt` | 56 | A `u64` stream with `FastPFOR` |
| `0x01/fastpfor_block_byte_count_overflow.mlt` | 88 | A `FastPFOR` block metadata of 4,294,967,295 bytes in a 16-byte payload |
| `0x01/fastpfor_block_header_truncated.mlt` | 92 | A `FastPFOR` block metadata of 1 byte, too short for a width and an exception count |
| `0x01/fastpfor_block_values_not_multiple.mlt` | 96 | A `FastPFOR` page of 257 block values, not a multiple of 256 |
| `0x01/fastpfor_block_width_above_32.mlt` | 1150 | A `FastPFOR` block of `u32` values at bit width 33 |
| `0x01/fastpfor_byte_length_past_layer_end.mlt` | 157 | A `FastPFOR` stream of 88 bytes with 84 bytes left in the layer |
| `0x01/fastpfor_exception_array_short.mlt` | 234 | A `FastPFOR` exception array too short for its block's exceptions |
| `0x01/fastpfor_exception_array_too_long.mlt` | 16488 | A `FastPFOR` exception array of more values than a page has |
| `0x01/fastpfor_exception_list_missing.mlt` | 234 | A `FastPFOR` block of exceptions over 1 bit wide, without their exception array |
| `0x01/fastpfor_exception_positions_missing.mlt` | 96 | A `FastPFOR` block of 2 exceptions with 1 position byte |
| `0x01/fastpfor_max_width_not_above_width.mlt` | 234 | A `FastPFOR` block with exceptions and a `max_width` no wider than its `width` |
| `0x01/fastpfor_meta_offset_past_payload.mlt` | 234 | A `FastPFOR` page metadata offset past the end of the payload |
| `0x01/fastpfor_more_values_than_1024_per_word.mlt` | 76 | A `FastPFOR` stream of 1280 values in a 4-byte payload |
| `0x01/fastpfor_payload_not_word_aligned.mlt` | 156 | A `FastPFOR` stream of 83 bytes, not whole 4-byte words |
| `0x01/fastpfor_payload_truncated.mlt` | 96 | A `FastPFOR` payload that ends inside a page of one 256-value block |
| `0x01/fastpfor_unused_packed_words.mlt` | 177 | 5 unread words between a `FastPFOR` block and its page metadata |
| `0x01/fastpfor_value_count_mismatch.mlt` | 157 | A `FastPFOR` stream of 257 values with a payload of 256 |
| `0x01/fastpfor_value_count_overflow.mlt` | 160 | A `FastPFOR` stream of 4,294,967,295 values in 84 bytes that pack 256 |
| `0x01/fastpfor_vbyte_unterminated.mlt` | 83 | A `FastPFOR` tail of 1 value in variable bytes without an end bit |
| `0x01/fastpfor_zero_values_with_payload.mlt` | 75 | A `FastPFOR` stream of 0 values with a 4-byte payload |
| `0x01/float_stream_delta.mlt` | 43 | An `f32` stream with `Delta` |
| `0x01/float_stream_fastpfor.mlt` | 43 | An `f32` stream of physical technique `FastPFOR` |
| `0x01/float_stream_varint.mlt` | 43 | An `f32` stream of physical technique `VarInt` with 4 raw float bytes |
| `0x01/frame_size_varint_overlong.mlt` | 25 | A layer `size` of 23 written in 2 bytes, `97 00` |
| `0x01/frame_size_varint_truncated.mlt` | 25 | A second frame `size` varint cut after `80` by the end of the tile |
| `0x01/frame_size_zero.mlt` | 26 | A second frame of `size` 0, followed by a tag byte |
| `0x01/fsst_corpus_ends_on_escape.mlt` | 227 | An FSST corpus that ends on the escape byte `0xff` |
| `0x01/fsst_dictionary_offsets_not_string.mlt` | 228 | An FSST dictionary with `Offset/Index` offsets |
| `0x01/fsst_invalid_utf8.mlt` | 228 | An FSST string with a symbol of byte `0xff` |
| `0x01/fsst_symbol_code_missing.mlt` | 228 | FSST symbol code 15 with a symbol table of 15 symbols |
| `0x01/fsst_symbol_length_out_of_range.mlt` | 228 | An FSST symbol length of 9 bytes |
| `0x01/fsst_symbol_lengths_exceed_table.mlt` | 228 | FSST symbols of 29 bytes in all in a symbol table of 27 bytes |
| `0x01/fsst_too_many_symbols.mlt` | 475 | An FSST symbol table of 256 symbols |
| `0x01/geometries_stream_too_short.mlt` | 82 | 2 `MultiPolygon` features with 1 `Length/Geometries` value |
| `0x01/geometry_duplicate_stream.mlt` | 38 | A geometry column of 4 streams with the `Length/Parts` stream twice |
| `0x01/geometry_lengths_unread.mlt` | 48 | 2 geometry lengths for 1 `MultiLineString` |
| `0x01/geometry_stream_count_overflow.mlt` | 28 | A geometry column of 4,294,967,295 streams |
| `0x01/geometry_stream_count_past_end.mlt` | 24 | A geometry column of 3 streams and only 2 in the tile |
| `0x01/geometry_stream_data_none.mlt` | 33 | A geometry stream of type `Data(None)` |
| `0x01/geometry_stream_string_offsets.mlt` | 33 | An `Offset/String` stream in a geometry column |
| `0x01/geometry_stream_varbinary_lengths.mlt` | 33 | A `Length/VarBinary` stream in a geometry column |
| `0x01/geometry_type_unassigned.mlt` | 24 | A feature of geometry type 9, unassigned in v1 |
| `0x01/geometry_without_streams.mlt` | 13 | A geometry column of 0 streams, without geometry types or vertices |
| `0x01/geometry_without_vertex_stream.mlt` | 18 | A `Point` feature without a `Data/Vertex` stream |
| `0x01/id_count_mismatch_features.mlt` | 31 | 2 ids in a layer of 1 feature |
| `0x01/int_stream_componentwise_delta.mlt` | 40 | An `i32` property stream with `ComponentwiseDelta` |
| `0x01/int_stream_morton.mlt` | 53 | A `u64` property stream with `Morton` + `Delta` |
| `0x01/layer_body_truncated.mlt` | 23 | A vertex stream 1 byte past the end of its layer and the tile |
| `0x01/layer_name_empty.mlt` | 18 | An empty layer name |
| `0x01/layer_name_invalid_utf8.mlt` | 24 | A layer name with a `0xFF` byte |
| `0x01/layer_name_length_past_end.mlt` | 24 | A layer name of 127 bytes in a 23-byte layer |
| `0x01/layer_size_past_tile_end.mlt` | 23 | A layer `size` 1 byte past the end of the tile |
| `0x01/layer_trailing_bytes.mlt` | 25 | A `00` byte after the last column, inside the layer `size` |
| `0x01/length_prefix_sum_wraps.mlt` | 45 | `LineString` lengths 4,294,967,295 and 7, with a `u32` running sum that wraps to 6 |
| `0x01/linestring_vertex_count_overflow.mlt` | 33 | A `LineString` of 2,000,000,000 vertices in a tile of 1 vertex |
| `0x01/linestring_without_parts_stream.mlt` | 28 | A `LineString` feature without a `Length/Parts` stream |
| `0x01/logical_combination_invalid.mlt` | 40 | An integer stream of logical `Morton` + `None` |
| `0x01/long_id_count_overflow.mlt` | 38 | A `LongId` stream of 4,294,967,295 ids in 1 varint of 5 bytes |
| `0x01/long_id_varint_too_long.mlt` | 40 | An 11-byte `LongId` varint |
| `0x01/long_id_varint_truncated.mlt` | 32 | A `LongId` stream of 1 varint in 3 bytes that all continue |
| `0x01/morton_bits_above_16.mlt` | 65 | A Morton vertex dictionary of 17 bits per coordinate |
| `0x01/morton_delta_on_plain_vertex_stream.mlt` | 25 | Morton codes in a `Data/Vertex` vertex stream |
| `0x01/morton_dictionary_without_offsets.mlt` | 55 | A Morton vertex dictionary without an `Offset/Vertex` stream |
| `0x01/morton_shift_overflow.mlt` | 59 | A Morton vertex dictionary of `shift` 2,147,483,648 |
| `0x01/morton_stream_not_morton_delta.mlt` | 79 | A `Data/Morton` vertex dictionary of `ComponentwiseDelta` vertices |
| `0x01/multiline_part_lengths_unread.mlt` | 49 | 3 part lengths for 1 `MultiLineString` of 2 lines |
| `0x01/multiline_parts_stream_too_short.mlt` | 47 | A `MultiLineString` of 3 lines with 2 `Length/Parts` values |
| `0x01/multipoint_point_count_overflow.mlt` | 37 | A `MultiPoint` of 4,294,967,295 points in a tile of 3 vertices |
| `0x01/multipoint_without_geometries_stream.mlt` | 28 | A `MultiPoint` feature without a `Length/Geometries` stream |
| `0x01/multipolygon_polygon_count_overflow.mlt` | 87 | A `MultiPolygon` of 2,147,483,646 polygons in a tile of 4 polygons |
| `0x01/multipolygon_ring_lengths_unread.mlt` | 57 | 3 ring lengths for 1 `MultiPolygon` of 2 rings |
| `0x01/multipolygon_without_rings_stream.mlt` | 47 | A `MultiPolygon` feature without a `Length/Rings` stream |
| `0x01/no_geometry_column.mlt` | 11 | A layer of 0 columns, without a geometry column |
| `0x01/parts_stream_too_short.mlt` | 40 | 2 `LineString` features with 1 `Length/Parts` value |
| `0x01/physical_code_11.mlt` | 24 | A vertex stream of physical technique `0b11`, unassigned in v1 |
| `0x01/point_feature_count_overflow.mlt` | 35 | An RLE geometry-type run of 2,000,000,000 `Point` features in a tile of 1 vertex |
| `0x01/point_vertex_offset_unreferenced.mlt` | 67 | 16 `Point` features with 17 vertex offsets |
| `0x01/point_vertex_unreferenced.mlt` | 26 | 1 `Point` feature with 2 vertices |
| `0x01/polygon_ring_count_overflow.mlt` | 42 | A `Polygon` of 4,000,000,000 rings in a tile of 1 ring of 3 vertices |
| `0x01/polygon_rings_stream_too_short.mlt` | 47 | A `Polygon` of 3 rings with 2 `Length/Rings` values |
| `0x01/polygon_without_rings.mlt` | 31 | A `Polygon` of 0 rings |
| `0x01/polygon_without_rings_stream.mlt` | 39 | A `Polygon` feature with a `Length/Parts` stream and no `Length/Rings` stream |
| `0x01/polygon_without_topology_streams.mlt` | 28 | A `Polygon` feature without `Length/Parts` and `Length/Rings` streams |
| `0x01/present_count_mismatch_features.mlt` | 40 | A present stream of 2 bits in a layer of 1 feature |
| `0x01/present_stream_missing.mlt` | 34 | A nullable `OptI32` column without a `Present` stream |
| `0x01/present_stream_on_non_nullable.mlt` | 40 | A `Present` stream on a non-nullable `I32` column |
| `0x01/raw_int_stream_shorter_than_count.mlt` | 40 | A raw `u32` stream of 1 value in 1 byte |
| `0x01/ring_lengths_unread.mlt` | 39 | 2 ring lengths for 1 `Polygon` of 1 ring |
| `0x01/ring_lengths_without_part_lengths.mlt` | 42 | A `MultiPoint` of 4,294,967,295 points with `Length/Rings` and no `Length/Parts` |
| `0x01/ring_vertex_count_past_end.mlt` | 47 | 2 rings of 4 vertices in a tile of 6 vertices |
| `0x01/rings_stream_too_short.mlt` | 79 | Polygons of 6 rings in all with 2 `Length/Rings` values |
| `0x01/rle_raw_run_lengths_overflow.mlt` | 66 | An RLE stream of raw words whose run lengths sum past `u32` |
| `0x01/rle_raw_runs_sum_mismatch.mlt` | 58 | An RLE stream of raw words whose one run of 3 falls short of its 4 values |
| `0x01/rle_run_length_overflow.mlt` | 56 | An RLE `i32` stream of `num_rle_values` 4 with one run of 4,294,967,295 |
| `0x01/rle_runs_header_mismatch.mlt` | 42 | An RLE id stream of 2 runs with 2 run lengths and no values |
| `0x01/rle_runs_sum_mismatch.mlt` | 42 | An RLE id stream of `num_rle_values` 4 with one run of 5 |
| `0x01/rle_value_count_overflow.mlt` | 57 | An RLE `u32` stream of `num_rle_values` 2,147,483,647 with runs that sum to 4 |
| `0x01/second_layer_size_past_end.mlt` | 32 | A second frame of `size` 2 with only its tag byte left |
| `0x01/shared_dict_child_count_overflow.mlt` | 146 | A shared dictionary of 2,147,483,647 children and only 1 in the tile |
| `0x01/shared_dict_child_not_string.mlt` | 104 | A shared dictionary child of type `OptI32` |
| `0x01/shared_dict_child_row_count_mismatch.mlt` | 104 | A shared-dictionary child of 2 rows in a 1-feature layer |
| `0x01/shared_dict_child_stream_count_wrong.mlt` | 104 | A nullable shared dictionary child of 3 streams and only 2 in the tile |
| `0x01/shared_dict_child_type_unassigned.mlt` | 104 | A shared dictionary child of type code 5, unassigned in v1 |
| `0x01/shared_dict_code_past_end.mlt` | 104 | Shared dictionary code 1 into a dictionary of 1 entry |
| `0x01/shared_dict_entry_past_corpus.mlt` | 104 | A shared dictionary entry of 31 bytes in a corpus of 30 bytes |
| `0x01/shared_dict_five_streams_before_corpus.mlt` | 124 | 5 dictionary streams before the corpus stream |
| `0x01/shared_dict_fsst_without_symbol_lengths.mlt` | 96 | An FSST shared dictionary without a `Length/Symbol` stream |
| `0x01/shared_dict_nesting_too_deep.mlt` | 3101 | Shared dictionary children nested 1,000 levels deep |
| `0x01/shared_dict_stream_count_wrong.mlt` | 104 | A shared dictionary of 8 streams and only 6 in the tile |
| `0x01/shared_dict_without_dictionary_lengths.mlt` | 99 | A shared dictionary without a `Length/Dictionary` stream |
| `0x01/stream_category_unassigned.mlt` | 24 | A stream of category 4, unassigned in v1 |
| `0x01/stream_subtype_unassigned.mlt` | 24 | A `Data` stream of subtype 7, unassigned in v1 |
| `0x01/string_dict_code_past_end.mlt` | 88 | Dictionary code 2 into a dictionary of 1 entry |
| `0x01/string_dict_codes_fewer_than_present.mlt` | 133 | 4 dictionary codes for 6 present bits |
| `0x01/string_dict_codes_more_than_present.mlt` | 133 | 4 dictionary codes for 3 present bits |
| `0x01/string_dict_entry_past_corpus.mlt` | 88 | A dictionary entry of 31 bytes in a corpus of 30 bytes |
| `0x01/string_dictionary_data_none.mlt` | 88 | A dictionary string column with a `Data/None` stream |
| `0x01/string_dictionary_lengths_varbinary.mlt` | 88 | A dictionary string column with a `Length/VarBinary` stream |
| `0x01/string_dictionary_without_offsets.mlt` | 80 | A dictionary string column without an `Offset/String` stream |
| `0x01/string_fsst_without_dictionary.mlt` | 92 | An FSST string column with a symbol table and no corpus, lengths or offsets |
| `0x01/string_fsst_without_offsets.mlt` | 218 | An FSST string column of 4 streams, without `Offset/String` |
| `0x01/string_invalid_utf8.mlt` | 234 | A plain string with a `0xff` byte |
| `0x01/string_lengths_exceed_data.mlt` | 234 | 6 strings of 265 bytes in all in 169 bytes of string data |
| `0x01/string_lengths_fewer_than_present.mlt` | 52 | 1 string length for 2 present bits |
| `0x01/string_lengths_more_than_present.mlt` | 53 | 2 string lengths for 1 present bit |
| `0x01/string_optional_without_streams.mlt` | 228 | A nullable string column of 0 streams |
| `0x01/string_splits_char.mlt` | 65 | A string that ends inside a 2-byte character |
| `0x01/string_stream_count_above_5.mlt` | 228 | A nullable string column of 7 streams |
| `0x01/string_stream_count_unsupported.mlt` | 59 | A string column of 1 stream besides `Present`: lengths without string data |
| `0x01/string_stream_type_wrong.mlt` | 234 | A plain string column with a `Length/Dictionary` stream |
| `0x01/tessellated_points_without_outlines.mlt` | 51 | 2 `Point` features with triangle streams and no outlines |
| `0x01/tessellated_polygon_without_outlines.mlt` | 40 | A tessellated `Polygon` without `Length/Parts` or `Length/Rings` streams |
| `0x01/tessellation_index_count_not_3x_triangles.mlt` | 50 | 2 triangles with 3 triangle indices |
| `0x01/tessellation_index_past_feature_vertices.mlt` | 50 | A triangle through vertex 9 of a polygon of 3 vertices |
| `0x01/tessellation_index_without_triangles.mlt` | 45 | An `Offset/Index` stream without a `Length/Triangles` stream |
| `0x01/tessellation_triangles_without_index.mlt` | 43 | A `Length/Triangles` stream without an `Offset/Index` stream |
| `0x01/triangle_count_overflow.mlt` | 54 | 4,294,967,295 triangles with 3 triangle indices |
| `0x01/triangle_index_buffer_longer_than_triangles.mlt` | 53 | 1 triangle with 6 triangle indices |
| `0x01/triangle_lengths_fewer_than_polygons.mlt` | 62 | 1 triangle count for 2 polygons |
| `0x01/triangle_lengths_sum_wraps.mlt` | 67 | Triangle counts 4,294,967,295 and 1, whose `u32` sum wraps |
| `0x01/two_geometry_columns.mlt` | 37 | A layer of 2 `Geometry` columns |
| `0x01/two_id_columns.mlt` | 36 | A layer of 3 columns, 2 of them `Id` columns |
| `0x01/types_stream_holds_mesh.mlt` | 36 | A feature of geometry type 6, the v2 `Mesh` type |
| `0x01/unknown_tag_size_past_end.mlt` | 27 | A frame of tag `0x7F` and `size` 3 with 2 bytes left |
| `0x01/unreferenced_vertices.mlt` | 47 | 2 rings of 2 vertices in a tile of 6 vertices |
| `0x01/varint_not_canonical.mlt` | 41 | A `VarInt` value of 42 written in 2 bytes, `AA 00` |
| `0x01/varint_payload_truncated.mlt` | 40 | A 1-byte `VarInt` stream with its continuation bit set |
| `0x01/varint_stream_value_count_exceeds_bytes.mlt` | 40 | A `VarInt` stream of 2 values in 1 byte |
| `0x01/varint_stream_value_count_overflow.mlt` | 44 | A `VarInt` stream of 4,294,967,295 values in 1 byte |
| `0x01/vertex_encoding_unassigned.mlt` | 24 | A vertex stream of logical technique code 5, unassigned in v1 |
| `0x01/vertex_offset_past_dictionary.mlt` | 65 | Vertex offsets up to 945 into a Morton dictionary of 16 vertices |
| `0x01/vertex_offset_stream_longer_than_topology.mlt` | 55 | A `LineString` of 15 vertices with 16 vertex offsets |
| `0x01/vertex_offset_stream_shorter_than_topology.mlt` | 55 | A `LineString` of 16 vertices with 15 vertex offsets |
| `0x01/vertex_stream_odd_word_count.mlt` | 25 | A vertex stream of 3 values, the last an `x` without its `y` |
| `0x02/alp_base_above_64_bits.mlt` | 49 | A 10-byte ALP base varint with bit 64 set |
| `0x02/alp_scale_above_189.mlt` | 41 | An ALP scale byte of 190 |
| `0x02/bitpack_payload_length_mismatch.mlt` | 39 | 5 values bit-packed at width 11 in 8 bytes, not 7 |
| `0x02/bitpack_width_above_32.mlt` | 38 | A bit-packed `i32` stream of width 33 |
| `0x02/bitpack_width_above_8.mlt` | 28 | A bit-packed `UInt8` stream of width 9 |
| `0x02/bitpack_width_zero.mlt` | 38 | A bit-packed stream of width 0 |
| `0x02/bitpacked_physical_nonzero.mlt` | 38 | A `BitPacked` stream of physical technique `10` |
| `0x02/bool_bitmap_past_layer_end.mlt` | 24 | A `Bool` column of 1 value without a bitmap byte |
| `0x02/bool_family_code_unassigned.mlt` | 25 | A `bool` stream of logical code 2, unassigned for booleans |
| `0x02/bool_stream_physical_nonzero.mlt` | 25 | A `Bitmap` stream of physical technique `01` |
| `0x02/byte_blob_explicit_count.mlt` | 67 | A byte blob with an explicit value count |
| `0x02/byte_blob_physical_not_01.mlt` | 65 | A byte blob of physical technique `00`, without a `byte_length` |
| `0x02/byte_length_past_end.mlt` | 18 | A vertex stream of 127 bytes with 4 bytes left in the layer |
| `0x02/bytes_family_code_unassigned.mlt` | 66 | A byte blob of logical code 2, unassigned for byte blobs |
| `0x02/column_count_overflow.mlt` | 22 | A column count of 4,294,967,295 and no columns |
| `0x02/column_count_past_columns.mlt` | 22 | A column count of 2 with 1 column in the layer |
| `0x02/column_name_invalid_utf8.mlt` | 26 | A column name with a `0xFF` byte |
| `0x02/column_name_length_past_end.mlt` | 27 | A column name of 16,383 bytes in a 26-byte layer |
| `0x02/data_count_mismatch_present.mlt` | 39 | 3 values for 2 present bits in a shared-presence column |
| `0x02/dict_layout_vertices_not_morton.mlt` | 38 | A vertex dictionary of logical code 1, unassigned for vertex dictionaries |
| `0x02/duplicate_layer_name.mlt` | 36 | 2 layers named `layer1` |
| `0x02/duplicate_m_value_name.mlt` | 161 | 2 m-value columns named `m0` |
| `0x02/duplicate_property_name.mlt` | 34 | 2 property columns named `a`, with an id column between them |
| `0x02/explicit_count_above_implied.mlt` | 28 | A `u32` column of 2 values in a layer of 1 feature |
| `0x02/extension_bits_on_plain_stream.mlt` | 22 | Extension bits `01` on a plain integer stream |
| `0x02/fastpfor_block_byte_count_overflow.mlt` | 47 | A `FastPFOR` block metadata of 4,294,967,295 bytes in a 16-byte payload |
| `0x02/fastpfor_block_values_not_multiple.mlt` | 33 | A `FastPFOR` page of 5 block values, not a multiple of 128 |
| `0x02/fastpfor_block_width_above_32.mlt` | 581 | A `FastPFOR` block of `u32` values at bit width 33 |
| `0x02/fastpfor_byte_length_past_layer_end.mlt` | 144 | A `FastPFOR` stream of 116 bytes with 112 bytes left in the layer |
| `0x02/fastpfor_exception_array_short.mlt` | 161 | A `FastPFOR` exception array too short for its block's exceptions |
| `0x02/fastpfor_exception_array_too_long.mlt` | 16447 | A `FastPFOR` exception array of more values than a page has |
| `0x02/fastpfor_exception_position_outside_block.mlt` | 161 | A `FastPFOR` exception at position 128 or more in a 128-value block |
| `0x02/fastpfor_max_width_not_above_width.mlt` | 161 | A `FastPFOR` block with exceptions and a `max_width` no wider than its `width` |
| `0x02/fastpfor_meta_offset_past_payload.mlt` | 161 | A `FastPFOR` page metadata offset past the end of the payload |
| `0x02/fastpfor_more_values_than_1024_per_word.mlt` | 37 | A `FastPFOR` stream of 1152 values in a 4-byte payload |
| `0x02/fastpfor_payload_not_word_aligned.mlt` | 34 | A `FastPFOR` stream of 9 bytes, not whole 4-byte words |
| `0x02/fastpfor_payload_truncated.mlt` | 55 | A `FastPFOR` payload that ends inside a page of one 128-value block |
| `0x02/fastpfor_value_count_mismatch.mlt` | 33 | A `FastPFOR` id stream of 4 values with a tail of 3 |
| `0x02/fastpfor_zero_values_with_payload.mlt` | 30 | A `FastPFOR` stream of 0 values with a 4-byte payload |
| `0x02/feature_count_above_i32_max.mlt` | 22 | A layer of 2,147,483,648 features and 1 vertex |
| `0x02/feature_count_overflow.mlt` | 22 | A `Points` layer of 2,000,000,000 features and 1 vertex |
| `0x02/float_alp_without_physical.mlt` | 33 | An `Alp` stream of physical technique `00` |
| `0x02/float_family_code_unassigned.mlt` | 41 | A float stream of logical code 2, unassigned for floats |
| `0x02/frame_size_past_end.mlt` | 17 | A layer `size` 1 byte past the end of the tile |
| `0x02/frame_size_varint_overlong.mlt` | 19 | A layer `size` of 17 written in 2 bytes, `91 00` |
| `0x02/frame_size_varint_truncated.mlt` | 19 | A second frame `size` varint cut after `80` by the end of the tile |
| `0x02/frame_size_zero.mlt` | 20 | A second frame of `size` 0, followed by a tag byte |
| `0x02/front_coded_entry_invalid_utf8.mlt` | 83 | A front-coded dictionary string with a `0xff` byte |
| `0x02/front_coding_first_prefix_nonzero.mlt` | 83 | A prefix of 1 byte on the first front-coded entry |
| `0x02/front_coding_leftover_suffix.mlt` | 84 | Front-coded suffixes of 32 bytes in a 33-byte blob |
| `0x02/front_coding_odd_length_count.mlt` | 83 | 5 front-coded lengths, not a prefix and a suffix per entry |
| `0x02/front_coding_prefix_too_long.mlt` | 83 | A front-coded prefix of 32 bytes after an entry of 31 bytes |
| `0x02/front_coding_suffix_past_blob.mlt` | 84 | Front-coded suffixes of 34 bytes in a 33-byte blob |
| `0x02/fsst_corpus_ends_on_escape.mlt` | 227 | An FSST corpus that ends on the escape byte `0xff` |
| `0x02/fsst_decoded_length_mismatch.mlt` | 228 | 6 FSST strings of 265 bytes in all from a corpus that expands to 169 bytes |
| `0x02/fsst_invalid_utf8.mlt` | 229 | An FSST string with a symbol of byte `0xff` |
| `0x02/fsst_symbol_code_missing.mlt` | 228 | FSST symbol code 254 with a symbol table of 21 symbols |
| `0x02/fsst_symbol_length_out_of_range.mlt` | 229 | An FSST symbol length of 9 bytes |
| `0x02/fsst_symbol_lengths_exceed_table.mlt` | 228 | FSST symbols of 47 bytes in all in a symbol table of 46 bytes |
| `0x02/fsst_too_many_symbols.mlt` | 701 | An FSST symbol table of 256 symbols |
| `0x02/geometry_layout_unassigned.mlt` | 18 | Geometry layout `0xF`, unassigned in v2 |
| `0x02/geometry_lengths_unread.mlt` | 40 | 2 geometry lengths for 1 `MultiLineString` |
| `0x02/geometry_type_unassigned.mlt` | 35 | A feature of geometry type 7, unassigned in v2 |
| `0x02/id_and_long_id_columns.mlt` | 26 | A layer of an `Id` column, then a `LongId` column |
| `0x02/id_explicit_count_above_implied.mlt` | 24 | An id column of 2 values in a layer of 1 feature |
| `0x02/implicit_length_on_delta.mlt` | 22 | A `Delta` stream of physical technique `00`, without a `byte_length` |
| `0x02/int_encoding_unassigned.mlt` | 22 | An integer stream of logical code 6, unassigned for integers |
| `0x02/layer_body_truncated.mlt` | 17 | A column count 1 byte past the end of its layer and the tile |
| `0x02/layer_ends_before_shared_presence_byte.mlt` | 12 | 1 RLE shared presence field in a layer that ends after the layout byte |
| `0x02/layer_ends_before_stream.mlt` | 23 | A layer that ends after the name of its `u32` column |
| `0x02/layer_ends_inside_value_count.mlt` | 24 | A layer that ends after a stream's encoding byte, before its explicit value count |
| `0x02/layer_name_empty.mlt` | 12 | An empty layer name |
| `0x02/layer_name_invalid_utf8.mlt` | 18 | A layer name with a `0xFF` byte |
| `0x02/layer_name_length_past_end.mlt` | 18 | A layer name of 127 bytes in a 17-byte layer |
| `0x02/layer_trailing_bytes.mlt` | 19 | A `00` byte after the last column, inside the layer `size` |
| `0x02/linestring_vertex_count_overflow.mlt` | 32 | A `LineString` of 4,294,967,295 vertices in a tile of 3 vertices |
| `0x02/m_value_count_mismatch_geometry.mlt` | 62 | 7 m-values for 8 vertices |
| `0x02/m_value_count_overflow.mlt` | 76 | 4,294,967,295 m-value columns |
| `0x02/m_value_name_repeats_property.mlt` | 64 | An m-value column named `prop`, like a property column |
| `0x02/m_value_scope_reserved.mlt` | 83 | An m-value column of scope 2, reserved in v2 |
| `0x02/m_value_section_empty.mlt` | 39 | The m-value header bit with 0 m-value columns |
| `0x02/m_value_shared_presence_out_of_range.mlt` | 73 | An m-value column on shared presence field 0, with no shared fields in the layer |
| `0x02/m_value_stream_without_count.mlt` | 66 | An m-value data stream without `num_values` |
| `0x02/m_value_type_id.mlt` | 67 | An m-value column of type `Id` |
| `0x02/m_value_type_shared_dict.mlt` | 67 | An m-value column of type `SharedDict` |
| `0x02/m_value_type_struct.mlt` | 67 | An m-value column of type `Struct` |
| `0x02/m_value_varint_truncated.mlt` | 67 | An m-value varint without an end byte |
| `0x02/m_values_on_points_layout.mlt` | 67 | M-values on the `Points` layout |
| `0x02/m_values_on_tess_polygons_layout.mlt` | 67 | M-values on the `TessPolygons` layout |
| `0x02/mesh_corner_outside_feature_run.mlt` | 100 | A triangle of feature 0 on vertex 5, outside its vertices 0 to 3 |
| `0x02/mesh_geo_lengths_fewer_than_features.mlt` | 68 | 1 geo length for 2 meshes |
| `0x02/mesh_geo_lengths_sum_mismatch.mlt` | 42 | Mesh vertex counts that sum to 4 for 3 vertices |
| `0x02/mesh_geo_lengths_sum_overflow.mlt` | 104 | Mesh vertex counts 4,294,967,295 and 10 for 9 vertices |
| `0x02/mesh_index_past_vertex_count.mlt` | 42 | A triangle on vertex 3 of a mesh of 3 vertices |
| `0x02/mesh_tri_lengths_sum_mismatch.mlt` | 42 | A mesh of 2 triangles with a triangle tree of 1 |
| `0x02/mesh_triangle_lengths_fewer_than_features.mlt` | 68 | 1 triangle length, of the right sum, for 2 meshes |
| `0x02/mesh_triangles_without_vertices.mlt` | 100 | A mesh of 0 vertices and 2 triangles |
| `0x02/mesh_vertices_without_z.mlt` | 41 | Mesh vertices as `(x, y)` pairs, without `z` |
| `0x02/meshes_layout_with_other_uniform_type.mlt` | 42 | A uniform `Polygon` type on the `Meshes` layout |
| `0x02/meshes_layout_with_types_stream.mlt` | 42 | A types stream on the `Meshes` layout |
| `0x02/morton_shift_overflow.mlt` | 42 | A Morton vertex dictionary of `shift` 2,147,483,648 |
| `0x02/multiline_part_lengths_unread.mlt` | 39 | 3 part lengths for 1 `MultiLineString` of 2 lines |
| `0x02/multipoint_point_count_overflow.mlt` | 30 | A `MultiPoint` of 4,294,967,295 points in a tile of 3 vertices |
| `0x02/multipolygon_ring_lengths_unread.mlt` | 43 | 3 ring lengths for 1 `MultiPolygon` of 2 rings |
| `0x02/nested_leaf_below_list_without_count.mlt` | 62 | A leaf below a list without `num_values` |
| `0x02/nested_leaf_count_above_present.mlt` | 61 | A leaf of 3 values for 2 present bits |
| `0x02/nested_leaf_presence_overcount.mlt` | 379 | A leaf present in 9 list entries with 8 values |
| `0x02/nested_list_length_overflow.mlt` | 67 | A list of 4,294,967,295 elements and only 3 in the tile |
| `0x02/nested_list_lengths_disagree.mlt` | 63 | List lengths that sum to 4 for 3 elements |
| `0x02/nested_list_lengths_sum_wraps.mlt` | 67 | List lengths that sum to 4,294,967,299, which is 3 in 32 bits, for 3 elements |
| `0x02/nested_list_lengths_without_count.mlt` | 62 | A list lengths stream without `num_values` |
| `0x02/nested_map_keys_without_count.mlt` | 73 | A map key stream without `num_values` |
| `0x02/nested_map_lengths_disagree.mlt` | 74 | Map lengths that sum to 5 for 4 entries |
| `0x02/nested_map_presence_overcount.mlt` | 81 | A map node present in 4 list entries with map lengths for 3 |
| `0x02/nested_name_repeats_property.mlt` | 66 | A `Bool` property column named `obj`, like a nested column |
| `0x02/nested_node_presence_reserved.mlt` | 59 | A struct field of presence nibble 2, reserved in v2 |
| `0x02/nested_node_type_id.mlt` | 59 | A struct field of type `Id` |
| `0x02/nested_node_type_shared_dict.mlt` | 59 | A struct field of type `SharedDict` |
| `0x02/nested_presence_below_list_without_count.mlt` | 80 | A presence stream below a list without `num_values` |
| `0x02/nested_presence_count_above_parent.mlt` | 60 | A presence stream of 4 bits for a field of 3 structs |
| `0x02/nested_root_presence_overcount.mlt` | 81 | A list column present in 4 rows with list lengths for 3 |
| `0x02/nested_struct_duplicate_field_name.mlt` | 59 | A struct of 2 fields named `name` |
| `0x02/nested_struct_ends_before_field.mlt` | 59 | A struct of 3 fields and only 2 in the tile |
| `0x02/nested_struct_field_count_past_end.mlt` | 59 | A struct of 100 fields with 31 bytes left |
| `0x02/nested_struct_without_fields.mlt` | 28 | A struct column of 0 fields |
| `0x02/nested_too_deep.mlt` | 87 | A leaf 9 levels deep, below 8 single-field structs |
| `0x02/polygon_without_rings.mlt` | 22 | A `Polygon` of 0 rings |
| `0x02/predicted_bit_data_ends_in_codeword.mlt` | 27 | Rice codewords for 3 vertices, cut inside the last codeword |
| `0x02/predicted_bit_data_missing.mlt` | 20 | 3 point residuals with a rice parameter and no bit data |
| `0x02/predicted_bit_data_trailing_byte.mlt` | 29 | A whole `00` byte after the last codeword, at the end of the payload |
| `0x02/predicted_byte_len_not_minimal.mlt` | 77 | Bit data of `byte_len` 40: 39 bytes of codewords and a `00` byte |
| `0x02/predicted_byte_len_past_payload.mlt` | 76 | Bit data of `byte_len` 127 in a payload of 53 bytes |
| `0x02/predicted_copy_backward_past_vertex_0.mlt` | 76 | A backward copy of 6 vertices whose source steps before vertex 0 |
| `0x02/predicted_copy_dist_past_start.mlt` | 76 | A copy op to vertex 12 of `dist` 13, from before vertex 0 |
| `0x02/predicted_copy_dist_zero.mlt` | 76 | A copy op of `dist` 0, copying vertex 12 onto itself |
| `0x02/predicted_copy_op_truncated.mlt` | 58 | 3 copy ops, the last cut after its second varint |
| `0x02/predicted_copy_past_last_vertex.mlt` | 76 | A copy of 128 vertices from vertex 12 of 27 |
| `0x02/predicted_copy_single_backward.mlt` | 76 | A copy of 1 vertex with the backward bit set |
| `0x02/predicted_copy_source_not_decoded.mlt` | 59 | A backward copy from vertex 0 to vertex 1, with a source that wraps to vertex 3 |
| `0x02/predicted_count_varint_not_minimal.mlt` | 77 | A shared count of 3 written as `83 00` |
| `0x02/predicted_empty_payload.mlt` | 15 | A predicted vertex stream of 0 bytes for 1 vertex |
| `0x02/predicted_escape_bits_cut_short.mlt` | 22 | A rice escape of width 32 with 26 bits left |
| `0x02/predicted_escape_value_above_u32.mlt` | 27 | A rice escape with `k` 15 and `e` 4,294,967,295, a value past `2^32 - 1` |
| `0x02/predicted_escape_width_above_32.mlt` | 27 | A rice escape of 33 bits |
| `0x02/predicted_line_guess_3.mlt` | 28 | A predicted vertex stream of line guess 3, reserved in v2 |
| `0x02/predicted_line_ref_byte_left_over.mlt` | 75 | A whole `00` byte after 17 bits of line endpoint references |
| `0x02/predicted_line_ref_index_past_slots.mlt` | 74 | A line endpoint reference to slot 7 of 5 |
| `0x02/predicted_line_ref_missing_bit.mlt` | 73 | 17 bits of line endpoint references in 16 bits |
| `0x02/predicted_line_ref_padding_bit_set.mlt` | 74 | A padding bit set after the line endpoint references |
| `0x02/predicted_ops_len_past_payload.mlt` | 76 | Copy ops of 127 bytes in a payload of 3 |
| `0x02/predicted_padding_bit_set.mlt` | 18 | A padding bit set in the last byte of bit data |
| `0x02/predicted_parameter_byte_missing.mlt` | 20 | A line class with a residual and no rice parameter byte |
| `0x02/predicted_run_alignment_padding_set.mlt` | 24 | A padding bit set before the second point of run-aligned bit data |
| `0x02/predicted_shared_count_above_class.mlt` | 76 | 127 shared `start` vertices of 5 |
| `0x02/predicted_shared_count_below_copies.mlt` | 76 | 2 shared `start` vertices where 3 are shared |
| `0x02/predicted_shared_count_without_copy.mlt` | 17 | 1 shared `point` vertex without a copy op |
| `0x02/predicted_shared_start_without_copy.mlt` | 31 | 1 shared `start` vertex and no copy op to fill it |
| `0x02/predicted_z_escape_width_above_32.mlt` | 23 | A z rice escape of width 33 after a fast (x, y) pair |
| `0x02/predicted_z_param_reserved_bits.mlt` | 34 | A z parameter byte with bit 5 set, reserved in v2 |
| `0x02/predicted_z_zero_flag_with_k.mlt` | 34 | A z parameter byte with the zero flag and `k_z` 1 |
| `0x02/presence_nibble_above_shared_range.mlt` | 37 | A column of presence code 11, unassigned in v2 |
| `0x02/presence_nibble_reserved.mlt` | 37 | A column of presence code 3, unassigned in v2 |
| `0x02/presence_rle_overrun.mlt` | 3619 | A Boolean RLE run of 130 bytes in 250 presence bytes for 2,000 features |
| `0x02/raw_float_physical_varint.mlt` | 33 | A raw `f64` stream of physical technique `VarInt` |
| `0x02/raw_u32_byte_length_not_4n.mlt` | 28 | A raw `u32` stream of 3 bytes |
| `0x02/ring_lengths_unread.mlt` | 32 | 2 ring lengths for 1 `Polygon` of 1 ring |
| `0x02/ring_vertex_count_past_end.mlt` | 37 | Rings of 3 and 4 vertices in a tile of 6 vertices |
| `0x02/rle_byte_value_missing.mlt` | 26 | An RLE `UInt8` stream with a run length and no value byte |
| `0x02/rle_odd_varint_count.mlt` | 67 | An RLE stream of 3 varints, an odd count for (run, value) pairs |
| `0x02/rle_physical_nonzero.mlt` | 66 | An `Rle` stream of physical technique `10` |
| `0x02/rle_run_length_overflow.mlt` | 32 | An RLE `u32` stream of 1 value with one run of 4,294,967,295 |
| `0x02/rle_runs_sum_mismatch.mlt` | 66 | An RLE stream of 2 values with one run of 1 |
| `0x02/rle_value_count_overflow.mlt` | 33 | An RLE `u32` stream with an explicit count of 4,294,967,295 and 1 run of 1 value |
| `0x02/shared_dict_child_count_past_layer_end.mlt` | 103 | A shared dictionary of 18,800,635 children and only 2 in the tile |
| `0x02/shared_dict_child_names_duplicate.mlt` | 100 | A shared dictionary of 2 children named `de` |
| `0x02/shared_dict_child_nested.mlt` | 100 | A shared dictionary child of type `Struct` |
| `0x02/shared_dict_child_not_string.mlt` | 100 | A shared dictionary child of type `I32` |
| `0x02/shared_dict_code_past_end.mlt` | 100 | Dictionary code 3 into a shared dictionary of 3 entries |
| `0x02/shared_dict_corpus_without_count.mlt` | 99 | A shared dictionary lengths stream without `num_values` |
| `0x02/shared_dict_entry_past_corpus.mlt` | 70 | A shared dictionary entry of 7 bytes in a corpus of 6 bytes |
| `0x02/shared_dict_kind_reserved.mlt` | 100 | A shared dictionary column with high nibble 2, reserved in v2 |
| `0x02/shared_presence_bitmap_past_layer_end.mlt` | 13 | A shared presence bitmap of 9 features with 1 byte left in the layer |
| `0x02/shared_presence_coding_explicit_count.mlt` | 292 | A shared presence coding byte with the explicit-count bit set |
| `0x02/shared_presence_encoding_byte_reserved.mlt` | 292 | A shared presence coding byte of `0x11` |
| `0x02/shared_presence_flag_without_fields.mlt` | 18 | The shared presence flag with 0 shared fields |
| `0x02/shared_presence_ref_past_count.mlt` | 37 | A column on shared presence field 1, with only field 0 in the layer |
| `0x02/shared_presence_rle_cut_by_layer_end.mlt` | 15 | A shared Boolean RLE run cut by the layer end before its value byte |
| `0x02/shared_presence_rle_feature_count_overflow.mlt` | 295 | A layer of 2,147,483,647 features with byte-RLE shared presence runs for 200 |
| `0x02/shared_presence_rle_literal_cut_by_layer_end.mlt` | 18 | A shared Boolean RLE literal of 2 bytes cut by the layer end after 1 |
| `0x02/shared_presence_rle_overrun.mlt` | 292 | A shared Boolean RLE run of 130 bytes in 25 presence bytes for 200 features |
| `0x02/string_dict_code_past_end.mlt` | 83 | Dictionary code 3 into a dictionary of 3 entries |
| `0x02/string_dict_entry_invalid_utf8.mlt` | 66 | A dictionary string with a `0xff` byte |
| `0x02/string_dict_entry_past_corpus.mlt` | 66 | A dictionary entry of 31 bytes in a corpus of 30 bytes |
| `0x02/string_invalid_utf8.mlt` | 213 | A plain string with a `0xff` byte |
| `0x02/string_invalid_utf8_past_last_string.mlt` | 31 | A `0xff` byte after the last plain string |
| `0x02/string_lengths_exceed_data.mlt` | 213 | 6 strings of 265 bytes in all in 169 bytes of string data |
| `0x02/string_lengths_more_than_present.mlt` | 35 | 2 string lengths for 1 present bit |
| `0x02/string_splits_char.mlt` | 48 | A string that ends inside a 2-byte character |
| `0x02/tess_outlines_tri_lengths_count_wrong.mlt` | 60 | 2 triangle lengths for 1 `Polygon` and 1 `LineString` feature |
| `0x02/tess_polygons_non_polygon_feature.mlt` | 73 | A `LineString` feature in a `TessPolygons` layout |
| `0x02/tree_cycles_count_mismatch.mlt` | 74 | 15 triangle cycle entries for trees that take 14 |
| `0x02/tree_cycles_end_inside_tree.mlt` | 72 | 13 triangle cycle entries for trees that take 14 |
| `0x02/tree_symbol_above_3.mlt` | 73 | A triangle tree with symbol 4 |
| `0x02/tree_symbols_end_inside_tree.mlt` | 73 | A symbol stream that ends while the last triangle tree expects a child |
| `0x02/tri_index_past_layer_vertices.mlt` | 73 | A triangle cycle through vertex 12 in a layer of 12 vertices |
| `0x02/tri_lengths_sum_not_symbol_count.mlt` | 73 | 9 triangles in all with tree symbols for 8 |
| `0x02/triangle_counts_fewer_than_features.mlt` | 72 | 0 triangle counts for 1 polygon feature |
| `0x02/triangles_only_layout_with_point_type.mlt` | 35 | A `TessPolygons` layout of only `Point` features |
| `0x02/two_id_columns.mlt` | 26 | A layer of 2 `Id` columns |
| `0x02/types_stream_holds_mesh.mlt` | 35 | A `Mesh` feature in a types stream |
| `0x02/types_stream_multiline_in_multipoints_dict.mlt` | 46 | A `MultiLineString` in a `MultiPointsDict` layout |
| `0x02/types_stream_type_outside_layout.mlt` | 46 | A `Polygon` feature in a `LinesDict` layout |
| `0x02/uint8_stream_fastpfor.mlt` | 33 | A `UInt8` stream of physical technique `11`, FastPFOR |
| `0x02/uint8_stream_varint.mlt` | 26 | A `UInt8` stream of physical technique `10`, VarInt |
| `0x02/uniform_mesh_outside_meshes_layout.mlt` | 18 | A uniform `Mesh` type on the `Points` layout |
| `0x02/uniform_type_disagrees_with_layout.mlt` | 18 | A uniform `Polygon` type on the `Points` layout |
| `0x02/value_count_above_32_bits.mlt` | 31 | A `u32` value count of 4,563,402,751 |
| `0x02/varint_not_canonical.mlt` | 27 | A stream `byte_length` of 1 written in 2 bytes, `81 00` |
| `0x02/varint_payload_truncated.mlt` | 22 | A 1-byte `VarInt` stream with its continuation bit set |
| `0x02/varint_stream_value_count_overflow.mlt` | 31 | A `VarInt` stream with an explicit count of 4,294,967,295 values in 1 byte |
| `0x02/vertex_count_overflow.mlt` | 41 | A vertex stream of 4,294,967,295 vertices in a tile of 6 vertices |
| `0x02/vertex_extension_bit_1.mlt` | 38 | A Morton vertex dictionary with extension bit 1, reserved in v2 |
| `0x02/vertex_offset_past_dictionary.mlt` | 38 | Vertex offsets up to 945 into a Morton dictionary of 16 vertices |
| `0x02/xyz_vertex_count_overflow.mlt` | 46 | 2,147,483,647 `(x, y, z)` vertices in a tile of 3 |
| `0x02/z_axis_reserved_bits.mlt` | 21 | A z axis byte with bit 4 set, reserved in v2 |
| `0x02/z_with_morton.mlt` | 38 | A Morton vertex dictionary of `(x, y, z)` triples |
<!-- cases:end -->
