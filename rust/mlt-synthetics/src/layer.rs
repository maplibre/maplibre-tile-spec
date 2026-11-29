use std::collections::{HashMap, HashSet};
use std::fs::{File, OpenOptions};
use std::io;
use std::panic::Location;
use std::path::Path;

use mlt_core::encoder::{
    Codecs, ColumnKind, Encoder, EncoderConfig, ExplicitEncoder, FloatEncoding, IntEncoder,
    Network, PredictedVertices, Presence, Profile, StagedId, StagedLayer, StagedMValue,
    StagedNested, StagedProperty, StagedSharedDict, StrEncoding, StreamCtx, Tessellation,
    VertexBufferType, WireVersion, wound_geometry,
};
use mlt_core::geo_types::{Coord, Geometry};
use mlt_core::wire::{LengthType, OffsetType, StreamType};
use mlt_core::{GeometryValues, HeightMode, ZAxis, ZStep};

use crate::writer::{SynthErr, SynthResult, SynthWriter};

/// Extent every fixture that does not name its own uses.
///
/// v2 codes the extent as a power of two in `64..=2097152`, so a fixture that wants
/// the default must pick one of those.
pub const DEFAULT_EXTENT: u32 = 64;

/// Create a layer with all geometry encoders set to `VarInt`.
pub fn geo_varint() -> Layer {
    Layer::new(IntEncoder::varint())
}

/// Create a layer with geometry encoders set to `VarInt` and RLE for the meta stream.
pub fn geo_varint_with_rle() -> Layer {
    Layer::new(IntEncoder::varint()).meta(IntEncoder::rle_varint())
}

/// Create a layer with all geometry encoders set to `FastPFOR`.
pub fn geo_fastpfor() -> Layer {
    Layer::new(IntEncoder::fastpfor())
}

/// Per-property encoding specification.
#[derive(Clone)]
enum PropConfig {
    /// Int/Bool/Float: `enc` is used for integer streams; Bool/Float auto-detect from type.
    Scalar(IntEncoder),
    /// A nested column whose root codes its rows as shape ids, `enc` pinning that one stream.
    ShapeIds(IntEncoder),
    /// Float with its logical encoding pinned, `enc` carrying the Framed, Exception-Free ALP integers.
    Float {
        enc: IntEncoder,
        float_enc: FloatEncoding,
    },
    /// String FSST encoding.
    StrFsst {
        sym_lengths: IntEncoder,
        dict_lengths: IntEncoder,
    },
    /// String FSST+Dictionary encoding.
    StrFsstDict {
        sym_lengths: IntEncoder,
        dict_lengths: IntEncoder,
        offsets: IntEncoder,
    },
    /// String Dictionary (plain dict) encoding.
    StrDict {
        string_lengths: IntEncoder,
        offsets: IntEncoder,
    },
    /// String front-coded Dictionary encoding, whose lengths stream holds the prefixes then the suffixes.
    StrFrontDict {
        string_lengths: IntEncoder,
        offsets: IntEncoder,
    },
    /// String FSST + front-coded Dictionary encoding, so FSST runs over the suffixes.
    StrFsstFrontDict {
        sym_lengths: IntEncoder,
        dict_lengths: IntEncoder,
        offsets: IntEncoder,
    },
    /// Shared dictionary: `StrEncoding` for the corpus, per-suffix `IntEncoder` for offsets.
    SharedDict {
        dict_encoding: StrEncoding,
        item_encs: Vec<(String, IntEncoder)>,
    },
}

impl PropConfig {
    /// The pinned float encoding, or [`FloatEncoding::None`] for a column that is not a pinned float.
    fn float_encoding(&self) -> FloatEncoding {
        match self {
            Self::Float { float_enc, .. } => *float_enc,
            Self::Scalar(_)
            | Self::ShapeIds(_)
            | Self::StrFsst { .. }
            | Self::StrFsstDict { .. }
            | Self::StrDict { .. }
            | Self::StrFrontDict { .. }
            | Self::StrFsstFrontDict { .. }
            | Self::SharedDict { .. } => FloatEncoding::None,
        }
    }

