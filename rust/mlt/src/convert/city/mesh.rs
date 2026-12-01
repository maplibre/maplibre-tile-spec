//! A building's mesh on a tile's grid, welded from its surfaces or raised as a block.

use geo::{Coord, LineString, Polygon, unary_union};
use mlt_core::ZStep;
use rustc_hash::{FxHashMap, FxHashSet};

use super::model::{Lods, Part, Surface};
use super::orient::orient_outward;

/// The height above `z = 0` up to which downward ground triangles are dropped below the highest zoom.
const HIDDEN_GROUND_CAP_METRES: f64 = 0.5;
/// How far above the lowest ground surface a ground vertex may lie and still count as the building's ground.
pub const MAX_GROUND_SLOPE_METRES: f64 = 15.0;

/// A building on a tile's grid: its vertices, the triangles between them that have three distinct corners, and the part of each triangle.
#[derive(Debug, PartialEq)]
pub struct Mesh {
    pub xyz: Vec<[i32; 3]>,
    pub triangles: Vec<[u32; 3]>,
    pub parts: Vec<Part>,
}

impl Mesh {
    /// Welds `surfaces`, `points` holding each one's vertices on the grid, so that surfaces share the vertices they meet at.
    /// Vertices keep their order, and those no triangle names are dropped.
    /// `None` if they are more than a `u32` indexes.
    pub fn weld<'a>(
        surfaces: impl IntoIterator<Item = &'a Surface>,
        points: &[Vec<[i32; 3]>],
    ) -> Option<Self> {
        let mut ids: FxHashMap<[i32; 3], u32> = FxHashMap::default();
        let mut welded = Vec::new();
        let mut triangles = Vec::new();
        let mut parts = Vec::new();
        let mut seen = FxHashSet::default();
        for (surface, points) in surfaces.into_iter().zip(points) {
            let local: Vec<u32> = points
                .iter()
                .map(|&p| {
                    let next = u32::try_from(welded.len()).ok()?;
                    Some(*ids.entry(p).or_insert_with(|| {
                        welded.push(p);
                        next
                    }))
                })
                .collect::<Option<_>>()?;
            for t in &surface.triangles {
                let [a, b, c] = t.map(|i| local[i as usize]);
                if a != b && b != c && c != a && seen.insert((rotated([a, b, c]), surface.part)) {
                    triangles.push([a, b, c]);
                    parts.push(surface.part);
                }
            }
        }
        let mut used = vec![false; welded.len()];
        for &i in triangles.iter().flatten() {
            used[i as usize] = true;
        }
        let mut renumbered = vec![0; welded.len()];
        let mut xyz = Vec::new();
        for (i, p) in welded.into_iter().enumerate() {
            if used[i] {
                renumbered[i] = u32::try_from(xyz.len()).ok()?;
                xyz.push(p);
            }
        }
        for t in &mut triangles {
            *t = t.map(|i| renumbered[i as usize]);
        }
        let mut mesh = Self {
            xyz,
            triangles,
            parts,
        };
        mesh.orient_outward();
        Some(mesh)
    }

    /// Turns each closed shell that faces inward outward.
    pub fn orient_outward(&mut self) {
        orient_outward(&self.xyz, &mut self.triangles);
    }
}

/// Drops the downward ground triangles of `mesh` no higher than [`HIDDEN_GROUND_CAP_METRES`] above `z = 0`.
pub fn drop_ground_caps(mesh: &mut Mesh, z_step: ZStep) {
    #[expect(
        clippy::cast_possible_truncation,
        reason = "0.5 m in z_step units of at least 1 mm fits in i32"
    )]
    let cap = (HIDDEN_GROUND_CAP_METRES / z_step.metres()).round() as i32;
    (mesh.triangles, mesh.parts) = mesh
        .triangles
        .iter()
        .zip(&mesh.parts)
        .filter(|&(&t, &part)| {
            part != Part::Ground || t.iter().any(|&v| mesh.xyz[v as usize][2] > cap)
        })
        .map(|(&t, &p)| (t, p))
        .unzip();
}

