//! Every malformed tile, as a synthetic base plus edits, or as raw bytes.

mod codecs;
mod framing;
mod geometry;
mod props;
mod v2;

use hex_literal::hex;

use crate::edit::{Editor, Edits};

/// A tile made by editing a synthetic one.
pub struct Case {
    /// Output path below `test/malformed/`, without `.mlt`.
    pub name: &'static str,
    /// A synthetic tile below `test/synthetic/`, without `.mlt`.
    pub base: &'static str,
    pub edits: Edits,
    /// README column "Defect".
    pub defect: &'static str,
}

/// A tile given as bytes, for one no synthetic can host.
pub struct RawCase {
    /// Output path below `test/malformed/`, without `.mlt`.
    pub name: &'static str,
    pub bytes: &'static [u8],
    /// README column "Defect".
    pub defect: &'static str,
}

impl Case {
    /// The tile `base` with no edits yet.
    pub fn new(name: &'static str, base: &'static str, defect: &'static str) -> Self {
        Self {
            name,
            base,
            edits: Edits::default(),
            defect,
        }
    }

    /// The tile `bytes`, which takes no edits.
    pub fn raw(name: &'static str, bytes: &'static [u8], defect: &'static str) -> RawCase {
        RawCase {
            name,
            bytes,
            defect,
        }
    }
}

impl Editor for Case {
    fn edits(&mut self) -> &mut Edits {
        &mut self.edits
    }
}

/// The tiles given as bytes.
pub fn raw_cases() -> Vec<RawCase> {
    vec![
        Case::raw(
            "0x01/linestring_vertex_count_overflow",
            &hex!("2001056c61796572802001040310020101013202010580a8d6b907130202020204"),
            "A `LineString` of 2,000,000,000 vertices in a tile of 1 vertex",
        ),
        Case::raw(
            "0x01/point_feature_count_overflow",
            &hex!("2201056c617965728020010402106202060180a8d6b90780a8d6b90700130202020204"),
            "An RLE geometry-type run of 2,000,000,000 `Point` features in a tile of 1 vertex",
        ),
        Case::raw(
            "0x01/polygon_ring_count_overflow",
            &hex!(
                "2901056c61796572802001040410020101023202010580d0acf30e330201010313020606000008000008"
            ),
            "A `Polygon` of 4,000,000,000 rings in a tile of 1 ring of 3 vertices",
        ),
        Case::raw(
            "0x01/polygon_without_rings",
            &hex!("1e01056c617965728020010404100201010232020101003302000013020000"),
            "A `Polygon` of 0 rings",
        ),
    ]
}

pub fn cases() -> Vec<Case> {
    let mut cases = vec![
        Case::new("0x01/layer_name_empty", "0x01/point", "An empty layer name")
            .set_bytes("layer[0]/name", &[0]),
        Case::new(
            "0x01/column_type_unassigned",
            "0x01/prop_u32",
            "A column of type code 5, unassigned in v1",
        )
        .set_byte("layer[0]/column_schema[1]/type", 0x05),
        Case::new(
            "0x01/vertex_encoding_unassigned",
            "0x01/point",
            "A vertex stream of logical technique code 5, unassigned in v1",
        )
        .set_encoding("layer[0]/column[0]/stream[0]", 0xa2),
        Case::new(
            "0x01/no_geometry_column",
            "0x01/point",
            "A layer of 0 columns, without a geometry column",
        )
        .set_varint("layer[0]/column_count", 0)
        .delete("layer[0]/column_schema[0]")
        .delete("layer[0]/column[0]"),
        Case::new(
            "0x01/layer_size_past_tile_end",
            "0x01/point",
            "A layer `size` 1 byte past the end of the tile",
        )
        .truncate("layer[0]", 1)
        .keep_lengths(),
        Case::new(
            "0x01/f32_stream_shorter_than_count",
            "0x01/prop_f32",
            "An `f32` stream of 1 value in 3 bytes",
        )
        .truncate("layer[0]/column[1]/data/data", 1),
        Case::new(
            "0x02/feature_count_overflow",
            "0x02/point",
            "A `Points` layer of 2,000,000,000 features and 1 vertex",
        )
        .set_varint("layer[0]/feature_count", 2_000_000_000),
        Case::new(
            "0x02/geometry_layout_unassigned",
            "0x02/point",
            "Geometry layout `0xF`, unassigned in v2",
        )
        .set_bits("layer[0]/layout", 0x0f, 0x0f),
        Case::new(
            "0x02/two_id_columns",
            "0x02/id",
            "A layer of 2 `Id` columns",
        )
        .set_varint("layer[0]/column_count", 2)
        .duplicate("layer[0]/column[0]"),
        Case::new(
            "0x02/id_and_long_id_columns",
            "0x02/id",
            "A layer of an `Id` column, then a `LongId` column",
        )
        .set_varint("layer[0]/column_count", 2)
        .insert_after("layer[0]/column[0]", &[0x01, 0x08, 0x01, 0x65]),
        Case::new(
            "0x02/column_count_past_columns",
            "0x02/id",
            "A column count of 2 with 1 column in the layer",
        )
        .set_varint("layer[0]/column_count", 2),
        Case::new(
            "0x02/layer_trailing_bytes",
            "0x02/point",
            "A `00` byte after the last column, inside the layer `size`",
        )
        .insert_after("layer[0]/column_count", &[0]),
        Case::new(
            "0x02/int_encoding_unassigned",
            "0x02/id",
            "An integer stream of logical code 6, unassigned for integers",
        )
        .set_encoding("layer[0]/column[0]/data", 0x68),
        Case::new(
            "0x01/layer_trailing_bytes",
            "0x01/point",
            "A `00` byte after the last column, inside the layer `size`",
        )
        .insert_after("layer[0]/column[0]", &[0]),
    ];
    cases.extend(framing::cases());
    cases.extend(codecs::cases());
    cases.extend(geometry::cases());
    cases.extend(props::cases());
    cases.extend(v2::cases());
    cases
}