    fn str_encoding(&self) -> StrEncoding {
        match self {
            Self::Scalar(_) | Self::ShapeIds(_) | Self::Float { .. } => StrEncoding::Plain,
            Self::StrFsst { .. } => StrEncoding::Fsst,
            Self::StrFsstDict { .. } => StrEncoding::FsstDict,
            Self::StrDict { .. } => StrEncoding::Dict,
            Self::StrFrontDict { .. } => StrEncoding::FrontDict,
            Self::StrFsstFrontDict { .. } => StrEncoding::FsstFrontDict,
            Self::SharedDict { dict_encoding, .. } => *dict_encoding,
        }
    }

    /// Resolve the integer encoder for a property stream using wire `StreamType`.
    fn int_enc_for_stream_ctx(&self, ctx: &StreamCtx<'_>) -> IntEncoder {
        use LengthType as LT;
        use OffsetType as OT;
        use StreamType as ST;
        match self {
            Self::Scalar(e) | Self::Float { enc: e, .. } => *e,
            Self::ShapeIds(e) => match ctx.stream_type {
                ST::Data(_) if ctx.subname.is_empty() => *e,
                ST::Present | ST::Data(_) | ST::Offset(_) | ST::Length(_) => IntEncoder::varint(),
            },
            Self::StrFsst {
                sym_lengths,
                dict_lengths,
            } => match ctx.stream_type {
                ST::Length(LT::Symbol) => *sym_lengths,
                ST::Present | ST::Data(_) | ST::Offset(_) | ST::Length(_) => *dict_lengths,
            },
            Self::StrFsstDict {
                sym_lengths,
                dict_lengths,
                offsets,
            }
            | Self::StrFsstFrontDict {
                sym_lengths,
                dict_lengths,
                offsets,
            } => match ctx.stream_type {
                ST::Length(LT::Symbol) => *sym_lengths,
                ST::Offset(OT::String) => *offsets,
                ST::Present | ST::Data(_) | ST::Offset(_) | ST::Length(_) => *dict_lengths,
            },
            Self::StrDict {
                string_lengths,
                offsets,
            }
            | Self::StrFrontDict {
                string_lengths,
                offsets,
            } => match ctx.stream_type {
                ST::Offset(OT::String) => *offsets,
                ST::Present | ST::Data(_) | ST::Offset(_) | ST::Length(_) => *string_lengths,
            },
            Self::SharedDict { item_encs, .. } => {
                // sub is the item suffix
                item_encs
                    .iter()
                    .find(|(k, _)| k == ctx.subname)
                    .map(|(_, e)| *e)
                    .or_else(|| item_encs.first().map(|(_, e)| *e))
                    .unwrap_or_else(IntEncoder::varint)
            }
        }
    }
}

/// Layer builder for synthetic tile generation.
#[derive(Clone)]
pub struct Layer {
    /// Default encoder for all geometry streams.
    default_geo_enc: IntEncoder,
    /// Per-stream overrides; key is the stream name (e.g. `"meta"`, `"rings"`).
    geo_stream_overrides: HashMap<&'static str, IntEncoder>,
    vertex_buffer_type: VertexBufferType,
    tessellate: bool,
    /// Whether the tessellated polygons drop their outlines, which only v2 can do.
    triangles_only: bool,
    /// How v2 writes predicted vertices.
    predicted_vertices: PredictedVertices,
    /// Geometry stream names that must be written even when their data is empty.
    /// See [`ExplicitEncoder::force_stream`] for details.
    force_empty_streams: HashSet<&'static str>,
    geometry_items: Vec<Geometry<i32>>,
    props: Vec<(StagedProperty, PropConfig)>,
    /// Vertex-scoped columns, which only v2 can hold.
    m_values: Vec<(StagedMValue, PropConfig)>,
    /// Nested columns, which only v2 can hold.
    nested: Vec<StagedNested>,
    /// Encodings pinned for streams inside a nested column, keyed by the column
    /// name plus the path to the node within it.
    nested_encodings: Vec<(String, PropConfig)>,
    /// Whether a nested node may code its children's structure as one shape id per row.
    row_shapes: bool,
    extent: Option<u32>,
    ids: Option<(StagedId, IntEncoder)>,
    /// The z of every vertex and how it reads as a height, which only v2 can hold.
    z: Option<(ZAxis, Vec<i32>)>,
    /// One mesh per feature, their z read on the axis in `z`, which only v2 can hold.
    meshes: Vec<Mesh>,
    versions: &'static [WireVersion],
}