/// Clips `mesh` to the `z >= 0` half-space, slicing triangles that cross `z = 0` and dropping those below it.
/// `None` if the added `z = 0` vertices take the count past `u32::MAX`.
pub fn clip_below_ground(mesh: &mut Mesh) -> Option<()> {
    let (min_z, max_z) = mesh
        .xyz
        .iter()
        .map(|p| p[2])
        .fold((i32::MAX, i32::MIN), |(lo, hi), z| (lo.min(z), hi.max(z)));
    if min_z >= 0 {
        return Some(());
    }
    if max_z <= 0 {
        mesh.xyz.clear();
        mesh.triangles.clear();
        mesh.parts.clear();
        return Some(());
    }
    let mut edge_at_zero: FxHashMap<(u32, u32), u32> = FxHashMap::default();
    let mut zero_ids: FxHashMap<[i32; 2], u32> = FxHashMap::default();
    for (i, &[x, y, z]) in mesh.xyz.iter().enumerate() {
        if z == 0
            && let Ok(idx) = u32::try_from(i)
        {
            zero_ids.entry([x, y]).or_insert(idx);
        }
    }
    let mut cross = |xyz: &mut Vec<[i32; 3]>, u: u32, v: u32| -> Option<u32> {
        let key = (u.min(v), u.max(v));
        if let Some(&idx) = edge_at_zero.get(&key) {
            return Some(idx);
        }
        let xy = zero_crossing(xyz[key.0 as usize], xyz[key.1 as usize]);
        let idx = if let Some(&existing) = zero_ids.get(&xy) {
            existing
        } else {
            let next = u32::try_from(xyz.len()).ok()?;
            xyz.push([xy[0], xy[1], 0]);
            zero_ids.insert(xy, next);
            next
        };
        edge_at_zero.insert(key, idx);
        Some(idx)
    };

    let mut clipped_tris = Vec::with_capacity(mesh.triangles.len());
    let mut clipped_parts = Vec::with_capacity(mesh.parts.len());
    let mut seen = FxHashSet::default();
    let mut push_tri = |tri: [u32; 3], part: Part| {
        let [a, b, c] = tri;
        if a != b && b != c && c != a && seen.insert((rotated(tri), part)) {
            clipped_tris.push(tri);
            clipped_parts.push(part);
        }
    };

    for (&[a, b, c], &part) in mesh.triangles.iter().zip(&mesh.parts) {
        let [za, zb, zc] = [a, b, c].map(|v| mesh.xyz[v as usize][2]);
        if za >= 0 && zb >= 0 && zc >= 0 {
            push_tri([a, b, c], part);
            continue;
        }
        if za <= 0 && zb <= 0 && zc <= 0 {
            continue;
        }
        let mut poly = [0_u32; 4];
        let mut len = 0_usize;
        for (p, q, zp, zq) in [(a, b, za, zb), (b, c, zb, zc), (c, a, zc, za)] {
            if zp >= 0 {
                poly[len] = p;
                len += 1;
            }
            if (zp > 0 && zq < 0) || (zp < 0 && zq > 0) {
                poly[len] = cross(&mut mesh.xyz, p, q)?;
                len += 1;
            }
        }
        if len >= 3 {
            push_tri([poly[0], poly[1], poly[2]], part);
        }
        if len == 4 {
            push_tri([poly[0], poly[2], poly[3]], part);
        }
    }

    let mut used = vec![false; mesh.xyz.len()];
    for &v in clipped_tris.iter().flatten() {
        used[v as usize] = true;
    }
    let mut renumbered = vec![0_u32; mesh.xyz.len()];
    let mut xyz = Vec::with_capacity(mesh.xyz.len());
    for (i, p) in std::mem::take(&mut mesh.xyz).into_iter().enumerate() {
        if used[i] {
            renumbered[i] = u32::try_from(xyz.len()).ok()?;
            xyz.push(p);
        }
    }
    for t in &mut clipped_tris {
        *t = t.map(|v| renumbered[v as usize]);
    }
    mesh.xyz = xyz;
    mesh.triangles = clipped_tris;
    mesh.parts = clipped_parts;
    Some(())
}

