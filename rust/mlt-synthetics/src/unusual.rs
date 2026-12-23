//! Valid tiles that encoders do not usually write, which every decoder must still accept.

use mlt_core::__private::predicted;
use mlt_core::encoder::{
    IntEncoder as E, LogicalEncoder as L, StagedId as Id, StagedProperty as P, StrEncoding,
    VertexBufferType, WireVersion,
};
use mlt_core::geo_types::{LineString, wkt};

use crate::edit::{Editor as _, Edits};
use crate::layer::{Layer, Mesh, SharedDict, geo_varint, geo_varint_with_rle};
use crate::writer::{DecodesAs, SynthWriter};
use crate::{P0, P1, P2, P3, p0};

const V1: WireVersion = WireVersion::V01;
const V2: WireVersion = WireVersion::V02;

pub fn generate_unusual(w: &mut SynthWriter) {
    generate_framing(w);
    generate_streams(w);
    generate_presence(w);
    generate_columns(w);
    generate_geometry(w);
    generate_strings(w);
}

/// The bytes of fixture `base` after `edits`, with every length around them fixed up.
fn edited(w: &SynthWriter, base: &str, edits: &Edits) -> Vec<u8> {
    edits
        .apply(&w.read_fixture(base))
        .unwrap_or_else(|e| panic!("cannot edit {base}: {e}"))
        .bytes
}

/// The bytes of `layer` as `version`, and those bytes after `edits`.
fn edited_layer(layer: &Layer, version: WireVersion, edits: &Edits) -> (Vec<u8>, Vec<u8>) {
    let base = layer
        .clone()
        .encode_to_bytes(version)
        .unwrap_or_else(|e| panic!("cannot encode the base of an edited tile: {e}"));
    let tile = edits
        .apply(&base)
        .unwrap_or_else(|e| panic!("cannot edit: {e}"))
        .bytes;
    (base, tile)
}

fn generate_framing(w: &mut SynthWriter) {
    let point = w.read_fixture("0x01/point");
    let line = w.read_fixture("0x01/line");

    let tile = [&[0x02, 0x7f, 0x00][..], &point].concat();
    w.write_tile(
        V1,
        "unknown_tag_before_layer",
        &tile,
        DecodesAs::Fixture("0x01/point"),
    );
    let tile = [&point[..], &[0x04, 0x2a, 0x01, 0x02, 0x03], &line].concat();
    w.write_tile(V1, "unknown_tag_between_layers", &tile, DecodesAs::Itself);
    let tile = [&point[..], &[0x01, 0x63]].concat();
    w.write_tile(
        V1,
        "unknown_tag_empty_body",
        &tile,
        DecodesAs::Fixture("0x01/point"),
    );

    w.write_tile(
        V1,
        "duplicate_layer_names",
        &[&point[..], &point].concat(),
        DecodesAs::Itself,
    );

    let line_v2 = edited(
        w,
        "0x02/line",
        &Edits::default().set_bytes_at("layer[0]/name", 6, b"2"),
    );
    w.write_tile(
        V2,
        "mixed_v1_v2_layers",
        &[&point[..], &line_v2].concat(),
        DecodesAs::Itself,
    );

    let tile = edited(
        w,
        "0x02/point",
        &Edits::default().set_bits("layer[0]/header", 0x0f, 0x0f),
    );
    w.write_tile(V2, "extent_nibble_15", &tile, DecodesAs::Itself);
}