/// A triangle mesh of `(x, y, z)` vertices, its triangles naming them by index.
#[derive(Clone)]
pub struct Mesh {
    vertices: Vec<[i32; 3]>,
    triangles: Vec<[u32; 3]>,
}

impl Mesh {
    #[must_use]
    pub fn new(vertices: &[[i32; 3]], triangles: &[[u32; 3]]) -> Self {
        Self {
            vertices: vertices.to_vec(),
            triangles: triangles.to_vec(),
        }
    }
}

impl Layer {
    fn new(default_enc: IntEncoder) -> Self {
        Self {
            default_geo_enc: default_enc,
            geo_stream_overrides: HashMap::new(),
            vertex_buffer_type: VertexBufferType::Vec2,
            tessellate: false,
            triangles_only: false,
            predicted_vertices: PredictedVertices::Smallest,
            force_empty_streams: HashSet::new(),
            geometry_items: vec![],
            props: vec![],
            m_values: vec![],
            nested: vec![],
            nested_encodings: vec![],
            row_shapes: false,
            extent: None,
            versions: &[WireVersion::V01, WireVersion::V02],
            ids: None,
            z: None,
            meshes: vec![],
        }
    }

    /// Skip encoding this layer as v2 (tag `0x02`).
    #[must_use]
    #[track_caller]
    pub fn no_v2(mut self) -> Self {
        assert!(
            self.versions().contains(&WireVersion::V02),
            "v2 must be enabled to be disabled. Called from {}",
            Location::caller()
        );
        assert_eq!(self.versions().len(), 2);
        self.versions = &[WireVersion::V01];
        self
    }

    /// Skip encoding this layer as v1 (tag `0x01`).
    #[must_use]
    #[track_caller]
    pub fn no_v1(mut self) -> Self {
        assert!(
            self.versions().contains(&WireVersion::V01),
            "v1 must be enabled to be disabled. Called from {}",
            Location::caller()
        );
        assert_eq!(self.versions().len(), 2);
        self.versions = &[WireVersion::V02];
        self
    }

    #[must_use]
    pub fn meta(mut self, e: IntEncoder) -> Self {
        self.geo_stream_overrides.insert("meta", e);
        self
    }
    #[must_use]
    pub fn rings(mut self, e: IntEncoder) -> Self {
        self.geo_stream_overrides.insert("rings", e);
        self
    }
    #[must_use]
    pub fn rings2(mut self, e: IntEncoder) -> Self {
        self.geo_stream_overrides.insert("rings2", e);
        self
    }
    #[must_use]
    pub fn no_rings(mut self, e: IntEncoder) -> Self {
        self.geo_stream_overrides.insert("no_rings", e);
        self
    }
    #[must_use]
    pub fn parts_ring(mut self, e: IntEncoder) -> Self {
        self.geo_stream_overrides.insert("parts_ring", e);
        self
    }
    #[must_use]
    pub fn vertex_offsets(mut self, e: IntEncoder) -> Self {
        self.geo_stream_overrides.insert("vertex_offsets", e);
        self
    }
    #[must_use]
    pub fn vertex_buffer_type(mut self, v: VertexBufferType) -> Self {
        self.vertex_buffer_type = v;
        self
    }
    #[must_use]
    pub fn tessellate(mut self) -> Self {
        self.tessellate = true;
        self
    }

