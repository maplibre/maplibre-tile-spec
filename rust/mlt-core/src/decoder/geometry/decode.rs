use usize_cast::IntoUsize as _;

use crate::codecs::varint::parse_varint;
use crate::decoder::stream::header01;
use crate::decoder::{
    DictionaryType, GeoTypes, GeometryLayout, GeometryType, GeometryValues, IndexBase, IntEncoding,
    LengthType, Levels, OffsetType, RawGeometry, RawStream, StreamMeta, StreamType, ValueKind,
    decode_topology,
};
#[cfg(feature = "unstable-v2")]
use crate::decoder::{LogicalEncoding, VertexLogical};
#[cfg(feature = "unstable-v2")]
use crate::decoder::{point_features, vertex_runs};
use crate::errors::AsMltError as _;
use crate::utils::SetOptionOnce as _;
use crate::{Decode, Decoder, MltError, MltResult, Parser};

pub fn decode_geometry_types(
    types: GeoTypes<'_>,
    dec: &mut Decoder,
) -> MltResult<Vec<GeometryType>> {
    let stream = match types {
        GeoTypes::Stream(stream) => stream,
        #[cfg(feature = "unstable-v2")]
        GeoTypes::Uniform {
            geometry_type,
            feature_count,
        } => {
            let mut vector_types = dec.alloc(feature_count.into_usize())?;
            vector_types.resize(feature_count.into_usize(), geometry_type);
            return Ok(vector_types);
        }
    };
    // TODO: simplify this, e.g. use u8 or even GeometryType directly rather than going via Vec<u32>
    let vector_types: Vec<u32> = stream.decode_ints::<u32>(dec)?;
    let vector_types: Vec<GeometryType> = vector_types
        .into_iter()
        .enumerate()
        .map::<MltResult<GeometryType>, _>(|(index, v)| {
            #[cfg(not(feature = "unstable-v2"))]
            let _ = index;
            let geometry_type: GeometryType = u8::try_from(v)?.try_into()?;
            #[cfg(feature = "unstable-v2")]
            if geometry_type.is_mesh() {
                return Err(MltError::MeshInTypesStream(index));
            }
            Ok(geometry_type)
        })
        .collect::<Result<_, _>>()?;
    Ok(vector_types)
}

/// Reject a v1 feature whose geometry type needs a length stream the column does not have.
/// A multi geometry of length 0 reaches no stream below its geometry length.
fn check_v1_topology(
    types: &[GeometryType],
    geometries: Option<&[u32]>,
    parts: bool,
    rings: bool,
) -> MltResult<()> {
    let mut lengths = geometries.unwrap_or_default().iter();
    for (index, &geometry_type) in types.iter().enumerate() {
        if geometry_type.is_multi() {
            if geometries.is_none() {
                return Err(MltError::NoGeometryOffsets(index, geometry_type));
            }
            if lengths.next() == Some(&0) {
                continue;
            }
        }
        if (geometry_type.is_linestring() || geometry_type.is_polygon()) && !parts {
            return Err(MltError::NoPartOffsets(index, geometry_type));
        }
        if geometry_type.is_polygon() && !rings {
            return Err(MltError::NoRingOffsets(index, geometry_type));
        }
    }
    Ok(())
}

/// Turn one triangle count per polygon feature into offsets, starting at `0`.
fn decode_triangle_offsets(lengths: &[u32], dec: &mut Decoder) -> MltResult<Vec<u32>> {
    let alloc_size = lengths.len().checked_add(1).or_overflow()?;
    let mut offsets = dec.alloc(alloc_size)?;
    offsets.push(0);
    let mut total = 0_u32;
    for &len in lengths {
        total = total.checked_add(len).or_overflow()?;
        offsets.push(total);
    }
    Ok(offsets)
}

