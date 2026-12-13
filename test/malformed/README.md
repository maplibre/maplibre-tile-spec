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

Several tiles give counts far larger than their bytes allow, for example a `LineString` of 30,000,000 vertices in a tile of 32 bytes.
A decoder that allocates from such a count runs out of memory.
Check each count against the bytes that remain before you allocate.

Run the existing runners from the repository root:

| Language | Runner | Command |
|----------|--------|---------|
| Rust | `rust/mlt-core/tests/malformed.rs` | `just rust::test-malformed` |
| TypeScript | `ts/src/malformedTile.spec.ts`, `0x01/` only | `just ts::test` |

### A tile your decoder accepts

Keep the tile, and list it as a known gap of that decoder.
Do not delete it.

| Language | List | Effect |
|----------|------|--------|
| Rust | `KNOWN_ACCEPTED` in `rust/mlt-core/tests/malformed.rs` | asserts the tile still decodes |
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

   - TypeScript, `0x01/` tiles only: `just ts::bless` writes the error to `ts/src/__snapshots__/malformedTile.spec.ts.snap`.

   If a decoder accepts the tile, list it as a [known gap](#a-tile-your-decoder-accepts) instead.

## Tiles

<!-- cases:start -->
> [!TIP]
> `just rust::generate-malformed-mlts` writes this table from `rust/mlt-synthetics/src/malformed/`.
> Do not edit it by hand.

| File | Bytes | Defect |
|------|-------|--------|
| `0x01/column_type_unassigned.mlt` | 40 | A column of type code 5, unassigned in v1 |
| `0x01/f32_stream_shorter_than_count.mlt` | 42 | An `f32` stream of 1 value in 3 bytes |
| `0x01/layer_name_empty.mlt` | 18 | An empty layer name |
| `0x01/layer_size_past_tile_end.mlt` | 23 | A layer `size` 1 byte past the end of the tile |
| `0x01/linestring_vertex_count_overflow.mlt` | 32 | A `LineString` of 30,000,000 vertices in a tile of 1 vertex |
| `0x01/no_geometry_column.mlt` | 11 | A layer of 0 columns, without a geometry column |
| `0x01/point_feature_count_overflow.mlt` | 33 | An RLE geometry-type run of 60,000,000 `Point` features in a tile of 1 vertex |
| `0x01/polygon_ring_count_overflow.mlt` | 42 | A `Polygon` of 4,000,000,000 rings in a tile of 1 ring of 3 vertices |
| `0x01/polygon_without_rings.mlt` | 31 | A `Polygon` of 0 rings |
| `0x01/vertex_encoding_unassigned.mlt` | 24 | A vertex stream of logical technique code 5, unassigned in v1 |
| `0x02/feature_count_overflow.mlt` | 22 | A `Points` layer of 60,000,000 features and 1 vertex |
| `0x02/geometry_layout_unassigned.mlt` | 19 | Geometry layout `0xF`, unassigned in v2 |
| `0x02/int_encoding_unassigned.mlt` | 23 | An integer stream of logical code 6, unassigned for integers |
| `0x02/layer_trailing_bytes.mlt` | 20 | A `00` byte after the last column, inside the layer `size` |
| `0x02/two_id_columns.mlt` | 27 | A layer of 2 `Id` columns |
<!-- cases:end -->
