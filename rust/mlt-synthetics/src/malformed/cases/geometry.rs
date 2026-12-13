//! Malformed geometry, tessellation and presence tiles.

use super::Case;
use crate::edit::Editor as _;

pub fn cases() -> Vec<Case> {
    vec![
        Case::new(
            "0x02/linestring_vertex_count_overflow",
            "0x02/line",
            "A `LineString` of 4,294,967,295 vertices in a tile of 3 vertices",
        )
        .set_varint("layer[0]/geometry/part_lengths/data", 0xffff_ffff),
        Case::new(
            "0x01/geometry_without_streams",
            "0x01/point",
            "A geometry column of 0 streams, without geometry types or vertices",
        )
        .set_varint("layer[0]/column[0]/stream_count", 0)
        .delete("layer[0]/column[0]/meta")
        .delete("layer[0]/column[0]/stream[0]"),
        Case::new(
            "0x01/geometry_stream_count_past_end",
            "0x01/point",
            "A geometry column of 3 streams and only 2 in the tile",
        )
        .set_varint("layer[0]/column[0]/stream_count", 3),
        Case::new(
            "0x01/geometry_without_vertex_stream",
            "0x01/point",
            "A `Point` feature without a `Data/Vertex` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 1)
        .delete("layer[0]/column[0]/stream[0]"),
        Case::new(
            "0x01/geometry_duplicate_stream",
            "0x01/line",
            "A geometry column of 4 streams with the `Length/Parts` stream twice",
        )
        .set_varint("layer[0]/column[0]/stream_count", 4)
        .duplicate("layer[0]/column[0]/stream[0]"),
        Case::new(
            "0x01/geometry_type_unassigned",
            "0x01/point",
            "A feature of geometry type 9, unassigned in v1",
        )
        .set_bytes("layer[0]/column[0]/meta/data", &[9]),
        Case::new(
            "0x01/types_stream_holds_mesh",
            "0x01/mix_2_pt_line",
            "A feature of geometry type 6, the v2 `Mesh` type",
        )
        .set_bytes("layer[0]/column[0]/meta/data", &[0, 6]),
        Case::new(
            "0x02/geometry_type_unassigned",
            "0x02/mix_2_pt_line",
            "A feature of geometry type 7, unassigned in v2",
        )
        .set_bytes("layer[0]/geometry/types/data", &[0, 7]),
        Case::new(
            "0x02/types_stream_holds_mesh",
            "0x02/mix_2_pt_line",
            "A `Mesh` feature in a types stream",
        )
        .set_bytes("layer[0]/geometry/types/data", &[0, 6]),
        Case::new(
            "0x02/types_stream_type_outside_layout",
            "0x02/line_morton_curve_morton",
            "A `Polygon` feature in a `LinesDict` layout",
        )
        .set_byte("layer[0]/header", 0x00)
        .insert_after("layer[0]/layout", &[0x08, 0x01, 0x02]),
        Case::new(
            "0x01/geometries_stream_too_short",
            "0x01/mix_2_mpoly_mpoly",
            "2 `MultiPolygon` features with 1 `Length/Geometries` value",
        )
        .set_varint("layer[0]/column[0]/stream[0]/num_values", 1)
        .set_bytes("layer[0]/column[0]/stream[0]/data", &[2]),
        Case::new(
            "0x01/parts_stream_too_short",
            "0x01/mix_2_line_line",
            "2 `LineString` features with 1 `Length/Parts` value",
        )
        .set_varint("layer[0]/column[0]/stream[0]/num_values", 1)
        .set_bytes("layer[0]/column[0]/stream[0]/data", &[3]),
        Case::new(
            "0x01/rings_stream_too_short",
            "0x01/mix_2_mpoly_mpoly",
            "Polygons of 6 rings in all with 2 `Length/Rings` values",
        )
        .set_varint("layer[0]/column[0]/stream[2]/num_values", 2)
        .set_bytes("layer[0]/column[0]/stream[2]/data", &[3, 3]),
        Case::new(
            "0x01/ring_vertex_count_past_end",
            "0x01/poly_hole",
            "2 rings of 4 vertices in a tile of 6 vertices",
        )
        .set_bytes("layer[0]/column[0]/stream[1]/data", &[2, 4]),
        Case::new(
            "0x02/ring_vertex_count_past_end",
            "0x02/poly_hole",
            "Rings of 3 and 4 vertices in a tile of 6 vertices",
        )
        .set_bytes("layer[0]/geometry/ring_lengths/data", &[3, 4]),
        Case::new(
            "0x01/length_prefix_sum_wraps",
            "0x01/mix_2_line_line",
            "`LineString` lengths 4,294,967,295 and 7, with a `u32` running sum that wraps to 6",
        )
        .set_bytes(
            "layer[0]/column[0]/stream[0]/data",
            &[0xff, 0xff, 0xff, 0xff, 0x0f, 0x07],
        ),
        Case::new(
            "0x01/multipolygon_polygon_count_overflow",
            "0x01/mix_2_mpoly_mpoly",
            "A `MultiPolygon` of 2,147,483,646 polygons in a tile of 4 polygons",
        )
        .set_bytes(
            "layer[0]/column[0]/stream[0]/data",
            &[0x02, 0xfe, 0xff, 0xff, 0xff, 0x07],
        ),
        Case::new(
            "0x01/vertex_stream_odd_word_count",
            "0x01/point",
            "A vertex stream of 3 values, the last an `x` without its `y`",
        )
        .set_varint("layer[0]/column[0]/stream[0]/num_values", 3)
        .insert_after("layer[0]/column[0]/stream[0]/data", &[0]),
        Case::new(
            "0x02/vertex_count_overflow",
            "0x02/poly_hole",
            "A vertex stream of 4,294,967,295 vertices in a tile of 6 vertices",
        )
        .set_varint("layer[0]/geometry/vertices/num_values", 0xffff_ffff),
        Case::new(
            "0x01/vertex_offset_past_dictionary",
            "0x01-rust/point_morton_dictionary",
            "Vertex offsets up to 945 into a Morton dictionary of 16 vertices",
        )
        .set_bytes(
            "layer[0]/column[0]/stream[0]/data",
            &[0x01, 0x0f, 0x00, 0x7e],
        ),
        Case::new(
            "0x02/vertex_offset_past_dictionary",
            "0x02/point_morton_dictionary",
            "Vertex offsets up to 945 into a Morton dictionary of 16 vertices",
        )
        .set_bytes(
            "layer[0]/geometry/vertex_offsets/data",
            &[0x01, 0x00, 0x0f, 0x7e],
        ),
        Case::new(
            "0x01/vertex_offset_stream_shorter_than_topology",
            "0x01/line_morton_curve_morton",
            "A `LineString` of 16 vertices with 15 vertex offsets",
        )
        .set_varint("layer[0]/column[0]/stream[1]/num_rle_values", 15)
        .set_bytes(
            "layer[0]/column[0]/stream[1]/data",
            &[0x01, 0x0e, 0x00, 0x02],
        ),
        Case::new(
            "0x01/morton_dictionary_without_offsets",
            "0x01-rust/point_morton_dictionary",
            "A Morton vertex dictionary without an `Offset/Vertex` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 2)
        .delete("layer[0]/column[0]/stream[0]"),
        Case::new(
            "0x02/dict_layout_vertices_not_morton",
            "0x02/point_morton_dictionary",
            "A `Predicted` vertex dictionary in a `PointsDict` layout",
        )
        .set_encoding("layer[0]/geometry/vertex_dict", 0x10),
        Case::new(
            "0x02/plain_layout_vertices_not_predicted",
            "0x02/point",
            "A Morton vertex stream in a `Points` layout",
        )
        .set_encoding("layer[0]/geometry/vertices", 0x08)
        .insert_after("layer[0]/geometry/vertices/byte_length", &[0x05, 0x00])
        .set_bytes("layer[0]/geometry/vertices/data", &[0x40]),
        Case::new(
            "0x01/tessellation_triangles_without_index",
            "0x01/poly_tes",
            "A `Length/Triangles` stream without an `Offset/Index` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 5)
        .delete("layer[0]/column[0]/stream[3]"),
        Case::new(
            "0x01/tessellation_index_without_triangles",
            "0x01/poly_tes",
            "An `Offset/Index` stream without a `Length/Triangles` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 5)
        .delete("layer[0]/column[0]/stream[2]"),
        Case::new(
            "0x01/tessellation_index_past_feature_vertices",
            "0x01/poly_tes",
            "A triangle through vertex 9 of a polygon of 3 vertices",
        )
        .set_bytes("layer[0]/column[0]/stream[3]/data", &[1, 9, 0]),
        Case::new(
            "0x01/tessellation_index_count_not_3x_triangles",
            "0x01/poly_tes",
            "2 triangles with 3 triangle indices",
        )
        .set_bytes("layer[0]/column[0]/stream[2]/data", &[2]),
        Case::new(
            "0x01/triangle_count_overflow",
            "0x01/poly_tes",
            "4,294,967,295 triangles with 3 triangle indices",
        )
        .set_varint("layer[0]/column[0]/stream[2]/data", 0xffff_ffff),
        Case::new(
            "0x02/tri_index_past_layer_vertices",
            "0x02/mix_2_poly_mpoly_tri",
            "A triangle cycle through vertex 12 in a layer of 12 vertices",
        )
        .set_bytes_at("layer[0]/geometry/tri_cycles/data", 13, &[0x0c]),
        Case::new(
            "0x02/tri_lengths_sum_not_symbol_count",
            "0x02/mix_2_poly_mpoly_tri",
            "9 triangles in all with tree symbols for 8",
        )
        .set_bytes("layer[0]/geometry/tri_lengths/data", &[1, 8]),
        Case::new(
            "0x02/tree_symbol_above_3",
            "0x02/mix_2_poly_mpoly_tri",
            "A triangle tree with symbol 4",
        )
        .set_bytes_at("layer[0]/geometry/tri_symbols/data", 1, &[4]),
        Case::new(
            "0x02/tree_symbols_end_inside_tree",
            "0x02/mix_2_poly_mpoly_tri",
            "A symbol stream that ends while the last triangle tree expects a child",
        )
        .set_bytes_at("layer[0]/geometry/tri_symbols/data", 7, &[1]),
        Case::new(
            "0x02/tree_cycles_count_mismatch",
            "0x02/mix_2_poly_mpoly_tri",
            "15 triangle cycle entries for trees that take 14",
        )
        .set_varint("layer[0]/geometry/tri_cycles/num_values", 15)
        .insert_after("layer[0]/geometry/tri_cycles/data", &[0]),
        Case::new(
            "0x02/tess_polygons_non_polygon_feature",
            "0x02/mix_2_poly_mpoly_tri",
            "A `LineString` feature in a `TessPolygons` layout",
        )
        .set_bytes("layer[0]/geometry/types/data", &[1, 5]),
        Case::new(
            "0x02/triangles_only_layout_with_point_type",
            "0x02/poly_tri",
            "A `TessPolygons` layout of only `Point` features",
        )
        .set_byte("layer[0]/header", 0x10),
        Case::new(
            "0x02/triangle_counts_fewer_than_features",
            "0x02/z_poly_hole_tes",
            "0 triangle counts for 1 polygon feature",
        )
        .set_bytes("layer[0]/geometry/tri_lengths", &[0x88, 0x00, 0x00]),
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
    ]
}