/// Check a `Meshes` section: one run of `(x, y, z)` vertices per feature as the geo lengths
/// say, and triangles that name only vertices of their own feature's run.
#[cfg(feature = "unstable-v2")]
fn check_meshes(
    runs: Option<&[u32]>,
    triangle_offsets: Option<&[u32]>,
    indices: Option<&[u32]>,
    vertices: Option<&[i32]>,
) -> MltResult<()> {
    let runs = runs.unwrap_or(&[0]);
    let vertex_count = vertices.map_or(0, |v| v.len() / 3);
    let expected = runs.last().map_or(0, |&end| end.into_usize());
    if expected != vertex_count {
        return Err(MltError::MeshVertexCountMismatch {
            expected,
            actual: vertex_count,
        });
    }
    let triangle_offsets = triangle_offsets.unwrap_or(&[0]);
    if triangle_offsets.len() != runs.len() {
        return Err(MltError::MalformedTriangles(
            "a Meshes layer needs one triangle length per feature",
        ));
    }
    let indices = indices.unwrap_or(&[]);
    for (feature, (&[start, end], &[lo, hi])) in runs
        .array_windows()
        .zip(triangle_offsets.array_windows())
        .enumerate()
    {
        let (start, end) = (start.into_usize(), end.into_usize());
        let corners = indices
            .get(lo.into_usize().saturating_mul(3)..hi.into_usize().saturating_mul(3))
            .ok_or(MltError::MalformedTriangles(
                "triangle lengths do not sum to the symbol count",
            ))?;
        if let Some(&vertex) = corners
            .iter()
            .find(|&&v| !(start..end).contains(&v.into_usize()))
        {
            return Err(MltError::MeshTriangleOutsideRun {
                feature,
                vertex,
                start,
                end,
            });
        }
    }
    Ok(())
}

/// Decode the vertex stream once the topology `levels` is known, since predicted vertices are guessed over its runs.
#[cfg_attr(
    not(feature = "unstable-v2"),
    expect(unused_variables, reason = "only predicted vertices read the topology")
)]
fn decode_vertex_stream(
    stream: RawStream<'_>,
    types: &[GeometryType],
    levels: &Levels,
    dictionary: bool,
    dec: &mut Decoder,
) -> MltResult<Vec<i32>> {
    #[cfg(feature = "unstable-v2")]
    {
        use crate::codecs::predicted;

        let components = match stream.meta.encoding.logical {
            LogicalEncoding::Vertex(VertexLogical::Predicted) => Some(2_u32),
            LogicalEncoding::Vertex(VertexLogical::PredictedXyz(_)) => Some(3),
            LogicalEncoding::Int(_)
            | LogicalEncoding::Bool(_)
            | LogicalEncoding::Float(_)
            | LogicalEncoding::Vertex(_) => None,
        };
        if let Some(components) = components {
            if dictionary {
                return Err(MltError::UnsupportedLogicalEncoding(
                    stream.meta.encoding.logical,
                    "a vertex dictionary",
                ));
            }
            let words = stream.meta.num_words()?;
            if !words.is_multiple_of(components) {
                return Err(MltError::MalformedPredictedVertices(if components == 2 {
                    "odd vertex word count"
                } else {
                    "vertex word count is not a multiple of three"
                }));
            }
            let runs = vertex_runs(types, levels, dec)?;
            let point_features = if predicted::header(stream.data)?.run_aligned {
                point_features(types, levels, dec)?
            } else {
                Vec::new()
            };
            let count = words / components;
            return if components == 2 {
                predicted::decode::<2>(stream.data, &runs, &point_features, count, dec)
            } else {
                predicted::decode::<3>(stream.data, &runs, &point_features, count, dec)
            };
        }
    }
    stream.decode_ints::<i32>(dec)
}

