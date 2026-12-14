//! Rebuilding a geometry section's dense offset levels from the length streams it stores.
//!
//! The decoder needs this to read geometry, and the v2 encoder needs it to find the vertex runs
//! its predicted vertices are written over, so it compiles with either feature.

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use usize_cast::IntoUsize as _;

#[cfg(all(
    feature = "unstable-v2",
    any(feature = "decoding", feature = "simple-encoding")
))]
use crate::codecs::predicted::{Run, RunKind};
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::decoder::GeometryType;
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::errors::AsMltError as _;
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::{Decoder, MltError, MltResult};

/// Advance `offset` by `count` and extend `buffer` with the consecutive values
/// `old_offset + 1, old_offset + 2, …, new_offset`.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
fn push_consecutive_offsets(
    buffer: &mut Vec<u32>,
    offset: &mut u32,
    count: usize,
) -> MltResult<()> {
    if count > 0 {
        let count = u32::try_from(count).or_overflow()?;
        *offset = offset.checked_add(count).or_overflow()?;
        // Safety: offset+1 cannot overflow because offset+count didn't and count >= 1.
        buffer.extend((*offset - count + 1)..=*offset);
    }
    Ok(())
}

/// Reject a length stream that holds lengths the geometry types never read.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
fn lengths_consumed(used: usize, lengths: &[u32]) -> MltResult<()> {
    if used == lengths.len() {
        Ok(())
    } else {
        Err(MltError::LengthsNotConsumed {
            used,
            len: lengths.len(),
        })
    }
}

/// Handle the parsing of the different topology length buffers separate not generic to reduce the
/// branching and improve the performance
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub fn decode_root_length_stream(
    geometry_types: &[GeometryType],
    root_length_stream: &[u32],
    buffer_id: GeometryType,
    dec: &mut Decoder,
) -> MltResult<Vec<u32>> {
    let alloc_size = geometry_types.len().checked_add(1).or_overflow()?;
    let mut root_buffer_offsets = dec.alloc(alloc_size)?;

    root_buffer_offsets.push(0);
    let mut offset = 0_u32;
    let mut root_length_counter = 0_usize;
    for &geom_type in geometry_types {
        let increment = if geom_type > buffer_id {
            #[expect(
                clippy::unnecessary_lazy_evaluations,
                reason = "an eager error is dropped on every success"
            )]
            let val = *root_length_stream
                .get(root_length_counter)
                .ok_or_else(|| MltError::GeometryIndexOutOfBounds(root_length_counter))?;
            // Safety: counter bounded by `geometry_types.len()`, which fits in usize.
            root_length_counter += 1;
            val
        } else {
            1
        };
        offset = offset.checked_add(increment).or_overflow()?;
        root_buffer_offsets.push(offset);
    }
    lengths_consumed(root_length_counter, root_length_stream)?;

    dec.adjust_alloc(&root_buffer_offsets, alloc_size)?;
    Ok(root_buffer_offsets)
}

