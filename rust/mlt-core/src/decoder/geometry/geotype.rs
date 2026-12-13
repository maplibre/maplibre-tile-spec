use std::ops::Range;

use geo_types::{
    Coord, Geometry, LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon,
};
use usize_cast::IntoUsize as _;

#[cfg(all(feature = "unstable-v2", feature = "decoding"))]
use crate::Decoder;
use crate::MltError::{
    GeometryIndexOutOfBounds, GeometryOutOfBounds, GeometryVertexOutOfBounds, NoGeometryOffsets,
    NoPartOffsets, NoRingOffsets, PolygonWithoutRings,
};
#[cfg(feature = "unstable-v2")]
use crate::MltError::{ZAlreadySet, ZVertexCountMismatch};
use crate::MltResult;
use crate::decoder::{GeometryLayout, GeometryType, GeometryValues};
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::errors::AsMltError as _;
#[cfg(feature = "unstable-v2")]
use crate::tile::{MValueScope, ZAxis};

impl GeometryType {
    /// Whether this is a mesh, which only a v2 layer holds.
    #[must_use]
    #[cfg_attr(
        not(feature = "unstable-v2"),
        expect(clippy::unused_self, reason = "only v2 has meshes")
    )]
    pub fn is_mesh(self) -> bool {
        #[cfg(feature = "unstable-v2")]
        return self == Self::Mesh;
        #[cfg(not(feature = "unstable-v2"))]
        false
    }
    #[must_use]
    pub fn is_polygon(self) -> bool {
        matches!(self, Self::Polygon | Self::MultiPolygon)
    }
    #[must_use]
    pub fn is_linestring(self) -> bool {
        matches!(self, Self::LineString | Self::MultiLineString)
    }
    #[must_use]
    pub fn is_multi(self) -> bool {
        matches!(
            self,
            Self::MultiPoint | Self::MultiLineString | Self::MultiPolygon
        )
    }
}

/// An offset level a geometry only needs when it addresses something in it.
fn require<'a>(
    level: Option<&'a [u32]>,
    range: &Range<usize>,
    missing: impl FnOnce() -> crate::MltError,
) -> MltResult<&'a [u32]> {
    match level {
        Some(level) => Ok(level),
        None if range.is_empty() => Ok(&[]),
        None => Err(missing()),
    }
}

/// Run `fill` on the `T` that `out` holds, or on `empty()` when it holds another variant.
fn reuse<T>(
    out: &mut Geometry<i32>,
    empty: fn() -> T,
    fill: impl FnOnce(&mut T) -> MltResult<()>,
) -> MltResult<()>
where
    T: TryFrom<Geometry<i32>> + Into<Geometry<i32>>,
{
    let taken = std::mem::replace(out, Geometry::Point(Point(Coord { x: 0, y: 0 })));
    let mut payload = T::try_from(taken).unwrap_or_else(|_| empty());
    let result = fill(&mut payload);
    *out = payload.into();
    result
}

fn empty_line() -> LineString<i32> {
    LineString(Vec::new())
}

fn empty_polygon() -> Polygon<i32> {
    Polygon::new(empty_line(), Vec::new())
}

fn empty_multi_point() -> MultiPoint<i32> {
    MultiPoint(Vec::new())
}

fn empty_multi_line() -> MultiLineString<i32> {
    MultiLineString(Vec::new())
}

fn empty_multi_polygon() -> MultiPolygon<i32> {
    MultiPolygon(Vec::new())
}

/// Refill `items` with one entry per `ids`, reusing the entries already there.
fn refill<T, I: ExactSizeIterator>(
    items: &mut Vec<T>,
    ids: I,
    empty: fn() -> T,
    mut fill: impl FnMut(&mut T, I::Item) -> MltResult<()>,
) -> MltResult<()> {
    items.truncate(ids.len());
    items.reserve(ids.len() - items.len());
    for (slot, id) in ids.enumerate() {
        if slot == items.len() {
            items.push(empty());
        }
        fill(&mut items[slot], id)?;
    }
    Ok(())
}

/// The vertices a feature's z run over: a range of the layer's, or the triangle corners of a triangles-only feature.
#[cfg(feature = "unstable-v2")]
enum ZVertices<'a> {
    Range(Range<usize>),
    Corners(std::slice::Iter<'a, u32>),
}

