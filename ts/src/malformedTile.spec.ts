import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import decodeTile from "./mltDecoder.ts";

const MALFORMED_DIR = path.resolve(import.meta.dirname, "../../test/malformed/0x01");

const KNOWN_ACCEPTED = new Set([
    "bool_bitmap_short.mlt",
    "bool_stream_delta_rle.mlt",
    "bool_stream_varint.mlt",
    "boolean_rle_ends_early.mlt",
    "boolean_rle_overrun.mlt",
    "byte_length_past_end.mlt",
    "byte_rle_literal_truncated.mlt",
    "byte_rle_repeat_value_missing.mlt",
    "column_name_invalid_utf8.mlt",
    "column_name_length_past_end.mlt",
    "data_count_mismatch_present.mlt",
    "duplicate_property_name.mlt",
    "extent_zero.mlt",
    "float_stream_delta.mlt",
    "float_stream_fastpfor.mlt",
    "float_stream_varint.mlt",
    "frame_size_varint_overlong.mlt",
    "frame_size_zero.mlt",
    "fsst_corpus_ends_on_escape.mlt",
    "fsst_dictionary_offsets_not_string.mlt",
    "fsst_invalid_utf8.mlt",
    "fsst_symbol_code_missing.mlt",
    "fsst_symbol_length_out_of_range.mlt",
    "fsst_symbol_lengths_exceed_table.mlt",
    "fsst_too_many_symbols.mlt",
    "geometry_duplicate_stream.mlt",
    "geometry_lengths_unread.mlt",
    "geometry_stream_count_past_end.mlt",
    "geometry_without_streams.mlt",
    "int_stream_componentwise_delta.mlt",
    "int_stream_morton.mlt",
    "layer_body_truncated.mlt",
    "layer_name_invalid_utf8.mlt",
    "layer_trailing_bytes.mlt",
    "logical_combination_invalid.mlt",
    "morton_bits_above_16.mlt",
    "morton_shift_overflow.mlt",
    "morton_stream_not_morton_delta.mlt",
    "multiline_part_lengths_unread.mlt",
    "multipolygon_ring_lengths_unread.mlt",
    "point_vertex_offset_unreferenced.mlt",
    "point_vertex_unreferenced.mlt",
    "present_count_mismatch_features.mlt",
    "present_stream_missing.mlt",
    "present_stream_on_non_nullable.mlt",
    "ring_lengths_unread.mlt",
    "rle_raw_run_lengths_overflow.mlt",
    "rle_raw_runs_sum_mismatch.mlt",
    "rle_run_length_overflow.mlt",
    "rle_runs_header_mismatch.mlt",
    "rle_runs_sum_mismatch.mlt",
    "rle_value_count_overflow.mlt",
    "shared_dict_child_row_count_mismatch.mlt",
    "shared_dict_child_stream_count_wrong.mlt",
    "shared_dict_code_past_end.mlt",
    "shared_dict_entry_past_corpus.mlt",
    "shared_dict_five_streams_before_corpus.mlt",
    "shared_dict_stream_count_wrong.mlt",
    "stream_subtype_unassigned.mlt",
    "string_dict_code_past_end.mlt",
    "string_dict_codes_fewer_than_present.mlt",
    "string_dict_codes_more_than_present.mlt",
    "string_dict_entry_past_corpus.mlt",
    "string_dictionary_data_none.mlt",
    "string_invalid_utf8.mlt",
    "string_lengths_exceed_data.mlt",
    "string_lengths_fewer_than_present.mlt",
    "string_lengths_more_than_present.mlt",
    "string_optional_without_streams.mlt",
    "string_splits_char.mlt",
    "string_stream_count_above_5.mlt",
    "string_stream_count_unsupported.mlt",
    "string_stream_type_wrong.mlt",
    "tessellation_index_count_not_3x_triangles.mlt",
    "tessellation_index_past_feature_vertices.mlt",
    "tessellation_index_without_triangles.mlt",
    "tessellation_triangles_without_index.mlt",
    "triangle_count_overflow.mlt",
    "triangle_index_buffer_longer_than_triangles.mlt",
    "triangle_lengths_fewer_than_polygons.mlt",
    "triangle_lengths_sum_wraps.mlt",
    "two_geometry_columns.mlt",
    "two_id_columns.mlt",
    "unreferenced_vertices.mlt",
    "varint_not_canonical.mlt",
    "varint_payload_truncated.mlt",
    "varint_stream_value_count_exceeds_bytes.mlt",
    "vertex_offset_stream_longer_than_topology.mlt",
]);

const KNOWN_CRASHES = new Set([
    "boolean_rle_bit_count_overflow.mlt",
    "column_count_overflow.mlt",
    "geometry_stream_count_overflow.mlt",
    "multipolygon_polygon_count_overflow.mlt",
    "varint_stream_value_count_overflow.mlt",
    "vertex_stream_odd_word_count.mlt",
]);

/** Decode every feature of a tile, with the same calls maplibre-gl makes. */
function decode(file: string) {
    return decodeTile(readFileSync(path.join(MALFORMED_DIR, file))).flatMap((table) => table.getFeatures());
}

/*
 * Tiles that each break one rule of the wire format, see test/malformed/README.md. Before the counts were checked,
 * the count overflow tiles allocated tens of millions of objects from a ~30-byte tile and killed the process with a
 * heap OOM that no try/catch could stop.
 */
describe("malformed tiles", () => {
    const files = readdirSync(MALFORMED_DIR).filter((file) => file.endsWith(".mlt"));
    const rejected = files.filter((file) => !KNOWN_ACCEPTED.has(file) && !KNOWN_CRASHES.has(file));

    it("finds the fixtures", () => {
        expect(files.length).toBeGreaterThan(0);
    });

    it("lists only existing tiles as known gaps", () => {
        expect([...KNOWN_ACCEPTED, ...KNOWN_CRASHES].filter((file) => !files.includes(file))).toEqual([]);
    });

    it.each(rejected)("rejects %s", (file) => {
        expect(() => decode(file)).toThrowErrorMatchingSnapshot();
    });

    it.each([...KNOWN_ACCEPTED])("still accepts %s", (file) => {
        expect(() => decode(file)).not.toThrow();
    });

    it.skip.each([...KNOWN_CRASHES])("rejects %s", (file) => {
        decode(file);
    });
});