/// Case where no ring buffer exists so no `MultiPolygon` or `Polygon` geometry is part of the buffer
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub fn decode_level1_without_ring_buffer_length_stream(
    geometry_types: &[GeometryType],
    root_offset_buffer: &[u32],
    level1_length_buffer: &[u32],
    dec: &mut Decoder,
) -> MltResult<Vec<u32>> {
    // Safety: root_offset_buffer is produced by decode_root_length_stream, which always
    // pushes an initial 0, so it is never empty.
    let alloc_size = root_offset_buffer[root_offset_buffer.len() - 1]
        .into_usize()
        .checked_add(1)
        .or_overflow()?;
    let mut level1_buffer_offsets = dec.alloc(alloc_size)?;
    level1_buffer_offsets.push(0);
    let mut offset = 0_u32;
    let mut level1_length_counter = 0_usize;

    for (&geometry_type, w) in geometry_types.iter().zip(root_offset_buffer.windows(2)) {
        let num_geometries = w[1].checked_sub(w[0]).or_overflow()?.into_usize();

        if geometry_type.is_linestring() {
            // For MultiLineString and LineString a value in the level1LengthBuffer exists
            for _j in 0..num_geometries {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let val = *level1_length_buffer
                    .get(level1_length_counter)
                    .ok_or_else(|| MltError::GeometryIndexOutOfBounds(level1_length_counter))?;
                offset = offset.checked_add(val).or_overflow()?;
                level1_buffer_offsets.push(offset);
                // Safety: counter bounded by slice lengths, which fit in usize.
                level1_length_counter += 1;
            }
        } else {
            // For MultiPoint and Point no value in level1LengthBuffer exists
            push_consecutive_offsets(&mut level1_buffer_offsets, &mut offset, num_geometries)?;
        }
    }
    lengths_consumed(level1_length_counter, level1_length_buffer)?;

    dec.adjust_alloc(&level1_buffer_offsets, alloc_size)?;
    Ok(level1_buffer_offsets)
}

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub fn decode_level1_length_stream(
    geometry_types: &[GeometryType],
    root_offset_buffer: &[u32],
    level1_length_buffer: &[u32],
    is_line_string_present: bool,
    dec: &mut Decoder,
) -> MltResult<Vec<u32>> {
    // Safety: root_offset_buffer is produced by decode_root_length_stream, which always
    // pushes an initial 0, so it is never empty.
    let alloc_size = root_offset_buffer[root_offset_buffer.len() - 1]
        .into_usize()
        .checked_add(1)
        .or_overflow()?;
    let mut level1_buffer_offsets = dec.alloc(alloc_size)?;
    level1_buffer_offsets.push(0);
    let mut offset = 0_u32;
    let mut level1_length_buffer_counter = 0_usize;

    for (&geometry_type, w) in geometry_types.iter().zip(root_offset_buffer.windows(2)) {
        let num_geometries = w[1].checked_sub(w[0]).or_overflow()?.into_usize();

        if geometry_type.is_polygon() || (is_line_string_present && geometry_type.is_linestring()) {
            // For MultiPolygon, Polygon and in some cases for MultiLineString and LineString
            // a value in the level1LengthBuffer exists
            for _j in 0..num_geometries {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let val = *level1_length_buffer
                    .get(level1_length_buffer_counter)
                    .ok_or_else(|| {
                        MltError::GeometryIndexOutOfBounds(level1_length_buffer_counter)
                    })?;
                offset = offset.checked_add(val).or_overflow()?;
                level1_buffer_offsets.push(offset);
                // Safety: counter bounded by slice lengths, which fit in usize.
                level1_length_buffer_counter += 1;
            }
        } else {
            // For MultiPoint and Point and in some cases for MultiLineString and LineString
            // no value in the level1LengthBuffer exists
            push_consecutive_offsets(&mut level1_buffer_offsets, &mut offset, num_geometries)?;
        }
    }
    lengths_consumed(level1_length_buffer_counter, level1_length_buffer)?;

    dec.adjust_alloc(&level1_buffer_offsets, alloc_size)?;
    Ok(level1_buffer_offsets)
}

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub fn decode_level2_length_stream(
    geometry_types: &[GeometryType],
    root_offset_buffer: &[u32],
    level1_offset_buffer: &[u32],
    level2_length_buffer: &[u32],
    dec: &mut Decoder,
) -> MltResult<Vec<u32>> {
    // Safety: level1_offset_buffer is produced by decode_level1_*_length_stream, which
    // always pushes an initial 0, so it is never empty.
    let last = level1_offset_buffer[level1_offset_buffer.len() - 1];
    let alloc_size = last.into_usize().checked_add(1).or_overflow()?;
    let mut level2_buffer_offsets = dec.alloc(alloc_size)?;
    level2_buffer_offsets.push(0);
    let mut previous_offset = 0_u32;
    let mut level1_tail = level1_offset_buffer;
    let mut level2_pos = 0_usize;

    for (&geometry_type, w) in geometry_types.iter().zip(root_offset_buffer.windows(2)) {
        let num_geometries = w[1].checked_sub(w[0]).or_overflow()?.into_usize();

        if geometry_type != GeometryType::Point && geometry_type != GeometryType::MultiPoint {
            // For MultiPolygon, MultiLineString, Polygon and LineString a value in level2LengthBuffer
            // exists
            for _j in 0..num_geometries {
                let [base, next, ..] = *level1_tail else {
                    return Err(MltError::IntegerOverflow);
                };
                let num_parts = next.checked_sub(base).or_overflow()?.into_usize();
                level1_tail = &level1_tail[1..];
                for _k in 0..num_parts {
                    #[expect(
                        clippy::unnecessary_lazy_evaluations,
                        reason = "an eager error is dropped on every success"
                    )]
                    let val = *level2_length_buffer
                        .get(level2_pos)
                        .ok_or_else(|| MltError::GeometryIndexOutOfBounds(level2_pos))?;
                    previous_offset = previous_offset.checked_add(val).or_overflow()?;
                    // Safety: counter bounded by slice lengths, which fit in usize.
                    level2_pos += 1;
                    level2_buffer_offsets.push(previous_offset);
                }
            }
        } else {
            // For MultiPoint and Point no value in level2LengthBuffer exists
            push_consecutive_offsets(
                &mut level2_buffer_offsets,
                &mut previous_offset,
                num_geometries,
            )?;
            if num_geometries > level1_tail.len() {
                return Err(MltError::IntegerOverflow);
            }
            level1_tail = &level1_tail[num_geometries..];
        }
    }
    lengths_consumed(level2_pos, level2_length_buffer)?;

    dec.adjust_alloc(&level2_buffer_offsets, alloc_size)?;
    Ok(level2_buffer_offsets)
}