fn generate_streams(w: &mut SynthWriter) {
    let tile = edited(
        w,
        "0x01/props_shared_dict",
        &Edits::default().set_varint("layer[0]/column[1]/stream_count", 7),
    );
    w.write_tile(
        V1,
        "shared_dict_stream_count_plus_one",
        &tile,
        DecodesAs::Fixture("0x01/props_shared_dict"),
    );

    let tile = edited(
        w,
        "0x02/prop_u32_np",
        &Edits::default()
            .set_encoding("layer[0]/column[0]/data", 0x88)
            .insert_after("layer[0]/column[0]/data/encoding", &[1]),
    );
    w.write_tile(
        V2,
        "explicit_count_equal_to_implied",
        &tile,
        DecodesAs::Fixture("0x02/prop_u32_np"),
    );
    let tile = edited(
        w,
        "0x02/id",
        &Edits::default()
            .set_encoding("layer[0]/column[0]/data", 0x88)
            .insert_after("layer[0]/column[0]/data/encoding", &[1]),
    );
    w.write_tile(
        V2,
        "id_explicit_count_equal_to_implied",
        &tile,
        DecodesAs::Fixture("0x02/id"),
    );
    let tile = edited(
        w,
        "0x02/nested_struct",
        &Edits::default()
            .set_encoding("layer[0]/column[0]/field[0]/lengths", 0x88)
            .insert_after("layer[0]/column[0]/field[0]/lengths/encoding", &[3]),
    );
    w.write_tile(
        V2,
        "nested_explicit_count_where_implied",
        &tile,
        DecodesAs::Fixture("0x02/nested_struct"),
    );

    let tile = edited(
        w,
        "0x02/prop_u32_plain_np",
        &Edits::default()
            .set_encoding("layer[0]/column[0]/data", 0x04)
            .insert_after("layer[0]/column[0]/data/encoding", &[4]),
    );
    w.write_tile(
        V2,
        "none_with_byte_length",
        &tile,
        DecodesAs::Fixture("0x02/prop_u32_plain_np"),
    );

    let tile = edited(
        w,
        "0x02/props_i32_bp_np",
        &Edits::default().set_bytes_at("layer[0]/column[0]/data/data", 7, &[0xfd]),
    );
    w.write_tile(
        V2,
        "bitpack_padding_bits_set",
        &tile,
        DecodesAs::Fixture("0x02/props_i32_bp_np"),
    );

    let wraps = || Id::u32(vec![u32::MAX, 0, u32::MAX]);
    let three_p0 = || geo_varint_with_rle().geos([P0, P0, P0]);
    three_p0()
        .ids(wraps(), E::varint_with(L::Delta))
        .write(w, "id_delta_wraps");
    three_p0()
        .no_v1()
        .ids(wraps(), E::varint_with(L::Delta2))
        .write(w, "id_delta2_wraps");
    geo_varint()
        .geo(LineString::from(vec![
            (i32::MAX, 0),
            (i32::MIN, -1),
            (i32::MAX, 1),
        ]))
        .write(w, "vertex_delta_wraps");
}

fn generate_presence(w: &mut SynthWriter) {
    let tile = edited(
        w,
        "0x01/prop_u32",
        &Edits::default().set_bytes_at("layer[0]/column[1]/present/data", 1, &[0xff]),
    );
    w.write_tile(
        V1,
        "presence_padding_bits_set",
        &tile,
        DecodesAs::Fixture("0x01/prop_u32"),
    );
    let tile = edited(
        w,
        "0x02/prop_bool",
        &Edits::default().set_bytes("layer[0]/column[0]/present", &[0xff]),
    );
    w.write_tile(
        V2,
        "presence_padding_bits_set",
        &tile,
        DecodesAs::Fixture("0x02/prop_bool"),
    );
    let tile = edited(
        w,
        "0x02/prop_u32",
        &Edits::default().set_bytes("layer[0]/column[0]/present", &[0xff]),
    );
    w.write_tile(
        V2,
        "presence_padding_bits_set_u32",
        &tile,
        DecodesAs::Fixture("0x02/prop_u32"),
    );
    let tile = edited(
        w,
        "0x02/props_sp",
        &Edits::default().set_bytes("layer[0]/shared_presence/present[0]", &[0xf5]),
    );
    w.write_tile(
        V2,
        "shared_presence_padding_bits_set",
        &tile,
        DecodesAs::Fixture("0x02/props_sp"),
    );

    let tile = edited(
        w,
        "0x02/props_sp",
        &Edits::default()
            .set_bits("layer[0]/layout", 0x80, 1)
            .set_bytes("layer[0]/shared_presence/present[0]", &[0x10, 0xff, 0x05]),
    );
    w.write_tile(
        V2,
        "shared_presence_rle_where_bitmap_smaller",
        &tile,
        DecodesAs::Fixture("0x02/props_sp"),
    );
    let tile = edited(
        w,
        "0x02/props_sp",
        &Edits::default()
            .set_bits("layer[0]/layout", 0x80, 1)
            .set_bytes("layer[0]/shared_presence/present[0]", &[0x00, 0x05]),
    );
    w.write_tile(
        V2,
        "shared_presence_flag_all_bitmap",
        &tile,
        DecodesAs::Fixture("0x02/props_sp"),
    );
    let tile = edited(
        w,
        "0x02/props_sp",
        &Edits::default()
            .set_byte("layer[0]/column[1]/type", 0x16)
            .insert_after("layer[0]/column[1]/name", &[0x05]),
    );
    w.write_tile(
        V2,
        "shared_presence_one_user",
        &tile,
        DecodesAs::Fixture("0x02/props_sp"),
    );
    let tile = edited(
        w,
        "0x02/props_sp",
        &Edits::default()
            .set_byte("layer[0]/column[0]/type", 0x16)
            .insert_after("layer[0]/column[0]/name", &[0x05])
            .set_byte("layer[0]/column[1]/type", 0x16)
            .insert_after("layer[0]/column[1]/name", &[0x05]),
    );
    w.write_tile(
        V2,
        "shared_presence_no_user",
        &tile,
        DecodesAs::Fixture("0x02/props_sp"),
    );
}

