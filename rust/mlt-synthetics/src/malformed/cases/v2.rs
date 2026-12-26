//! Nested columns, meshes, m-values, z coordinates, predicted vertices and shared dictionaries of v2.

use super::Case;
use crate::edit::Editor as _;

const VERTICES: &str = "layer[0]/geometry/vertices/data";
const VERTEX_ENCODING: &str = "layer[0]/geometry/vertices/encoding";

/// Bit data of the predicted payload of `0x02/line_copy_junction_predicted`.
const COPY_JUNCTION_BITS: &str =
    "c1c3c608137b7904ca67237929fb795ddfc95d293d0e88f04a48472ec41252928b8bc8e723af00";

/// Rice parameters, `byte_len` and bit data of the predicted payload of `0x02/line_junction_predicted`.
const JUNCTION_BITS: &str =
    "cba9982ada3dcf4b4c973473b957c448316ec32fdbdcd4d0d867cf7091f275fdf8657e1993dd6d3f9fe749c01b01";

impl Case {
    /// Replace the region with the bytes `hex` spells, spaces ignored.
    fn set_hex(self, path: &'static str, hex: &str) -> Self {
        let hex: String = hex.split_whitespace().collect();
        self.set_bytes(path, &hex::decode(hex).expect("valid hex"))
    }

    /// Set the predicted header, bits 6-1 of the vertex encoding byte, and the payload `hex` spells.
    fn set_predicted(self, header: u8, hex: &str) -> Self {
        self.set_bits(VERTEX_ENCODING, 0x7e, header)
            .set_hex(VERTICES, hex)
    }
}