/// The geometry, part and ring levels of a section's topology, each present or not.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
#[derive(Default)]
pub(crate) struct Levels {
    pub(crate) geometries: Option<Vec<u32>>,
    pub(crate) parts: Option<Vec<u32>>,
    pub(crate) rings: Option<Vec<u32>>,
}

#[cfg(feature = "decoding")]
impl Levels {
    /// Reject a feature that reaches a level the section does not store.
    /// A multi geometry of length 0 reaches no level below its geometry length.
    pub(crate) fn check_reached(&self, types: &[GeometryType]) -> MltResult<()> {
        if self.geometries.is_some() && self.parts.is_some() && self.rings.is_some() {
            return Ok(());
        }
        let mut lengths = self.geometries.as_deref().unwrap_or_default().iter();
        for (index, &geometry_type) in types.iter().enumerate() {
            if geometry_type.is_multi() {
                if self.geometries.is_none() {
                    return Err(MltError::NoGeometryOffsets(index, geometry_type));
                }
                if lengths.next() == Some(&0) {
                    continue;
                }
            }
            if self.parts.is_none() && (geometry_type.is_linestring() || geometry_type.is_polygon())
            {
                return Err(MltError::NoPartOffsets(index, geometry_type));
            }
            if self.rings.is_none() && geometry_type.is_polygon() {
                return Err(MltError::NoRingOffsets(index, geometry_type));
            }
        }
        Ok(())
    }
}

/// Rebuild the dense offset levels from the length streams a section stores.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) fn decode_topology(
    vector_types: &[GeometryType],
    lengths: Levels,
    dec: &mut Decoder,
) -> MltResult<Levels> {
    let Levels {
        geometries: mut geometry_offsets,
        parts: mut part_offsets,
        rings: mut ring_offsets,
    } = lengths;
    if ring_offsets.is_some() && part_offsets.is_none() {
        return Err(MltError::RingLengthsWithoutPartLengths);
    }
    if let Some(offsets) = geometry_offsets.take() {
        geometry_offsets = Some(decode_root_length_stream(
            vector_types,
            &offsets,
            GeometryType::Polygon,
            dec,
        )?);
        if let Some(part_offsets_copy) = part_offsets.take() {
            if let Some(ring_offsets_copy) = ring_offsets.take() {
                part_offsets = Some(decode_level1_length_stream(
                    vector_types,
                    geometry_offsets.as_ref().unwrap(),
                    &part_offsets_copy,
                    false, // isLineStringPresent
                    dec,
                )?);
                ring_offsets = Some(decode_level2_length_stream(
                    vector_types,
                    geometry_offsets.as_ref().unwrap(),
                    part_offsets.as_ref().unwrap(),
                    &ring_offsets_copy,
                    dec,
                )?);
            } else {
                part_offsets = Some(decode_level1_without_ring_buffer_length_stream(
                    vector_types,
                    geometry_offsets.as_ref().unwrap(),
                    &part_offsets_copy,
                    dec,
                )?);
            }
        }
    } else if let Some(offsets) = part_offsets.take() {
        if let Some(ring_offsets_copy) = ring_offsets.take() {
            let is_line_string_present = vector_types.iter().any(|t| t.is_linestring());
            part_offsets = Some(decode_root_length_stream(
                vector_types,
                &offsets,
                GeometryType::LineString,
                dec,
            )?);
            ring_offsets = Some(decode_level1_length_stream(
                vector_types,
                part_offsets.as_ref().unwrap(),
                &ring_offsets_copy,
                is_line_string_present,
                dec,
            )?);
        } else {
            part_offsets = Some(decode_root_length_stream(
                vector_types,
                &offsets,
                GeometryType::Point,
                dec,
            )?);
        }
    }
    Ok(Levels {
        geometries: geometry_offsets,
        parts: part_offsets,
        rings: ring_offsets,
    })
}