impl<'a> RawGeometry<'a> {
    /// Parse encoded geometry from bytes (expects varint stream count + streams).
    /// Reserves decoded memory against the parser's budget.
    pub fn from_bytes(input: &'a [u8], parser: &mut Parser) -> crate::MltRefResult<'a, Self> {
        let (input, stream_count) = parse_varint::<u32>(input)?;
        let stream_count = stream_count.into_usize();
        if stream_count == 0 {
            return Ok((
                input,
                Self {
                    types: GeoTypes::Stream(RawStream::new(
                        StreamMeta::new(
                            StreamType::Data(DictionaryType::None),
                            IntEncoding::none(ValueKind::Int),
                            0,
                        ),
                        &[],
                    )),
                    index_base: IndexBase::Feature,
                    items: Vec::new(),
                },
            ));
        }

        let (input, meta) = header01::parse_stream(input, ValueKind::Int, parser)?;
        // Safety: stream_count is validated != 0
        let (input, items) =
            header01::parse_multiple_streams(input, stream_count - 1, ValueKind::Int, parser)?;

        Ok((
            input,
            Self {
                types: GeoTypes::Stream(meta),
                index_base: IndexBase::Feature,
                items,
            },
        ))
    }
}

impl Decode<GeometryValues> for RawGeometry<'_> {
    /// Decode into [`GeometryValues`], charging `dec` before each `Vec<T>`
    /// allocation.  All streams carry `num_values` in their metadata so every
    /// charge is pre-hoc.
    #[hotpath::measure]
    fn decode(self, dec: &mut Decoder) -> MltResult<GeometryValues> {
        let RawGeometry {
            types,
            index_base,
            items,
        } = self;
        #[cfg(feature = "unstable-v2")]
        let meshes = matches!(
            types,
            GeoTypes::Uniform {
                geometry_type: GeometryType::Mesh,
                ..
            }
        );
        let vector_types = decode_geometry_types(types, dec)?;
        let mut geometry_offsets: Option<Vec<u32>> = None;
        let mut part_offsets: Option<Vec<u32>> = None;
        let mut ring_offsets: Option<Vec<u32>> = None;
        let mut vertex_offsets: Option<Vec<u32>> = None;
        let mut index_buffer: Option<Vec<u32>> = None;
        let mut triangles: Option<Vec<u32>> = None;
        let mut vertex_stream: Option<RawStream<'_>> = None;
        #[cfg(feature = "unstable-v2")]
        let mut z_axis = None;
        #[cfg(feature = "unstable-v2")]
        let mut tree_symbols: Option<Vec<u32>> = None;
        #[cfg(feature = "unstable-v2")]
        let mut tree_cycles: Option<Vec<u32>> = None;

        for stream in items {
            match stream.meta.stream_type {
                StreamType::Present => {}
                StreamType::Data(v) => match v {
                    DictionaryType::Vertex | DictionaryType::Morton => {
                        #[cfg(feature = "unstable-v2")]
                        if let LogicalEncoding::Vertex(VertexLogical::PredictedXyz(step)) =
                            stream.meta.encoding.logical
                        {
                            z_axis = Some(step);
                        }
                        vertex_stream.set_once(stream)?;
                    }
                    DictionaryType::None
                    | DictionaryType::Single
                    | DictionaryType::Shared
                    | DictionaryType::Fsst => {
                        Err(MltError::UnexpectedStreamType(stream.meta.stream_type))?;
                    }
                },
                StreamType::Offset(v) => {
                    let target = match v {
                        OffsetType::Vertex => &mut vertex_offsets,
                        OffsetType::Index => &mut index_buffer,
                        #[cfg(feature = "unstable-v2")]
                        OffsetType::TreeSymbols if index_base == IndexBase::Layer => {
                            &mut tree_symbols
                        }
                        #[cfg(feature = "unstable-v2")]
                        OffsetType::TreeCycles if index_base == IndexBase::Layer => {
                            &mut tree_cycles
                        }
                        #[cfg(feature = "unstable-v2")]
                        OffsetType::TreeSymbols | OffsetType::TreeCycles => {
                            Err(MltError::UnexpectedStreamType(stream.meta.stream_type))?
                        }
                        OffsetType::String | OffsetType::Key => {
                            Err(MltError::UnexpectedStreamType(stream.meta.stream_type))?
                        }
                    };
                    target.set_once(stream.decode_ints::<u32>(dec)?)?;
                }
                StreamType::Length(v) => {
                    let target = match v {
                        LengthType::Geometries => &mut geometry_offsets,
                        LengthType::Parts => &mut part_offsets,
                        LengthType::Rings => &mut ring_offsets,
                        LengthType::Triangles => &mut triangles,
                        LengthType::VarBinary | LengthType::Symbol | LengthType::Dictionary => {
                            Err(MltError::UnexpectedStreamType(stream.meta.stream_type))?
                        }
                        #[cfg(feature = "unstable-v2")]
                        LengthType::Nested => {
                            Err(MltError::UnexpectedStreamType(stream.meta.stream_type))?
                        }
                    };
                    target.set_once(stream.decode_ints::<u32>(dec)?)?;
                }
            }
        }

        if vertex_offsets.is_none()
            && vertex_stream.as_ref().map(|s| s.meta.stream_type)
                == Some(StreamType::Data(DictionaryType::Morton))
        {
            return Err(MltError::MortonDictionaryWithoutOffsets);
        }
        #[cfg(feature = "unstable-v2")]
        if meshes {
            if z_axis.is_none() {
                return Err(MltError::MeshWithoutZ);
            }
            let lengths = geometry_offsets.as_ref().map_or(0, Vec::len);
            if lengths != vector_types.len() {
                return Err(MltError::MeshGeoLengthCount {
                    expected: vector_types.len(),
                    actual: lengths,
                });
            }
        }
        #[cfg(feature = "unstable-v2")]
        let tree_cycles = match (tree_symbols, tree_cycles) {
            (None, None) => None,
            (Some(symbols), Some(cycles)) => {
                index_buffer.set_once(crate::codecs::tri::decode_trees(&symbols, &cycles, dec)?)?;
                Some(cycles)
            }
            _ => Err(MltError::MalformedTriangles(
                "tree symbols and cycles come as a pair",
            ))?,
        };

        if index_base == IndexBase::Feature {
            check_v1_topology(
                &vector_types,
                geometry_offsets.as_deref(),
                part_offsets.is_some(),
                ring_offsets.is_some(),
            )?;
        }
        if triangles.is_some() != index_buffer.is_some() {
            return Err(MltError::UnpairedTriangleStreams);
        }
        let layout = if index_buffer.is_some() {
            GeometryLayout::Tessellated
        } else {
            GeometryLayout::Plain
        };
        #[cfg(feature = "unstable-v2")]
        let layout = if meshes {
            GeometryLayout::Meshes
        } else {
            layout
        };
        if layout == GeometryLayout::Tessellated && part_offsets.is_none() {
            if index_base == IndexBase::Feature {
                return Err(MltError::NotImplemented(
                    "v1 triangles without outline topology",
                ));
            }
            if let Some((index, &geom_type)) = vector_types
                .iter()
                .enumerate()
                .find(|(_, t)| !t.is_polygon())
            {
                return Err(MltError::NonPolygonWithoutOutlines(index, geom_type));
            }
        }

        let levels = decode_topology(
            &vector_types,
            Levels {
                geometries: geometry_offsets,
                parts: part_offsets,
                rings: ring_offsets,
            },
            dec,
        )?;
        let mut vertices = vertex_stream
            .map(|stream| {
                decode_vertex_stream(
                    stream,
                    &vector_types,
                    &levels,
                    vertex_offsets.is_some(),
                    dec,
                )
            })
            .transpose()?;
        let Levels {
            geometries: geometry_offsets,
            parts: part_offsets,
            rings: ring_offsets,
        } = levels;
        let triangle_offsets = triangles
            .map(|lengths| decode_triangle_offsets(&lengths, dec))
            .transpose()?;
        if index_base == IndexBase::Feature
            && let (Some(&triangles), Some(indices)) = (
                triangle_offsets.as_ref().and_then(|o| o.last()),
                index_buffer.as_ref(),
            )
            && u64::from(triangles) * 3 != indices.len() as u64
        {
            return Err(MltError::TriangleIndexCount {
                triangles,
                indices: indices.len(),
            });
        }
        #[cfg(feature = "unstable-v2")]
        if let Some(cycles) = &tree_cycles {
            let triangles = index_buffer.as_ref().map_or(0, |b| b.len() / 3);
            let total = triangle_offsets.as_ref().and_then(|o| o.last()).copied();
            if total.map_or(0, u32::into_usize) != triangles {
                return Err(MltError::MalformedTriangles(
                    "triangle lengths do not sum to the symbol count",
                ));
            }
            let stride = if z_axis.is_some() { 3 } else { 2 };
            let vertex_count = vertices.as_ref().map_or(0, |v| v.len() / stride);
            if let Some(&idx) = cycles.iter().find(|&&i| i.into_usize() >= vertex_count) {
                return Err(MltError::TreeVertexOutOfBounds(idx, vertex_count));
            }
        }
        #[cfg(feature = "unstable-v2")]
        if meshes {
            check_meshes(
                geometry_offsets.as_deref(),
                triangle_offsets.as_deref(),
                index_buffer.as_deref(),
                vertices.as_deref(),
            )?;
        }

        // Expand vertex dictionary:
        // If a vertex offset stream was present,
        // - `vertices` holds only the unique dictionary entries and
        // - `vertex_offsets` holds per-vertex indices into it.
        //
        // Expand them into a single flat (x, y) or (x, y, z) sequence so that `GeometryValues`
        // always represents fully decoded data, regardless of the encoding that was used.
        #[cfg(feature = "unstable-v2")]
        let stride = if z_axis.is_some() { 3 } else { 2 };
        #[cfg(not(feature = "unstable-v2"))]
        let stride = 2;
        if let Some(offsets) = vertex_offsets.take()
            && let Some(dict) = vertices.as_deref()
        {
            dec.consume_items::<i32>(offsets.len().saturating_mul(stride))?;
            // SAFETY:
            // Check before multiplying: i < dict_vertex_count guarantees
            // i * stride + stride - 1 < dict.len() with no risk of overflow, because
            // Rust limits Vec::len() to isize::MAX, so
            // dict_vertex_count <= isize::MAX / stride, meaning
            // i * stride + stride - 1 <= isize::MAX < usize::MAX.
            let dict_vertex_count = dict.len() / stride;
            let mut expanded = Vec::with_capacity(offsets.len() * stride);
            for &idx in &offsets {
                let i = idx.into_usize();
                if i >= dict_vertex_count {
                    return Err(MltError::DictIndexOutOfBounds(idx, dict_vertex_count));
                }
                expanded.extend_from_slice(&dict[i * stride..(i + 1) * stride]);
            }
            vertices = Some(expanded);
        }

        let vertex_count = vertices.as_ref().map_or(0, |v| v.len() / stride);
        let deepest = [&ring_offsets, &part_offsets, &geometry_offsets]
            .into_iter()
            .find_map(|level| level.as_deref());
        match deepest {
            Some(level) => {
                if let Some(&end) = level.last()
                    && end.into_usize() != vertex_count
                {
                    return Err(MltError::OffsetsPastVertices {
                        end: end.into_usize(),
                        count: vertex_count,
                    });
                }
            }
            None if triangle_offsets.is_none() && vertex_count != vector_types.len() => {
                return Err(MltError::PointVertexCount {
                    features: vector_types.len(),
                    count: vertex_count,
                });
            }
            None => {}
        }

        let mut values = GeometryValues {
            vector_types,
            geometry_offsets,
            part_offsets,
            ring_offsets,
            index_buffer,
            triangle_offsets,
            vertices,
            #[cfg(feature = "unstable-v2")]
            z_axis,
            layout,
        };
        if index_base == IndexBase::Feature {
            values.rebase_indices_to_layer()?;
        }
        Ok(values)
    }
}