#[cfg(feature = "unstable-v2")]
impl Iterator for ZVertices<'_> {
    type Item = usize;

    fn next(&mut self) -> Option<usize> {
        match self {
            Self::Range(r) => r.next(),
            Self::Corners(c) => c.next().map(|&i| i.into_usize()),
        }
    }

    fn size_hint(&self) -> (usize, Option<usize>) {
        match self {
            Self::Range(r) => r.size_hint(),
            Self::Corners(c) => c.size_hint(),
        }
    }
}

#[cfg(feature = "unstable-v2")]
impl ExactSizeIterator for ZVertices<'_> {}

impl GeometryValues {
    #[must_use]
    pub fn feature_count(&self) -> usize {
        self.vector_types.len()
    }

    /// What the triangle columns hold.
    #[must_use]
    pub fn layout(&self) -> GeometryLayout {
        self.layout
    }

    /// Whether the layer stores its polygons' triangles and no outlines to walk.
    pub(crate) fn triangles_only(&self) -> bool {
        self.layout == GeometryLayout::Tessellated && self.part_offsets.is_none()
    }

    /// How many values feature `index` owns in an m-value column of `scope`: one per vertex,
    /// or one per triangle of a mesh.
    #[cfg(feature = "unstable-v2")]
    pub fn value_count(&self, index: usize, scope: MValueScope) -> MltResult<usize> {
        match scope {
            MValueScope::Vertex => self.vertex_count(index),
            MValueScope::Triangle => Ok(self.mesh_triangles(index)?.map_or(0, <[_]>::len)),
        }
    }

    /// Geometry types for each feature, in insertion order.
    #[must_use]
    pub fn vector_types(&self) -> &[GeometryType] {
        &self.vector_types
    }

    /// Cumulative offsets into `part_offsets` for multi-geometry types.
    /// `None` when no multi-geometry features are present.
    #[must_use]
    pub fn geometry_offsets(&self) -> Option<&[u32]> {
        self.geometry_offsets.as_deref()
    }

    /// Cumulative offsets into `ring_offsets` (or directly into `vertices`
    /// for `LineString` layers without rings).
    /// `None` for pure `Point` layers.
    #[must_use]
    pub fn part_offsets(&self) -> Option<&[u32]> {
        self.part_offsets.as_deref()
    }

    /// Cumulative offsets into the vertex buffer (counting whole vertices).
    /// `None` when no ring-level indirection is needed.
    #[must_use]
    pub fn ring_offsets(&self) -> Option<&[u32]> {
        self.ring_offsets.as_deref()
    }

    /// Triangle index buffer, three indices per triangle: the Earcut triangles of each polygon, or
    /// the triangles of each mesh, as [`Self::layout`] says.
    /// Each index names a vertex of the whole layer, so the buffer can go to a GPU as is.
    /// `None` for a [`GeometryLayout::Plain`] layer.
    #[must_use]
    pub fn index_buffer(&self) -> Option<&[u32]> {
        self.index_buffer.as_deref()
    }

    /// Cumulative triangle counts, starting at `0`: one run per polygon feature of a
    /// [`GeometryLayout::Tessellated`] layer, or per feature of a Meshes layer.
    /// `None` for a [`GeometryLayout::Plain`] layer.
    #[must_use]
    pub fn triangle_offsets(&self) -> Option<&[u32]> {
        self.triangle_offsets.as_deref()
    }

    /// The index and vertex range of every polygon feature, which a v1 triangle index counts from.
    #[cfg(any(feature = "decoding", feature = "simple-encoding"))]
    fn polygon_vertex_ranges(&self) -> impl Iterator<Item = MltResult<(usize, Range<usize>)>> {
        self.vector_types
            .iter()
            .enumerate()
            .filter(|(_, t)| t.is_polygon())
            .map(|(index, _)| Ok((index, self.vertex_range(index)?)))
    }