    /// Tessellate, and store only the triangles, without the polygon outlines.
    /// v1 has no layout for that, so the layer is v2-only.
    #[must_use]
    #[track_caller]
    pub fn triangles_only(mut self) -> Self {
        self.tessellate = true;
        self.triangles_only = true;
        self.no_v1()
    }

    /// Write the vertices as residuals against a guess over the layer's runs, which only v2 can do.
    #[must_use]
    #[track_caller]
    pub fn predicted_vertices(mut self) -> Self {
        self.vertex_buffer_type = VertexBufferType::Predicted;
        self.no_v1()
    }

    /// Write predicted vertices whose bit stream pads to a byte before every run and point feature, which only v2 can do.
    #[must_use]
    #[track_caller]
    pub fn run_aligned(mut self) -> Self {
        self.predicted_vertices = PredictedVertices::RunAligned;
        self.predicted_vertices()
    }

    /// Force a geometry stream to be written even when its data is empty.
    ///
    /// `name` is the geometry stream name as used internally by the encoder
    /// (e.g. `"triangles_indexes"`, `"geometries"`, `"rings"`, …).
    ///
    /// Exercises decoders against present-but-empty streams, which the Java encoder
    /// used to emit. Unforced output is the baseline, so a forced fixture is written as
    /// its own `_fs`-suffixed sibling next to the unforced one rather than replacing it:
    ///
    /// ```ignore
    /// geo_varint().tessellate().geo(poly1()).write(w, "poly_tes");
    /// geo_varint().tessellate().force_empty_stream("geometries").geo(poly1()).write(w, "poly_tes_fs-rust");
    /// ```
    ///
    /// Forcing a stream that is never empty (or whose name does not match any stream) is
    /// a no-op, and the resulting duplicate bytes are reported by [`SynthWriter`]; drop the
    /// call rather than keeping a fixture that adds no coverage. Add [`Self::no_v2`] when the
    /// forced stream is only meaningful for v1.
    #[must_use]
    #[expect(
        dead_code,
        reason = "needs PR to impl that empty (but still present) property, gemetry and id streams don't cause issues"
    )]
    pub fn force_empty_stream(mut self, name: &'static str) -> Self {
        self.force_empty_streams.insert(name);
        self
    }

    /// Add a geometry, whose polygon rings must already be wound as MVT winds them.
    ///
    /// The encoder rewinds any other ring, and the z and m-values staged here would then not follow their vertices.
    #[must_use]
    #[track_caller]
    pub fn geo(mut self, geometry: impl Into<Geometry<i32>>) -> Self {
        let geometry = geometry.into();
        assert_eq!(
            wound_geometry(&geometry),
            geometry,
            "a synthetic polygon must be wound as MVT winds it"
        );
        self.geometry_items.push(geometry);
        self
    }

    #[must_use]
    #[track_caller]
    pub fn geos<T: Into<Geometry<i32>>, I: IntoIterator<Item = T>>(
        mut self,
        geometries: I,
    ) -> Self {
        for g in geometries {
            self = self.geo(g.into());
        }
        self
    }

    /// Add a bool, integer, or float property.
    ///
    /// `enc` is used for integer stream encoding; Bool and Float columns ignore it.
    #[must_use]
    pub fn add_prop(mut self, enc: IntEncoder, prop: StagedProperty) -> Self {
        self.props.push((prop, PropConfig::Scalar(enc)));
        self
    }

    /// Add a float property whose logical encoding is pinned rather than costed.
    /// Only v2 can express anything but [`FloatEncoding::None`], so v1 writes the values raw.
    #[must_use]
    pub fn add_prop_float(
        mut self,
        enc: IntEncoder,
        float_enc: FloatEncoding,
        prop: StagedProperty,
    ) -> Self {
        self.props
            .push((prop, PropConfig::Float { enc, float_enc }));
        self
    }

    /// Add an FSST-compressed string property.
    #[must_use]
    pub fn add_prop_str_fsst(
        mut self,
        sym_lengths: IntEncoder,
        dict_lengths: IntEncoder,
        prop: StagedProperty,
    ) -> Self {
        self.props.push((
            prop,
            PropConfig::StrFsst {
                sym_lengths,
                dict_lengths,
            },
        ));
        self
    }

    /// Add a Dictionary (plain dict) string property.
    #[must_use]
    pub fn add_prop_str_dict(
        mut self,
        string_lengths: IntEncoder,
        offsets: IntEncoder,
        prop: StagedProperty,
    ) -> Self {
        self.props.push((
            prop,
            PropConfig::StrDict {
                string_lengths,
                offsets,
            },
        ));
        self
    }

    /// Add a front-coded Dictionary string property.
    #[must_use]
    pub fn add_prop_str_front_dict(
        mut self,
        string_lengths: IntEncoder,
        offsets: IntEncoder,
        prop: StagedProperty,
    ) -> Self {
        self.props.push((
            prop,
            PropConfig::StrFrontDict {
                string_lengths,
                offsets,
            },
        ));
        self
    }

    /// Add an FSST + front-coded Dictionary string property.
    #[must_use]
    pub fn add_prop_str_fsst_front_dict(
        mut self,
        sym_lengths: IntEncoder,
        dict_lengths: IntEncoder,
        offsets: IntEncoder,
        prop: StagedProperty,
    ) -> Self {
        self.props.push((
            prop,
            PropConfig::StrFsstFrontDict {
                sym_lengths,
                dict_lengths,
                offsets,
            },
        ));
        self
    }

    /// Add an FSST+Dictionary string property.
    #[must_use]
    pub fn add_prop_str_fsst_dict(
        mut self,
        sym_lengths: IntEncoder,
        dict_lengths: IntEncoder,
        offsets: IntEncoder,
        prop: StagedProperty,
    ) -> Self {
        self.props.push((
            prop,
            PropConfig::StrFsstDict {
                sym_lengths,
                dict_lengths,
                offsets,
            },
        ));
        self
    }

    /// Add a vertex-scoped column, which holds one value per vertex of every feature it is not null on.
    #[must_use]
    #[track_caller]
    pub fn add_m_value(mut self, enc: IntEncoder, m_value: StagedMValue) -> Self {
        assert!(
            !self.versions().contains(&WireVersion::V01),
            "v1 does not support m-values. Called from {}",
            Location::caller()
        );
        self.m_values.push((m_value, PropConfig::Scalar(enc)));
        self
    }

    /// Add a vertex-scoped float column whose logical encoding is pinned rather than costed.
    #[must_use]
    #[track_caller]
    pub fn add_m_value_float(
        mut self,
        enc: IntEncoder,
        float_enc: FloatEncoding,
        m_value: StagedMValue,
    ) -> Self {
        assert!(
            !self.versions().contains(&WireVersion::V01),
            "v1 does not support m-values. Called from {}",
            Location::caller()
        );
        self.m_values
            .push((m_value, PropConfig::Float { enc, float_enc }));
        self
    }

    /// Add a vertex-scoped Dictionary string column.
    #[must_use]
    #[track_caller]
    pub fn add_m_value_str_dict(
        mut self,
        string_lengths: IntEncoder,
        offsets: IntEncoder,
        m_value: StagedMValue,
    ) -> Self {
        assert!(
            !self.versions().contains(&WireVersion::V01),
            "v1 does not support m-values. Called from {}",
            Location::caller()
        );
        self.m_values.push((
            m_value,
            PropConfig::StrDict {
                string_lengths,
                offsets,
            },
        ));
        self
    }

    /// Add a vertex-scoped FSST-compressed string column.
    #[must_use]
    pub fn add_m_value_str_fsst(
        mut self,
        sym_lengths: IntEncoder,
        dict_lengths: IntEncoder,
        m_value: StagedMValue,
    ) -> Self {
        self.m_values.push((
            m_value,
            PropConfig::StrFsst {
                sym_lengths,
                dict_lengths,
            },
        ));
        self
    }

    /// Add a nested column, whose values shred into a tree of nodes.
    ///
    /// v1 has nowhere to put one, so a layer with nested columns is written as v2 only.
    #[must_use]
    #[track_caller]
    pub fn add_nested(mut self, nested: StagedNested) -> Self {
        assert!(
            !self.versions().contains(&WireVersion::V01),
            "v1 does not support nested columns. Called from {}",
            Location::caller()
        );
        self.nested.push(nested);
        self
    }

    /// Pin a Dictionary string encoding for one stream set inside a nested column.
    ///
    /// `path` is the column name plus the path to the node, as
    /// [`StreamCtx::qualified`] spells it: `"tags"` for a root map's keys,
    /// `"tags{}"` for its values, `"tags.field"` for a struct field.
    #[must_use]
    #[track_caller]
    pub fn nested_str_dict(
        mut self,
        path: impl Into<String>,
        string_lengths: IntEncoder,
        offsets: IntEncoder,
    ) -> Self {
        assert!(
            !self.versions().contains(&WireVersion::V01),
            "v1 does not support nested columns. Called from {}",
            Location::caller()
        );
        self.nested_encodings.push((
            path.into(),
            PropConfig::StrDict {
                string_lengths,
                offsets,
            },
        ));
        self
    }

    /// Pin the encoding of the shape ids a nested column's root writes under [`Self::row_shapes`].
    #[must_use]
    #[track_caller]
    pub fn nested_shape_ids(mut self, column: impl Into<String>, enc: IntEncoder) -> Self {
        assert!(
            !self.versions().contains(&WireVersion::V01),
            "v1 does not support nested columns. Called from {}",
            Location::caller()
        );
        self.nested_encodings
            .push((column.into(), PropConfig::ShapeIds(enc)));
        self
    }

    /// Let a nested node code its children's structure as one shape id per row.
    ///
    /// Off by default, and only kept where it is smaller than one presence stream
    /// per struct field or one key per map entry.
    #[must_use]
    pub fn row_shapes(mut self) -> Self {
        self.row_shapes = true;
        self
    }

    /// Add a shared dictionary column.
    #[must_use]
    pub fn add_shared_dict(mut self, shared_dict: SharedDict) -> Self {
        let dict_encoding = shared_dict.dict_encoding;
        let item_encs: Vec<(String, IntEncoder)> = shared_dict
            .items
            .iter()
            .map(|(suffix, enc, _, _)| (suffix.clone(), *enc))
            .collect();
        let dict = StagedSharedDict::new(
            shared_dict.name,
            shared_dict
                .items
                .into_iter()
                .map(|(suffix, _, vals, is_optional)| {
                    let presence = if is_optional {
                        Presence::Mixed
                    } else {
                        Presence::AllPresent
                    };
                    (suffix, vals, presence)
                }),
        )
        .expect("shared dict builder should be valid");
        self.props.push((
            StagedProperty::SharedDict(dict),
            PropConfig::SharedDict {
                dict_encoding,
                item_encs,
            },
        ));
        self
    }

    /// Encode and then either verify against the reference dir (non-rust files) or write to the
    /// output dir (`-rust`-suffixed files). Delegates to [`SynthWriter::write`].
    ///
    /// One call produces exactly one fixture name, for every wire version this layer wants.
    pub fn write(&self, w: &mut SynthWriter, name: impl AsRef<str>) {
        let name = name.as_ref();
        w.write(self, [name, name]);
    }

    /// Like [`Self::write`], but names the v1 and v2 fixtures separately.
    ///
    /// For when one name would mislead: a name describing a v2-only encoding says
    /// nothing true about the v1 file holding the same data. Both files still hold
    /// the same logical features, so they share one `.json`-equivalent expectation.
    pub fn write_per_version(&self, w: &mut SynthWriter, v1_name: &str, v2_name: &str) {
        w.write(self, [v1_name, v2_name]);
    }

    #[must_use]
    pub fn extent(mut self, extent: u32) -> Self {
        self.extent = Some(extent);
        self
    }

    /// Give every vertex a z on a grid of `10^exponent` m, in the order the geometries store them.
    /// v1 vertices are (x, y) pairs, so the layer is v2-only.
    #[must_use]
    #[track_caller]
    pub fn z(mut self, exponent: i8, z: Vec<i32>) -> Self {
        let step = ZStep::new(exponent).expect("a z step in range");
        self.z = Some((step.into(), z));
        self.versions = &[WireVersion::V02];
        self
    }

    /// Add one feature per mesh, their z on a grid of `10^exponent` m.
    /// v1 vertices are (x, y) pairs, so the layer is v2-only.
    #[must_use]
    #[track_caller]
    pub fn meshes(mut self, exponent: i8, meshes: impl IntoIterator<Item = Mesh>) -> Self {
        let step = ZStep::new(exponent).expect("a z step in range");
        self.meshes.extend(meshes);
        let z = self
            .meshes
            .iter()
            .flat_map(|m| m.vertices.iter().map(|v| v[2]));
        self.z = Some((step.into(), z.collect()));
        self.versions = &[WireVersion::V02];
        self
    }

    /// Measure the z set by [`Self::z`] or [`Self::meshes`] from `mode` instead of mean sea level.
    #[must_use]
    #[track_caller]
    pub fn height_mode(mut self, mode: HeightMode) -> Self {
        let (axis, _) = self.z.as_mut().expect("height_mode after z");
        axis.mode = mode;
        self
    }

    /// Set feature IDs with explicit encoding.
    #[must_use]
    pub fn ids(mut self, ids: StagedId, int_enc: IntEncoder) -> Self {
        self.ids = Some((ids, int_enc));
        self
    }

    pub fn open_new(path: &Path) -> io::Result<File> {
        OpenOptions::new().write(true).create_new(true).open(path)
    }

    pub fn encode_to_bytes(self, wire_version: WireVersion) -> SynthResult<Vec<u8>> {
        let Self {
            default_geo_enc,
            geo_stream_overrides,
            vertex_buffer_type,
            tessellate,
            triangles_only,
            predicted_vertices,
            force_empty_streams,
            geometry_items,
            props,
            m_values,
            nested,
            nested_encodings,
            row_shapes,
            extent,
            ids,
            z,
            meshes,
            versions: _,
        } = self;

        let enc_cfg = EncoderConfig::from_profile(Profile::Native(Network::Cellular4G))
            .with_tessellation(if tessellate {
                Tessellation::Always
            } else {
                Tessellation::Off
            })
            .with_triangles_only(triangles_only)
            .with_row_shapes(row_shapes)
            .with_predicted_vertices(predicted_vertices)
            .with_wire_version(wire_version);

        let mut geometry = if !meshes.is_empty() {
            GeometryValues::new_meshes()
        } else if tessellate {
            GeometryValues::new_tessellated()
        } else {
            GeometryValues::default()
        };
        for geom in &geometry_items {
            geometry.push_geom(geom);
        }
        for mesh in &meshes {
            let xy = mesh.vertices.iter().map(|&[x, y, _]| Coord { x, y });
            geometry.push_mesh(xy, &mesh.triangles);
        }
        if let Some((axis, z)) = z {
            geometry.add_z(axis, &z)?;
        }

        let (id, id_int_enc) = match ids {
            Some((ids, int_enc)) => (ids, Some(int_enc)),
            None => (StagedId::None, None),
        };

        // Build name->PropConfig map for the ExplicitEncoder callbacks.
        let prop_map: HashMap<String, PropConfig> = props
            .iter()
            .map(|(p, c)| (p.name().to_string(), c.clone()))
            .chain(
                m_values
                    .iter()
                    .map(|(m, c)| (m.name().to_string(), c.clone())),
            )
            .chain(nested_encodings)
            .collect();

        let cfg = ExplicitEncoder {
            vertex_buffer_type,
            force_stream: Box::new(move |ctx: &StreamCtx<'_>| {
                ctx.kind == ColumnKind::Geometry && force_empty_streams.contains(ctx.name)
            }),
            get_int_encoder: {
                let prop_map = prop_map.clone();
                Box::new(move |ctx: &StreamCtx<'_>| match ctx.kind {
                    ColumnKind::Id => id_int_enc.unwrap_or_else(IntEncoder::varint),
                    ColumnKind::Geometry => geo_stream_overrides
                        .get(ctx.name)
                        .copied()
                        .unwrap_or(default_geo_enc),
                    ColumnKind::Property => prop_map
                        .get(ctx.name)
                        .map_or_else(IntEncoder::varint, |c| c.int_enc_for_stream_ctx(ctx)),
                })
            },
            get_str_encoding: {
                let prop_map = prop_map.clone();
                Box::new(move |name: &str| {
                    prop_map
                        .get(name)
                        .map_or(StrEncoding::Plain, PropConfig::str_encoding)
                })
            },
            get_float_encoding: {
                Box::new(move |name: &str| {
                    prop_map
                        .get(name)
                        .map_or(FloatEncoding::None, PropConfig::float_encoding)
                })
            },
        };

        let mut codecs = Codecs::default();
        StagedLayer::with_nested(
            "layer1",
            extent.unwrap_or(DEFAULT_EXTENT),
            id,
            geometry,
            props.into_iter().map(|(p, _)| p).collect(),
            m_values.into_iter().map(|(m, _)| m).collect(),
            nested,
        )?
        .encode_into(Encoder::with_explicit(enc_cfg, cfg), &mut codecs)?
        .into_layer_bytes()
        .map_err(SynthErr::Mlt)
    }

    pub(crate) fn versions(&self) -> &'static [WireVersion] {
        self.versions
    }
}