/// Where the edge from `a` to `b`, one above `z = 0` and one below, meets it, rounded to the grid alike from either end.
fn zero_crossing(a: [i32; 3], b: [i32; 3]) -> [i32; 2] {
    let za = i128::from(a[2]).abs();
    let zb = i128::from(b[2]).abs();
    let den = za + zb;
    let interp = |ca: i32, cb: i32| -> i32 {
        let num = i128::from(ca) * zb + i128::from(cb) * za;
        let rounded = if num >= 0 {
            (num + den / 2) / den
        } else {
            (num - den / 2) / den
        };
        #[expect(
            clippy::cast_possible_truncation,
            reason = "convex combination of two i32 coordinates fits in i32"
        )]
        let out = rounded as i32;
        out
    };
    [interp(a[0], b[0]), interp(a[1], b[1])]
}

/// Points on the grid and the triangles between them.
type Triangulated = (Vec<[i32; 3]>, Vec<[u32; 3]>);

/// The parts of `triangles` between `points` at or above `z = 0`, as their own points and the triangles between them.
/// `None` if the points are more than a `u32` indexes.
fn above_ground(
    points: &[[i32; 3]],
    triangles: impl IntoIterator<Item = [u32; 3]>,
) -> Option<Triangulated> {
    let mut kept = Vec::new();
    let mut corners = Vec::new();
    for t in triangles {
        let ends = t.map(|i| points[i as usize]);
        let mut poly = Vec::with_capacity(4);
        for k in 0..3 {
            let (from, to) = (ends[k], ends[(k + 1) % 3]);
            if from[2] >= 0 {
                poly.push(from);
            }
            if (from[2] > 0 && to[2] < 0) || (from[2] < 0 && to[2] > 0) {
                let [x, y] = zero_crossing(from, to);
                poly.push([x, y, 0]);
            }
        }
        for k in 1..poly.len().saturating_sub(1) {
            let first = u32::try_from(kept.len()).ok()?;
            kept.extend([poly[0], poly[k], poly[k + 1]]);
            corners.push([first, first + 1, first + 2]);
        }
    }
    Some((kept, corners))
}

/// The triangle turned to start at its least vertex, alike for the triangles that wind alike through the same vertices.
fn rotated([a, b, c]: [u32; 3]) -> [u32; 3] {
    if b < a && b < c {
        [b, c, a]
    } else if c < a && c < b {
        [c, a, b]
    } else {
        [a, b, c]
    }
}