    /// Replace each polygon feature's triangle indices with `shift(feature, index, feature_vertices)`.
    #[cfg(any(feature = "decoding", feature = "simple-encoding"))]
    fn rebase_indices(
        &mut self,
        shift: impl Fn(usize, u32, &Range<usize>) -> MltResult<u32>,
    ) -> MltResult<()> {
        let Some(mut indices) = self.index_buffer.take() else {
            return Ok(());
        };
        let offsets = self.triangle_offsets.as_deref().unwrap_or(&[0]);
        let features = self
            .polygon_vertex_ranges()
            .collect::<MltResult<Vec<_>>>()?;
        if offsets.len() != features.len() + 1 {
            return Err(GeometryIndexOutOfBounds(offsets.len().saturating_sub(1)));
        }
        for (run, (feature, vertices)) in offsets.windows(2).zip(features) {
            let [from, to] = [run[0], run[1]].map(|t| t.into_usize().saturating_mul(3));
            #[expect(
                clippy::unnecessary_lazy_evaluations,
                reason = "an eager error is dropped on every success"
            )]
            let slice = indices
                .get_mut(from..to)
                .ok_or_else(|| GeometryIndexOutOfBounds(to))?;
            for idx in slice {
                *idx = shift(feature, *idx, &vertices)?;
            }
        }
        self.index_buffer = Some(indices);
        Ok(())
    }

    /// Turn v1's per-feature triangle indices into the layer-wide ones this type holds.
    #[cfg(feature = "decoding")]
    pub(crate) fn rebase_indices_to_layer(&mut self) -> MltResult<()> {
        self.rebase_indices(|feature, index, vertices| {
            if index.into_usize() >= vertices.len() {
                return Err(crate::MltError::TriangleIndexPastFeature {
                    feature,
                    index,
                    count: vertices.len(),
                });
            }
            u32::try_from(vertices.start + index.into_usize()).or_overflow()
        })
    }

    /// Turn the layer-wide triangle indices this type holds into v1's per-feature ones.
    #[cfg(feature = "simple-encoding")]
    pub(crate) fn rebase_indices_to_feature(&mut self) -> MltResult<()> {
        self.rebase_indices(|_, index, vertices| {
            let start = u32::try_from(vertices.start).or_overflow()?;
            index.checked_sub(start).or_overflow()
        })
    }

    /// Flat vertex buffer in tile coordinates: `[x0, y0, x1, y1, ...]`, or `[x0, y0, z0, ...]` when [`Self::z_axis`] is set.
    #[must_use]
    pub fn vertices(&self) -> Option<&[i32]> {
        self.vertices.as_deref()
    }

    /// How many words of [`Self::vertices`] each vertex takes.
    #[must_use]
    #[cfg_attr(
        not(feature = "unstable-v2"),
        expect(clippy::unused_self, reason = "only a v2 layer has z coordinates")
    )]
    pub fn stride(&self) -> usize {
        #[cfg(feature = "unstable-v2")]
        if self.z_axis.is_some() {
            return 3;
        }
        2
    }

    /// How the vertices' z coordinates read as heights, or [`None`] when they have none.
    #[cfg(feature = "unstable-v2")]
    #[must_use]
    pub fn z_axis(&self) -> Option<ZAxis> {
        self.z_axis
    }

    /// Interleave one z per vertex into the `(x, y)` pairs, reading them on `axis`.
    ///
    /// `z` runs over the vertices in the order the pushed geometries stored them.
    #[cfg(feature = "unstable-v2")]
    pub fn add_z(&mut self, axis: impl Into<ZAxis>, z: &[i32]) -> MltResult<()> {
        if self.z_axis.is_some() {
            return Err(ZAlreadySet);
        }
        let pairs = self.vertices.take().unwrap_or_default();
        let expected = pairs.len() / 2;
        if z.len() != expected {
            return Err(ZVertexCountMismatch {
                expected,
                actual: z.len(),
            });
        }
        let mut xyz = Vec::with_capacity(pairs.len() + z.len());
        for (&[x, y], &z) in pairs.as_chunks::<2>().0.iter().zip(z) {
            xyz.extend([x, y, z]);
        }
        self.vertices = (!xyz.is_empty()).then_some(xyz);
        self.z_axis = Some(axis.into());
        Ok(())
    }

    /// The z coordinate of each vertex feature `index` stores, in the order its geometry holds them.
    ///
    /// A feature decoded from triangles alone holds each triangle's three corners in index order.
    /// A layer without z coordinates gives none.
    #[cfg(feature = "unstable-v2")]
    pub fn z(&self, index: usize) -> MltResult<Vec<i32>> {
        self.z_run(index)?.collect()
    }

    /// The z of feature `index`, lazily, with an exact length a caller can charge before collecting.
    #[cfg(feature = "unstable-v2")]
    pub(crate) fn z_run(
        &self,
        index: usize,
    ) -> MltResult<impl ExactSizeIterator<Item = MltResult<i32>> + '_> {
        let verts = self.vertices.as_deref().unwrap_or(&[]);
        #[expect(
            clippy::unnecessary_lazy_evaluations,
            reason = "an eager error is dropped on every success"
        )]
        let z_of = move |vertex: usize| -> MltResult<i32> {
            vertex
                .checked_mul(3)
                .and_then(|w| w.checked_add(2))
                .and_then(|w| verts.get(w))
                .copied()
                .ok_or_else(|| GeometryVertexOutOfBounds {
                    index,
                    vertex,
                    count: verts.len() / 3,
                })
        };
        let vertices = self.z_vertices(index)?;
        Ok(vertices.map(z_of))
    }

    /// The vertices feature `index` stores, in the order its z run over them.
    #[cfg(feature = "unstable-v2")]
    fn z_vertices(&self, index: usize) -> MltResult<ZVertices<'_>> {
        if self.z_axis.is_none() {
            return Ok(ZVertices::Range(0..0));
        }
        if self.triangles_only()
            && let Some(indices) = self.index_buffer.as_deref()
        {
            let tris = self.triangle_offsets.as_deref().unwrap_or(&[]);
            #[expect(
                clippy::unnecessary_lazy_evaluations,
                reason = "an eager error is dropped on every success"
            )]
            let run = |i: usize| {
                tris.get(i)
                    .map(|&t| t.into_usize().saturating_mul(3))
                    .ok_or_else(|| GeometryOutOfBounds {
                        index,
                        field: "triangle_offsets",
                        idx: i,
                        len: tris.len(),
                    })
            };
            let run = run(index)?..run(index + 1)?;
            #[expect(
                clippy::unnecessary_lazy_evaluations,
                reason = "an eager error is dropped on every success"
            )]
            let corners = indices
                .get(run.clone())
                .ok_or_else(|| GeometryOutOfBounds {
                    index,
                    field: "index_buffer",
                    idx: run.end,
                    len: indices.len(),
                })?;
            return Ok(ZVertices::Corners(corners.iter()));
        }
        Ok(ZVertices::Range(self.vertex_range(index)?))
    }

    /// The range of the layer's vertex sequence that feature `index` owns.
    ///
    /// The sequence is every vertex of every feature in feature order, which is
    /// what the vertex buffer holds and what an m-value column runs over.
    /// A ring's closing vertex is not stored, so it is not in the range either.
    pub fn vertex_range(&self, index: usize) -> MltResult<Range<usize>> {
        #[expect(
            clippy::unnecessary_lazy_evaluations,
            reason = "an eager error is dropped on every success"
        )]
        let entry = |level: &[u32], idx: usize, field: &'static str| -> MltResult<usize> {
            level
                .get(idx)
                .map(|&v| v.into_usize())
                .ok_or_else(|| GeometryOutOfBounds {
                    index,
                    field,
                    idx,
                    len: level.len(),
                })
        };
        // Every level addresses a contiguous run of the level below it, so descending
        // a range through them lands on the vertices without caring which shape it is.
        let mut range = match self.geometry_offsets.as_deref() {
            Some(geoms) => {
                entry(geoms, index, "geometry_offsets")?
                    ..entry(geoms, index + 1, "geometry_offsets")?
            }
            None => index..index + 1,
        };
        for (level, field) in [
            (self.part_offsets.as_deref(), "part_offsets"),
            (self.ring_offsets.as_deref(), "ring_offsets"),
        ] {
            if let Some(level) = level {
                range = entry(level, range.start, field)?..entry(level, range.end, field)?;
            }
        }
        Ok(range)
    }

    /// How many vertices feature `index` owns, see [`Self::vertex_range`].
    pub fn vertex_count(&self, index: usize) -> MltResult<usize> {
        let range = self.vertex_range(index)?;
        Ok(range.end.saturating_sub(range.start))
    }

    /// The triangles of feature `index` when it is a [`GeometryType::Mesh`], or [`None`] when it is not.
    ///
    /// Each corner names a vertex of the whole layer, within the feature's [`Self::vertex_range`].
    #[cfg(feature = "unstable-v2")]
    pub fn mesh_triangles(&self, index: usize) -> MltResult<Option<&[[u32; 3]]>> {
        if self.vector_types.get(index) != Some(&GeometryType::Mesh) {
            return Ok(None);
        }
        let tris = self.triangle_offsets.as_deref().unwrap_or(&[]);
        let triangles = self.index_buffer.as_deref().unwrap_or(&[]);
        let run = tris
            .get(index..=index + 1)
            .and_then(|run| {
                let run = run[0].into_usize()..run[1].into_usize();
                triangles.as_chunks::<3>().0.get(run)
            })
            .ok_or_else(|| GeometryOutOfBounds {
                index,
                field: "triangle_offsets",
                idx: index + 1,
                len: tris.len(),
            })?;
        Ok(Some(run))
    }

    /// The triangles of feature `index`, each corner counted from the feature's first vertex,
    /// or [`None`] when it is not a mesh.
    #[cfg(all(feature = "decoding", feature = "unstable-v2"))]
    pub(crate) fn local_mesh_triangles(
        &self,
        index: usize,
        dec: &mut Decoder,
    ) -> MltResult<Option<Vec<[u32; 3]>>> {
        let Some(triangles) = self.mesh_triangles(index)? else {
            return Ok(None);
        };
        let start = u32::try_from(self.vertex_range(index)?.start).or_overflow()?;
        let local = |vertex: u32| vertex.checked_sub(start).or_overflow();
        let mut out = dec.alloc::<[u32; 3]>(triangles.len())?;
        for &[a, b, c] in triangles {
            out.push([local(a)?, local(b)?, local(c)?]);
        }
        Ok(Some(out))
    }

    /// Build a `GeoJSON` geometry for a single feature at index `i`.
    /// Polygon and `MultiPolygon` rings are closed per `GeoJSON` spec
    /// (MLT omits the closing vertex).
    pub fn to_geojson(&self, index: usize) -> MltResult<Geometry<i32>> {
        let mut geometry = Geometry::Point(Point(Coord { x: 0, y: 0 }));
        self.to_geojson_into(index, &mut geometry)?;
        Ok(geometry)
    }

    /// Decode feature `index` like [`Self::to_geojson`], into `out`, reusing its allocations.
    /// On error `out` holds an unspecified geometry.
    pub fn to_geojson_into(&self, index: usize, out: &mut Geometry<i32>) -> MltResult<()> {
        let verts = self.vertices.as_deref().unwrap_or(&[]);
        let geoms = self.geometry_offsets.as_deref();
        let parts = self.part_offsets.as_deref();
        let rings = self.ring_offsets.as_deref();

        #[expect(
            clippy::unnecessary_lazy_evaluations,
            reason = "an eager error is dropped on every success"
        )]
        let off = |s: &[u32], idx: usize, field: &'static str| -> MltResult<usize> {
            s.get(idx)
                .map(|&v| v.into_usize())
                .ok_or_else(|| GeometryOutOfBounds {
                    index,
                    field,
                    idx,
                    len: s.len(),
                })
        };
        let off_pair = |s: &[u32], idx: usize, field: &'static str| -> MltResult<Range<usize>> {
            Ok(off(s, idx, field)?..off(s, idx + 1, field)?)
        };

        let geom_off = |s: &[u32], i: usize| off(s, i, "geometry_offsets");
        let part_off = |s: &[u32], i: usize| off(s, i, "part_offsets");
        let ring_off = |s: &[u32], i: usize| off(s, i, "ring_offsets");
        let geom_range = |s: &[u32], i: usize| off_pair(s, i, "geometry_offsets");
        let part_range = |s: &[u32], i: usize| off_pair(s, i, "part_offsets");
        let ring_range = |s: &[u32], i: usize| off_pair(s, i, "ring_offsets");

        let stride = self.stride();
        let vert = |idx: usize| -> MltResult<Coord<i32>> {
            idx.checked_mul(stride)
                .and_then(|w| verts.get(w..w.checked_add(2)?))
                .map(|s| Coord { x: s[0], y: s[1] })
                .ok_or_else(|| GeometryVertexOutOfBounds {
                    index,
                    vertex: idx,
                    count: verts.len() / stride,
                })
        };
        let line = |coords: &mut Vec<Coord<i32>>, r: Range<usize>| -> MltResult<()> {
            coords.clear();
            coords.reserve(r.len());
            for idx in r {
                coords.push(vert(idx)?);
            }
            Ok(())
        };
        let closed_ring = |coords: &mut Vec<Coord<i32>>, r: Range<usize>| -> MltResult<()> {
            coords.clear();
            if r.is_empty() {
                return Ok(());
            }
            let first = r.start;
            coords.reserve(r.len() + 1);
            for idx in r {
                coords.push(vert(idx)?);
            }
            coords.push(vert(first)?);
            Ok(())
        };
        let poly_from_rings =
            |poly: &mut Polygon<i32>, mut part_rng: Range<usize>, r: &[u32]| -> MltResult<()> {
                let (mut exterior, mut interiors) =
                    std::mem::replace(poly, empty_polygon()).into_inner();
                match part_rng.next() {
                    Some(idx) => closed_ring(&mut exterior.0, ring_range(r, idx)?)?,
                    None => return Err(PolygonWithoutRings(index)),
                }
                refill(&mut interiors, part_rng, empty_line, |ring, idx| {
                    closed_ring(&mut ring.0, ring_range(r, idx)?)
                })?;
                *poly = Polygon::new(exterior, interiors);
                Ok(())
            };

        #[expect(
            clippy::unnecessary_lazy_evaluations,
            reason = "an eager error is dropped on every success"
        )]
        let geom_type = *self
            .vector_types
            .get(index)
            .ok_or_else(|| GeometryIndexOutOfBounds(index))?;

        if self.triangles_only()
            && let Some(indices) = self.index_buffer.as_deref()
        {
            let tris = self.triangle_offsets.as_deref().unwrap_or(&[]);
            let run = off_pair(tris, index, "triangle_offsets")?;
            let run = run.start.saturating_mul(3)..run.end.saturating_mul(3);
            let len = indices.len();
            #[expect(
                clippy::unnecessary_lazy_evaluations,
                reason = "an eager error is dropped on every success"
            )]
            let corners = indices
                .get(run.clone())
                .ok_or_else(|| GeometryOutOfBounds {
                    index,
                    field: "index_buffer",
                    idx: run.end,
                    len,
                })?;
            let triangles = corners.as_chunks::<3>().0.iter();
            return reuse(out, empty_multi_polygon, |polys| {
                refill(&mut polys.0, triangles, empty_polygon, |poly, tri| {
                    let [a, b, c] = tri.map(|i| vert(i.into_usize()));
                    let (a, b, c) = (a?, b?, c?);
                    let (mut exterior, mut interiors) =
                        std::mem::replace(poly, empty_polygon()).into_inner();
                    exterior.0.clear();
                    exterior.0.extend([a, b, c, a]);
                    interiors.clear();
                    *poly = Polygon::new(exterior, interiors);
                    Ok(())
                })
            });
        }

        match geom_type {
            GeometryType::Point => {
                // Resolve through hierarchy: geoms? -> parts? -> rings? -> vertex
                let idx = geoms.map_or(Ok(index), |g| geom_off(g, index))?;
                let idx = parts.map_or(Ok(idx), |p| part_off(p, idx))?;
                let idx = rings.map_or(Ok(idx), |r| ring_off(r, idx))?;
                *out = Geometry::Point(Point(vert(idx)?));
                Ok(())
            }
            GeometryType::LineString => {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let parts = parts.ok_or_else(|| NoPartOffsets(index, geom_type))?;
                // Get part index: use geoms[index] if present, else index directly
                let part_idx = geoms.map_or(Ok(index), |geom| geom_off(geom, index))?;
                // With rings: parts[part_idx] gives ring index, use ring_offsets for vertex range
                // Without rings: use part_offsets directly for vertex range
                let vert_range = match rings {
                    Some(ring) => ring_range(ring, part_off(parts, part_idx)?)?,
                    None => part_range(parts, part_idx)?,
                };
                reuse(out, empty_line, |l| line(&mut l.0, vert_range))
            }
            GeometryType::Polygon => {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let parts = parts.ok_or_else(|| NoPartOffsets(index, geom_type))?;
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let rings = rings.ok_or_else(|| NoRingOffsets(index, geom_type))?;
                let idx = geoms
                    .map(|geom| geom_off(geom, index))
                    .transpose()?
                    .unwrap_or(index);
                let part_rng = part_range(parts, idx)?;
                reuse(out, empty_polygon, |poly| {
                    poly_from_rings(poly, part_rng, rings)
                })
            }
            #[cfg(feature = "unstable-v2")]
            GeometryType::Mesh => {
                // A mesh's vertices are its run of the vertex stream, as a MultiPoint's are,
                // which keeps them aligned with its z and m-values. The triangles are
                // read separately, see `mesh_triangles`.
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let geoms = geoms.ok_or_else(|| NoGeometryOffsets(index, geom_type))?;
                let geom_rng = geom_range(geoms, index)?;
                reuse(out, empty_multi_point, |points| {
                    points.0.clear();
                    points.0.reserve(geom_rng.len());
                    for idx in geom_rng {
                        points.0.push(Point(vert(idx)?));
                    }
                    Ok(())
                })
            }
            GeometryType::MultiPoint => {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let geoms = geoms.ok_or_else(|| NoGeometryOffsets(index, geom_type))?;
                let geom_rng = geom_range(geoms, index)?;
                // Resolve vertex index through parts?->rings? hierarchy
                // When ring_offsets exist (polygon geometry present), geometry_offsets indexes
                // into part_offsets which indexes into ring_offsets for vertex indices.
                // When only part_offsets exist, geometry_offsets indexes into part_offsets
                // which gives direct vertex indices.
                // When neither exist, geometry_offsets gives direct vertex indices.
                reuse(out, empty_multi_point, |points| {
                    points.0.clear();
                    points.0.reserve(geom_rng.len());
                    for idx in geom_rng {
                        let idx = match (parts, rings) {
                            (Some(parts), Some(rings)) => ring_off(rings, part_off(parts, idx)?)?,
                            (Some(part), None) => part_off(part, idx)?,
                            (None, _) => idx,
                        };
                        points.0.push(Point(vert(idx)?));
                    }
                    Ok(())
                })
            }
            GeometryType::MultiLineString => {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let geoms = geoms.ok_or_else(|| NoGeometryOffsets(index, geom_type))?;
                let geom_rng = geom_range(geoms, index)?;
                // A multi with no sub-geometries never indexes the levels below it,
                // so it does not need them to be present.
                let parts = require(parts, &geom_rng, || NoPartOffsets(index, geom_type))?;
                // geometry_offsets indexes into part_offsets for each linestring.
                // When ring_offsets exist (polygon geometry present), part_offsets indexes
                // into ring_offsets for vertex ranges. Otherwise, part_offsets directly
                // gives vertex ranges.
                reuse(out, empty_multi_line, |lines| {
                    refill(&mut lines.0, geom_rng, empty_line, |l, idx| {
                        let vert_range = match rings {
                            Some(ring) => ring_range(ring, part_off(parts, idx)?)?,
                            None => part_range(parts, idx)?,
                        };
                        line(&mut l.0, vert_range)
                    })
                })
            }
            GeometryType::MultiPolygon => {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let geoms = geoms.ok_or_else(|| NoGeometryOffsets(index, geom_type))?;
                let geom_rng = geom_range(geoms, index)?;
                // A multi with no sub-geometries never indexes the levels below it,
                // so it does not need them to be present.
                let parts = require(parts, &geom_rng, || NoPartOffsets(index, geom_type))?;
                let rings = require(rings, &geom_rng, || NoRingOffsets(index, geom_type))?;
                reuse(out, empty_multi_polygon, |polys| {
                    refill(&mut polys.0, geom_rng, empty_polygon, |poly, idx| {
                        poly_from_rings(poly, part_range(parts, idx)?, rings)
                    })
                })
            }
        }
    }
}