/// The offset levels a layer has, outermost first.
#[cfg(all(
    any(feature = "decoding", feature = "simple-encoding"),
    feature = "unstable-v2"
))]
fn present_levels(levels: &Levels) -> Vec<&[u32]> {
    [
        levels.geometries.as_deref(),
        levels.parts.as_deref(),
        levels.rings.as_deref(),
    ]
    .into_iter()
    .flatten()
    .collect()
}

/// The value of `level` at `idx`.
#[cfg(all(
    any(feature = "decoding", feature = "simple-encoding"),
    feature = "unstable-v2"
))]
fn level_at(level: &[u32], idx: usize) -> MltResult<u32> {
    match level.get(idx) {
        Some(&value) => Ok(value),
        None => Err(MltError::GeometryIndexOutOfBounds(idx)),
    }
}

/// The rings and line parts of a layer, in vertex order, which predicted vertices are guessed over.
/// Points belong to no run.
#[cfg(all(
    any(feature = "decoding", feature = "simple-encoding"),
    feature = "unstable-v2"
))]
pub(crate) fn vertex_runs(
    types: &[GeometryType],
    levels: &Levels,
    dec: &mut Decoder,
) -> MltResult<Vec<Run>> {
    let present = present_levels(levels);
    let Some((deepest, above)) = present.split_last() else {
        return Ok(Vec::new());
    };
    let mut runs = dec.alloc(deepest.len().saturating_sub(1))?;
    for (index, geometry_type) in types.iter().enumerate() {
        let kind = if geometry_type.is_linestring() {
            RunKind::Line
        } else if geometry_type.is_polygon() {
            RunKind::Ring
        } else {
            continue;
        };
        let mut range = index..index + 1;
        for level in above {
            range = level_at(level, range.start)?.into_usize()
                ..level_at(level, range.end)?.into_usize();
        }
        for run in range {
            let start = level_at(deepest, run)?;
            let len = level_at(deepest, run + 1)?
                .checked_sub(start)
                .or_overflow()?;
            if runs.len() == runs.capacity() {
                return Err(MltError::GeometryIndexOutOfBounds(run));
            }
            runs.push(Run { start, len, kind });
        }
    }
    Ok(runs)
}

/// The first vertex of every feature that is neither a line nor a polygon, in order, where a run-aligned predicted payload pads.
/// A layer without offset levels holds one vertex per feature.
#[cfg(all(
    any(feature = "decoding", feature = "simple-encoding"),
    feature = "unstable-v2"
))]
pub(crate) fn point_features(
    types: &[GeometryType],
    levels: &Levels,
    dec: &mut Decoder,
) -> MltResult<Vec<u32>> {
    let points = || {
        types
            .iter()
            .enumerate()
            .filter(|(_, t)| !t.is_linestring() && !t.is_polygon())
    };
    let mut starts = dec.alloc(points().count())?;
    let present = present_levels(levels);
    let Some((deepest, above)) = present.split_last() else {
        for (index, _) in points() {
            starts.push(u32::try_from(index)?);
        }
        return Ok(starts);
    };
    for (index, _) in points() {
        let mut first = index;
        for level in above {
            first = level_at(level, first)?.into_usize();
        }
        starts.push(level_at(deepest, first)?);
    }
    Ok(starts)
}