/// Builder for a shared dictionary struct column with multiple string sub-properties.
pub struct SharedDict {
    name: String,
    dict_encoding: StrEncoding,
    /// `(suffix, encoder, values, is_optional)`
    items: Vec<(String, IntEncoder, Vec<Option<String>>, bool)>,
}

impl SharedDict {
    /// Create a new shared dictionary builder.
    ///
    /// # Arguments
    /// * `name` - The name for the property (e.g., `"name:"` for `"name:de"`, `"name:en"`).
    /// * `dict_encoding` - The string encoding for the shared dictionary corpus (plain or FSST).
    #[must_use]
    pub fn new(name: impl Into<String>, dict_encoding: StrEncoding) -> Self {
        Self {
            name: name.into(),
            dict_encoding,
            items: vec![],
        }
    }

    /// Add a non-optional child column (no presence stream will be written).
    #[must_use]
    pub fn col<S: Into<String>>(
        mut self,
        suffix: impl Into<String>,
        offsets: IntEncoder,
        values: impl IntoIterator<Item = S>,
    ) -> Self {
        self.items.push((
            suffix.into(),
            offsets,
            values.into_iter().map(|v| Some(v.into())).collect(),
            false,
        ));
        self
    }

    /// Add an optional child column (a presence stream is always written).
    #[must_use]
    pub fn opt(
        mut self,
        suffix: impl Into<String>,
        offsets: IntEncoder,
        values: impl IntoIterator<Item = Option<String>>,
    ) -> Self {
        self.items
            .push((suffix.into(), offsets, values.into_iter().collect(), true));
        self
    }
}

/// Morton (Z-order) curve: de-interleave index bits into x/y (even/odd bits).
/// Produces a 4×4 complete Morton block (16 points, scale 8).
pub fn morton_curve() -> Vec<Coord<i32>> {
    let num_points = 16usize;
    let scale = 8_i32;
    let morton_bits = 4u32;
    let mut curve = Vec::with_capacity(num_points);
    for i in 0..num_points {
        let i = i32::try_from(i).unwrap();
        let mut x = 0_i32;
        let mut y = 0_i32;
        for b in 0..morton_bits {
            x |= ((i >> (2 * b)) & 1) << b;
            y |= ((i >> (2 * b + 1)) & 1) << b;
        }
        curve.push(crate::c(x * scale, y * scale));
    }
    curve
}