fn generate_columns(w: &mut SynthWriter) {
    // The encoder writes the id column first, but a layer may hold it between property columns.
    let layer = p0()
        .no_v1()
        .ids(Id::u32(vec![7]), E::varint_with(L::None))
        .add_prop(E::varint(), P::u32("a", vec![1]))
        .add_prop(E::varint(), P::i32("b", vec![-2]));
    let id_column = [0x00, 0x08, 0x01, 0x07];
    let (base, tile) = edited_layer(
        &layer,
        V2,
        &Edits::default()
            .delete("layer[0]/column[0]")
            .insert_after("layer[0]/column[1]", &id_column),
    );
    w.write_tile(V2, "id_between_props", &tile, DecodesAs::Tile(&base));
}

fn generate_geometry(w: &mut SynthWriter) {
    geo_varint()
        .geo(wkt!(LINESTRING(-20 30, 90 100)))
        .write(w, "coordinates_outside_extent");

    let tile = edited(
        w,
        "0x01/poly",
        &Edits::default().set_bytes(
            "layer[0]/column[0]/stream[2]/data",
            &[0x16, 0x68, 0x78, 0x28, 0x13, 0x63],
        ),
    );
    w.write_tile(V1, "ring_winding_reversed", &tile, DecodesAs::Itself);

    // A `MultiPoint` then an empty multi-geometry, which reaches no part or ring level
    for (geom_type, name) in [
        (0x04, "multipoint_then_empty_multiline"),
        (0x05, "multipoint_then_empty_multipolygon"),
    ] {
        let tile = edited(
            w,
            "0x01/multipoint",
            &Edits::default()
                .set_varint("layer[0]/column[0]/meta/num_values", 2)
                .set_bytes("layer[0]/column[0]/meta/data", &[0x03, geom_type])
                .set_varint("layer[0]/column[0]/stream[0]/num_values", 2)
                .set_bytes("layer[0]/column[0]/stream[0]/data", &[0x03, 0x00]),
        );
        w.write_tile(V1, name, &tile, DecodesAs::Itself);
    }

    geo_varint()
        .meshes(
            -2,
            [Mesh::new(
                &[[10, 10, 0], [10, 20, 0], [20, 10, 250], [30, 30, 5]],
                &[[0, 1, 2]],
            )],
        )
        .write(w, "mesh_unused_vertex");
    geo_varint()
        .meshes(
            -2,
            [Mesh::new(
                &[
                    [10, 10, 0],
                    [30, 10, 0],
                    [30, 30, 0],
                    [10, 30, 0],
                    [30, 30, 0],
                ],
                &[[0, 1, 2], [0, 4, 3]],
            )],
        )
        .write(w, "mesh_duplicate_vertex");
    geo_varint()
        .meshes(
            -2,
            [Mesh::new(
                &[[10, 10, 0], [10, 20, 0], [20, 10, 250]],
                &[[0, 1, 2], [0, 0, 1]],
            )],
        )
        .write(w, "mesh_repeated_corner");
    let roof = Mesh::new(
        &[
            [20, 20, 15],
            [10, 30, 0],
            [30, 30, 0],
            [30, 10, 0],
            [10, 10, 0],
        ],
        &[[0, 4, 1], [0, 3, 4], [2, 3, 0], [1, 2, 0]],
    );
    let wall = Mesh::new(
        &[[50, 30, 10], [70, 30, 10], [70, 30, 0], [50, 30, 0]],
        &[[1, 0, 3], [2, 1, 3]],
    );
    let reversed: [[i32; 3]; 9] = [
        [30, 10, 0],
        [30, 30, 0],
        [10, 30, 0],
        [10, 10, 0],
        [20, 20, 15],
        [70, 30, 10],
        [70, 30, 0],
        [50, 30, 0],
        [50, 30, 10],
    ];
    let (header, vertices) = predicted::encode_fast::<3>(reversed.as_flattened(), &[])
        .expect("mesh vertices encode without runs");
    let (_, tile) = edited_layer(
        &geo_varint().meshes(0, [roof, wall]),
        V2,
        &Edits::default()
            .set_bytes(
                "layer[0]/geometry/tri_cycles/data",
                &[4, 3, 2, 1, 0, 3, 8, 7, 6, 5],
            )
            // The predicted header is bits 6-1 of the encoding byte.
            .set_bits("layer[0]/geometry/vertices/encoding", 0x7E, header.bits())
            .set_bytes("layer[0]/geometry/vertices/data", &vertices),
    );
    w.write_tile(V2, "mesh_order_permuted", &tile, DecodesAs::Itself);

    let lines = geo_varint()
        .extent(4096)
        .geos([
            wkt!(LINESTRING(2000 1000, 3000 1000)),
            wkt!(LINESTRING(3000 1000, 4000 1000)),
            wkt!(LINESTRING(3000 1000, 3000 2000)),
        ])
        .no_v1();
    let (base, tile) = edited_layer(
        &lines,
        V2,
        &Edits::default().set_bytes_at("layer[0]/geometry/vertices/data", 17, &[0xd8]),
    );
    w.write_tile(V2, "line_ref_other_slot", &tile, DecodesAs::Tile(&base));

    let hilbert = geo_varint()
        .vertex_buffer_type(VertexBufferType::Hilbert)
        .vertex_offsets(E::varint())
        .geos([P1, P2, P3, P1, P2, P3]);
    let (base, tile) = edited_layer(
        &hilbert,
        V1,
        &Edits::default()
            .set_bytes("layer[0]/column[0]/stream[0]/data", &[0, 1, 2, 0, 1, 2])
            .set_bytes(
                "layer[0]/column[0]/stream[1]/data",
                &[0x16, 0x68, 0x78, 0x28, 0x13, 0x63],
            ),
    );
    w.write_tile(
        V1,
        "vertex_dictionary_unordered",
        &tile,
        DecodesAs::Tile(&base),
    );
}