#[cfg(all(
    test,
    feature = "decoding",
    feature = "full-encoding",
    feature = "unstable-v2"
))]
mod tests {
    use super::*;

    /// Two meshes of 3 and 2 vertices, `(x, y, z)` each.
    const VERTICES: [i32; 15] = [0; 15];
    const RUNS: [u32; 3] = [0, 3, 5];

    #[test]
    fn meshes_whose_triangles_stay_in_their_runs_pass() {
        let triangles = [0, 1, 2, 3, 4, 4];
        check_meshes(
            Some(&RUNS),
            Some(&[0, 1, 2]),
            Some(&triangles),
            Some(&VERTICES),
        )
        .unwrap();
    }

    #[rstest::rstest]
    #[case::fewer_vertices(&[0; 12], 4)]
    #[case::more_vertices(&[0; 18], 6)]
    fn the_geo_lengths_must_cover_the_vertex_stream(
        #[case] vertices: &[i32],
        #[case] actual: usize,
    ) {
        let err = check_meshes(Some(&RUNS), Some(&[0, 0, 0]), None, Some(vertices)).unwrap_err();
        assert!(
            matches!(err, MltError::MeshVertexCountMismatch { expected: 5, actual: a } if a == actual),
            "{err:?}"
        );
    }

    #[test]
    fn every_feature_needs_a_triangle_length() {
        let err = check_meshes(Some(&RUNS), Some(&[0, 0]), None, Some(&VERTICES)).unwrap_err();
        assert!(matches!(err, MltError::MalformedTriangles(_)), "{err:?}");
    }