#[expect(clippy::too_many_lines)]
pub fn cases() -> Vec<Case> {
    vec![
        Case::new(
            "0x02/nested_node_type_id",
            "0x02/nested_struct",
            "A struct field of type `Id`",
        )
        .set_byte("layer[0]/column[0]/field[0]/type", 0x00),
        Case::new(
            "0x02/nested_node_type_shared_dict",
            "0x02/nested_struct",
            "A struct field of type `SharedDict`",
        )
        .set_byte("layer[0]/column[0]/field[0]/type", 0x0f),
        Case::new(
            "0x02/nested_node_presence_reserved",
            "0x02/nested_struct",
            "A struct field of presence nibble 2, reserved in v2",
        )
        .set_byte("layer[0]/column[0]/field[0]/type", 0x2b),
        Case::new(
            "0x02/nested_struct_without_fields",
            "0x02/nested_struct",
            "A struct column of 0 fields",
        )
        .set_varint("layer[0]/column[0]/field_count", 0)
        .delete("layer[0]/column[0]/field[0]")
        .delete("layer[0]/column[0]/field[1]"),
        Case::new(
            "0x02/nested_struct_duplicate_field_name",
            "0x02/nested_struct",
            "A struct of 2 fields named `name`",
        )
        .set_hex("layer[0]/column[0]/field[1]/name", "046e616d65"),
        Case::new(
            "0x02/nested_struct_ends_before_field",
            "0x02/nested_struct",
            "A struct of 3 fields and only 2 in the tile",
        )
        .set_varint("layer[0]/column[0]/field_count", 3),
        Case::new(
            "0x02/nested_presence_count_above_parent",
            "0x02/nested_struct",
            "A presence stream of 4 bits for a field of 3 structs",
        )
        .set_encoding("layer[0]/column[0]/field[1]/present", 0x80)
        .insert_after("layer[0]/column[0]/field[1]/present/encoding", &[4]),
        Case::new(
            "0x02/nested_leaf_count_above_present",
            "0x02/nested_struct",
            "A leaf of 3 values for 2 present bits",
        )
        .set_encoding("layer[0]/column[0]/field[1]/data", 0x88)
        .insert_after("layer[0]/column[0]/field[1]/data/encoding", &[3])
        .set_bytes("layer[0]/column[0]/field[1]/data/data", &[14, 18, 22]),
        Case::new(
            "0x02/nested_list_lengths_disagree",
            "0x02/nested_list_struct",
            "List lengths that sum to 4 for 3 elements",
        )
        .set_hex("layer[0]/column[0]/lengths/data", "0301"),
        Case::new(
            "0x02/nested_list_length_overflow",
            "0x02/nested_list_struct",
            "A list of 4,294,967,295 elements and only 3 in the tile",
        )
        .set_hex("layer[0]/column[0]/lengths/data", "ffffffff0f01"),
        Case::new(
            "0x02/nested_list_lengths_sum_wraps",
            "0x02/nested_list_struct",
            "List lengths that sum to 4,294,967,299, which is 3 in 32 bits, for 3 elements",
        )
        .set_hex("layer[0]/column[0]/lengths/data", "ffffffff0f04"),
        Case::new(
            "0x02/nested_map_lengths_disagree",
            "0x02/nested_map_str",
            "Map lengths that sum to 5 for 4 entries",
        )
        .set_hex("layer[0]/column[0]/lengths/data", "0302"),
        Case::new(
            "0x02/nested_list_lengths_without_count",
            "0x02/nested_list_struct",
            "A list lengths stream without `num_values`",
        )
        .set_encoding("layer[0]/column[0]/lengths", 0x08)
        .delete("layer[0]/column[0]/lengths/num_values"),
        Case::new(
            "0x02/nested_presence_below_list_without_count",
            "0x02/nested_list_map",
            "A presence stream below a list without `num_values`",
        )
        .set_encoding("layer[0]/column[0]/element/present", 0x00)
        .delete("layer[0]/column[0]/element/present/num_values"),
        Case::new(
            "0x02/nested_leaf_below_list_without_count",
            "0x02/nested_list_struct",
            "A leaf below a list without `num_values`",
        )
        .set_encoding("layer[0]/column[0]/element/field[0]/data", 0x08)
        .delete("layer[0]/column[0]/element/field[0]/data/num_values"),
        Case::new(
            "0x02/nested_map_keys_without_count",
            "0x02/nested_map_str",
            "A map key stream without `num_values`",
        )
        .set_encoding("layer[0]/column[0]/keys/codes", 0x09)
        .delete("layer[0]/column[0]/keys/codes/num_values"),
        Case::new(
            "0x02/nested_too_deep",
            "0x02/nested_struct",
            "A leaf 9 levels deep, below 8 single-field structs",
        )
        .insert_after(
            "layer[0]/column[0]/field_count",
            &[
                0x0c, 1, b'a', 1, 0x0c, 1, b'a', 1, 0x0c, 1, b'a', 1, 0x0c, 1, b'a', 1, 0x0c, 1,
                b'a', 1, 0x0c, 1, b'a', 1, 0x0c, 1, b'a', 1,
            ],
        ),
        Case::new(
            "0x02/nested_root_presence_overcount",
            "0x02/nested_list_map",
            "A list column present in 4 rows with list lengths for 3",
        )
        .set_byte("layer[0]/column[0]/present", 0x0f),
        Case::new(
            "0x02/uniform_mesh_outside_meshes_layout",
            "0x02/point",
            "A uniform `Mesh` type on the `Points` layout",
        )
        .set_bits("layer[0]/header", 0x70, 7),
        Case::new(
            "0x02/meshes_layout_with_other_uniform_type",
            "0x02/mesh_triangle",
            "A uniform `Polygon` type on the `Meshes` layout",
        )
        .set_bits("layer[0]/header", 0x70, 3),
        Case::new(
            "0x02/meshes_layout_with_types_stream",
            "0x02/mesh_triangle",
            "A types stream on the `Meshes` layout",
        )
        .set_bits("layer[0]/header", 0x70, 0),
        Case::new(
            "0x02/mesh_geo_lengths_sum_mismatch",
            "0x02/mesh_triangle",
            "Mesh vertex counts that sum to 4 for 3 vertices",
        )
        .set_byte("layer[0]/geometry/geo_lengths/data", 4),
        Case::new(
            "0x02/mesh_geo_lengths_sum_overflow",
            "0x02/mesh_mvalues_both",
            "Mesh vertex counts 4,294,967,295 and 10 for 9 vertices",
        )
        .set_hex("layer[0]/geometry/geo_lengths/data", "ffffffff0f0a"),
        Case::new(
            "0x02/mesh_tri_lengths_sum_mismatch",
            "0x02/mesh_triangle",
            "A mesh of 2 triangles with a triangle tree of 1",
        )
        .set_byte("layer[0]/geometry/tri_lengths/data", 2),
        Case::new(
            "0x02/mesh_corner_outside_feature_run",
            "0x02/mesh_mvalues_both",
            "A triangle of feature 0 on vertex 5, outside its vertices 0 to 3",
        )
        .set_hex("layer[0]/geometry/tri_cycles/data", "05010203040504060708"),
        Case::new(
            "0x02/mesh_triangles_without_vertices",
            "0x02/mesh_mvalues_both",
            "A mesh of 0 vertices and 2 triangles",
        )
        .set_hex("layer[0]/geometry/geo_lengths/data", "0009"),
        Case::new(
            "0x02/mesh_vertices_without_z",
            "0x02/mesh_triangle",
            "Mesh vertices as `(x, y)` pairs, without `z`",
        )
        .set_bits(VERTEX_ENCODING, 0x01, 0)
        .delete("layer[0]/geometry/vertices/z_axis"),
        Case::new(
            "0x02/mesh_index_past_vertex_count",
            "0x02/mesh_triangle",
            "A triangle on vertex 3 of a mesh of 3 vertices",
        )
        .set_hex("layer[0]/geometry/tri_cycles/data", "000103"),
        Case::new(
            "0x02/m_value_section_empty",
            "0x02/mvalues_i32",
            "The m-value header bit with 0 m-value columns",
        )
        .set_byte("layer[0]/column_counts", 0)
        .delete("layer[0]/m_value[0]"),
        Case::new(
            "0x02/m_value_type_id",
            "0x02/mvalues_i32",
            "An m-value column of type `Id`",
        )
        .set_byte("layer[0]/m_value[0]/type", 0x00),
        Case::new(
            "0x02/m_value_type_struct",
            "0x02/mvalues_i32",
            "An m-value column of type `Struct`",
        )
        .set_byte("layer[0]/m_value[0]/type", 0x0c),
        Case::new(
            "0x02/m_value_type_shared_dict",
            "0x02/mvalues_i32",
            "An m-value column of type `SharedDict`",
        )
        .set_byte("layer[0]/m_value[0]/type", 0x0f),
        Case::new(
            "0x02/m_value_shared_presence_out_of_range",
            "0x02/mvalues",
            "An m-value column on shared presence field 0, with no shared fields in the layer",
        )
        .set_byte("layer[0]/m_value[0]/type", 0x46),
        Case::new(
            "0x02/m_value_scope_reserved",
            "0x02/mesh_mvalues_triangle",
            "An m-value column of scope 2, reserved in v2",
        )
        .set_byte("layer[0]/m_value[0]/scope", 2),
        Case::new(
            "0x02/m_value_stream_without_count",
            "0x02/mvalues_i32",
            "An m-value data stream without `num_values`",
        )
        .set_encoding("layer[0]/m_value[0]/data", 0x08)
        .delete("layer[0]/m_value[0]/data/num_values"),
        Case::new(
            "0x02/m_value_count_mismatch_geometry",
            "0x02/mvalues_i32",
            "7 m-values for 8 vertices",
        )
        .set_varint("layer[0]/m_value[0]/data/num_values", 7)
        .truncate("layer[0]/m_value[0]/data/data", 5),
        Case::new(
            "0x02/m_values_on_points_layout",
            "0x02/mvalues_i32",
            "M-values on the `Points` layout",
        )
        .set_byte("layer[0]/layout", 0x00),
        Case::new(
            "0x02/m_values_on_tess_polygons_layout",
            "0x02/mvalues_i32",
            "M-values on the `TessPolygons` layout",
        )
        .set_byte("layer[0]/layout", 0x0c),
        Case::new(
            "0x02/z_axis_reserved_bits",
            "0x02/z_point",
            "A z axis byte with bit 4 set, reserved in v2",
        )
        .set_byte("layer[0]/geometry/vertices/z_axis", 0x12),
        Case::new(
            "0x02/z_with_morton",
            "0x02/point_morton_dictionary",
            "A Morton vertex dictionary of `(x, y, z)` triples",
        )
        .set_encoding("layer[0]/geometry/vertex_dict", 0x09),
        Case::new(
            "0x02/vertex_extension_bit_1",
            "0x02/point_morton_dictionary",
            "A Morton vertex dictionary with extension bit 1, reserved in v2",
        )
        .set_encoding("layer[0]/geometry/vertex_dict", 0x0a),
        Case::new(
            "0x02/xyz_vertex_count_overflow",
            "0x02/mesh_triangle",
            "2,147,483,647 `(x, y, z)` vertices in a tile of 3",
        )
        .set_varint("layer[0]/geometry/vertices/num_values", 0x7fff_ffff),
        Case::new(
            "0x02/predicted_empty_payload",
            "0x02/point",
            "A predicted vertex stream of 0 bytes for 1 vertex",
        )
        .delete(VERTICES),
        Case::new(
            "0x02/predicted_line_guess_3",
            "0x02/line",
            "A predicted vertex stream of line guess 3, reserved in v2",
        )
        .set_predicted(0x06, "63 46 63 b4 a8 38 91 73 04"),
        Case::new(
            "0x02/predicted_parameter_byte_missing",
            "0x02/line",
            "A line class with a residual and no rice parameter byte",
        )
        .set_predicted(0x00, "63"),
        Case::new(
            "0x02/predicted_bit_data_ends_in_codeword",
            "0x02/line",
            "Rice codewords for 3 vertices, cut inside the last codeword",
        )
        .truncate(VERTICES, 1),
        Case::new(
            "0x02/predicted_bit_data_trailing_byte",
            "0x02/line",
            "A whole `00` byte after the last codeword, at the end of the payload",
        )
        .insert_after(VERTICES, &[0]),
        Case::new(
            "0x02/predicted_padding_bit_set",
            "0x02/point",
            "A padding bit set in the last byte of bit data",
        )
        .set_predicted(0x00, "54 2a a9"),
        Case::new(
            "0x02/predicted_escape_width_above_32",
            "0x02/point",
            "A rice escape of 33 bits",
        )
        .set_predicted(0x00, "00 0000 21 0000000000000000"),
        Case::new(
            "0x02/predicted_escape_value_above_u32",
            "0x02/point",
            "A rice escape with `k` 15 and `e` 4,294,967,295, a value past `2^32 - 1`",
        )
        .set_predicted(0x00, "0f 0000 e0ffffff3f 00000000"),
        Case::new(
            "0x02/predicted_byte_len_past_payload",
            "0x02/line_copy_junction_predicted",
            "Bit data of `byte_len` 127 in a payload of 53 bytes",
        )
        .set_predicted(
            0x1c,
            &format!("030105 03 888866 7f {COPY_JUNCTION_BITS} 0c1205 811148"),
        ),
        Case::new(
            "0x02/predicted_byte_len_not_minimal",
            "0x02/line_copy_junction_predicted",
            "Bit data of `byte_len` 40: 39 bytes of codewords and a `00` byte",
        )
        .set_predicted(
            0x1c,
            &format!("030105 03 888866 28 {COPY_JUNCTION_BITS}00 0c1205 811148"),
        ),
        Case::new(
            "0x02/predicted_count_varint_not_minimal",
            "0x02/line_copy_junction_predicted",
            "A shared count of 3 written as `83 00`",
        )
        .set_predicted(
            0x1c,
            &format!("830001 05 03 888866 27 {COPY_JUNCTION_BITS} 0c1205 811148"),
        ),
        Case::new(
            "0x02/predicted_shared_count_above_class",
            "0x02/line_copy_junction_predicted",
            "127 shared `start` vertices of 5",
        )
        .set_predicted(
            0x1c,
            &format!("7f0105 03 888866 27 {COPY_JUNCTION_BITS} 0c1205 811148"),
        ),
        Case::new(
            "0x02/predicted_shared_count_without_copy",
            "0x02/point",
            "1 shared `point` vertex without a copy op",
        )
        .set_predicted(0x08, "01 00"),
        Case::new(
            "0x02/predicted_copy_dist_zero",
            "0x02/line_copy_junction_predicted",
            "A copy op of `dist` 0, copying vertex 12 onto itself",
        )
        .set_predicted(
            0x1c,
            &format!("030105 03 888866 27 {COPY_JUNCTION_BITS} 0c0005 811148"),
        ),
        Case::new(
            "0x02/predicted_copy_dist_past_start",
            "0x02/line_copy_junction_predicted",
            "A copy op to vertex 12 of `dist` 13, from before vertex 0",
        )
        .set_predicted(
            0x1c,
            &format!("030105 03 888866 27 {COPY_JUNCTION_BITS} 0c1a05 811148"),
        ),
        Case::new(
            "0x02/predicted_copy_past_last_vertex",
            "0x02/line_copy_junction_predicted",
            "A copy of 128 vertices from vertex 12 of 27",
        )
        .set_predicted(
            0x1c,
            &format!("030105 03 888866 27 {COPY_JUNCTION_BITS} 0c127f 811148"),
        ),
        Case::new(
            "0x02/predicted_copy_single_backward",
            "0x02/line_copy_junction_predicted",
            "A copy of 1 vertex with the backward bit set",
        )
        .set_predicted(
            0x1c,
            &format!("030105 03 888866 27 {COPY_JUNCTION_BITS} 0c1300 811148"),
        ),
        Case::new(
            "0x02/predicted_copy_source_not_decoded",
            "0x02/poly_terrace_predicted",
            "A backward copy from vertex 0 to vertex 1, with a source that wraps to vertex 3",
        )
        .set_predicted(
            0x08,
            "030300 a00a00 0f 853e000000cbef85fe04ebe2756272 010301 020301 020301",
        ),
        Case::new(
            "0x02/predicted_copy_op_truncated",
            "0x02/poly_terrace_predicted",
            "3 copy ops, the last cut after its second varint",
        )
        .truncate(VERTICES, 1),
        Case::new(
            "0x02/predicted_line_ref_index_past_slots",
            "0x02/line_junction_predicted",
            "A line endpoint reference to slot 7 of 5",
        )
        .set_predicted(0x14, &format!("000003 {JUNCTION_BITS} 7a0800")),
        Case::new(
            "0x02/predicted_line_ref_missing_bit",
            "0x02/line_junction_predicted",
            "17 bits of line endpoint references in 16 bits",
        )
        .truncate(VERTICES, 1),
        Case::new(
            "0x02/predicted_line_ref_padding_bit_set",
            "0x02/line_junction_predicted",
            "A padding bit set after the line endpoint references",
        )
        .set_predicted(0x14, &format!("000003 {JUNCTION_BITS} 420801")),
        Case::new(
            "0x02/predicted_line_ref_byte_left_over",
            "0x02/line_junction_predicted",
            "A whole `00` byte after 17 bits of line endpoint references",
        )
        .insert_after(VERTICES, &[0]),
        Case::new(
            "0x02/predicted_run_alignment_padding_set",
            "0x02/points_run_aligned",
            "A padding bit set before the second point of run-aligned bit data",
        )
        .set_predicted(0x20, "55 35a9 470a 8845 270e"),
        Case::new(
            "0x02/predicted_z_param_reserved_bits",
            "0x02/z_line_flat_predicted",
            "A z parameter byte with bit 5 set, reserved in v2",
        )
        .set_predicted(0x02, "5308 2430 2110 24a1f422934ea7ac"),
        Case::new(
            "0x02/predicted_z_zero_flag_with_k",
            "0x02/z_line_flat_predicted",
            "A z parameter byte with the zero flag and `k_z` 1",
        )
        .set_predicted(0x02, "5308 2411 2110 24a1f422934ea7ac"),
        Case::new(
            "0x02/shared_dict_child_names_duplicate",
            "0x02/props_shared_dict_bp",
            "A shared dictionary of 2 children named `de`",
        )
        .set_hex("layer[0]/column[0]/child[1]/name", "026465"),
        Case::new(
            "0x02/shared_dict_child_not_string",
            "0x02/props_shared_dict_bp",
            "A shared dictionary child of type `I32`",
        )
        .set_byte("layer[0]/column[0]/child[0]/type", 0x05),
        Case::new(
            "0x02/shared_dict_child_nested",
            "0x02/props_shared_dict_bp",
            "A shared dictionary child of type `Struct`",
        )
        .set_byte("layer[0]/column[0]/child[0]/type", 0x0c),
        Case::new(
            "0x02/shared_dict_kind_reserved",
            "0x02/props_shared_dict_bp",
            "A shared dictionary column with high nibble 2, reserved in v2",
        )
        .set_byte("layer[0]/column[0]/type", 0x2f),
        Case::new(
            "0x02/shared_dict_code_past_end",
            "0x02/props_shared_dict_bp",
            "Dictionary code 3 into a shared dictionary of 3 entries",
        )
        .set_hex("layer[0]/column[0]/child[0]/codes/data", "000103000102"),
        Case::new(
            "0x02/shared_dict_corpus_without_count",
            "0x02/props_shared_dict_bp",
            "A shared dictionary lengths stream without `num_values`",
        )
        .set_encoding("layer[0]/column[0]/dict_lengths", 0x08)
        .delete("layer[0]/column[0]/dict_lengths/num_values"),
        Case::new(
            "0x02/shared_dict_child_count_past_layer_end",
            "0x02/props_shared_dict_bp",
            "A shared dictionary of 18,800,635 children and only 2 in the tile",
        )
        .set_varint("layer[0]/column[0]/child_count", 18_800_635),
        Case::new(
            "0x02/nested_map_presence_overcount",
            "0x02/nested_list_map",
            "A map node present in 4 list entries with map lengths for 3",
        )
        .set_byte("layer[0]/column[0]/element/present/data", 0x0f),
        Case::new(
            "0x02/nested_leaf_presence_overcount",
            "0x02/nested_list_struct_interiors",
            "A leaf present in 9 list entries with 8 values",
        )
        .set_bytes(
            "layer[0]/column[0]/element/field[0]/present/data",
            &[0x55, 0xd5],
        ),
        Case::new(
            "0x02/nested_struct_field_count_past_end",
            "0x02/nested_struct",
            "A struct of 100 fields with 31 bytes left",
        )
        .set_varint("layer[0]/column[0]/field_count", 100),
        Case::new(
            "0x02/m_value_count_overflow",
            "0x02/mvalues_i32",
            "4,294,967,295 m-value columns",
        )
        .set_varint("layer[0]/column_counts", 0xaaaa_aaaa_aaaa_aaaa),
        Case::new(
            "0x02/m_value_varint_truncated",
            "0x02/mvalues_i32",
            "An m-value varint without an end byte",
        )
        .set_bytes_at("layer[0]/m_value[0]/data/data", 19, &[0x8f]),
        Case::new(
            "0x02/predicted_bit_data_missing",
            "0x02/multipoint",
            "3 point residuals with a rice parameter and no bit data",
        )
        .set_predicted(0x00, "65"),
        Case::new(
            "0x02/predicted_escape_bits_cut_short",
            "0x02/point",
            "A rice escape of width 32 with 26 bits left",
        )
        .set_predicted(0x00, "00 0000 20 000000"),
        Case::new(
            "0x02/predicted_shared_count_below_copies",
            "0x02/line_copy_junction_predicted",
            "2 shared `start` vertices where 3 are shared",
        )
        .set_predicted(
            0x1c,
            &format!("020105 03 888866 27 {COPY_JUNCTION_BITS} 0c1205 811148"),
        ),
        Case::new(
            "0x02/predicted_shared_start_without_copy",
            "0x02/line",
            "1 shared `start` vertex and no copy op to fill it",
        )
        .set_predicted(0x08, "010000 4663 06 b4a838917304"),
        Case::new(
            "0x02/predicted_z_escape_width_above_32",
            "0x02/z_point",
            "A z rice escape of width 33 after a fast (x, y) pair",
        )
        .set_predicted(0x00, "0000 0300840000"),
        Case::new(
            "0x02/predicted_ops_len_past_payload",
            "0x02/line_copy_junction_predicted",
            "Copy ops of 127 bytes in a payload of 3",
        )
        .set_predicted(
            0x1c,
            &format!("030105 7f 888866 27 {COPY_JUNCTION_BITS} 0c1205 811148"),
        ),
        Case::new(
            "0x02/predicted_copy_backward_past_vertex_0",
            "0x02/line_copy_junction_predicted",
            "A backward copy of 6 vertices whose source steps before vertex 0",
        )
        .set_predicted(
            0x1c,
            &format!("030105 03 888866 27 {COPY_JUNCTION_BITS} 0c1305 811148"),
        ),
    ]
}