/// The block of `surfaces` at `points`: the outline of their ground or, without one, their bounding box, raised from 0 to their top.
/// Under `flat_ground` the outline is that of their ground at or above `z = 0`, or else of their roofs above it,
/// or else the bounding box of what lies above it.
/// Its walls and roof face out, and it has no bottom.
/// `None` if it has no height, or if its vertices are more than a `u32` indexes.
pub fn block(
    surfaces: &[&Surface],
    points: &[Vec<[i32; 3]>],
    z_step: ZStep,
    flat_ground: bool,
) -> Option<Mesh> {
    let (min, max) =
        points
            .iter()
            .flatten()
            .fold(([i32::MAX; 3], [i32::MIN; 3]), |(min, max), p| {
                (
                    [0, 1, 2].map(|i| min[i].min(p[i])),
                    [0, 1, 2].map(|i| max[i].max(p[i])),
                )
            });
    // Foundations below the ground at the centre reach down to it unless `--flat-ground` clamps at `z = 0`.
    let base = if flat_ground { 0 } else { min[2].min(0) };
    if max[2] <= base {
        return None;
    }
    #[expect(
        clippy::cast_possible_truncation,
        reason = "15 m in z_step units of at least 1 mm fits in i32"
    )]
    let slope_cap = (MAX_GROUND_SLOPE_METRES / z_step.metres()).round() as i32;
    let min_ground_z = surfaces
        .iter()
        .zip(points)
        .filter(|(s, _)| s.part == Part::Ground)
        .flat_map(|(_, p)| p.iter().map(|v| v[2]))
        .min()
        .unwrap_or(0);
    let max_collar_z = min_ground_z.saturating_add(slope_cap);
    let surface = |part, triangles| Surface {
        part,
        lods: Lods::Both,
        positions: Vec::new(),
        triangles,
    };
    let (mut xyz, mut triangles) = if flat_ground {
        // A buried wing must not widen the block, so the outline comes from what lies at or above `z = 0`.
        let outline = |part: Part| -> Option<Triangulated> {
            let mut kept = Vec::new();
            let mut flat = Vec::new();
            for (s, p) in surfaces.iter().zip(points) {
                if s.part != part || (part == Part::Ground && p.iter().any(|v| v[2] > max_collar_z))
                {
                    continue;
                }
                // A roof flush with the ground at `z = 0` covers no part of the building above it.
                let raised = s
                    .triangles
                    .iter()
                    .filter(|t| part == Part::Ground || t.iter().any(|&i| p[i as usize][2] > 0))
                    .copied();
                let (clipped, triangles) = above_ground(p, raised)?;
                kept.push(surface(part, triangles));
                flat.push(clipped.iter().map(|&[x, y, _]| [x, y, base]).collect());
            }
            let mesh = Mesh::weld(&kept, &flat)?;
            let triangles = facing_down(&mesh.xyz, &mesh.triangles);
            Some((mesh.xyz, triangles))
        };
        let grounds = outline(Part::Ground)?;
        if grounds.1.is_empty() {
            // Roofs may overlap, such as a canopy below an upper roof, so their areas are joined before their edges count.
            let (xyz, roofs) = outline(Part::Roof)?;
            joined(&xyz, &roofs, base)?
        } else {
            grounds
        }
    } else {
        let (grounds, flat): (Vec<&Surface>, Vec<Vec<[i32; 3]>>) = surfaces
            .iter()
            .zip(points)
            .filter(|(s, p)| s.part == Part::Ground && p.iter().all(|v| v[2] <= max_collar_z))
            .map(|(&s, p)| (s, p.iter().map(|&[x, y, _]| [x, y, base]).collect()))
            .unzip();
        let ground = Mesh::weld(grounds, &flat)?;
        let triangles = facing_down(&ground.xyz, &ground.triangles);
        (ground.xyz, triangles)
    };
    if triangles.is_empty() {
        let (min, max) = if flat_ground {
            above_ground_bounds(surfaces, points)?
        } else {
            ([min[0], min[1]], [max[0], max[1]])
        };
        xyz = vec![
            [min[0], min[1], base],
            [max[0], min[1], base],
            [max[0], max[1], base],
            [min[0], max[1], base],
        ];
        triangles = facing_down(&xyz, &[[0, 1, 2], [0, 2, 3]]);
    }
    // Grounds stacked onto each other would count their edges twice, leaving out their walls.
    let mut seen = FxHashSet::default();
    triangles.retain(|&t| seen.insert(rotated(t)));
    let edges = |&[a, b, c]: &[u32; 3]| [[a, b], [b, c], [c, a]];
    let mut uses: FxHashMap<[u32; 2], u32> = FxHashMap::default();
    for [a, b] in triangles.iter().flat_map(edges) {
        *uses.entry([a.min(b), a.max(b)]).or_default() += 1;
    }
    // The roof's vertices follow the ground's, so twice their count must fit.
    let n = u32::try_from(xyz.len())
        .ok()
        .filter(|&n| n <= u32::MAX / 2)?;
    let walls = triangles
        .iter()
        .flat_map(edges)
        .filter(|&[a, b]| uses.get(&[a.min(b), a.max(b)]) == Some(&1))
        .flat_map(|[a, b]| [[b, a, a + n], [b, a + n, b + n]])
        .collect();
    let roof = triangles.iter().map(|&[a, b, c]| [a + n, c + n, b + n]);
    let mut raised = xyz.clone();
    raised.extend(xyz.iter().map(|&[x, y, _]| [x, y, max[2]]));
    Mesh::weld(
        &[
            surface(Part::Wall, walls),
            surface(Part::Roof, roof.collect()),
        ],
        &[raised.clone(), raised],
    )
}