    #[rstest::rstest]
    #[case::into_the_next_feature(&[0, 1, 3], 0, 3)]
    #[case::into_the_previous_feature(&[0, 1, 2, 3, 4, 2], 1, 2)]
    #[case::past_the_last_vertex(&[0, 1, 2, 3, 4, 5], 1, 5)]
    fn a_triangle_naming_another_features_vertex_is_rejected(
        #[case] triangles: &[u32],
        #[case] feature: usize,
        #[case] vertex: u32,
    ) {
        let offsets = [0, 1, u32::try_from(triangles.len() / 3).unwrap()];
        let err = check_meshes(
            Some(&RUNS),
            Some(&offsets),
            Some(triangles),
            Some(&VERTICES),
        )
        .unwrap_err();
        assert!(
            matches!(err, MltError::MeshTriangleOutsideRun { feature: f, vertex: v, .. } if f == feature && v == vertex),
            "{err:?}"
        );
    }

    #[test]
    fn a_types_stream_cannot_name_a_mesh() {
        let types: Vec<u8> = [0_u32, 6, 1].iter().flat_map(|t| t.to_le_bytes()).collect();
        let stream = RawStream::new(
            StreamMeta::new(
                StreamType::Data(DictionaryType::None),
                IntEncoding::none(ValueKind::Int),
                3,
            ),
            &types,
        );
        let err =
            decode_geometry_types(GeoTypes::Stream(stream), &mut Decoder::default()).unwrap_err();
        assert!(matches!(err, MltError::MeshInTypesStream(1)), "{err:?}");
    }
}