fn generate_strings(w: &mut SynthWriter) {
    p0().add_prop(E::varint(), P::str("name:", ["Bergen".to_string()]))
        .add_shared_dict(
            SharedDict::new("name:", StrEncoding::Plain)
                .col("de", E::varint(), ["Bergen".to_string()])
                .col("en", E::varint(), ["Bergen".to_string()]),
        )
        .no_v1()
        .write(w, "shared_dict_name_equals_column");

    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop_str_front_dict(
            E::varint(),
            E::varint(),
            P::str("val", ["a\u{e9}", "a\u{e8}"].map(String::from)),
        )
        .no_v1()
        .write(w, "front_coding_prefix_splits_utf8");

    let base = geo_varint_with_rle().geos([P0, P0]).add_prop_str_fsst(
        E::varint(),
        E::varint(),
        P::str("val", ["xab", "cy"].map(String::from)),
    );
    let corpus = [0xff, b'x', 0xff, b'a', 0x00, 0xff, b'y'];
    let (base_v1, tile) = edited_layer(
        &base,
        V1,
        &Edits::default()
            .set_varint("layer[0]/column[1]/stream[0]/num_values", 1)
            .set_bytes("layer[0]/column[1]/stream[0]/data", &[2])
            .set_varint("layer[0]/column[1]/stream[1]/num_values", 1)
            .set_bytes("layer[0]/column[1]/stream[1]/data", b"bc")
            .set_bytes("layer[0]/column[1]/stream[3]/data", &corpus),
    );
    w.write_tile(
        V1,
        "fsst_symbol_spans_values",
        &tile,
        DecodesAs::Tile(&base_v1),
    );
    let (base_v2, tile) = edited_layer(
        &base,
        V2,
        &Edits::default()
            .set_varint("layer[0]/column[0]/symbol_lengths/num_values", 1)
            .set_bytes("layer[0]/column[0]/symbol_lengths/data", &[2])
            .set_bytes("layer[0]/column[0]/symbol_table/data", b"bc")
            .set_bytes("layer[0]/column[0]/corpus/data", &corpus),
    );
    w.write_tile(
        V2,
        "fsst_symbol_spans_values",
        &tile,
        DecodesAs::Tile(&base_v2),
    );

    let base = geo_varint_with_rle().geos([P0, P0, P0]).add_prop(
        E::varint(),
        P::str(
            "val",
            ["Main Street", "Main Street North", "Maple Avenue"].map(String::from),
        ),
    );
    let (base, tile) = edited_layer(
        &base,
        V2,
        &Edits::default()
            .set_encoding("layer[0]/column[0]/lengths", 0x88)
            .insert_after("layer[0]/column[0]/lengths/encoding", &[6])
            .set_bytes("layer[0]/column[0]/lengths/data", &[0, 11, 2, 11, 6, 10])
            .set_encoding("layer[0]/column[0]/values", 0x14)
            .set_bytes(
                "layer[0]/column[0]/values/data",
                b"Main Street Northple Avenue",
            ),
    );
    w.write_tile(
        V2,
        "front_coding_on_plain_values",
        &tile,
        DecodesAs::Tile(&base),
    );

    // String lengths as raw little-endian `u32` words, without a byte length
    let lengths: Vec<u8> = [31_u32, 30, 29, 23, 25, 31]
        .iter()
        .flat_map(|len| len.to_le_bytes())
        .collect();
    let tile = edited(
        w,
        "0x02/props_str_plain",
        &Edits::default()
            .set_encoding("layer[0]/column[0]/lengths", 0x00)
            .delete("layer[0]/column[0]/lengths/byte_length")
            .set_bytes("layer[0]/column[0]/lengths/data", &lengths),
    );
    w.write_tile(
        V2,
        "props_str_plain_raw_lengths",
        &tile,
        DecodesAs::Fixture("0x02/props_str_plain"),
    );

    // A Values blob longer than its strings, whose valid UTF-8 tail decoders drop
    let tile = edited(
        w,
        "0x02/prop_str_ascii_np",
        &Edits::default().set_bytes("layer[0]/column[0]/values/data", b"42!"),
    );
    w.write_tile(
        V2,
        "prop_str_bytes_past_last_string",
        &tile,
        DecodesAs::Fixture("0x02/prop_str_ascii_np"),
    );

    let tile = edited(
        w,
        "0x01/props_shared_dict",
        &Edits::default()
            .set_varint("layer[0]/column_schema[1]/child_count", 0)
            .delete("layer[0]/column_schema[1]/column_schema[0]")
            .delete("layer[0]/column_schema[1]/column_schema[1]")
            .set_varint("layer[0]/column[1]/stream_count", 2)
            .delete("layer[0]/column[1]/child[0]")
            .delete("layer[0]/column[1]/child[1]"),
    );
    w.write_tile(V1, "shared_dict_no_children", &tile, DecodesAs::Itself);
    let tile = edited(
        w,
        "0x02/props_shared_dict_bp",
        &Edits::default()
            .set_varint("layer[0]/column[0]/child_count", 0)
            .delete("layer[0]/column[0]/child[0]")
            .delete("layer[0]/column[0]/child[1]"),
    );
    w.write_tile(V2, "shared_dict_no_children", &tile, DecodesAs::Itself);
}