/// The area the flat `triangles` between `xyz` cover together, cut into triangles at `z` that face down.
/// `None` if its points are more than a `u32` indexes.
fn joined(xyz: &[[i32; 3]], triangles: &[[u32; 3]], z: i32) -> Option<Triangulated> {
    let pieces: Vec<Polygon<f64>> = triangles
        .iter()
        .map(|t| {
            let [a, b, c] = t.map(|i| {
                let [x, y, _] = xyz[i as usize];
                Coord {
                    x: f64::from(x),
                    y: f64::from(y),
                }
            });
            // The union reads its fill rule off the winding of the first ring, so every piece winds alike.
            let turn = (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
            let ring = if turn < 0.0 { [a, c, b] } else { [a, b, c] };
            Polygon::new(LineString::from(ring.to_vec()), Vec::new())
        })
        .collect();
    let mut points: Vec<[i32; 3]> = Vec::new();
    let mut corners: Vec<[u32; 3]> = Vec::new();
    let mut earcut = earcut::Earcut::new();
    let mut indices: Vec<u32> = Vec::new();
    for polygon in &unary_union(&pieces) {
        let outer = on_grid(polygon.exterior());
        if outer.len() < 3 {
            continue;
        }
        let mut rings = outer;
        let mut starts = Vec::new();
        for hole in polygon.interiors().iter().map(on_grid) {
            if hole.len() >= 3 {
                starts.push(u32::try_from(rings.len()).ok()?);
                rings.extend(hole);
            }
        }
        let first = u32::try_from(points.len()).ok()?;
        let [x0, y0] = rings[0].map(f64::from);
        let flat = rings
            .iter()
            .map(|&[x, y]| [f64::from(x) - x0, f64::from(y) - y0]);
        earcut.earcut(flat, &starts, &mut indices);
        for t in indices.as_chunks::<3>().0 {
            corners.push([0, 1, 2].map(|k| first + t[k]));
        }
        points.extend(rings.iter().map(|&[x, y]| [x, y, z]));
    }
    u32::try_from(points.len()).ok()?;
    let area = Surface {
        part: Part::Roof,
        lods: Lods::Both,
        positions: Vec::new(),
        triangles: corners,
    };
    let mesh = Mesh::weld([&area], &[points])?;
    let triangles = facing_down(&mesh.xyz, &mesh.triangles);
    Some((mesh.xyz, triangles))
}

/// The corners of `ring` rounded to the grid, without repeats and without the closing corner.
fn on_grid(ring: &LineString<f64>) -> Vec<[i32; 2]> {
    #[expect(
        clippy::cast_possible_truncation,
        reason = "the union of grid triangles lies within their i32 bounds"
    )]
    let round = |c: &Coord<f64>| [c.x.round() as i32, c.y.round() as i32];
    let mut corners: Vec<[i32; 2]> = Vec::with_capacity(ring.0.len());
    for p in ring.coords().map(round) {
        if corners.last() != Some(&p) {
            corners.push(p);
        }
    }
    while corners.len() > 1 && corners.first() == corners.last() {
        corners.pop();
    }
    corners
}

/// The `(x, y)` bounds of the parts of `surfaces` at `points` above `z = 0`, or `None` if none rises above it.
fn above_ground_bounds(
    surfaces: &[&Surface],
    points: &[Vec<[i32; 3]>],
) -> Option<([i32; 2], [i32; 2])> {
    let [mut min, mut max] = [[i32::MAX; 2], [i32::MIN; 2]];
    for (s, p) in surfaces.iter().zip(points) {
        let raised = s
            .triangles
            .iter()
            .filter(|t| t.iter().any(|&i| p[i as usize][2] > 0))
            .copied();
        for [x, y, _] in above_ground(p, raised)?.0 {
            min = [min[0].min(x), min[1].min(y)];
            max = [max[0].max(x), max[1].max(y)];
        }
    }
    (min[0] <= max[0]).then_some((min, max))
}

/// The `triangles` between flat `xyz` that have an area, each turned to face down.
fn facing_down(xyz: &[[i32; 3]], triangles: &[[u32; 3]]) -> Vec<[u32; 3]> {
    // The grid's y points south, so a triangle facing down turns from +x towards +y.
    triangles
        .iter()
        .filter_map(|&[a, b, c]| {
            let [pa, pb, pc] = [a, b, c].map(|i| xyz[i as usize].map(i128::from));
            match ((pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0])).signum() {
                1 => Some([a, b, c]),
                -1 => Some([a, c, b]),
                _ => None,
            }
        })
        .collect()
}
