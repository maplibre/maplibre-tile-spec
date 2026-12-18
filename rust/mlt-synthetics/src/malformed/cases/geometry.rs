//! Malformed geometry and tessellation tiles.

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
            "0x01/ring_lengths_without_part_lengths",
            "0x01/multipoint",
            "A `MultiPoint` of 4,294,967,295 points with `Length/Rings` and no `Length/Parts`",
        )
        .set_varint("layer[0]/column[0]/stream_count", 4)
        .set_varint("layer[0]/column[0]/stream[0]/data", 0xffff_ffff)
        .insert_after(
            "layer[0]/column[0]/stream[0]",
            &[0x33, 0x02, 0x01, 0x01, 0x01],
        ),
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
            "0x01/multipoint_point_count_overflow",
            "0x01/multipoint",
            "A `MultiPoint` of 4,294,967,295 points in a tile of 3 vertices",
        )
        .set_varint("layer[0]/column[0]/stream[0]/data", 0xffff_ffff),
        Case::new(
            "0x02/multipoint_point_count_overflow",
            "0x02/multipoint",
            "A `MultiPoint` of 4,294,967,295 points in a tile of 3 vertices",
        )
        .set_varint("layer[0]/geometry/geo_lengths/data", 0xffff_ffff),
        Case::new(
            "0x02/polygon_without_rings",
            "0x02/poly",
            "A `Polygon` of 0 rings",
        )
        .set_byte("layer[0]/geometry/part_lengths/data", 0x00)
        .set_encoding("layer[0]/geometry/ring_lengths", 0x88)
        .insert_after("layer[0]/geometry/ring_lengths/encoding", &[0x00])
        .delete("layer[0]/geometry/ring_lengths/data")
        .set_varint("layer[0]/geometry/vertices/num_values", 0)
        .truncate("layer[0]/geometry/vertices/data", 8),
        Case::new(
            "0x02/geometry_lengths_unread",
            "0x02/multiline",
            "2 geometry lengths for 1 `MultiLineString`",
        )
        .set_encoding("layer[0]/geometry/geo_lengths", 0x88)
        .insert_after("layer[0]/geometry/geo_lengths/encoding", &[0x02])
        .set_bytes("layer[0]/geometry/geo_lengths/data", &[0x02, 0x00]),
        Case::new(
            "0x02/multiline_part_lengths_unread",
            "0x02/multiline",
            "3 part lengths for 1 `MultiLineString` of 2 lines",
        )
        .set_varint("layer[0]/geometry/part_lengths/num_values", 3)
        .set_bytes("layer[0]/geometry/part_lengths/data", &[0x03, 0x03, 0x00]),
        Case::new(
            "0x02/multipolygon_ring_lengths_unread",
            "0x02/poly_multi",
            "3 ring lengths for 1 `MultiPolygon` of 2 rings",
        )
        .set_encoding("layer[0]/geometry/ring_lengths", 0x88)
        .set_varint("layer[0]/geometry/ring_lengths/num_values", 3)
        .set_bytes("layer[0]/geometry/ring_lengths/data", &[0x03, 0x03, 0x00]),
        Case::new(
            "0x02/ring_lengths_unread",
            "0x02/poly",
            "2 ring lengths for 1 `Polygon` of 1 ring",
        )
        .set_encoding("layer[0]/geometry/ring_lengths", 0x88)
        .insert_after("layer[0]/geometry/ring_lengths/encoding", &[0x02])
        .set_bytes("layer[0]/geometry/ring_lengths/data", &[0x03, 0x00]),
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
            "0x02/tess_outlines_tri_lengths_count_wrong",
            "0x02/mix_2_line_poly_tes",
            "2 triangle lengths for 1 `Polygon` and 1 `LineString` feature",
        )
        .set_varint("layer[0]/geometry/tri_lengths/num_values", 2)
        .set_bytes("layer[0]/geometry/tri_lengths/data", &[0x01, 0x00]),
        Case::new(
            "0x01/unreferenced_vertices",
            "0x01/poly_hole",
            "2 rings of 2 vertices in a tile of 6 vertices",
        )
        .set_bytes("layer[0]/column[0]/stream[1]/data", &[0x02, 0x02]),
        Case::new(
            "0x01/geometry_lengths_unread",
            "0x01/multiline",
            "2 geometry lengths for 1 `MultiLineString`",
        )
        .set_varint("layer[0]/column[0]/stream[0]/num_values", 2)
        .set_bytes("layer[0]/column[0]/stream[0]/data", &[0x02, 0x00]),
        Case::new(
            "0x01/multiline_part_lengths_unread",
            "0x01/multiline",
            "3 part lengths for 1 `MultiLineString` of 2 lines",
        )
        .set_varint("layer[0]/column[0]/stream[1]/num_values", 4)
        .set_varint("layer[0]/column[0]/stream[1]/runs", 2)
        .set_varint("layer[0]/column[0]/stream[1]/num_rle_values", 3)
        .set_bytes(
            "layer[0]/column[0]/stream[1]/data",
            &[0x02, 0x01, 0x03, 0x00],
        ),
        Case::new(
            "0x01/multipolygon_ring_lengths_unread",
            "0x01/poly_multi",
            "3 ring lengths for 1 `MultiPolygon` of 2 rings",
        )
        .set_varint("layer[0]/column[0]/stream[2]/num_values", 4)
        .set_varint("layer[0]/column[0]/stream[2]/runs", 2)
        .set_varint("layer[0]/column[0]/stream[2]/num_rle_values", 3)
        .set_bytes(
            "layer[0]/column[0]/stream[2]/data",
            &[0x02, 0x01, 0x03, 0x00],
        ),
        Case::new(
            "0x01/ring_lengths_unread",
            "0x01/poly",
            "2 ring lengths for 1 `Polygon` of 1 ring",
        )
        .set_varint("layer[0]/column[0]/stream[1]/num_values", 2)
        .set_bytes("layer[0]/column[0]/stream[1]/data", &[0x03, 0x00]),
        Case::new(
            "0x01/point_vertex_unreferenced",
            "0x01/point",
            "1 `Point` feature with 2 vertices",
        )
        .set_varint("layer[0]/column[0]/stream[0]/num_values", 4)
        .set_bytes(
            "layer[0]/column[0]/stream[0]/data",
            &[0x1a, 0x54, 0x02, 0x02],
        ),
        Case::new(
            "0x01/point_vertex_offset_unreferenced",
            "0x01-rust/point_morton_dictionary",
            "16 `Point` features with 17 vertex offsets",
        )
        .set_varint("layer[0]/column[0]/stream[0]/num_values", 6)
        .set_varint("layer[0]/column[0]/stream[0]/runs", 3)
        .set_varint("layer[0]/column[0]/stream[0]/num_rle_values", 17)
        .set_bytes(
            "layer[0]/column[0]/stream[0]/data",
            &[0x01, 0x0f, 0x01, 0x00, 0x02, 0x01],
        ),
        Case::new(
            "0x01/vertex_offset_stream_longer_than_topology",
            "0x01/line_morton_curve_morton",
            "A `LineString` of 15 vertices with 16 vertex offsets",
        )
        .set_bytes("layer[0]/column[0]/stream[0]/data", &[0x0f]),
        Case::new(
            "0x01/triangle_index_buffer_longer_than_triangles",
            "0x01/poly_tes",
            "1 triangle with 6 triangle indices",
        )
        .set_varint("layer[0]/column[0]/stream[3]/num_values", 6)
        .set_bytes(
            "layer[0]/column[0]/stream[3]/data",
            &[0x01, 0x02, 0x00, 0x01, 0x02, 0x00],
        ),
        Case::new(
            "0x01/linestring_without_parts_stream",
            "0x01/line",
            "A `LineString` feature without a `Length/Parts` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 2)
        .delete("layer[0]/column[0]/stream[0]"),
        Case::new(
            "0x01/polygon_without_rings_stream",
            "0x01/poly_hole",
            "A `Polygon` feature with a `Length/Parts` stream and no `Length/Rings` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 3)
        .delete("layer[0]/column[0]/stream[1]"),
        Case::new(
            "0x01/polygon_without_topology_streams",
            "0x01/poly",
            "A `Polygon` feature without `Length/Parts` and `Length/Rings` streams",
        )
        .set_varint("layer[0]/column[0]/stream_count", 2)
        .delete("layer[0]/column[0]/stream[0]")
        .delete("layer[0]/column[0]/stream[1]"),
        Case::new(
            "0x01/multipolygon_without_rings_stream",
            "0x01/poly_multi",
            "A `MultiPolygon` feature without a `Length/Rings` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 4)
        .delete("layer[0]/column[0]/stream[2]"),
        Case::new(
            "0x01/multipoint_without_geometries_stream",
            "0x01/multipoint",
            "A `MultiPoint` feature without a `Length/Geometries` stream",
        )
        .set_varint("layer[0]/column[0]/stream_count", 2)
        .delete("layer[0]/column[0]/stream[0]"),
        Case::new(
            "0x01/tessellated_polygon_without_outlines",
            "0x01/poly_tes",
            "A tessellated `Polygon` without `Length/Parts` or `Length/Rings` streams",
        )
        .set_varint("layer[0]/column[0]/stream_count", 4)
        .delete("layer[0]/column[0]/stream[0]")
        .delete("layer[0]/column[0]/stream[1]"),
        Case::new(
            "0x01/geometry_stream_data_none",
            "0x01/line",
            "A geometry stream of type `Data(None)`",
        )
        .set_byte("layer[0]/column[0]/stream[0]/stream_type", 0x10),
        Case::new(
            "0x01/geometry_stream_string_offsets",
            "0x01/line",
            "An `Offset/String` stream in a geometry column",
        )
        .set_byte("layer[0]/column[0]/stream[0]/stream_type", 0x22),
        Case::new(
            "0x01/geometry_stream_varbinary_lengths",
            "0x01/line",
            "A `Length/VarBinary` stream in a geometry column",
        )
        .set_byte("layer[0]/column[0]/stream[0]/stream_type", 0x30),
        Case::new(
            "0x01/multiline_parts_stream_too_short",
            "0x01/multiline",
            "A `MultiLineString` of 3 lines with 2 `Length/Parts` values",
        )
        .set_bytes("layer[0]/column[0]/stream[0]/data", &[3]),
        Case::new(
            "0x01/polygon_rings_stream_too_short",
            "0x01/poly_hole",
            "A `Polygon` of 3 rings with 2 `Length/Rings` values",
        )
        .set_bytes("layer[0]/column[0]/stream[0]/data", &[3]),
        Case::new(
            "0x01/triangle_lengths_sum_wraps",
            "0x01/mix_2_poly_poly_tes",
            "Triangle counts 4,294,967,295 and 1, whose `u32` sum wraps",
        )
        .set_bytes(
            "layer[0]/column[0]/stream[2]/data",
            &[0xff, 0xff, 0xff, 0xff, 0x0f, 0x01],
        ),
        Case::new(
            "0x01/tessellated_points_without_outlines",
            "0x01/mix_2_poly_poly_tes",
            "2 `Point` features with triangle streams and no outlines",
        )
        .set_bytes("layer[0]/column[0]/meta/data", &[0, 0])
        .set_varint("layer[0]/column[0]/stream_count", 4)
        .delete("layer[0]/column[0]/stream[0]")
        .delete("layer[0]/column[0]/stream[1]"),
        Case::new(
            "0x02/mesh_triangle_lengths_fewer_than_features",
            "0x02/mesh_roof_wall",
            "1 triangle length, of the right sum, for 2 meshes",
        )
        .set_encoding("layer[0]/geometry/tri_lengths", 0x88)
        .insert_after("layer[0]/geometry/tri_lengths/encoding", &[0x01])
        .set_bytes("layer[0]/geometry/tri_lengths/data", &[0x06]),
        Case::new(
            "0x02/mesh_geo_lengths_fewer_than_features",
            "0x02/mesh_roof_wall",
            "1 geo length for 2 meshes",
        )
        .set_encoding("layer[0]/geometry/geo_lengths", 0x88)
        .insert_after("layer[0]/geometry/geo_lengths/encoding", &[0x01])
        .set_bytes("layer[0]/geometry/geo_lengths/data", &[0x09]),
        Case::new(
            "0x02/types_stream_multiline_in_multipoints_dict",
            "0x02/multipoint_morton_dictionary",
            "A `MultiLineString` in a `MultiPointsDict` layout",
        )
        .set_byte("layer[0]/header", 0x00)
        .insert_after("layer[0]/layout", &[0x08, 0x01, 0x04]),
        Case::new(
            "0x02/tree_cycles_end_inside_tree",
            "0x02/mix_2_poly_mpoly_tri",
            "13 triangle cycle entries for trees that take 14",
        )
        .set_varint("layer[0]/geometry/tri_cycles/num_values", 13)
        .truncate("layer[0]/geometry/tri_cycles/data", 1),
        Case::new(
            "0x01/triangle_lengths_fewer_than_polygons",
            "0x01/mix_2_poly_poly_tes",
            "1 triangle count for 2 polygons",
        )
        .set_varint("layer[0]/column[0]/stream[2]/num_values", 1)
        .set_bytes("layer[0]/column[0]/stream[2]/data", &[2]),
    ]
}
