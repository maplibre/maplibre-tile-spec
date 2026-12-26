//! Rust synthetic MLT file generator.
//!
//! Verifies non-rust synthetics in-memory against the reference `0x01/` dir.
//!
//! * If the test exists in `0x01/` dir, validates that Rust-generated one is identical
//! * If the test does not match the one in `0x01/` dir, it gets written to `0x01-rust/` dir.
//! * Tests with `_fsst` in their name are expected to produce different-but-compatible output,
//!   and their output is placed into `0x01-rust/` dir.
//! * Tests with the `-rust` suffix are also written to `0x01-rust/` dir, except without the suffix.
//! * All tests written to `0x01-rust/` are also validated against the .json file with the same name in `0x01/`
//!
//! ### Common filename abbreviations
//! * `np` - no presence stream, i.e. values exist for each feature in a column
//! * `fpf` - uses `FastPFor` compression
//! * `plain` - `PhysicalLevelTechnique::NONE`, i.e. fixed-width little-endian ints
//! * `tes` - includes tessellation triangles stream
//! * `tri` - stores only the tessellation triangles, without the polygon outlines.
//!   A v2-only layout, so a `*_tri` fixture has no v1 sibling.
//! * `fs` - forces normally-empty streams to still be written, as the Java encoder used to do
//! * `bp` - bit-packed integers, every value in the same number of bits.
//!   A v2-only physical layout; where a `*_bp*` fixture has a v1 sibling, it holds the same values as varints.
//! * `sp` - shared presence, i.e. columns null on the same features share one bitfield.
//!   A v2-only encoding, so the v1 sibling of each `*_sp*` fixture holds the same
//!   data under a `*_same_nulls*` name instead.

#[path = "malformed/edit.rs"]
#[expect(dead_code, reason = "the malformed tiles use the other edits")]
mod edit;
mod fastpfor;
mod layer;
mod unusual;
mod writer;

use std::fmt::Write as _;
use std::path::PathBuf;
use std::sync::LazyLock;

use clap::Parser;
use mlt_core::compact_str::CompactString;
use mlt_core::encoder::{
    FloatEncoding, IntEncoder as E, LogicalEncoder as L, PhysicalEncoder, StagedId as Id,
    StagedInterior, StagedLeaf, StagedList, StagedMValue as M, StagedMap, StagedNested, StagedNode,
    StagedProperty as P, StagedStruct, StagedValues as MV, StrEncoding, VertexBufferType,
};
use mlt_core::geo_types::{
    Coord, Geometry, LineString, MultiLineString, MultiPoint, MultiPolygon, Point, Polygon, coord,
    line_string as line, wkt,
};
use mlt_core::{HeightMode, MValueScope};

use crate::layer::{
    Layer, Mesh, SharedDict, geo_fastpfor, geo_varint, geo_varint_with_rle, morton_curve,
};
use crate::writer::SynthWriter;

#[derive(Parser)]
#[command(about = "Verify Rust-generated synthetic MLTs against the Java reference")]
struct Args {
    /// Print each verified or written file
    #[arg(long)]
    verbose: bool,

    /// Root directory of the synthetic test files (contains `0x01`/`0x02`)
    #[arg(long, default_value = "../test/synthetic/")]
    synthetics: PathBuf,
}

const C0: Coord<i32> = coord! { x: 13, y: 42 };
// triangle 1, clockwise winding, X ends in 1, Y ends in 2
const C1: Coord<i32> = coord! { x: 11, y: 52 };
const C2: Coord<i32> = coord! { x: 71, y: 72 };
const C3: Coord<i32> = coord! { x: 61, y: 22 };
// hole in triangle 1 with counter-clockwise winding
const H1: Coord<i32> = coord! { x: 65, y: 66 };
const H2: Coord<i32> = coord! { x: 35, y: 56 };
const H3: Coord<i32> = coord! { x: 55, y: 36 };

const P0: Point<i32> = Point(C0);
const P1: Point<i32> = Point(C1);
const P2: Point<i32> = Point(C2);
const P3: Point<i32> = Point(C3);
// holes as points with same coordinates as the hole vertices
const PH1: Point<i32> = Point(H1);
const PH2: Point<i32> = Point(H2);
const PH3: Point<i32> = Point(H3);

const fn c(x: i32, y: i32) -> Coord<i32> {
    coord! { x: x, y: y }
}

fn p0() -> Layer {
    geo_varint().geo(P0)
}

static MIX_TYPES: LazyLock<[(&'static str, Geometry<i32>); 7]> = LazyLock::new(|| {
    [
        ("pt", wkt!(POINT(38 29)).into()),
        ("line", wkt!(LINESTRING(5 38, 12 45, 9 70)).into()),
        ("poly", wkt!(POLYGON((55 5, 75 22, 58 28, 55 5))).into()),
        (
            "polyh",
            wkt!(POLYGON((52 35, 60 72, 14 55, 52 35),(32 50, 24 54, 36 60, 32 50))).into(),
        ),
        ("mpt", wkt!(MULTIPOINT(6 25, 21 41, 23 69)).into()),
        (
            "mline",
            wkt!(MULTILINESTRING((24 10, 42 18),(30 36, 48 52, 35 62))).into(),
        ),
        (
            "mpoly",
            wkt!(MULTIPOLYGON(((7 20, 26 9, 21 31, 7 20),(15 20, 18 25, 20 15, 15 20)),((69 57, 73 64, 71 66, 69 57)))).into(),
        ),
    ]
});

fn main() {
    let args = Args::parse();
    fastpfor::generate(&args.synthetics.join("../fixtures/fastpfor"));
    let mut writer = SynthWriter::new(&args);

    generate_geometry(&mut writer);
    generate_predicted_vertices(&mut writer);
    generate_empty_geometries(&mut writer);
    generate_mixed(&mut writer);
    generate_extent(&mut writer);
    generate_ids(&mut writer);
    generate_properties(&mut writer);
    generate_m_values(&mut writer);
    generate_nested(&mut writer);
    generate_z(&mut writer);
    generate_meshes(&mut writer);
    unusual::generate_unusual(&mut writer);

    writer.report_ungenerated();

    if writer.failures > 0 {
        eprintln!("{} synthetics failed", writer.failures);
        std::process::exit(1);
    }
}

// Geometry builder functions matching Java definitions
fn line1() -> LineString<i32> {
    wkt!(LINESTRING(11 52, 71 72, 61 22))
}
fn line2() -> LineString<i32> {
    wkt!(LINESTRING(23 34, 73 4, 13 24))
}
fn poly1() -> Polygon<i32> {
    wkt!(POLYGON((11 52, 61 22, 71 72, 11 52)))
}
fn poly2() -> Polygon<i32> {
    wkt!(POLYGON((23 34, 13 24, 73 4, 23 34)))
}
fn poly1h() -> Polygon<i32> {
    wkt!(POLYGON((11 52, 61 22, 71 72, 11 52),(65 66, 55 36, 35 56, 65 66)))
}
fn poly_collinear() -> Polygon<i32> {
    wkt!(POLYGON((0 0, 10 0, 20 0, 0 0)))
}
fn poly_self_intersect() -> Polygon<i32> {
    wkt!(POLYGON((0 0, 10 10, 0 10, 10 0, 0 0)))
}
fn poly_hole_touching() -> Polygon<i32> {
    wkt!(POLYGON((0 0, 10 0, 10 10, 0 10, 0 0),(0 0, 2 2, 5 2, 0 0)))
}

fn generate_geometry(w: &mut SynthWriter) {
    p0().write(w, "point");
    geo_varint().geo(line1()).write(w, "line");

    geo_varint()
        .geo(LineString::new(morton_curve()))
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .write(w, "line_morton_curve_morton");
    geo_varint()
        .geo(LineString::new(morton_curve()))
        .vertex_buffer_type(VertexBufferType::Plain)
        .vertex_offsets(E::delta_rle_varint())
        .write(w, "line_morton_curve_no_morton");
    geo_varint()
        .geo(LineString::new(vec![c(6_i32, 6), c(6, 6)]))
        .write(w, "line_zero_length");

    geo_varint().geo(poly1()).write(w, "poly");
    geo_fastpfor().geo(poly1()).write(w, "poly_fpf");
    geo_varint().tessellate().geo(poly1()).write(w, "poly_tes");
    geo_fastpfor()
        .tessellate()
        .geo(poly1())
        .write(w, "poly_fpf_tes");
    geo_varint()
        .triangles_only()
        .geo(poly1())
        .write(w, "poly_tri");

    geo_varint()
        .geo(poly_collinear())
        .write(w, "poly_collinear");
    geo_fastpfor()
        .geo(poly_collinear())
        .write(w, "poly_collinear_fpf");

    geo_varint()
        .geo(poly_self_intersect())
        .write(w, "poly_self_intersect");
    geo_fastpfor()
        .geo(poly_self_intersect())
        .write(w, "poly_self_intersect_fpf");
    geo_varint()
        .tessellate()
        .geo(poly_self_intersect())
        .write(w, "poly_self_intersect_tes");
    geo_fastpfor()
        .tessellate()
        .geo(poly_self_intersect())
        .write(w, "poly_self_intersect_fpf_tes");
    geo_varint()
        .triangles_only()
        .geo(poly_self_intersect())
        .write(w, "poly_self_intersect_tri");

    geo_varint()
        .parts_ring(E::rle_varint())
        .geo(poly1h())
        .write(w, "poly_hole");
    geo_fastpfor()
        .parts_ring(E::rle_fastpfor())
        .geo(poly1h())
        .write(w, "poly_hole_fpf");
    geo_varint()
        .parts_ring(E::rle_varint())
        .tessellate()
        .geo(poly1h())
        .write(w, "poly_hole_tes");
    geo_fastpfor()
        .parts_ring(E::rle_fastpfor())
        .tessellate()
        .geo(poly1h())
        .write(w, "poly_hole_fpf_tes");
    geo_varint()
        .triangles_only()
        .geo(poly1h())
        .write(w, "poly_hole_tri");

    geo_varint()
        .parts_ring(E::varint())
        .geo(poly_hole_touching())
        .write(w, "poly_hole_touching");
    geo_fastpfor()
        .parts_ring(E::fastpfor())
        .geo(poly_hole_touching())
        .write(w, "poly_hole_touching_fpf");
    geo_varint()
        .parts_ring(E::varint())
        .tessellate()
        .geo(poly_hole_touching())
        .write(w, "poly_hole_touching_tes");
    geo_fastpfor()
        .parts_ring(E::fastpfor())
        .tessellate()
        .geo(poly_hole_touching())
        .write(w, "poly_hole_touching_fpf_tes");
    geo_varint()
        .triangles_only()
        .geo(poly_hole_touching())
        .write(w, "poly_hole_touching_tri");

    geo_varint()
        .rings(E::rle_varint())
        .rings2(E::rle_varint())
        .geo(MultiPolygon(vec![poly1(), poly2()]))
        .write(w, "poly_multi");
    // v2's interleaved RLE is a varint pair stream, so RLE + FastPFor is v1-only.
    geo_fastpfor()
        .rings(E::rle_fastpfor())
        .rings2(E::rle_fastpfor())
        .no_v2()
        .geo(MultiPolygon(vec![poly1(), poly2()]))
        .write(w, "poly_multi_fpf");
    geo_varint()
        .rings(E::rle_varint())
        .rings2(E::rle_varint())
        .tessellate()
        .geo(MultiPolygon(vec![poly1(), poly2()]))
        .write(w, "poly_multi_tes");
    geo_varint()
        .triangles_only()
        .geo(MultiPolygon(vec![poly1(), poly2()]))
        .write(w, "poly_multi_tri");
    // v1-only for the same reason as `poly_multi_fpf`.
    geo_fastpfor()
        .rings(E::rle_fastpfor())
        .rings2(E::rle_fastpfor())
        .tessellate()
        .no_v2()
        .geo(MultiPolygon(vec![poly1(), poly2()]))
        .write(w, "poly_multi_fpf_tes");

    // Close the shared Morton curve into a ring to test Morton encoding for polygons.
    let mut morton_ring = morton_curve();
    morton_ring.push(morton_ring[0]);
    let morton_poly = Polygon::new(LineString::new(morton_ring), vec![]);
    geo_varint()
        .geo(morton_poly.clone())
        .write(w, "poly_morton_ring_no_morton");
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .geo(morton_poly.clone())
        .write(w, "poly_morton_ring_morton");
    // No layout pairs triangles with a vertex dictionary, so the vertices stay plain.
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .tessellate()
        .no_v1()
        .geo(morton_poly)
        .write(w, "poly_morton_ring_morton_tes");

    // Split the Morton curve into two halves and close each into a ring to form a MultiPolygon.
    let mc = morton_curve();
    let half = mc.len() / 2;
    let mut mr1 = mc[..half].to_vec();
    mr1.push(mr1[0]);
    let mut mr2 = mc[half..].to_vec();
    mr2.push(mr2[0]);
    let mp_morton = MultiPolygon(vec![
        Polygon::new(LineString::new(mr1), vec![]),
        Polygon::new(LineString::new(mr2), vec![]),
    ]);
    geo_varint()
        .rings(E::rle_varint())
        .rings2(E::rle_varint())
        .geo(mp_morton.clone())
        .write(w, "poly_multi_morton_ring_no_morton");
    geo_varint()
        .rings(E::rle_varint())
        .rings2(E::rle_varint())
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .geo(mp_morton)
        .write(w, "poly_multi_morton_ring_morton");

    geo_varint()
        .geo(MultiPoint(vec![P1, P2, P3]))
        .write(w, "multipoint");
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .geo(MultiPoint(morton_curve().into_iter().map(Point).collect()))
        .write(w, "multipoint_morton_dictionary-rust");
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .geos(morton_curve().into_iter().map(Point))
        .write(w, "point_morton_dictionary-rust");
    // v2 stores no `bits`, so a decoder reads all 16 bits of each axis: `max + shift` is 2^16 - 1 here.
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .no_v1()
        .geos(
            [(-1, -1), (65_534, -1), (-1, 65_534), (65_534, 65_534)].map(|(x, y)| Point::new(x, y)),
        )
        .write(w, "point_morton_dictionary_16_bits");
    // Split the Morton curve at a different place so that the rings are different lengths,
    // use one as the shell and one as the hole of a single and multi-polygon.
    let quarter = mc.len() / 4;
    let mut mr_shell = mc[..quarter].to_vec();
    mr_shell.push(mr_shell[0]);
    let mut mr_hole = mc[quarter..].to_vec();
    mr_hole.push(mr_hole[0]);
    let poly_with_hole = Polygon::new(LineString::new(mr_shell), vec![LineString::new(mr_hole)]);
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .geo(poly_with_hole.clone())
        .write(w, "poly_morton_hole_morton");
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .geo(MultiPolygon(vec![poly_with_hole]))
        .write(w, "poly_multi_morton_hole_morton");

    geo_varint()
        .no_rings(E::rle_varint())
        .geo(MultiLineString(vec![line1(), line2()]))
        .write(w, "multiline");

    // Regression test for https://github.com/maplibre/maplibre-gl-js/issues/7659:
    // rust encoder and ts decoder disagreed on single-element geometry streams.
    // v1-only: every feature here is a MultiLineString, so v2 writes no types stream to pin.
    geo_varint()
        .meta(E::delta_varint())
        .no_rings(E::rle_varint())
        .no_v2()
        .geo(MultiLineString(vec![line1(), line2()]))
        .write(w, "multiline_meta_delta-rust");

    // Part lengths with Delta and DeltaRle, which a decoder turns into offsets on a path of its own
    geo_varint()
        .no_rings(E::delta_varint())
        .no_v2()
        .geo(MultiLineString(vec![line1(), line2()]))
        .write(w, "multiline_parts_delta-rust");
    geo_varint()
        .no_rings(E::delta_rle_varint())
        .no_v2()
        .geo(MultiLineString(vec![line1(), line2()]))
        .write(w, "multiline_parts_delta_rle-rust");

    // A vec2 vertex dictionary under lines and rings, not only points
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Hilbert)
        .vertex_offsets(E::varint())
        .no_v2()
        .geos([line1(), line2()])
        .write(w, "line_hilbert_dictionary-rust");
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Hilbert)
        .vertex_offsets(E::varint())
        .no_v2()
        .geo(wkt!(POLYGON((0 0, 40 0, 40 40, 0 40, 0 0), (10 10, 10 20, 20 20, 10 10))))
        .write(w, "poly_hilbert_dictionary-rust");
    // An empty hole gets no closing vertex, whether the vertices are sequential or in a
    // vec2 or Morton dictionary
    let empty_hole = || {
        Polygon::new(
            wkt!(LINESTRING(0 0, 40 0, 40 40, 0 40, 0 0)),
            vec![LineString::new(vec![])],
        )
    };
    geo_varint()
        .no_v2()
        .geo(empty_hole())
        .write(w, "poly_empty_hole-rust");
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Hilbert)
        .vertex_offsets(E::varint())
        .no_v2()
        .geo(empty_hole())
        .write(w, "poly_empty_hole_hilbert_dictionary-rust");
    geo_varint()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .no_v2()
        .geo(empty_hole())
        .write(w, "poly_empty_hole_morton_dictionary-rust");

    // Split the Morton curve into two halves to form a MultiLineString with Morton encoding.
    let mline1 = LineString::new(mc[..half].to_vec());
    let mline2 = LineString::new(mc[half..].to_vec());
    geo_varint()
        .no_rings(E::rle_varint())
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::delta_rle_varint())
        .geo(MultiLineString(vec![mline1, mline2]))
        .write(w, "multiline_morton");
}

/// A line of `n` vertices whose steps vary in length and direction.
fn wandering_line(n: usize) -> LineString<i32> {
    const STEPS: [i32; 10] = [12, -12, 14, -14, 24, -28, 48, 12, 13, -15];
    let (mut x, mut y) = (100, 100);
    (0..n)
        .map(|i| {
            x += STEPS[i * 7 % 10];
            y += STEPS[(i * 3 + 1) % 10];
            c(x, y)
        })
        .collect()
}

fn generate_predicted_vertices(w: &mut SynthWriter) {
    geo_varint()
        .geo(line1())
        .geo(wkt!(MULTIPOINT(6 25, 21 41, 23 69)))
        .geo(poly1h())
        .geo(P0)
        .run_aligned()
        .write(w, "mix_line_mpt_polyh_pt_run_aligned");
    geo_varint()
        .geo(wandering_line(24))
        .no_v1()
        .write(w, "line_wandering_predicted");
    geo_varint()
        .geo(wkt!(LINESTRING(196 3904, 292 3808, 388 3712, 484 3616, 580 3520, 676 3424)))
        .no_v1()
        .write(w, "line_diagonal_predicted");
    geo_varint()
        .geo(line1())
        .geo(wkt!(MULTILINESTRING((24 10, 42 18),(30 36, 48 52, 35 62))))
        .no_v1()
        .write(w, "multiline_predicted");
    geo_varint()
        .geo(P0)
        .geo(line1())
        .geo(poly1h())
        .no_v1()
        .write(w, "mix_pt_line_polyh_predicted");
    geo_varint()
        .geo(wkt!(POLYGON((10 10, 10 2, 34 2, 34 10, 30 12, 26 10, 22 13, 18 10, 14 12, 10 10))))
        .geo(wkt!(POLYGON((34 10, 34 18, 10 18, 10 10, 14 12, 18 10, 22 13, 26 10, 30 12, 34 10))))
        .geo(wkt!(POLYGON((34 18, 34 26, 10 26, 10 18, 34 18))))
        .no_v1()
        .write(w, "poly_shared_wall_predicted");
    geo_varint()
        .geo(wkt!(LINESTRING(1979 1950, 2333 2613, 2866 2790, 3227 3619, 3893 3826)))
        .geo(wkt!(LINESTRING(5 11, 530 366, 1003 669, 1150 1733, 1979 1950)))
        .geo(wkt!(LINESTRING(3986 421, 3221 1131, 2702 1475, 1979 1950)))
        .geo(wkt!(LINESTRING(1003 3900, 1517 3104, 1979 1950)))
        .no_v1()
        .write(w, "line_junction_predicted");
    // A contour line at 25 m, whose vertices after the first need no z codeword.
    geo_varint()
        .no_v1()
        .geo(wkt!(LINESTRING(10 40, 22 35, 35 33, 47 36, 58 44, 66 55)))
        .z(-1, decimetres(&[25; 6]))
        .write(w, "z_line_flat_predicted");
    // Three roads meet at one height, and the fourth passes over the junction on a bridge.
    geo_varint()
        .no_v1()
        .geo(wkt!(LINESTRING(1979 1950, 2333 2613, 2866 2790, 3227 3619, 3893 3826)))
        .geo(wkt!(LINESTRING(5 11, 530 366, 1003 669, 1150 1733, 1979 1950)))
        .geo(wkt!(LINESTRING(3986 421, 3221 1131, 2702 1475, 1979 1950)))
        .geo(wkt!(LINESTRING(1003 3900, 1517 3104, 1979 1950)))
        .z(
            -1,
            decimetres(&[
                520, 524, 531, 540, 552, 498, 503, 509, 514, 520, 547, 538, 529, 520, 508, 515, 526,
            ]),
        )
        .write(w, "z_line_junction_predicted");
    // Each house starts on the wall it shares with the house before, walked in the opposite direction.
    geo_varint()
        .geo(wkt!(POLYGON((0 1000, 0 0, 1000 0, 1000 1000, 0 1000))))
        .geo(wkt!(POLYGON((1000 1000, 1000 0, 2200 0, 2200 1000, 1000 1000))))
        .geo(wkt!(POLYGON((2200 1000, 2200 0, 2900 0, 2900 1000, 2200 1000))))
        .geo(wkt!(POLYGON((2900 1000, 2900 0, 4000 0, 4000 1000, 2900 1000))))
        .no_v1()
        .write(w, "poly_terrace_predicted");
    // The second line repeats part of the first, and the other lines start or end at vertices of the first.
    let road = wandering_line(12);
    geo_varint()
        .geo(road.clone())
        .geo(LineString::new(road.0[3..9].to_vec()))
        .geo(wkt!(LINESTRING(112 88, -188 288, -538 418)))
        .geo(wkt!(LINESTRING(148 124, 448 324, 798 454)))
        .geo(wkt!(LINESTRING(600 900, 400 600, 154 154)))
        .no_v1()
        .write(w, "line_copy_junction_predicted");
    // The last step is long in x only.
    geo_varint()
        .geo(wkt!(LINESTRING(5 3, 9 6, 12 4, 16 8, 19 5, 23 9, 27 6, 30 10, 34 7, 38 11, 0 0, 40000 0)))
        .no_v1()
        .write(w, "line_jump_x_predicted");
    // z in millimetres: a gentle slope from 300 m with one 100 m step.
    let heights =
        (0..40).map(|i| 300_000 + 37 * i + (i * 7 % 11) * 5 + if i >= 20 { 100_000 } else { 0 });
    geo_varint()
        .no_v1()
        .geo(wandering_line(40))
        .z(-3, heights.collect())
        .write(w, "z_line_cliff_predicted");
    // Random x, y and z, so every class takes large Rice parameters.
    let scribbles = (0..10).map(|l| {
        (0..10)
            .map(|i| c(scatter(10 * l + i, 1, 4096), scatter(10 * l + i, 2, 4096)))
            .collect::<LineString<i32>>()
    });
    geo_varint()
        .no_v1()
        .geos(scribbles)
        .z(
            -3,
            (0..100)
                .map(|i| 1_000_000 + scatter(i, 3, 262_144))
                .collect(),
        )
        .write(w, "z_lines_scribble_predicted");
    geo_varint()
        .geos([P0, P1, P2, P3])
        .run_aligned()
        .write(w, "points_run_aligned");
    geo_varint()
        .triangles_only()
        .run_aligned()
        .geo(poly1())
        .write(w, "poly_run_aligned_tri");
    // The decoder keeps more than 64 subtrees of its triangle tree pending at once.
    geo_varint()
        .triangles_only()
        .geo(saw_blade(70))
        .write(w, "poly_saw_tri");
    // The empty MultiPoint has the same first vertex as the line after it.
    geo_varint()
        .geo(MultiPoint(vec![]))
        .geo(line1())
        .geo(P0)
        .run_aligned()
        .write(w, "mix_mpt_empty_line_pt_run_aligned");
}

#[derive(Clone, Copy, PartialEq)]
enum Slot {
    Empty,
    Foreign,
    Own,
}

struct EmptyKind {
    name: &'static str,
    empty: Geometry<i32>,
    own: Geometry<i32>,
}

fn empty_kinds() -> Vec<EmptyKind> {
    let kind = |name, empty: Geometry<i32>, own: Geometry<i32>| EmptyKind { name, empty, own };
    let line_a = wkt!(LINESTRING(24 10, 42 18));
    let line_b = wkt!(LINESTRING(30 36, 48 52, 35 62));
    let mline = MIX_TYPES[5].1.clone();
    let mline_gap = MultiLineString(vec![line_a, LineString::new(vec![]), line_b]);
    let mpoly = MultiPolygon(vec![poly1(), poly2()]);
    let mpoly_gap = MultiPolygon(vec![poly1(), wkt!(POLYGON EMPTY), poly2()]);
    let poly_gap = Polygon::new(poly1().exterior().clone(), vec![LineString::new(vec![])]);
    vec![
        kind(
            "mpt",
            MultiPoint(vec![]).into(),
            wkt!(MULTIPOINT(6 25, 21 41)).into(),
        ),
        kind("line", LineString::new(vec![]).into(), line1().into()),
        kind("mline", MultiLineString(vec![]).into(), mline.clone()),
        kind("poly", wkt!(POLYGON EMPTY).into(), poly1().into()),
        kind("mpoly", MultiPolygon(vec![]).into(), mpoly.clone().into()),
        kind("mline_gap", mline_gap.into(), mline),
        kind("mpoly_gap", mpoly_gap.into(), mpoly.into()),
        kind("poly_gap", poly_gap.into(), poly1().into()),
    ]
}

type Base = fn() -> Layer;

fn plain() -> Layer {
    geo_varint().no_v1()
}

fn dict() -> Layer {
    plain()
        .vertex_buffer_type(VertexBufferType::Morton)
        .vertex_offsets(E::varint())
}

fn run_aligned() -> Layer {
    geo_varint().run_aligned()
}

fn tes() -> Layer {
    plain().tessellate()
}

fn tri() -> Layer {
    geo_varint().triangles_only()
}

fn generate_empty_geometries(w: &mut SynthWriter) {
    use Slot::{Empty as Em, Foreign as Fo, Own as Ow};
    let orderings: [(&str, &[Slot]); 8] = [
        ("alone", &[Em]),
        ("first", &[Em, Fo]),
        ("mid", &[Fo, Em, Fo]),
        ("last", &[Fo, Em]),
        ("twice", &[Fo, Em, Em, Fo]),
        ("own_after", &[Ow, Em]),
        ("own_before", &[Em, Ow]),
        ("own_around", &[Ow, Em, Ow]),
    ];
    let slots_of = |name: &str| orderings.iter().find(|o| o.0 == name).expect("ordering").1;
    let point: Geometry<i32> = wkt!(POINT(38 29)).into();
    let polygon = MIX_TYPES[2].1.clone();
    let wider_layouts = [
        ("_line", MIX_TYPES[1].1.clone()),
        ("_poly", polygon.clone()),
        ("_mpoly", MIX_TYPES[6].1.clone()),
    ];

    for kind in &empty_kinds() {
        let gap = kind.name.ends_with("_gap");
        let write = |w: &mut SynthWriter,
                     base: Base,
                     ordering: &str,
                     foreign: &Geometry<i32>,
                     tag: &str| {
            let slots = slots_of(ordering);
            // Without a polygon beside it, a MultiPolygon EMPTY leaves the layer with no part and ring offsets, which mlt-wasm rejects.
            let polygonless = kind.name == "mpoly"
                && !slots.contains(&Ow)
                && matches!(foreign, Geometry::Point(_) | Geometry::LineString(_));
            if polygonless {
                return;
            }
            let layer = slots.iter().fold(base(), |layer, slot| {
                layer.geo(match slot {
                    Em => kind.empty.clone(),
                    Fo => foreign.clone(),
                    Ow => kind.own.clone(),
                })
            });
            layer.write(w, format!("empty_{}_{ordering}{tag}", kind.name));
        };

        let plain_orderings = if gap {
            vec!["alone", "mid", "own_around"]
        } else {
            orderings.iter().map(|o| o.0).collect()
        };
        for ordering in plain_orderings {
            write(w, plain, ordering, &point, "");
        }
        if !gap {
            write(w, run_aligned, "alone", &point, "_run_aligned");
        }
        // A dictionary layout cannot be `alone`: the encoder refuses a Morton dictionary over no vertices.
        let positions = if gap {
            vec!["mid"]
        } else {
            vec!["first", "mid"]
        };
        for ordering in &positions {
            write(w, dict, ordering, &point, "_dict");
            write(w, run_aligned, ordering, &point, "_run_aligned");
        }
        if !gap {
            for (tag, foreign) in &wider_layouts {
                write(w, plain, "mid", foreign, tag);
            }
        }
        if kind.name.contains("poly") {
            let positions = if gap {
                vec!["mid"]
            } else {
                vec!["first", "mid", "last"]
            };
            for ordering in positions {
                write(w, tes, ordering, &polygon, "_tes");
                if !gap {
                    write(w, tri, ordering, &polygon, "_tri");
                }
            }
        }
    }

    let kinds: Vec<_> = empty_kinds()
        .into_iter()
        .filter(|kind| !kind.name.ends_with("_gap"))
        .collect();
    let empties: Vec<Geometry<i32>> = kinds.iter().map(|kind| kind.empty.clone()).collect();
    let forward: Vec<_> = empties.iter().cloned().chain([point.clone()]).collect();
    let reverse: Vec<_> = [point]
        .into_iter()
        .chain(empties.iter().rev().cloned())
        .collect();
    let spaced: Vec<_> = kinds
        .iter()
        .flat_map(|kind| [kind.empty.clone(), kind.own.clone()])
        .collect();
    let layers = [
        ("", plain as Base),
        ("_dict", dict),
        ("_run_aligned", run_aligned),
    ];
    for (suffix, base) in layers {
        for (ordering, geometries) in [
            ("forward", &forward),
            ("reverse", &reverse),
            ("spaced", &spaced),
        ] {
            let layer = base().geos(geometries.clone());
            layer.write(w, format!("empty_all_{ordering}{suffix}"));
        }
    }
}

/// A deterministic pseudo-random value in `0..range`.
fn scatter(i: u32, salt: u32, range: u32) -> i32 {
    let hash = (i ^ salt).wrapping_mul(2_654_435_761) >> 8;
    i32::try_from(hash % range).expect("range fits in i32")
}

/// A bar with `teeth` spikes along its bottom and its top.
fn saw_blade(teeth: i32) -> Polygon<i32> {
    let bottom = (0..teeth).flat_map(|i| [c(20 * i, 100), c(20 * i + 10, 0)]);
    let top = (0..teeth)
        .rev()
        .flat_map(|i| [c(20 * i + 20, 200), c(20 * i + 10, 300)]);
    let mut ring: Vec<Coord<i32>> = bottom.chain([c(20 * teeth, 100)]).chain(top).collect();
    ring.push(ring[0]);
    Polygon::new(LineString::new(ring), vec![])
}

fn write_mix(w: &mut SynthWriter, current: &[usize]) {
    let mut builder = geo_varint();
    let mut builder_t = Some(geo_varint().tessellate());
    let mut builder_tri = Some(geo_varint().triangles_only());
    let mut builder_t_with_lines = Some(geo_varint().tessellate());
    let mut has_polygon = false;
    let mut has_line = false;
    let mut name = format!("mix_{}", current.len());
    for idx in current {
        let mix_type = &MIX_TYPES[*idx];
        builder = builder.geo(mix_type.1.clone());
        write!(&mut name, "_{}", mix_type.0).unwrap();
        let is_polygon = matches!(
            mix_type.1,
            Geometry::<i32>::Polygon(_) | Geometry::<i32>::MultiPolygon(_)
        );
        has_polygon |= is_polygon;
        let is_line = matches!(
            mix_type.1,
            Geometry::<i32>::LineString(_) | Geometry::<i32>::MultiLineString(_)
        );
        has_line |= is_line;
        if let Some(bldr) = builder_t {
            if is_polygon {
                builder_t = Some(bldr.geo(mix_type.1.clone()));
            } else {
                builder_t = None;
            }
        }
        if let Some(bldr) = builder_tri {
            builder_tri = is_polygon.then(|| bldr.geo(mix_type.1.clone()));
        }
        if let Some(b) = builder_t_with_lines {
            if is_polygon || is_line {
                builder_t_with_lines = Some(b.geo(mix_type.1.clone()));
            } else {
                builder_t_with_lines = None;
            }
        }
    }
    if let Some(bldr) = builder_tri {
        bldr.write(w, format!("{name}_tri"));
    }
    if let Some(bldr) = builder_t {
        bldr.write(w, format!("{name}_tes"));
    } else if has_polygon
        && has_line
        && let Some(b) = builder_t_with_lines
    {
        b.write(w, format!("{name}_tes"));
    }
    builder.write(w, &name);
}

fn generate_combinations(w: &mut SynthWriter, k: usize, start: usize, current: &mut Vec<usize>) {
    if current.len() == k {
        write_mix(w, current);
    } else {
        for i in start..MIX_TYPES.len() {
            current.push(i);
            generate_combinations(w, k, i + 1, current);
            current.pop();
        }
    }
}

fn generate_mixed(w: &mut SynthWriter) {
    // Generate all combinations of MIX_TYPES with length 2 or more
    for k in 2..=MIX_TYPES.len() {
        generate_combinations(w, k, 0, &mut Vec::new());
    }
    // Generate A-A (duplicate) and A-B-A patterns
    for idx in 0..MIX_TYPES.len() {
        write_mix(w, &[idx, idx]); // A-A variant
        for idx2 in 0..MIX_TYPES.len() {
            if idx != idx2 {
                write_mix(w, &[idx, idx2, idx]); // A-B-A variant
            }
        }
    }
}

fn generate_extent(w: &mut SynthWriter) {
    for e in [32_i32, 512, 4096, 32_768, 131_072, 1_073_741_824] {
        let v2_legal_extents = 64..=2_097_152;
        let plain = geo_varint()
            .extent(e.cast_unsigned())
            .geo(line![c(0_i32, 0), c(e - 1, e - 1)]);
        let buffered = geo_varint()
            .extent(e.cast_unsigned())
            .geo(line![c(-42_i32, -42), c(e + 42, e + 42)]);
        if v2_legal_extents.contains(&e) {
            plain.write(w, format!("extent_{e}"));
            buffered.write(w, format!("extent_buf_{e}"));
        } else {
            plain.no_v2().write(w, format!("extent_{e}"));
            buffered.no_v2().write(w, format!("extent_buf_{e}"));
        }
    }
}

fn generate_ids(w: &mut SynthWriter) {
    p0().ids(Id::u32(vec![100]), E::varint_with(L::None))
        .write(w, "id");
    p0().ids(Id::u32(vec![u32::MIN]), E::varint_with(L::None))
        .write(w, "id_min");
    p0().ids(Id::u32(vec![u32::MAX]), E::varint_with(L::None))
        .write(w, "id_max");
    p0().ids(Id::u32(vec![u32::MAX]), E::varint_with(L::Delta))
        .write(w, "id_max_delta");
    p0().ids(Id::u32(vec![u32::MAX]), E::varint_with(L::Rle))
        .write(w, "id_max_rle");
    p0().ids(Id::u32(vec![u32::MAX]), E::varint_with(L::DeltaRle))
        .write(w, "id_max_delta_rle");
    p0().ids(Id::u64(vec![9_234_567_890]), E::varint_with(L::None))
        .write(w, "id64");
    p0().ids(Id::u64(vec![u64::MAX]), E::varint_with(L::None))
        .write(w, "id64_max");
    p0().ids(Id::u64(vec![u64::MAX]), E::varint_with(L::Delta))
        .write(w, "id64_max_delta");
    p0().ids(Id::u64(vec![u64::MAX]), E::varint_with(L::Rle))
        .write(w, "id64_max_rle");
    p0().ids(Id::u64(vec![u64::MAX]), E::varint_with(L::DeltaRle))
        .write(w, "id64_max_delta_rle");

    let four_p0 = || geo_varint_with_rle().geos([P0, P0, P0, P0]);
    let dup_id = || Id::u32(vec![103; 4]);
    let dup_u64_id = || Id::u64(vec![9_234_567_890; 4]);

    four_p0()
        .ids(dup_id(), E::varint_with(L::None))
        .write(w, "ids");
    four_p0()
        .ids(dup_id(), E::varint_with(L::Delta))
        .write(w, "ids_delta");
    four_p0()
        .ids(dup_id(), E::varint_with(L::Rle))
        .write(w, "ids_rle");
    four_p0()
        .ids(dup_id(), E::varint_with(L::DeltaRle))
        .write(w, "ids_delta_rle");
    four_p0()
        .ids(dup_u64_id(), E::varint_with(L::None))
        .write(w, "ids64");
    four_p0()
        .ids(dup_u64_id(), E::varint_with(L::Delta))
        .write(w, "ids64_delta");
    four_p0()
        .ids(dup_u64_id(), E::varint_with(L::Rle))
        .write(w, "ids64_rle");
    four_p0()
        .ids(dup_u64_id(), E::varint_with(L::DeltaRle))
        .write(w, "ids64_delta_rle");

    let five_p0 = || geo_varint_with_rle().geos([P0, P0, P0, P0, P0]);
    five_p0()
        .ids(
            Id::opt_u32(vec![Some(100), Some(101), None, Some(105), Some(106)]),
            E::varint_with(L::None),
        )
        .write(w, "ids_opt");
    five_p0()
        .ids(
            Id::opt_u32(vec![Some(100), Some(101), None, Some(105), Some(106)]),
            E::varint_with(L::Delta),
        )
        .write(w, "ids_opt_delta");
    five_p0()
        .ids(
            Id::opt_u64(vec![
                None,
                Some(9_234_567_890),
                Some(101),
                Some(105),
                Some(106),
            ]),
            E::varint_with(L::None),
        )
        .write(w, "ids64_opt");
    five_p0()
        .ids(
            Id::opt_u64(vec![
                None,
                Some(9_234_567_890),
                Some(101),
                Some(105),
                Some(106),
            ]),
            E::varint_with(L::Delta),
        )
        .write(w, "ids64_opt_delta");

    let min_max = || Id::u64(vec![u64::MIN, u64::MAX, u64::MIN, u64::MAX]);
    four_p0()
        .ids(min_max(), E::varint_with(L::None))
        .write(w, "ids64_minmax");
    four_p0()
        .ids(min_max(), E::varint_with(L::Delta))
        .write(w, "ids64_minmax_delta");

    // Deltas 0, -1, -1, -1: the step from 0 to u64::MAX wraps around 64 bits.
    four_p0()
        .ids(
            Id::u64(vec![0, u64::MAX, u64::MAX - 1, u64::MAX - 2]),
            E::varint_with(L::DeltaRle),
        )
        .write(w, "ids64_wrap_delta_rle");

    // A delta of 2^53 - 1 zigzags to 54 bits, more than a double holds exactly.
    let max_f64_int = (1 << 53) - 1;
    four_p0()
        .ids(
            Id::u64(vec![0, max_f64_int, 0, max_f64_int]),
            E::varint_with(L::Delta),
        )
        .write(w, "ids64_53bit_delta");

    // FastPFOR physical encoding for u32 IDs (Rust-only: Java encoder does not support this)
    four_p0().ids(dup_id(), E::fastpfor()).write(w, "ids_fpf");
    four_p0()
        .ids(dup_id(), E::delta_fastpfor())
        .write(w, "ids_delta_fpf");

    let spec_example = || Id::u32(vec![10, 13, 16, 20]);
    four_p0()
        .no_v1()
        .ids(spec_example(), E::varint_with(L::Delta2))
        .write(w, "ids_delta2");
    four_p0()
        .no_v1()
        .ids(spec_example(), E::new(L::Delta2, PhysicalEncoder::None))
        .write(w, "ids_delta2_plain");
    // Fixed-width delta words with a byte length (physical `01`), which no other v2 fixture has.
    four_p0()
        .no_v1()
        .ids(spec_example(), E::new(L::Delta, PhysicalEncoder::None))
        .write(w, "ids_delta_plain");
    // Two full FastPFOR blocks and 44 values in the tail.
    let squares: Vec<u32> = (0..300).map(|n| n * n).collect();
    points(squares.len())
        .no_v1()
        .ids(
            Id::u32(squares),
            E::new(L::Delta2, PhysicalEncoder::FastPFOR),
        )
        .write(w, "ids_delta2_fpf");

    let squares64 = || Id::u64((0..5).map(|n| 9_234_567_890 + 1_000 * n * n).collect());
    points(5)
        .no_v1()
        .ids(squares64(), E::varint_with(L::Delta2))
        .write(w, "ids64_delta2");
    points(5)
        .no_v1()
        .ids(squares64(), E::new(L::Delta2, PhysicalEncoder::None))
        .write(w, "ids64_delta2_plain");
    points(300)
        .no_v1()
        .ids(
            Id::u64((0..300).map(|n| 9_234_567_890 + 7 * n * n).collect()),
            E::fastpfor(),
        )
        .write(w, "ids64_fpf");
    four_p0()
        .no_v1()
        .ids(min_max(), E::varint_with(L::Delta2))
        .write(w, "ids64_minmax_delta2");

    // BitPacked stores at most 32 bits per value, so these 64-bit ids stay below 2^32.
    four_p0()
        .no_v1()
        .ids(Id::u64(vec![0, u64::from(u32::MAX), 1, 9]), E::bitpacked())
        .write(w, "ids64_bp");
}

fn generate_properties(w: &mut SynthWriter) {
    // Properties with special names
    let e_any = E::varint();
    p0().add_prop(e_any, P::bool("", vec![true]))
        .write(w, "prop_empty_name_np");
    p0().add_prop(e_any, P::opt_bool("", vec![Some(true)]))
        .write(w, "prop_empty_name");
    p0().add_prop(e_any, P::bool("hello\u{0000} world\n", vec![true]))
        .write(w, "prop_special_name_np");
    p0().add_prop(
        e_any,
        P::opt_bool("hello\u{0000} world\n", vec![Some(true)]),
    )
    .write(w, "prop_special_name");
    // Names on integer columns, which a decoder reads before it reads booleans
    p0().no_v1()
        .add_prop(e_any, P::u32("道📍", vec![42]))
        .write(w, "prop_u32_utf8_name");
    p0().no_v1()
        .add_prop(e_any, P::u32("a", vec![1]))
        .add_prop(e_any, P::u32("\u{FEFF}a", vec![2]))
        .write(w, "props_bom_name");
    p0().no_v1()
        .ids(Id::u32(vec![1]), E::varint_with(L::None))
        .add_prop(e_any, P::u32("", vec![2]))
        .write(w, "id_prop_empty_name");
    p0().add_prop(e_any, P::bool("val", vec![true]))
        .write(w, "prop_bool_np");
    p0().add_prop(e_any, P::opt_bool("val", vec![Some(true)]))
        .write(w, "prop_bool");
    p0().add_prop(e_any, P::bool("val", vec![false]))
        .write(w, "prop_bool_false_np");
    p0().add_prop(e_any, P::opt_bool("val", vec![Some(false)]))
        .write(w, "prop_bool_false");
    // Two-feature optional bool variants
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_any, P::opt_bool("val", vec![Some(true), None]))
        .write(w, "prop_bool_true_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_any, P::opt_bool("val", vec![None, Some(true)]))
        .write(w, "prop_bool_null_true");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_any, P::opt_bool("val", vec![Some(false), None]))
        .write(w, "prop_bool_false_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_any, P::opt_bool("val", vec![None, Some(false)]))
        .write(w, "prop_bool_null_false");

    let e_int = E::varint();
    // 8-bit columns store raw bytes. VarInt is not allowed on them.
    let e_byte = E::plain();
    let e_byte_delta = E::new(L::Delta, PhysicalEncoder::None);
    p0().no_v1()
        .add_prop(e_byte, P::i8("val", vec![42]))
        .write(w, "prop_i8_np");
    p0().no_v1()
        .add_prop(e_byte, P::opt_i8("val", vec![Some(42)]))
        .write(w, "prop_i8");
    p0().no_v1()
        .add_prop(e_byte_delta, P::i8("val", vec![42]))
        .write(w, "prop_i8_delta_np");
    p0().no_v1()
        .add_prop(e_byte_delta, P::opt_i8("val", vec![Some(42)]))
        .write(w, "prop_i8_delta");
    p0().no_v1()
        .add_prop(E::rle_varint(), P::i8("val", vec![42]))
        .write(w, "prop_i8_rle_np");
    p0().no_v1()
        .add_prop(E::rle_varint(), P::opt_i8("val", vec![Some(42)]))
        .write(w, "prop_i8_rle-rust");
    p0().no_v1()
        .add_prop(E::delta_rle_varint(), P::i8("val", vec![42]))
        .write(w, "prop_i8_delta_rle_np");
    p0().no_v1()
        .add_prop(E::delta_rle_varint(), P::opt_i8("val", vec![Some(42)]))
        .write(w, "prop_i8_delta_rle-rust");
    p0().no_v1()
        .add_prop(e_byte, P::i8("val", vec![-42]))
        .write(w, "prop_i8_neg_np");
    p0().no_v1()
        .add_prop(e_byte, P::opt_i8("val", vec![Some(-42)]))
        .write(w, "prop_i8_neg");
    p0().no_v1()
        .add_prop(E::plain(), P::i8("val", vec![-0x12]))
        .write(w, "prop_i8_plain_np-rust");
    p0().no_v1()
        .add_prop(e_byte, P::i8("val", vec![i8::MIN]))
        .write(w, "prop_i8_min_np");
    p0().no_v1()
        .add_prop(e_byte, P::opt_i8("val", vec![Some(i8::MIN)]))
        .write(w, "prop_i8_min");
    p0().no_v1()
        .add_prop(e_byte, P::i8("val", vec![i8::MAX]))
        .write(w, "prop_i8_max_np");
    p0().no_v1()
        .add_prop(e_byte, P::opt_i8("val", vec![Some(i8::MAX)]))
        .write(w, "prop_i8_max");
    geo_varint_with_rle()
        .no_v1()
        .geos([P0, P0])
        .add_prop(e_byte, P::opt_i8("val", vec![Some(42), None]))
        .write(w, "prop_i8_val_null");
    geo_varint_with_rle()
        .no_v1()
        .geos([P0, P0])
        .add_prop(e_byte, P::opt_i8("val", vec![None, Some(42)]))
        .write(w, "prop_i8_null_val");

    p0().no_v1()
        .add_prop(e_byte, P::u8("val", vec![42]))
        .write(w, "prop_u8_np");
    p0().no_v1()
        .add_prop(e_byte, P::opt_u8("val", vec![Some(42)]))
        .write(w, "prop_u8");
    p0().no_v1()
        .add_prop(e_byte_delta, P::u8("val", vec![42]))
        .write(w, "prop_u8_delta_np");
    p0().no_v1()
        .add_prop(e_byte_delta, P::opt_u8("val", vec![Some(42)]))
        .write(w, "prop_u8_delta");
    p0().no_v1()
        .add_prop(E::rle_varint(), P::u8("val", vec![42]))
        .write(w, "prop_u8_rle_np");
    p0().no_v1()
        .add_prop(E::rle_varint(), P::opt_u8("val", vec![Some(42)]))
        .write(w, "prop_u8_rle-rust");
    p0().no_v1()
        .add_prop(E::delta_rle_varint(), P::u8("val", vec![42]))
        .write(w, "prop_u8_delta_rle_np");
    p0().no_v1()
        .add_prop(E::delta_rle_varint(), P::opt_u8("val", vec![Some(42)]))
        .write(w, "prop_u8_delta_rle-rust");
    p0().no_v1()
        .add_prop(E::plain(), P::u8("val", vec![0x12]))
        .write(w, "prop_u8_plain_np-rust");
    p0().no_v1()
        .add_prop(e_byte, P::u8("val", vec![0]))
        .write(w, "prop_u8_min_np");
    p0().no_v1()
        .add_prop(e_byte, P::opt_u8("val", vec![Some(0)]))
        .write(w, "prop_u8_min");
    p0().no_v1()
        .add_prop(e_byte, P::u8("val", vec![u8::MAX]))
        .write(w, "prop_u8_max_np");
    p0().no_v1()
        .add_prop(e_byte, P::opt_u8("val", vec![Some(u8::MAX)]))
        .write(w, "prop_u8_max");
    geo_varint_with_rle()
        .no_v1()
        .geos([P0, P0])
        .add_prop(e_byte, P::opt_u8("val", vec![Some(42), None]))
        .write(w, "prop_u8_val_null");
    geo_varint_with_rle()
        .no_v1()
        .geos([P0, P0])
        .add_prop(e_byte, P::opt_u8("val", vec![None, Some(42)]))
        .write(w, "prop_u8_null_val");

    // Cases where one-byte storage differs from varints: run values of 0x80 or more,
    // and deltas that wrap at 8 bits.
    points(4)
        .no_v1()
        .add_prop(E::rle_varint(), P::u8("val", vec![200, 200, 200, 7]))
        .write(w, "props_u8_rle_np");
    points(4)
        .no_v1()
        .add_prop(E::rle_varint(), P::i8("val", vec![-100, -100, -100, 5]))
        .write(w, "props_i8_rle_np");
    points(3)
        .no_v1()
        .add_prop(e_byte_delta, P::u8("val", vec![250, 2, 5]))
        .write(w, "props_u8_delta_np");
    points(4)
        .no_v1()
        .add_prop(
            E::delta_rle_varint(),
            P::i8("val", vec![127, -128, -127, -126]),
        )
        .write(w, "props_i8_delta_rle_np");

    p0().add_prop(e_int, P::i32("val", vec![42]))
        .write(w, "prop_i32_np");
    p0().add_prop(e_int, P::opt_i32("val", vec![Some(42)]))
        .write(w, "prop_i32");
    // Single-value variants hit the CONST/SEQUENCE path the multi-feature props_* tests miss.
    p0().add_prop(E::delta_varint(), P::i32("val", vec![42]))
        .write(w, "prop_i32_delta_np");
    p0().add_prop(E::delta_varint(), P::opt_i32("val", vec![Some(42)]))
        .write(w, "prop_i32_delta");
    p0().add_prop(E::rle_varint(), P::i32("val", vec![42]))
        .write(w, "prop_i32_rle_np");
    p0().add_prop(E::rle_varint(), P::opt_i32("val", vec![Some(42)]))
        .write(w, "prop_i32_rle-rust");
    p0().add_prop(E::delta_rle_varint(), P::i32("val", vec![42]))
        .write(w, "prop_i32_delta_rle_np");
    p0().add_prop(E::delta_rle_varint(), P::opt_i32("val", vec![Some(42)]))
        .write(w, "prop_i32_delta_rle-rust");
    p0().add_prop(e_int, P::i32("val", vec![-42]))
        .write(w, "prop_i32_neg_np");
    p0().add_prop(e_int, P::opt_i32("val", vec![Some(-42)]))
        .write(w, "prop_i32_neg");
    p0().add_prop(E::plain(), P::i32("val", vec![-0x1234_5678]))
        .write(w, "prop_i32_plain_np-rust");
    p0().add_prop(e_int, P::i32("val", vec![i32::MIN]))
        .write(w, "prop_i32_min_np");
    p0().add_prop(e_int, P::opt_i32("val", vec![Some(i32::MIN)]))
        .write(w, "prop_i32_min");
    p0().add_prop(e_int, P::i32("val", vec![i32::MAX]))
        .write(w, "prop_i32_max_np");
    p0().add_prop(e_int, P::opt_i32("val", vec![Some(i32::MAX)]))
        .write(w, "prop_i32_max");
    // Two-feature optional i32 variants
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_int, P::opt_i32("val", vec![Some(42), None]))
        .write(w, "prop_i32_val_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_int, P::opt_i32("val", vec![None, Some(42)]))
        .write(w, "prop_i32_null_val");

    p0().add_prop(e_int, P::u32("val", vec![42]))
        .write(w, "prop_u32_np");
    p0().add_prop(e_int, P::opt_u32("val", vec![Some(42)]))
        .write(w, "prop_u32");
    p0().add_prop(E::delta_varint(), P::u32("val", vec![42]))
        .write(w, "prop_u32_delta_np");
    p0().add_prop(E::delta_varint(), P::opt_u32("val", vec![Some(42)]))
        .write(w, "prop_u32_delta");
    p0().add_prop(E::rle_varint(), P::u32("val", vec![42]))
        .write(w, "prop_u32_rle_np");
    p0().add_prop(E::rle_varint(), P::opt_u32("val", vec![Some(42)]))
        .write(w, "prop_u32_rle-rust");
    p0().add_prop(E::delta_rle_varint(), P::u32("val", vec![42]))
        .write(w, "prop_u32_delta_rle_np");
    p0().add_prop(E::delta_rle_varint(), P::opt_u32("val", vec![Some(42)]))
        .write(w, "prop_u32_delta_rle-rust");
    p0().add_prop(E::plain(), P::u32("val", vec![0x1234_5678]))
        .write(w, "prop_u32_plain_np-rust");
    p0().add_prop(e_int, P::u32("val", vec![0]))
        .write(w, "prop_u32_min_np");
    p0().add_prop(e_int, P::opt_u32("val", vec![Some(0)]))
        .write(w, "prop_u32_min");
    p0().add_prop(e_int, P::u32("val", vec![u32::MAX]))
        .write(w, "prop_u32_max_np");
    p0().add_prop(e_int, P::opt_u32("val", vec![Some(u32::MAX)]))
        .write(w, "prop_u32_max");
    // Two-feature optional u32 variants
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_int, P::opt_u32("val", vec![Some(42), None]))
        .write(w, "prop_u32_val_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_int, P::opt_u32("val", vec![None, Some(42)]))
        .write(w, "prop_u32_null_val");
    geo_varint_with_rle()
        .geos([P0, P0])
        .no_v1()
        .add_prop(e_int, P::opt_u32("val", vec![None, None]))
        .write(w, "prop_u32_all_null");

    p0().add_prop(e_int, P::i64("val", vec![9_876_543_210]))
        .write(w, "prop_i64_np");
    p0().add_prop(e_int, P::opt_i64("val", vec![Some(9_876_543_210)]))
        .write(w, "prop_i64");
    p0().add_prop(E::delta_varint(), P::i64("val", vec![9_876_543_210]))
        .write(w, "prop_i64_delta_np");
    p0().add_prop(
        E::delta_varint(),
        P::opt_i64("val", vec![Some(9_876_543_210)]),
    )
    .write(w, "prop_i64_delta");
    p0().add_prop(E::rle_varint(), P::i64("val", vec![9_876_543_210]))
        .write(w, "prop_i64_rle_np");
    p0().add_prop(
        E::rle_varint(),
        P::opt_i64("val", vec![Some(9_876_543_210)]),
    )
    .write(w, "prop_i64_rle-rust");
    p0().add_prop(E::delta_rle_varint(), P::i64("val", vec![9_876_543_210]))
        .write(w, "prop_i64_delta_rle_np");
    p0().add_prop(
        E::delta_rle_varint(),
        P::opt_i64("val", vec![Some(9_876_543_210)]),
    )
    .write(w, "prop_i64_delta_rle-rust");
    p0().add_prop(e_int, P::i64("val", vec![-9_876_543_210]))
        .write(w, "prop_i64_neg_np");
    p0().add_prop(e_int, P::opt_i64("val", vec![Some(-9_876_543_210)]))
        .write(w, "prop_i64_neg");
    p0().add_prop(E::plain(), P::i64("val", vec![-0x0123_4567_89AB_CDEF]))
        .write(w, "prop_i64_plain_np-rust");
    p0().add_prop(e_int, P::i64("val", vec![i64::MIN]))
        .write(w, "prop_i64_min_np");
    p0().add_prop(e_int, P::opt_i64("val", vec![Some(i64::MIN)]))
        .write(w, "prop_i64_min");
    p0().add_prop(e_int, P::i64("val", vec![i64::MAX]))
        .write(w, "prop_i64_max_np");
    p0().add_prop(e_int, P::opt_i64("val", vec![Some(i64::MAX)]))
        .write(w, "prop_i64_max");
    // Two-feature optional i64 variants
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_int, P::opt_i64("val", vec![Some(9_876_543_210), None]))
        .write(w, "prop_i64_val_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_int, P::opt_i64("val", vec![None, Some(9_876_543_210)]))
        .write(w, "prop_i64_null_val");

    p0().add_prop(e_int, P::u64("bignum", vec![1_234_567_890_123_456_789]))
        .write(w, "prop_u64_np");
    p0().add_prop(
        e_int,
        P::opt_u64("bignum", vec![Some(1_234_567_890_123_456_789)]),
    )
    .write(w, "prop_u64");
    p0().add_prop(E::plain(), P::u64("bignum", vec![0x0123_4567_89AB_CDEF]))
        .write(w, "prop_u64_plain_np-rust");
    p0().add_prop(e_int, P::u64("bignum", vec![0]))
        .write(w, "prop_u64_min_np");
    p0().add_prop(e_int, P::opt_u64("bignum", vec![Some(0)]))
        .write(w, "prop_u64_min");
    p0().add_prop(e_int, P::u64("bignum", vec![u64::MAX]))
        .write(w, "prop_u64_max_np");
    p0().add_prop(e_int, P::opt_u64("bignum", vec![Some(u64::MAX)]))
        .write(w, "prop_u64_max");
    // The exact shape that hid the const un-ZigZag bug, from real ev.mlt tiles.
    p0().add_prop(
        E::delta_varint(),
        P::u64("bignum", vec![1_234_567_890_123_456_789]),
    )
    .write(w, "prop_u64_delta_np");
    p0().add_prop(
        E::delta_varint(),
        P::opt_u64("bignum", vec![Some(1_234_567_890_123_456_789)]),
    )
    .write(w, "prop_u64_delta");
    p0().add_prop(
        E::rle_varint(),
        P::u64("bignum", vec![1_234_567_890_123_456_789]),
    )
    .write(w, "prop_u64_rle_np");
    p0().add_prop(
        E::rle_varint(),
        P::opt_u64("bignum", vec![Some(1_234_567_890_123_456_789)]),
    )
    .write(w, "prop_u64_rle-rust");
    p0().add_prop(
        E::delta_rle_varint(),
        P::u64("bignum", vec![1_234_567_890_123_456_789]),
    )
    .write(w, "prop_u64_delta_rle_np");
    p0().add_prop(
        E::delta_rle_varint(),
        P::opt_u64("bignum", vec![Some(1_234_567_890_123_456_789)]),
    )
    .write(w, "prop_u64_delta_rle-rust");
    // Two-feature optional u64 variants (key is "val" to match Java)
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(
            e_int,
            P::opt_u64("val", vec![Some(1_234_567_890_123_456_789), None]),
        )
        .write(w, "prop_u64_val_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(
            e_int,
            P::opt_u64("val", vec![None, Some(1_234_567_890_123_456_789)]),
        )
        .write(w, "prop_u64_null_val");

    let e_fl = E::varint();
    #[expect(clippy::approx_constant)]
    p0().add_prop(e_fl, P::f32("val", vec![3.14]))
        .write(w, "prop_f32_np");
    #[expect(clippy::approx_constant)]
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(3.14)]))
        .write(w, "prop_f32");
    p0().add_prop(e_fl, P::f32("val", vec![f32::NEG_INFINITY]))
        .write(w, "prop_f32_neg_inf_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(f32::NEG_INFINITY)]))
        .write(w, "prop_f32_neg_inf");
    p0().add_prop(e_fl, P::f32("val", vec![f32::from_bits(1)]))
        .write(w, "prop_f32_min_val_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(f32::from_bits(1))]))
        .write(w, "prop_f32_min_val");
    p0().add_prop(e_fl, P::f32("val", vec![f32::MIN_POSITIVE]))
        .write(w, "prop_f32_min_norm_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(f32::MIN_POSITIVE)]))
        .write(w, "prop_f32_min_norm");
    p0().add_prop(e_fl, P::f32("val", vec![0.0]))
        .write(w, "prop_f32_zero_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(0.0)]))
        .write(w, "prop_f32_zero");
    p0().add_prop(e_fl, P::f32("val", vec![-0.0]))
        .write(w, "prop_f32_neg_zero_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(-0.0)]))
        .write(w, "prop_f32_neg_zero");
    p0().add_prop(e_fl, P::f32("val", vec![f32::MAX]))
        .write(w, "prop_f32_max_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(f32::MAX)]))
        .write(w, "prop_f32_max");
    p0().add_prop(e_fl, P::f32("val", vec![f32::INFINITY]))
        .write(w, "prop_f32_pos_inf_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(f32::INFINITY)]))
        .write(w, "prop_f32_pos_inf");
    p0().add_prop(e_fl, P::f32("val", vec![f32::NAN]))
        .write(w, "prop_f32_nan_np");
    p0().add_prop(e_fl, P::opt_f32("val", vec![Some(f32::NAN)]))
        .write(w, "prop_f32_nan");
    // Two-feature optional f32 variants
    #[expect(clippy::approx_constant)]
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_fl, P::opt_f32("val", vec![Some(3.14), None]))
        .write(w, "prop_f32_val_null");
    #[expect(clippy::approx_constant)]
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_fl, P::opt_f32("val", vec![None, Some(3.14)]))
        .write(w, "prop_f32_null_val");

    p0().add_prop(e_fl, P::f64("val", vec![std::f64::consts::PI]))
        .write(w, "prop_f64_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(std::f64::consts::PI)]))
        .write(w, "prop_f64");
    p0().add_prop(e_fl, P::f64("val", vec![f64::NAN]))
        .write(w, "prop_f64_nan_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(f64::NAN)]))
        .write(w, "prop_f64_nan");
    p0().add_prop(e_fl, P::f64("val", vec![f64::NEG_INFINITY]))
        .write(w, "prop_f64_neg_inf_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(f64::NEG_INFINITY)]))
        .write(w, "prop_f64_neg_inf");
    p0().add_prop(e_fl, P::f64("val", vec![f64::from_bits(1)]))
        .write(w, "prop_f64_min_val_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(f64::from_bits(1))]))
        .write(w, "prop_f64_min_val");
    p0().add_prop(e_fl, P::f64("val", vec![f64::MIN_POSITIVE]))
        .write(w, "prop_f64_min_norm_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(f64::MIN_POSITIVE)]))
        .write(w, "prop_f64_min_norm");
    p0().add_prop(e_fl, P::f64("val", vec![-0.0_f64]))
        .write(w, "prop_f64_neg_zero_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(-0.0_f64)]))
        .write(w, "prop_f64_neg_zero");
    p0().add_prop(e_fl, P::f64("val", vec![0.0_f64]))
        .write(w, "prop_f64_zero_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(0.0_f64)]))
        .write(w, "prop_f64_zero");
    p0().add_prop(e_fl, P::f64("val", vec![f64::MAX]))
        .write(w, "prop_f64_max_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(f64::MAX)]))
        .write(w, "prop_f64_max");
    p0().add_prop(e_fl, P::f64("val", vec![f64::INFINITY]))
        .write(w, "prop_f64_pos_inf_np");
    p0().add_prop(e_fl, P::opt_f64("val", vec![Some(f64::INFINITY)]))
        .write(w, "prop_f64_pos_inf");
    // Two-feature optional f64 variants
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(
            e_fl,
            P::opt_f64("val", vec![Some(std::f64::consts::PI), None]),
        )
        .write(w, "prop_f64_val_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(
            e_fl,
            P::opt_f64("val", vec![None, Some(std::f64::consts::PI)]),
        )
        .write(w, "prop_f64_null_val");

    let e_str = E::varint();
    p0().add_prop(e_str, P::str("val", [""]))
        .write(w, "prop_str_empty_np");
    p0().add_prop(e_str, P::opt_str("val", [Some("")]))
        .write(w, "prop_str_empty");
    p0().add_prop(e_str, P::str("val", ["42"]))
        .write(w, "prop_str_ascii_np");
    p0().add_prop(e_str, P::opt_str("val", [Some("42")]))
        .write(w, "prop_str_ascii");
    p0().add_prop(e_str, P::str("val", ["Line1\n\t\"quoted\"\\path"]))
        .write(w, "prop_str_escape_np");
    p0().add_prop(
        e_str,
        P::opt_str("val", [Some("Line1\n\t\"quoted\"\\path")]),
    )
    .write(w, "prop_str_escape");
    p0().add_prop(e_str, P::str("val", ["München 📍 cafe\u{0301}"]))
        .write(w, "prop_str_unicode_np");
    p0().add_prop(e_str, P::opt_str("val", [Some("München 📍 cafe\u{0301}")]))
        .write(w, "prop_str_unicode");
    p0().add_prop(e_str, P::str("val", ["hello\u{0000} world\n"]))
        .write(w, "prop_str_special_np");
    p0().add_prop(e_str, P::opt_str("val", [Some("hello\u{0000} world\n")]))
        .write(w, "prop_str_special");
    // Two-feature optional str variants
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_str, P::opt_str("val", [Some("42"), None]))
        .write(w, "prop_str_val_null");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_str, P::opt_str("val", [None, Some("42")]))
        .write(w, "prop_str_null_val");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_str, P::opt_str("val", [Some(""), None]))
        .write(w, "prop_str_val_empty");
    geo_varint_with_rle()
        .geos([P0, P0])
        .add_prop(e_str, P::opt_str("val", [None, Some("")]))
        .write(w, "prop_str_empty_val");

    p0().add_prop(E::varint(), P::bool("active", vec![true]))
        .add_prop(E::varint(), P::u64("biggest", vec![0])) // FIXME: this should be u64, but java does it this way
        .add_prop(E::varint(), P::i32("bignum", vec![42]))
        .add_prop(E::varint(), P::i32("count", vec![42]))
        .add_prop(E::varint(), P::u32("medium", vec![100]))
        .add_prop(E::varint(), P::str("name", ["Test Point"]))
        .add_prop(E::varint(), P::f64("precision", vec![0.123_456_789]))
        .add_prop(E::varint(), P::f32("temp", vec![25.5]))
        .write(w, "props_mixed_np");
    p0().add_prop(E::varint(), P::opt_bool("active", vec![Some(true)]))
        .add_prop(E::varint(), P::opt_u64("biggest", vec![Some(0)]))
        .add_prop(E::varint(), P::opt_i32("bignum", vec![Some(42)]))
        .add_prop(E::varint(), P::opt_i32("count", vec![Some(42)]))
        .add_prop(E::varint(), P::opt_u32("medium", vec![Some(100)]))
        .add_prop(E::varint(), P::opt_str("name", [Some("Test Point")]))
        .add_prop(
            E::varint(),
            P::opt_f64("precision", vec![Some(0.123_456_789)]),
        )
        .add_prop(E::varint(), P::opt_f32("temp", vec![Some(25.5)]))
        .write(w, "props_mixed");

    generate_props_i32(w);
    generate_props_i64_runs(w);
    generate_props_u32(w);
    generate_props_u64(w);
    generate_props_delta2(w);
    generate_props_bp(w);
    generate_props_fpf64(w);
    generate_float_codecs(w);
    generate_props_str(w);
    generate_shared_presence(w);
    generate_presence_codings(w);
    generate_shared_dictionaries(w);
}

/// Vertex-scoped columns, which hold one value per vertex instead of per feature.
///
/// A v1 layer has nowhere to put one, so these fixtures are v2 only.
fn generate_m_values(w: &mut SynthWriter) {
    // Three lines of 3, 3 and 2 vertices: 8 vertices in the layer's sequence.
    let short = wkt!(LINESTRING(5 38, 12 45));
    geo_varint()
        .no_v1()
        .geos(vec![line1(), line2(), short])
        .add_m_value(
            E::delta_varint(),
            M::new("dist", None, MV::U32(vec![0, 10, 25, 0, 15, 40, 0, 12])),
        )
        .add_m_value(
            E::varint(),
            // Null on the middle line, which therefore stores no values at all.
            M::new(
                "height",
                Some(vec![true, false, true]),
                MV::I32(vec![-3, 4, 9, 2, 7]),
            ),
        )
        .write(w, "mvalues");

    generate_m_value_types(w);
    generate_m_value_geometries(w);
    generate_m_value_presence(w);
    generate_m_value_encodings(w);
    generate_m_value_counts(w);
}

/// Columns whose value is a tree of nodes rather than one scalar.
///
/// A v1 layer has nowhere to put one, so these fixtures are v2 only.
fn generate_nested(w: &mut SynthWriter) {
    // Two leaves of different types, so the struct cannot be rewritten as a map.
    geo_varint()
        .geos([P1, P2, P3])
        .no_v1()
        .add_nested(StagedNested::new(
            "obj",
            StagedInterior::Struct(StagedStruct::new(
                None,
                [
                    ("name", str_leaf(None, ["ab", "cd", "ef"])),
                    // Null on the middle feature, which therefore stores no value.
                    ("rank", i32_leaf(Some(vec![true, false, true]), vec![7, 9])),
                ],
            )),
        ))
        .write(w, "nested_struct");

    // Lists of 2 and 1 structs, so the lengths stream is not all ones.
    geo_varint()
        .geos([P1, P2])
        .no_v1()
        .add_nested(StagedNested::new(
            "items",
            StagedInterior::List(StagedList::new(
                None,
                vec![2, 1],
                StagedNode::Interior(StagedInterior::Struct(StagedStruct::new(
                    None,
                    [
                        ("id", i32_leaf(None, vec![1, 2, 3])),
                        ("tag", str_leaf(None, ["hi", "lo", "hi"])),
                    ],
                ))),
            )),
        ))
        .write(w, "nested_list_struct");

    // Both features carry both keys, so the key dictionary holds two entries for four uses.
    geo_varint()
        .no_v1()
        .geos([P1, P2])
        .add_nested(StagedNested::new(
            "tags",
            StagedInterior::Map(StagedMap::new(
                None,
                vec![2, 2],
                vec!["en".into(), "de".into(), "en".into(), "de".into()],
                str_leaf(None, ["sea", "meer", "hill", "berg"]),
            )),
        ))
        .nested_str_dict("tags", E::varint(), E::varint())
        .write(w, "nested_map_str");

    geo_varint()
        .no_v1()
        .geos([P0, P1, P2, P3])
        .add_nested(StagedNested::new(
            "tags",
            StagedInterior::Map(StagedMap::new(
                None,
                vec![3, 2, 2, 3],
                ["de", "en", "fr", "de", "fr", "en", "fr", "de", "en", "fr"]
                    .map(ToString::to_string)
                    .to_vec(),
                str_leaf(
                    None,
                    [
                        "berg", "hill", "mont", "see", "lac", "sea", "mer", "fluss", "river",
                        "riviere",
                    ],
                ),
            )),
        ))
        .write(w, "nested_map");

    generate_nested_paths(w);
}

/// Nested columns for decoder paths the other nested fixtures miss: Boolean RLE presence, explicit counts below a list, and interior nodes inside a list element.
fn generate_nested_paths(w: &mut SynthWriter) {
    // `addr` is null in rows 0-51 and present in rows 52-77, so its presence is smaller as Boolean RLE than as a bitmap.
    // `addr` is not below a list, so the counts of `city` and `zip` are the number of set bits in that presence.
    let rows = 0..78;
    let addr_rows = 52..78;
    let has_zip = |row: &i32| row % 5 != 0;
    let zip = i32_leaf(
        Some(addr_rows.clone().map(|row| has_zip(&row)).collect()),
        addr_rows
            .clone()
            .filter(has_zip)
            .map(|row| 10_000 + row)
            .collect(),
    );
    let city = str_leaf(None, addr_rows.clone().map(|row| format!("c{row}")));
    let addr = struct_node(
        Some(rows.clone().map(|row| addr_rows.contains(&row)).collect()),
        [("city", city), ("zip", zip)],
    );
    let id = i32_leaf(None, rows.clone().map(|row| row * 3).collect());
    let obj = StagedStruct::new(None, [("id", id), ("addr", addr)]);
    points(rows.len())
        .no_v1()
        .add_nested(StagedNested::new("obj", StagedInterior::Struct(obj)))
        .write(w, "nested_struct_presence_rle");

    // 7 structs around a leaf, the 8 levels the format allows. No node stores presence.
    let mut inner = i32_leaf(None, vec![1, 2]);
    for name in ["h", "g", "f", "e", "d", "c"] {
        inner = struct_node(None, [(name, inner)]);
    }
    let deepest = StagedStruct::new(None, [("b", inner)]);
    geo_varint()
        .no_v1()
        .geos([P1, P2])
        .add_nested(StagedNested::new("a", StagedInterior::Struct(deepest)))
        .write(w, "nested_max_depth");

    // Feature 1 has no `items`, feature 2 has an empty list, and the second map of feature 3 is null.
    // Counts below a list are explicit, so every map stream stores its count.
    let maps = map_node(
        Some(vec![true, true, false, true]),
        vec![2, 1, 3],
        ["en", "de", "fr", "de", "en", "it"]
            .map(String::from)
            .to_vec(),
        i32_leaf(None, vec![1, 2, 3, 4, 5, 6]),
    );
    let items = StagedList::new(Some(vec![true, false, true, true]), vec![2, 0, 2], maps);
    geo_varint()
        .no_v1()
        .geos([P0, P1, P2, P3])
        .add_nested(StagedNested::new("items", StagedInterior::List(items)))
        .write(w, "nested_list_map");

    // Even elements have fields `a`, `b`, `c` and `s`, odd elements have `l`, `m` and `t`.
    // Counts below a list are explicit, and feature 2 has no `items`.
    let evens: Vec<i32> = (0..16).step_by(2).collect();
    let odds: Vec<i32> = (1..16).step_by(2).collect();
    let on_evens = || Some((0..16).map(|e| e % 2 == 0).collect::<Vec<_>>());
    let on_odds = || Some((0..16).map(|e| e % 2 == 1).collect::<Vec<_>>());
    let named = |prefix: &str, of: &[i32]| -> Vec<String> {
        of.iter().map(|e| format!("{prefix}{e}")).collect()
    };
    let keys_of = |e: i32| {
        if e % 4 == 1 {
            vec!["de", "en"]
        } else {
            vec!["en"]
        }
    };

    let s = struct_node(
        on_evens(),
        [
            ("x", i32_leaf(None, evens.iter().map(|e| e + 100).collect())),
            ("y", str_leaf(None, named("y", &evens))),
        ],
    );
    let l = list_node(
        on_odds(),
        odds.iter().map(|e| (e % 3).cast_unsigned()).collect(),
        i32_leaf(
            None,
            odds.iter()
                .flat_map(|e| (0..e % 3).map(move |j| 1000 + e * 10 + j))
                .collect(),
        ),
    );
    let m = map_node(
        on_odds(),
        odds.iter()
            .map(|&e| u32::try_from(keys_of(e).len()).unwrap())
            .collect(),
        odds.iter()
            .flat_map(|&e| keys_of(e))
            .map(String::from)
            .collect(),
        str_leaf(
            None,
            odds.iter()
                .flat_map(|&e| keys_of(e).into_iter().map(move |key| format!("{key}{e}"))),
        ),
    );
    let element = struct_node(
        None,
        [
            (
                "a",
                i32_leaf(on_evens(), evens.iter().map(|e| e * 10).collect()),
            ),
            ("b", str_leaf(on_evens(), named("b", &evens))),
            (
                "c",
                i32_leaf(on_evens(), evens.iter().map(|e| -e).collect()),
            ),
            ("s", s),
            ("l", l),
            ("m", m),
            ("t", str_leaf(on_odds(), named("t", &odds))),
        ],
    );
    let items = StagedList::new(
        Some(vec![true, true, false, true, true]),
        vec![4, 4, 4, 4],
        element,
    );
    geo_varint()
        .no_v1()
        .geos([P0, P1, P2, P3, PH1])
        .add_nested(StagedNested::new("items", StagedInterior::List(items)))
        .write(w, "nested_list_struct_interiors");

    // One leaf for each data type that no other nested fixture uses.
    let max_safe_integer = 9_007_199_254_740_991;
    let obj = StagedStruct::new(
        None,
        [
            ("bool", leaf(MV::Bool(vec![true, false, true]))),
            ("i8", leaf(MV::I8(vec![-128, 0, 127]))),
            ("u8", leaf(MV::U8(vec![0, 128, 255]))),
            ("u32", leaf(MV::U32(vec![0, 3_000_000_000, u32::MAX]))),
            (
                "i64",
                leaf(MV::I64(vec![-5_000_000_000, 0, max_safe_integer])),
            ),
            (
                "u64",
                leaf(MV::U64(vec![
                    0,
                    5_000_000_000,
                    max_safe_integer.cast_unsigned(),
                ])),
            ),
            ("f32", leaf(MV::F32(vec![1.5, -0.25, 1024.125]))),
            ("f64", leaf(MV::F64(vec![-2.5, 0.1, 1e300]))),
        ],
    );
    geo_varint()
        .no_v1()
        .geos([P1, P2, P3])
        .add_nested(StagedNested::new("obj", StagedInterior::Struct(obj)))
        .write(w, "nested_struct_types");
}

fn struct_node<K: Into<String>>(
    presence: Option<Vec<bool>>,
    fields: impl IntoIterator<Item = (K, StagedNode)>,
) -> StagedNode {
    StagedNode::Interior(StagedInterior::Struct(StagedStruct::new(presence, fields)))
}

fn list_node(presence: Option<Vec<bool>>, lengths: Vec<u32>, element: StagedNode) -> StagedNode {
    StagedNode::Interior(StagedInterior::List(StagedList::new(
        presence, lengths, element,
    )))
}

fn map_node(
    presence: Option<Vec<bool>>,
    lengths: Vec<u32>,
    keys: Vec<String>,
    value: StagedNode,
) -> StagedNode {
    StagedNode::Interior(StagedInterior::Map(StagedMap::new(
        presence, lengths, keys, value,
    )))
}

/// A leaf without a presence stream.
fn leaf(values: MV) -> StagedNode {
    StagedNode::Leaf(StagedLeaf::new(None, values))
}

/// A string leaf.
fn str_leaf(
    presence: Option<Vec<bool>>,
    values: impl IntoIterator<Item = impl AsRef<str>>,
) -> StagedNode {
    let values = values
        .into_iter()
        .map(|v| CompactString::from(v.as_ref()))
        .collect();
    StagedNode::Leaf(StagedLeaf::new(presence, MV::Str(values)))
}

/// An `i32` leaf.
fn i32_leaf(presence: Option<Vec<bool>>, values: Vec<i32>) -> StagedNode {
    StagedNode::Leaf(StagedLeaf::new(presence, MV::I32(values)))
}

/// The layer every m-value fixture that is not about geometry runs over:
/// three lines of 3, 3 and 2 vertices, so the sequence is 8 vertices long
/// and no feature boundary lines up with a power of two.
fn m_lines() -> Layer {
    geo_varint().geos(vec![line1(), line2(), wkt!(LINESTRING(5 38, 12 45))])
}

/// One fixture per data type an m-value column may hold, codes `0x2`-`0xB`.
fn generate_m_value_types(w: &mut SynthWriter) {
    let e = E::varint();

    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new(
                "val",
                None,
                MV::Bool(vec![true, false, true, true, false, false, true, false]),
            ),
        )
        .write(w, "mvalues_bool");
    m_lines()
        .no_v1()
        .add_m_value(
            E::plain(),
            M::new("val", None, MV::I8(vec![-128, -3, -1, 0, 1, 3, 126, 127])),
        )
        .write(w, "mvalues_i8");
    m_lines()
        .no_v1()
        .add_m_value(
            E::plain(),
            M::new("val", None, MV::U8(vec![0, 1, 2, 3, 128, 200, 254, 255])),
        )
        .write(w, "mvalues_u8");
    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new(
                "val",
                None,
                MV::I32(vec![i32::MIN, -70_000, -1, 0, 1, 70_000, 2, i32::MAX]),
            ),
        )
        .write(w, "mvalues_i32");
    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new(
                "val",
                None,
                MV::U32(vec![0, 1, 127, 128, 16_383, 16_384, 70_000, u32::MAX]),
            ),
        )
        .write(w, "mvalues_u32");
    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new(
                "val",
                None,
                MV::I64(vec![
                    i64::MIN,
                    -5_000_000_000,
                    -1,
                    0,
                    1,
                    2,
                    5_000_000_000,
                    i64::MAX,
                ]),
            ),
        )
        .write(w, "mvalues_i64");
    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new(
                "val",
                None,
                MV::U64(vec![0, 1, 2, 3, 5_000_000_000, 6_000_000_000, 7, u64::MAX]),
            ),
        )
        .write(w, "mvalues_u64");
    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new(
                "val",
                None,
                MV::F32(vec![
                    -1.5,
                    0.0,
                    0.25,
                    1.5,
                    f32::MIN,
                    f32::MAX,
                    f32::NAN,
                    -0.0,
                ]),
            ),
        )
        .write(w, "mvalues_f32");
    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new(
                "val",
                None,
                MV::F64(vec![
                    -1.5,
                    0.0,
                    0.25,
                    1.5,
                    f64::MIN,
                    f64::MAX,
                    f64::NAN,
                    -0.0,
                ]),
            ),
        )
        .write(w, "mvalues_f64");
    m_lines()
        .no_v1()
        .add_m_value(e, M::new("val", None, MV::Str(m_strings())))
        .write(w, "mvalues_str_plain");
}

/// Eight strings for a vertex-scoped string column, repeating so a dictionary has something to fold.
fn m_strings() -> Vec<CompactString> {
    [
        "north", "east", "north", "south", "west", "east", "north", "",
    ]
    .into_iter()
    .map(CompactString::from)
    .collect()
}

/// Every geometry layout an m-value section is allowed to sit on, `0x2`-`0xB` and `0xD`.
///
/// `Points`, `PointsDict` and `TessPolygons` carry no per-feature vertex count,
/// so they are rejected rather than covered here.
///
/// Each dictionary layout repeats vertices, so its dictionary is shorter than the
/// sequence the vertex offsets spell out and the column still holds one value per offset.
fn generate_m_value_geometries(w: &mut SynthWriter) {
    let e = E::delta_varint();
    let vals = |n: u32| M::new("dist", None, MV::U32((0..n).map(|i| i * 5).collect()));
    let dict = |layer: Layer| {
        layer
            .vertex_buffer_type(VertexBufferType::Morton)
            .vertex_offsets(E::varint())
    };

    // 0x2 MultiPoints, 0x3 MultiPointsDict: 3 + 2 vertices.
    geo_varint()
        .no_v1()
        .geos(vec![
            wkt!(MULTIPOINT(6 25, 21 41, 23 69)),
            wkt!(MULTIPOINT(24 10, 42 18)),
        ])
        .add_m_value(e, vals(5))
        .write(w, "mvalues_mpoint");
    dict(geo_varint().no_v1().add_m_value(e, vals(5)).geos(vec![
        wkt!(MULTIPOINT(8 0, 0 0, 8 0)),
        wkt!(MULTIPOINT(0 8, 8 0)),
    ]))
    .write(w, "mvalues_mpoint_dict");

    // 0x5 LinesDict, the dictionary sibling of the `mvalues` fixture's `Lines`.
    dict(geo_varint().geo(wkt!(LINESTRING(8 0, 0 0, 8 0, 0 8))))
        .no_v1()
        .add_m_value(e, vals(4))
        .write(w, "mvalues_line_dict");

    // 0x6 MultiLines, 0x7 MultiLinesDict: 2 + 3 vertices in one feature, 2 in the other.
    geo_varint()
        .no_v1()
        .add_m_value(e, vals(7))
        .geos(vec![
            wkt!(MULTILINESTRING((24 10, 42 18),(30 36, 48 52, 35 62))),
            wkt!(MULTILINESTRING((5 38, 12 45))),
        ])
        .write(w, "mvalues_mline");
    dict(geo_varint().no_v1().add_m_value(e, vals(7)).geos(vec![
        wkt!(MULTILINESTRING((8 0, 0 0),(8 0, 0 8, 8 0))),
        wkt!(MULTILINESTRING((0 8, 0 0))),
    ]))
    .write(w, "mvalues_mline_dict");

    // 0x8 Polygons, 0x9 PolygonsDict: a ring's closing vertex is not stored,
    // so each triangle holds 3 values, not 4.
    geo_varint()
        .geos(vec![poly1(), poly2()])
        .no_v1()
        .add_m_value(e, vals(6))
        .write(w, "mvalues_poly");
    dict(geo_varint().no_v1().add_m_value(e, vals(6)).geos(vec![
        wkt!(POLYGON((0 0, 8 0, 0 8, 0 0))),
        wkt!(POLYGON((8 8, 0 8, 8 0, 8 8))),
    ]))
    .write(w, "mvalues_poly_dict");

    // A hole adds a second ring, whose vertices continue the same flat sequence.
    geo_varint()
        .no_v1()
        .parts_ring(E::rle_varint())
        .add_m_value(e, vals(6))
        .geo(poly1h())
        .write(w, "mvalues_poly_hole");

    // 0xA MultiPolygons, 0xB MultiPolygonsDict: two rings across two parts of one feature.
    geo_varint()
        .no_v1()
        .rings(E::rle_varint())
        .rings2(E::rle_varint())
        .geo(MultiPolygon(vec![poly1(), poly2()]))
        .add_m_value(e, vals(6))
        .write(w, "mvalues_mpoly");
    dict(
        geo_varint()
            .rings(E::rle_varint())
            .rings2(E::rle_varint())
            .geo(MultiPolygon(vec![
                wkt!(POLYGON((0 0, 8 0, 0 8, 0 0))),
                wkt!(POLYGON((8 8, 0 8, 8 0, 8 8))),
            ])),
    )
    .no_v1()
    .add_m_value(e, vals(6))
    .write(w, "mvalues_mpoly_dict");

    // 0xD TessPolygonsWithOutlines: the outline vertices are the sequence,
    // which the index buffer indexes into rather than replaces.
    geo_varint()
        .tessellate()
        .geos(vec![poly1(), poly2()])
        .no_v1()
        .add_m_value(e, vals(6))
        .write(w, "mvalues_tes");
}

/// The presence nibbles an m-value column can carry, and how its mask joins the layer's pool.
fn generate_m_value_presence(w: &mut SynthWriter) {
    let e = E::varint();
    let nulls = vec![true, false, true];

    // Two m-value columns null on the same features share one bitfield.
    m_lines()
        .no_v1()
        .add_m_value(
            e,
            M::new("a", Some(nulls.clone()), MV::U32(vec![1, 2, 3, 4, 5])),
        )
        .add_m_value(
            e,
            M::new("b", Some(nulls.clone()), MV::U32(vec![6, 7, 8, 9, 10])),
        )
        .write(w, "mvalues_sp");

    // A property column and an m-value column null on the same features share one too,
    // even though one counts features and the other vertices.
    m_lines()
        .no_v1()
        .add_prop(e, P::opt_u32("prop", vec![Some(1), None, Some(2)]))
        .add_m_value(
            e,
            M::new("m", Some(nulls.clone()), MV::U32(vec![1, 2, 3, 4, 5])),
        )
        .write(w, "mvalues_sp_prop");

    // Null on every feature, so the column stores a mask and an empty data stream.
    m_lines()
        .no_v1()
        .add_m_value(e, M::new("val", Some(vec![false; 3]), MV::U32(Vec::new())))
        .write(w, "mvalues_all_null");
}

/// Stream encodings over a vertex-scoped column, which run through feature boundaries.
fn generate_m_value_encodings(w: &mut SynthWriter) {
    // A run that starts in the first feature and ends in the second.
    m_lines()
        .no_v1()
        .add_m_value(
            E::rle_varint(),
            M::new("val", None, MV::U32(vec![5, 5, 5, 5, 5, 7, 7, 7])),
        )
        .write(w, "mvalues_rle");
    // Constant deltas across all three features collapse to one run.
    m_lines()
        .no_v1()
        .add_m_value(
            E::delta_rle_varint(),
            M::new("val", None, MV::U32(vec![1, 2, 3, 4, 5, 6, 7, 8])),
        )
        .write(w, "mvalues_delta_rle");
    m_lines()
        .no_v1()
        .add_m_value(
            E::plain(),
            M::new("val", None, MV::U32(vec![9, 8, 7, 6, 5, 4, 3, 2])),
        )
        .write(w, "mvalues_plain");
    // Long enough for FastPFOR to have full blocks to work with.
    geo_varint()
        .geo(LineString::new(
            (0..300)
                .map(|i| c(i % 64, (i * 7) % 64))
                .collect::<Vec<_>>(),
        ))
        .no_v1()
        .add_m_value(
            E::fastpfor(),
            M::new("val", None, MV::U32((0..300).map(|i| i % 97).collect())),
        )
        .write(w, "mvalues_fpf");

    // The v2-only float encoding, which an m-value column reaches exactly as a property does.
    m_lines()
        .no_v1()
        .add_m_value_float(
            E::varint(),
            FloatEncoding::Alp,
            M::new(
                "val",
                None,
                MV::F64(vec![-0.75, -0.5, -0.25, 0.25, 0.5, 0.75, 1.25, 2.5]),
            ),
        )
        .write(w, "mvalues_f64_alp");

    // The string layouts, which the leading stream's extension bits name.
    m_lines()
        .no_v1()
        .add_m_value_str_dict(
            E::varint(),
            E::varint(),
            M::new("val", None, MV::Str(m_strings())),
        )
        .write(w, "mvalues_str_dict");
    m_lines()
        .no_v1()
        .add_m_value_str_fsst(
            E::varint(),
            E::varint(),
            M::new(
                "val",
                None,
                MV::Str(
                    [
                        "residential_zone_north",
                        "residential_zone_south",
                        "commercial_zone_north",
                        "commercial_zone_south",
                        "industrial_zone_north",
                        "industrial_zone_south",
                        "park_zone_north",
                        "park_zone_south",
                    ]
                    .into_iter()
                    .map(CompactString::from)
                    .collect(),
                ),
            ),
        )
        .write(w, "mvalues_str_fsst");
}

/// The varint boundaries of the Morton-coded `column_counts` field.
fn generate_m_value_counts(w: &mut SynthWriter) {
    let e = E::varint();
    let m_value = |i: u32| M::new(format!("m{i}"), None, MV::U32((i..i + 8).collect()));
    let prop = |i: u32| {
        P::bool(
            format!("p{i}"),
            vec![i.is_multiple_of(2), i.is_multiple_of(3), true],
        )
    };

    // 8 m-values spill the code into a second byte, `0x80 0x01`.
    (0..8)
        .fold(m_lines().no_v1(), |l, i| l.add_m_value(e, m_value(i)))
        .write(w, "mvalues_8cols");
    // 16 properties spill the code into a second byte, `0x82 0x02`.
    (0..16)
        .fold(m_lines().no_v1(), |l, i| l.add_prop(e, prop(i)))
        .add_m_value(e, m_value(0))
        .write(w, "mvalues_16props");
    // The largest counts that still fit one byte, `0x7F`.
    (0..7)
        .fold(
            (0..15).fold(m_lines().no_v1(), |l, i| l.add_prop(e, prop(i))),
            |l, i| l.add_m_value(e, m_value(i)),
        )
        .write(w, "mvalues_15props_7cols");
}

/// A presence mask, where `x` is a value and `-` is a null.
fn masked(mask: &str) -> Vec<Option<u32>> {
    mask.bytes()
        .enumerate()
        .map(|(i, b)| (b != b'-').then(|| u32::try_from(i).unwrap()))
        .collect()
}

/// One point per feature, all at the same coordinate.
fn points(count: usize) -> Layer {
    geo_varint_with_rle().geos(vec![P0; count])
}

/// One point per feature of a presence mask.
fn masked_points(mask: &str) -> Layer {
    points(mask.len())
}

/// A mask of `len` features, present exactly where `present` says.
fn mask_of(len: usize, present: impl Fn(usize) -> bool) -> String {
    (0..len)
        .map(|i| if present(i) { 'x' } else { '-' })
        .collect()
}

/// One fixture per presence coding, each over a mask that coding stores smallest.
///
/// The two compete by size on every column, so a mask is what picks the coding:
/// scattered bits over few features favor the bitmap, and long blocks of absent or present features favor Boolean RLE.
///
/// v2 only: v1 has one way of storing presence and nothing here would vary it.
fn generate_presence_codings(w: &mut SynthWriter) {
    let e = E::varint();

    // Eight features, every other one present. Boolean RLE would take a literal run
    // and its byte, where the whole bitmap is one byte.
    let scattered = mask_of(8, |i| i % 2 == 0);
    masked_points(&scattered)
        .no_v1()
        .add_prop(e, P::opt_u32("val", masked(&scattered)))
        .write(w, "presence_bitmap");

    // Long blocks of absent and present features, whose 0xFF bytes outlast one 130-byte run.
    let long_block = mask_of(2000, |i| (100..1900).contains(&i));
    masked_points(&long_block)
        .no_v1()
        .add_prop(e, P::opt_u32("val", masked(&long_block)))
        .write(w, "presence_rle");

    // One block of present features: a handful of runs against a 25-byte bitmap.
    let block = mask_of(200, |i| (50..150).contains(&i));

    // Both in one layer, which is what a column-by-column choice is for:
    // a layer's columns do not agree on how their nulls are shaped.
    masked_points(&block)
        .no_v1()
        .add_prop(
            e,
            P::opt_u32("bitmap", masked(&mask_of(200, |i| i % 2 == 0))),
        )
        .add_prop(e, P::opt_u32("rle", masked(&block)))
        .add_prop(e, P::u32("always", vec![7; block.len()]))
        .write(w, "presence_mixed");

    // A boolean column's values are a bitfield like any other, so they pick a coding the same way.
    let bools = |mask: &str| mask.bytes().map(|b| b != b'-').collect::<Vec<bool>>();
    masked_points(&block)
        .no_v1()
        .add_prop(e, P::bool("flag", bools(&block)))
        .write(w, "bool_rle");

    // The same two codings again, this time on shared fields, which name their
    // coding in a byte of their own rather than in a column's nibble.
    for (name, mask) in [
        ("presence_shared_bitmap", &scattered),
        ("presence_shared_rle", &block),
    ] {
        masked_points(mask)
            .no_v1()
            .add_prop(e, P::opt_u32("a", masked(mask)))
            .add_prop(e, P::opt_u32("b", masked(mask)))
            .write(w, name);
    }

    // One shared field of each coding in one layer, so the Bitmap field also carries an encoding byte.
    // Every third feature packs into bytes that never repeat, which no run shortens.
    let thirds = mask_of(block.len(), |i| i % 3 == 0);
    masked_points(&block)
        .no_v1()
        .add_prop(e, P::opt_u32("bitmap1", masked(&thirds)))
        .add_prop(e, P::opt_u32("bitmap2", masked(&thirds)))
        .add_prop(e, P::opt_u32("rle1", masked(&block)))
        .add_prop(e, P::opt_u32("rle2", masked(&block)))
        .write(w, "presence_shared_mixed");
}

/// Columns that are null on exactly the same features.
///
/// A v2 layer stores one bitfield for such a set and points every member at it;
/// v1 gives each column its own presence stream, so these are the fixtures where
/// the two formats disagree the most.
fn generate_shared_presence(w: &mut SynthWriter) {
    let e = E::varint();

    let both = "x-x-";
    masked_points(both)
        .add_prop(e, P::opt_u32("a", masked(both)))
        .add_prop(e, P::opt_u32("b", masked(both)))
        .write_per_version(w, "props_same_nulls", "props_sp");

    // Two shared masks interleaved, plus a mask nobody else has and a column that
    // is never null, so all three presence nibbles appear in one layer.
    let a = "x--x-x";
    let b = "xx---x";
    let lonely = "-x-x-x";
    masked_points(a)
        .add_prop(e, P::opt_u32("a1", masked(a)))
        .add_prop(e, P::opt_u32("b1", masked(b)))
        .add_prop(e, P::opt_u32("a2", masked(a)))
        .add_prop(e, P::opt_u32("b2", masked(b)))
        .add_prop(e, P::opt_u32("a3", masked(a)))
        .add_prop(e, P::opt_u32("lonely", masked(lonely)))
        .add_prop(e, P::u32("always", vec![7; a.len()]))
        .write_per_version(w, "props_same_nulls_mixed", "props_sp_mixed");

    // The ID column shares like any other column.
    let with_id = "x-xx-";
    masked_points(with_id)
        .ids(
            Id::opt_u32(masked(with_id).into_iter().map(|v| v.map(|v| v + 100))),
            E::varint_with(L::None),
        )
        .add_prop(e, P::opt_u32("val", masked(with_id)))
        .write_per_version(w, "props_same_nulls_id", "props_sp_id");

    // Eight pairs of columns want a shared bitfield but only seven fit in the
    // layout byte, so the last pair keeps its own.
    let masks: Vec<String> = (0..8)
        .map(|i| {
            let mut mask = vec![b'-'; 9];
            mask[0] = b'x';
            mask[i + 1] = b'x';
            String::from_utf8(mask).unwrap()
        })
        .collect();
    let mut layer = masked_points(&masks[0]);
    for (i, mask) in masks.iter().enumerate() {
        layer = layer
            .add_prop(e, P::opt_u32(format!("a{i}"), masked(mask)))
            .add_prop(e, P::opt_u32(format!("b{i}"), masked(mask)));
    }
    layer.write_per_version(w, "props_same_nulls_max", "props_sp_max");

    // A shared dictionary holds no values of its own, but each of its children is
    // null on its own features, so each shares a bitfield like any other column.
    masked_points(a)
        .add_shared_dict(
            SharedDict::new("name:", StrEncoding::Plain)
                .opt("de", E::varint(), masked_strings(a))
                .opt("en", E::varint(), masked_strings(a)),
        )
        .write_per_version(w, "props_shared_dict_same_nulls", "props_shared_dict_sp");

    // The dictionary sits between two plain columns, so a child's mask is shared with
    // one before it and one after it. `fr` is never null and shares nothing.
    masked_points(a)
        .add_prop(e, P::opt_u32("before", masked(a)))
        .add_shared_dict(
            SharedDict::new("name:", StrEncoding::Plain)
                .opt("de", E::varint(), masked_strings(b))
                .opt("en", E::varint(), masked_strings(a))
                .col("fr", E::varint(), always_strings(a.len())),
        )
        .add_prop(e, P::opt_u32("after", masked(b)))
        .write_per_version(
            w,
            "props_shared_dict_same_nulls_mixed",
            "props_shared_dict_sp_mixed",
        );

    // Only one child has this mask, so it keeps its own bitfield rather than a slot.
    masked_points(a)
        .add_shared_dict(
            SharedDict::new("name:", StrEncoding::Plain)
                .opt("de", E::varint(), masked_strings(a))
                .opt("en", E::varint(), masked_strings(lonely)),
        )
        .write_per_version(
            w,
            "props_shared_dict_same_nulls_lonely",
            "props_shared_dict_sp_lonely",
        );
}

/// The two long values a dictionary is for, alternating, with nulls where `mask` says.
fn masked_strings(mask: &str) -> Vec<Option<String>> {
    mask.bytes()
        .enumerate()
        .map(|(i, b)| (b != b'-').then(|| always_string(i)))
        .collect()
}

/// As [`masked_strings`], for a child that is never null.
fn always_strings(count: usize) -> Vec<String> {
    (0..count).map(always_string).collect()
}

fn always_string(i: usize) -> String {
    if i.is_multiple_of(2) { "A" } else { "B" }.repeat(30)
}

fn generate_props_i32(w: &mut SynthWriter) {
    let four_points = || geo_varint_with_rle().geos([P0, P1, P2, P3]);
    let values = || P::i32("val", vec![42, 42, 42, 42]);
    let opt_values = || P::opt_i32("val", vec![Some(42), Some(42), Some(42), Some(42)]);

    four_points()
        .add_prop(E::varint(), values())
        .write(w, "props_i32_np");
    four_points()
        .add_prop(E::varint(), opt_values())
        .write(w, "props_i32");
    four_points()
        .add_prop(E::delta_varint(), values())
        .write(w, "props_i32_delta_np");
    four_points()
        .add_prop(E::delta_varint(), opt_values())
        .write(w, "props_i32_delta");
    four_points()
        .add_prop(E::rle_varint(), values())
        .write(w, "props_i32_rle_np");
    four_points()
        .add_prop(E::rle_varint(), opt_values())
        .write(w, "props_i32_rle");
    four_points()
        .add_prop(E::delta_rle_varint(), values())
        .write(w, "props_i32_delta_rle_np");
    four_points()
        .add_prop(E::delta_rle_varint(), opt_values())
        .write(w, "props_i32_delta_rle");
    four_points()
        .no_v2()
        .add_prop(E::delta_rle_fastpfor(), opt_values())
        .write(w, "props_i32_delta_rle_fpf");
}

/// Signed 64-bit values in two runs: every other `i64` RLE synthetic is one run of one value.
fn generate_props_i64_runs(w: &mut SynthWriter) {
    let four_points = || geo_varint_with_rle().geos([P0, P1, P2, P3]).no_v2();
    let values = [9_876_543_210, 9_876_543_210, -5_000_000_000, -5_000_000_000];
    let encoders = [
        (E::rle_varint(), "props_i64_runs_rle"),
        (E::delta_rle_varint(), "props_i64_runs_delta_rle"),
    ];
    for (enc, name) in encoders {
        four_points()
            .add_prop(enc, P::i64("val", values.to_vec()))
            .write(w, format!("{name}_np-rust"));
        four_points()
            .add_prop(enc, P::opt_i64("val", values.map(Some).to_vec()))
            .write(w, format!("{name}-rust"));
    }
}

fn generate_props_u32(w: &mut SynthWriter) {
    let four_points = || geo_varint_with_rle().geos([P0, P1, P2, P3]);
    let values = || P::u32("val", vec![9_000, 9_000, 9_000, 9_000]);
    let opt_values = || {
        P::opt_u32(
            "val",
            vec![Some(9_000), Some(9_000), Some(9_000), Some(9_000)],
        )
    };

    four_points()
        .add_prop(E::varint(), values())
        .write(w, "props_u32_np");
    four_points()
        .add_prop(E::varint(), opt_values())
        .write(w, "props_u32");
    four_points()
        .add_prop(E::delta_varint(), values())
        .write(w, "props_u32_delta_np");
    four_points()
        .add_prop(E::delta_varint(), opt_values())
        .write(w, "props_u32_delta");
    four_points()
        .add_prop(E::rle_varint(), values())
        .write(w, "props_u32_rle_np");
    four_points()
        .add_prop(E::rle_varint(), opt_values())
        .write(w, "props_u32_rle");
    four_points()
        .add_prop(E::delta_rle_varint(), values())
        .write(w, "props_u32_delta_rle_np");
    four_points()
        .add_prop(E::delta_rle_varint(), opt_values())
        .write(w, "props_u32_delta_rle");

    // Block boundaries of both FastPFor sizes, off by one either way.
    // v1-only: v2's interleaved RLE is a varint pair stream, so RLE + FastPFor has no v2 encoding.
    for multiplier in [1, 2, 3, 4] {
        for offset in [-1, 0, 1] {
            let count = usize::try_from(128 * multiplier + offset).unwrap();
            // Sequence 0,1,2, 0,1,2, 0,1,2, ...
            let vals: Vec<u32> = (0..count).map(|i| u32::try_from(i % 3).unwrap()).collect();
            let opt_vals: Vec<Option<u32>> = vals.iter().map(|&v| Some(v)).collect();
            geo_fastpfor()
                .meta(E::rle_fastpfor())
                .vertex_buffer_type(VertexBufferType::Hilbert)
                .vertex_offsets(E::rle_fastpfor())
                .no_v2()
                .geos(vec![P0; count])
                .add_prop(E::fastpfor(), P::u32("val", vals))
                .write(w, format!("props_u32_fpf_{count}_np"));
            geo_fastpfor()
                .meta(E::rle_fastpfor())
                .vertex_buffer_type(VertexBufferType::Hilbert)
                .vertex_offsets(E::rle_fastpfor())
                .no_v2()
                .geos(vec![P0; count])
                .add_prop(E::fastpfor(), P::opt_u32("val", opt_vals))
                .write(w, format!("props_u32_fpf_{count}"));
        }
    }
}

fn generate_props_u64(w: &mut SynthWriter) {
    let four_points = || geo_varint_with_rle().geos([P0, P1, P2, P3]);
    let property = || P::u64("val", vec![9_000, 9_000, 9_000, 9_000]);
    let opt_property = || {
        P::opt_u64(
            "val",
            vec![Some(9_000), Some(9_000), Some(9_000), Some(9_000)],
        )
    };

    four_points()
        .add_prop(E::varint(), property())
        .write(w, "props_u64_np");
    four_points()
        .add_prop(E::varint(), opt_property())
        .write(w, "props_u64");
    four_points()
        .add_prop(E::delta_varint(), property())
        .write(w, "props_u64_delta_np");
    four_points()
        .add_prop(E::delta_varint(), opt_property())
        .write(w, "props_u64_delta");
    four_points()
        .add_prop(E::rle_varint(), property())
        .write(w, "props_u64_rle_np");
    four_points()
        .add_prop(E::rle_varint(), opt_property())
        .write(w, "props_u64_rle");
    four_points()
        .add_prop(E::delta_rle_varint(), property())
        .write(w, "props_u64_delta_rle_np");
    four_points()
        .add_prop(E::delta_rle_varint(), opt_property())
        .write(w, "props_u64_delta_rle");
}

/// Integer columns encoded with Delta2, v2 only.
///
/// The values are parabolas, so their second differences are constant.
/// The minmax columns make the deltas overflow and wrap.
fn generate_props_delta2(w: &mut SynthWriter) {
    let e = E::varint_with(L::Delta2);
    let arch: Vec<i32> = (0..8).map(|n| 50 * n - 9 * n * n).collect();

    points(arch.len())
        .no_v1()
        .add_prop(e, P::i32("val", arch.clone()))
        .write(w, "props_i32_delta2_np");
    let with_gap = arch.iter().enumerate().map(|(i, &v)| (i != 3).then_some(v));
    points(arch.len())
        .no_v1()
        .add_prop(e, P::opt_i32("val", with_gap))
        .write(w, "props_i32_delta2");
    points(6)
        .no_v1()
        .add_prop(
            e,
            P::i32("val", vec![i32::MIN, i32::MAX, i32::MIN, i32::MAX, 0, -1]),
        )
        .write(w, "props_i32_minmax_delta2_np");
    points(6)
        .no_v1()
        .add_prop(
            e,
            P::u32("val", (0..6).map(|n| u32::MAX - 1_000 * n * n).collect()),
        )
        .write(w, "props_u32_delta2_np");
    points(6)
        .no_v1()
        .add_prop(
            e,
            P::i64(
                "val",
                (0..6)
                    .map(|n| 9_876_543_210 + 4_000_000_000 * n - 1_500_000_000 * n * n)
                    .collect(),
            ),
        )
        .write(w, "props_i64_delta2_np");
    points(6)
        .no_v1()
        .add_prop(
            e,
            P::i64("val", vec![i64::MIN, i64::MAX, i64::MIN, i64::MAX, 0, -1]),
        )
        .write(w, "props_i64_minmax_delta2_np");
    points(6)
        .no_v1()
        .add_prop(
            e,
            P::u64(
                "val",
                (0..6)
                    .map(|n| u64::MAX - 1_000_000_000_000 * n * n)
                    .collect(),
            ),
        )
        .write(w, "props_u64_delta2_np");
}

/// Bit-packed integer columns, v2 only.
///
/// Signed values are zigzag encoded before packing.
/// 64-bit columns stay within 32 bits per value.
fn generate_props_bp(w: &mut SynthWriter) {
    points(5)
        .no_v1()
        .add_prop(E::bitpacked(), P::i32("val", vec![-3, 0, 2, -1_000, 1_000]))
        .write(w, "props_i32_bp_np");
    points(5)
        .no_v1()
        .add_prop(
            E::bitpacked(),
            P::i64(
                "val",
                vec![i64::from(i32::MIN), i64::from(i32::MAX), -1, 0, 1],
            ),
        )
        .write(w, "props_i64_bp_np");
    points(5)
        .no_v1()
        .add_prop(
            E::bitpacked(),
            P::u64("val", vec![0, 1, 70_000, 131_071, 5]),
        )
        .write(w, "props_u64_bp_np");
    points(5)
        .no_v1()
        .add_prop(E::bitpacked(), P::u8("val", vec![1, 5, 3, 7, 0]))
        .write(w, "props_u8_bp_np");
}

/// `FastPFOR` over 64-bit words, v2 only: v1 has no `FastPFOR` of 64-bit values.
///
/// Each fixture reaches a branch the 32-bit form does not have.
fn generate_props_fpf64(w: &mut SynthWriter) {
    points(256)
        .no_v1()
        .add_prop(
            E::fastpfor(),
            P::u64(
                "val",
                (0..256)
                    .map(|n| if n < 128 { (1 << 39) | n } else { u64::MAX - n })
                    .collect(),
            ),
        )
        .write(w, "props_u64_fpf_wide_np");
    points(128)
        .no_v1()
        .add_prop(
            E::fastpfor(),
            P::u64(
                "val",
                (0..128)
                    .map(|n| match n {
                        5 | 64 | 127 => (1 << 50) + n,
                        9 | 70 => (1 << 20) + n,
                        _ => n % 8,
                    })
                    .collect(),
            ),
        )
        .write(w, "props_u64_fpf_exceptions_np");
    points(1024)
        .no_v1()
        .add_prop(
            E::fastpfor(),
            P::u64(
                "val",
                (0..1024)
                    .map(|n| {
                        if n % 128 < 20 {
                            (1 << 40) + n * 0x1_0001
                        } else {
                            n & 3
                        }
                    })
                    .collect(),
            ),
        )
        .write(w, "props_u64_fpf_exception_array_np");
    points(10)
        .no_v1()
        .add_prop(
            E::fastpfor(),
            P::u64(
                "val",
                (0..10)
                    .map(|n| if n == 9 { u64::MAX } else { 1 << (7 * n) })
                    .collect(),
            ),
        )
        .write(w, "props_u64_fpf_tail_np");
    let swings = || {
        (0..300)
            .map(|n: i64| if n % 2 == 0 { n << 34 } else { -(n << 34) })
            .collect()
    };
    points(300)
        .no_v1()
        .add_prop(E::delta_fastpfor(), P::i64("val", swings()))
        .write(w, "props_i64_delta_fpf_np");
    points(300)
        .no_v1()
        .add_prop(
            E::new(L::Delta2, PhysicalEncoder::FastPFOR),
            P::i64("val", swings()),
        )
        .write(w, "props_i64_delta2_fpf_np");
}

/// Raw v1 float columns, and the same kind of data under the v2-only ALP encoding, pinned.
///
/// v1 cannot express ALP, so its sibling holds the same values raw under a name describing the data.
/// The macro runs the same set for both float widths so neither can drift ahead of the other.
fn generate_float_codecs(w: &mut SynthWriter) {
    let e = E::varint();

    macro_rules! float_codec_fixtures {
        ($name:literal, $ty:ty, $val:path, $opt:path) => {
            points(6)
                .no_v2()
                .add_prop_float(
                    e,
                    FloatEncoding::None,
                    $val("val", vec![1.5, 2.5, 1.5, 1.5, 2.5, 3.5]),
                )
                .write(w, concat!("prop_", $name, "_repeated_np-rust"));
            points(6)
                .no_v2()
                .add_prop_float(
                    e,
                    FloatEncoding::None,
                    $opt(
                        "val",
                        vec![Some(1.5), None, Some(2.5), Some(1.5), None, Some(2.5)],
                    ),
                )
                .write(w, concat!("prop_", $name, "_repeated-rust"));
            points(4)
                .no_v2()
                .add_prop_float(
                    e,
                    FloatEncoding::None,
                    $val("val", vec![0.0, -0.0, 0.0, -0.0]),
                )
                .write(w, concat!("prop_", $name, "_zeros_np-rust"));
            points(4)
                .no_v2()
                .add_prop_float(
                    e,
                    FloatEncoding::None,
                    $val("val", vec![<$ty>::NAN, 7.5, <$ty>::NAN, 7.5]),
                )
                .write(w, concat!("prop_", $name, "_nan_repeated_np-rust"));
            points(6)
                .no_v2()
                .add_prop_float(
                    e,
                    FloatEncoding::None,
                    $val("val", vec![1.5, 2.5, 3.5, 4.5, 5.5, 6.5]),
                )
                .write(w, concat!("prop_", $name, "_distinct_np-rust"));

            points(6)
                .add_prop_float(
                    e,
                    FloatEncoding::Alp,
                    $val("val", vec![-0.75, -0.5, -0.25, 0.25, 0.5, 0.75]),
                )
                .write_per_version(
                    w,
                    concat!("prop_", $name, "_decimals_np-rust"),
                    concat!("prop_", $name, "_alp_np"),
                );
            points(6)
                .add_prop_float(
                    e,
                    FloatEncoding::Alp,
                    $opt(
                        "val",
                        vec![Some(-0.75), None, Some(0.25), Some(1.5), None, Some(-2.25)],
                    ),
                )
                .write_per_version(
                    w,
                    concat!("prop_", $name, "_decimals-rust"),
                    concat!("prop_", $name, "_alp"),
                );
            points(6)
                .add_prop_float(
                    e,
                    FloatEncoding::Alp,
                    $val("val", vec![0.0, 1.0, 2.0, 3.0, 4.0, 5.0]),
                )
                .write_per_version(
                    w,
                    concat!("prop_", $name, "_whole_np-rust"),
                    concat!("prop_", $name, "_alp_whole_np"),
                );
        };
    }

    float_codec_fixtures!("f32", f32, P::f32, P::opt_f32);
    float_codec_fixtures!("f64", f64, P::f64, P::opt_f64);

    // Long enough for FastPFOR to beat varint, and far enough from zero that only the
    // frame of reference keeps the offsets narrow. The short fixtures above reach neither.
    let elevations: Vec<f64> = (0..300)
        .map(|i| 52_500_000.0 + f64::from(i % 97) * 0.25)
        .collect();
    points(300)
        .add_prop_float(e, FloatEncoding::Alp, P::f64("val", elevations))
        .write_per_version(
            w,
            "prop_f64_offset_decimals_np-rust",
            "prop_f64_alp_offset_np",
        );
}

fn generate_props_str(w: &mut SynthWriter) {
    let six_points = || geo_varint_with_rle().geos([P1, P2, P3, PH1, PH2, PH3]);
    let str_vals = [
        "residential_zone_north_sector_1",
        "commercial_zone_south_sector_2",
        "industrial_zone_east_sector_3",
        "park_zone_west_sector_4",
        "water_zone_north_sector_5",
        "residential_zone_south_sector_6",
    ];
    // _np variant: non-optional (CT::Str, no presence stream)
    six_points()
        .add_prop(E::varint(), P::str("val", str_vals))
        .write_per_version(w, "props_str_np", "props_str_plain_np");
    // canonical: all-present optional (CT::OptStr + presence), matching Java's format
    six_points()
        .add_prop(E::varint(), P::opt_str("val", str_vals.map(Some)))
        .write_per_version(w, "props_str", "props_str_plain");
    six_points()
        .add_prop(E::delta_varint(), P::str("val", str_vals))
        .no_v1()
        .write(w, "props_str_plain_delta_lengths");
    // FSST variants - same split.
    // v1 has no FSST layout without offsets, so these six distinct values take the 5-stream
    // layout with identity offsets [0, 1, ..., 5]. Keep the offsets: decoders reject the
    // 4-stream layout (`0x01/string_fsst_without_offsets`).
    six_points()
        .add_prop_str_fsst(E::varint(), E::varint(), P::str("val", str_vals))
        .write_per_version(w, "props_str_fsst_np", "props_str_fsst_np");
    six_points()
        .add_prop_str_fsst(
            E::varint(),
            E::varint(),
            P::opt_str("val", str_vals.map(Some)),
        )
        // FSST compression output is not byte-for-byte consistent with Java's
        .write_per_version(w, "props_str_fsst", "props_str_fsst");

    // Two features with the same 30-char value -> deduplicated dictionary encoding.
    // 30 chars because otherwise FSST is skipped.
    let long_string = || "A".repeat(30);
    let two_pts = || geo_varint_with_rle().geos([P1, P2]);

    two_pts()
        .add_prop_str_dict(
            E::varint(),
            E::rle_varint(),
            P::str("val", [long_string(), long_string()]),
        )
        .write_per_version(w, "props_offset_str_np", "props_str_dict_np");
    two_pts()
        .add_prop_str_dict(
            E::varint(),
            E::rle_varint(),
            P::opt_str("val", [Some(long_string()), Some(long_string())]),
        )
        .write_per_version(w, "props_offset_str", "props_str_dict");
    two_pts()
        .add_prop_str_fsst_dict(
            E::varint(),
            E::varint(),
            E::rle_varint(),
            P::str("val", [long_string(), long_string()]),
        )
        .write_per_version(w, "props_offset_str_fsst_np", "props_str_fsst_dict_np");
    two_pts()
        .add_prop_str_fsst_dict(
            E::varint(),
            E::varint(),
            E::rle_varint(),
            P::opt_str("val", [Some(long_string()), Some(long_string())]),
        )
        .write_per_version(w, "props_offset_str_fsst", "props_str_fsst_dict");

    // Null-first columns, whose nulls v1 stores in a presence stream and v2 in the column's bitfield.
    let sparse = |values: [&str; 4]| {
        let mut vals: Vec<Option<String>> = vec![None; 6];
        for (slot, value) in [1_usize, 2, 4, 5].into_iter().zip(values) {
            vals[slot] = Some(value.to_string());
        }
        vals
    };
    let distinct = || sparse([str_vals[0], str_vals[1], str_vals[2], str_vals[3]]);
    let repeated = || {
        let long = long_string();
        sparse([&long, &long, str_vals[0], &long])
    };

    six_points()
        .add_prop(E::varint(), P::opt_str("val", distinct()))
        .write_per_version(w, "props_str_nulls-rust", "props_str_plain_nulls");
    six_points()
        .add_prop_str_dict(E::varint(), E::rle_varint(), P::opt_str("val", repeated()))
        .write_per_version(w, "props_offset_str_nulls-rust", "props_str_dict_nulls");
    six_points()
        .add_prop_str_fsst(E::varint(), E::varint(), P::opt_str("val", distinct()))
        .write_per_version(w, "props_str_fsst_nulls", "props_str_fsst_nulls");
    six_points()
        .add_prop_str_fsst_dict(
            E::varint(),
            E::varint(),
            E::rle_varint(),
            P::opt_str("val", repeated()),
        )
        .write_per_version(
            w,
            "props_offset_str_fsst_nulls",
            "props_str_fsst_dict_nulls",
        );

    // Dictionary entries sharing all but their last byte, which v2 front coding factors out.
    // v1 has no front coding, so its sibling holds the same values in a full dictionary.
    let prefixed = |n: u8| format!("residential_zone_north_sector_{n}");
    let repeats = || [1, 2, 3, 1, 2, 3].map(prefixed);
    let some_prefixed = || repeats().map(Some);
    let sparse_prefixed = || sparse([&prefixed(1), &prefixed(2), &prefixed(1), &prefixed(3)]);
    let e = E::varint();

    six_points()
        .add_prop_str_front_dict(e, e, P::str("val", repeats()))
        .write_per_version(w, "props_str_prefixes_np", "props_str_front_dict_np");
    six_points()
        .add_prop_str_front_dict(e, e, P::opt_str("val", some_prefixed()))
        .write_per_version(w, "props_str_prefixes", "props_str_front_dict");
    six_points()
        .add_prop_str_front_dict(e, e, P::opt_str("val", sparse_prefixed()))
        .write_per_version(w, "props_str_prefixes_nulls", "props_str_front_dict_nulls");

    six_points()
        .add_prop_str_fsst_front_dict(e, e, e, P::str("val", repeats()))
        .write_per_version(
            w,
            "props_str_prefixes_fsst_np",
            "props_str_fsst_front_dict_np",
        );
    six_points()
        .add_prop_str_fsst_front_dict(e, e, e, P::opt_str("val", some_prefixed()))
        .write_per_version(w, "props_str_prefixes_fsst", "props_str_fsst_front_dict");
    six_points()
        .add_prop_str_fsst_front_dict(e, e, e, P::opt_str("val", sparse_prefixed()))
        .write_per_version(
            w,
            "props_str_prefixes_fsst_nulls",
            "props_str_fsst_front_dict_nulls",
        );

    // Three dictionary entries, so a code fits in two bits and the six of them
    // cross a byte boundary and leave a partial one.
    // The order is shuffled, since a run or a delta of codes would say nothing about packing.
    // v1 has no code for bit packing, so its sibling holds the same codes as varints.
    let shuffled = || [1, 3, 2, 3, 1, 2].map(prefixed);
    six_points()
        .add_prop_str_dict(e, E::bitpacked(), P::str("val", shuffled()))
        .write_per_version(
            w,
            "props_offset_str_shuffled_np-rust",
            "props_str_dict_bp_np",
        );
    six_points()
        .add_prop_str_dict(e, E::bitpacked(), P::opt_str("val", shuffled().map(Some)))
        .write_per_version(w, "props_offset_str_shuffled-rust", "props_str_dict_bp");
}

fn generate_shared_dictionaries(w: &mut SynthWriter) {
    let long_string = || "A".repeat(30);
    let e_str = E::varint();
    p0().add_prop(e_str, P::str("name:de", [long_string()]))
        .add_prop(e_str, P::str("name:en", [long_string()]))
        .no_v2()
        .write(w, "props_no_shared_dict_np");
    p0().add_prop(e_str, P::opt_str("name:de", [Some(long_string())]))
        .add_prop(e_str, P::opt_str("name:en", [Some(long_string())]))
        .no_v2()
        .write(w, "props_no_shared_dict");

    p0().add_shared_dict(
        SharedDict::new("name:", StrEncoding::Plain)
            .col("de", E::varint(), [long_string()])
            .col("en", E::varint(), [long_string()]),
    )
    .no_v2()
    .write(w, "props_shared_dict_np");
    p0().add_shared_dict(
        SharedDict::new("name:", StrEncoding::Plain)
            .opt("de", E::varint(), [Some(long_string())])
            .opt("en", E::varint(), [Some(long_string())]),
    )
    .no_v2()
    .write(w, "props_shared_dict");

    p0().add_shared_dict(
        SharedDict::new("", StrEncoding::Plain)
            .col("a", E::varint(), [long_string()])
            .col("b", E::varint(), [long_string()]),
    )
    .no_v2()
    .write(w, "props_shared_dict_no_struct_name_np");
    p0().add_shared_dict(
        SharedDict::new("", StrEncoding::Plain)
            .opt("a", E::varint(), [Some(long_string())])
            .opt("b", E::varint(), [Some(long_string())]),
    )
    .no_v2()
    .write(w, "props_shared_dict_no_struct_name");
    p0().add_shared_dict(
        SharedDict::new("", StrEncoding::Fsst)
            .col("a", E::varint(), [long_string()])
            .col("b", E::varint(), [long_string()]),
    )
    .no_v2()
    .write(w, "props_shared_dict_no_struct_name_fsst_np");
    p0().add_shared_dict(
        SharedDict::new("", StrEncoding::Fsst)
            .opt("a", E::varint(), [Some(long_string())])
            .opt("b", E::varint(), [Some(long_string())]),
    )
    .no_v2()
    .write(w, "props_shared_dict_no_struct_name_fsst");

    p0().add_prop(e_str, P::str("place", [long_string()]))
        .add_shared_dict(SharedDict::new("name:en", StrEncoding::Plain).col(
            "",
            E::varint(),
            [long_string()],
        ))
        .no_v2()
        .write(w, "props_shared_dict_one_child_np");
    p0().add_prop(e_str, P::opt_str("place", [Some(long_string())]))
        .add_shared_dict(SharedDict::new("name:en", StrEncoding::Plain).opt(
            "",
            E::varint(),
            [Some(long_string())],
        ))
        .no_v2()
        .write(w, "props_shared_dict_one_child");

    p0().add_shared_dict(SharedDict::new("a", StrEncoding::Plain).col(
        "",
        E::varint(),
        [long_string()],
    ))
    .no_v2()
    .write(w, "props_shared_dict_no_child_name_np");
    p0().add_shared_dict(SharedDict::new("a", StrEncoding::Plain).opt(
        "",
        E::varint(),
        [Some(long_string())],
    ))
    .no_v2()
    .write(w, "props_shared_dict_no_child_name");

    p0().add_shared_dict(
        SharedDict::new("name:", StrEncoding::Fsst)
            .col("de", E::varint(), [long_string()])
            .col("en", E::varint(), [long_string()]),
    )
    .no_v2()
    .write(w, "props_shared_dict_fsst_np");
    p0().add_shared_dict(
        SharedDict::new("name:", StrEncoding::Fsst)
            .opt("de", E::varint(), [Some(long_string())])
            .opt("en", E::varint(), [Some(long_string())]),
    )
    .no_v2()
    .write(w, "props_shared_dict_fsst");

    p0().add_shared_dict(SharedDict::new("a", StrEncoding::Fsst).col(
        "",
        E::varint(),
        [long_string()],
    ))
    .no_v2()
    .write(w, "props_shared_dict_no_child_name_fsst_np");
    p0().add_shared_dict(SharedDict::new("a", StrEncoding::Fsst).opt(
        "",
        E::varint(),
        [Some(long_string())],
    ))
    .no_v2()
    .write(w, "props_shared_dict_no_child_name_fsst");

    p0().add_prop(e_str, P::str("place", [long_string()]))
        .add_shared_dict(SharedDict::new("name:en", StrEncoding::Fsst).col(
            "",
            E::varint(),
            [long_string()],
        ))
        .no_v2()
        .write(w, "props_shared_dict_one_child_fsst_np");
    p0().add_prop(e_str, P::opt_str("place", [Some(long_string())]))
        .add_shared_dict(SharedDict::new("name:en", StrEncoding::Fsst).opt(
            "",
            E::varint(),
            [Some(long_string())],
        ))
        .no_v2()
        .write(w, "props_shared_dict_one_child_fsst");
    p0()
        // column names MUST be unique, but the shared dict prefix can duplicate
        // Note that Java sorts column names for some reason
        .add_shared_dict(
            SharedDict::new("name", StrEncoding::Plain)
                .col(":de", E::varint(), [long_string()])
                .col("_en", E::varint(), [long_string()]),
        )
        .add_shared_dict(
            SharedDict::new("name", StrEncoding::Plain)
                .col(":he", E::varint(), [long_string()])
                .col("_fr", E::varint(), [long_string()]),
        )
        .no_v2()
        .write(w, "props_shared_dict_2_same_prefix_np");
    p0().add_shared_dict(
        SharedDict::new("name", StrEncoding::Plain)
            .opt(":de", E::varint(), [Some(long_string())])
            .opt("_en", E::varint(), [Some(long_string())]),
    )
    .add_shared_dict(
        SharedDict::new("name", StrEncoding::Plain)
            .opt(":he", E::varint(), [Some(long_string())])
            .opt("_fr", E::varint(), [Some(long_string())]),
    )
    .no_v2()
    .write(w, "props_shared_dict_2_same_prefix");

    let mixed = || [Some(long_string()), None, Some(long_string())];
    let all = || [long_string(), long_string(), long_string()];
    let all_opt = || all().map(Some);
    let none = || [None::<String>, None::<String>, None::<String>];

    geo_varint_with_rle()
        .geos([P0, P0, P0])
        .add_shared_dict(
            SharedDict::new("1-", StrEncoding::Plain)
                .col("a", E::varint(), all())
                .col("b", E::varint(), all()),
        )
        .add_shared_dict(
            SharedDict::new("2-", StrEncoding::Plain)
                .col("a", E::varint(), all())
                .opt("b", E::varint(), mixed()),
        )
        .add_shared_dict(
            SharedDict::new("3-", StrEncoding::Plain)
                .col("a", E::varint(), all())
                .opt("b", E::varint(), none()),
        )
        .add_shared_dict(
            SharedDict::new("4-", StrEncoding::Plain)
                .opt("a", E::varint(), mixed())
                .col("b", E::varint(), all()),
        )
        .add_shared_dict(
            SharedDict::new("5-", StrEncoding::Plain)
                .opt("a", E::varint(), mixed())
                .opt("b", E::varint(), mixed()),
        )
        .add_shared_dict(
            SharedDict::new("6-", StrEncoding::Plain)
                .opt("a", E::varint(), mixed())
                .opt("b", E::varint(), none()),
        )
        .add_shared_dict(
            SharedDict::new("7-", StrEncoding::Plain)
                .opt("a", E::varint(), none())
                .col("b", E::varint(), all()),
        )
        .add_shared_dict(
            SharedDict::new("8-", StrEncoding::Plain)
                .opt("a", E::varint(), none())
                .opt("b", E::varint(), mixed()),
        )
        .no_v2()
        .write(w, "props_shared_dict_presence_variants_np");

    // canonical: all columns are optional (presence stream always written).
    geo_varint_with_rle()
        .geos([P0, P0, P0])
        .add_shared_dict(
            SharedDict::new("1-", StrEncoding::Plain)
                .opt("a", E::varint(), all_opt())
                .opt("b", E::varint(), all_opt()),
        )
        .add_shared_dict(
            SharedDict::new("2-", StrEncoding::Plain)
                .opt("a", E::varint(), all_opt())
                .opt("b", E::varint(), mixed()),
        )
        .add_shared_dict(
            SharedDict::new("3-", StrEncoding::Plain)
                .opt("a", E::varint(), all_opt())
                .opt("b", E::varint(), none()),
        )
        .add_shared_dict(
            SharedDict::new("4-", StrEncoding::Plain)
                .opt("a", E::varint(), mixed())
                .opt("b", E::varint(), all_opt()),
        )
        .add_shared_dict(
            SharedDict::new("5-", StrEncoding::Plain)
                .opt("a", E::varint(), mixed())
                .opt("b", E::varint(), mixed()),
        )
        .add_shared_dict(
            SharedDict::new("6-", StrEncoding::Plain)
                .opt("a", E::varint(), mixed())
                .opt("b", E::varint(), none()),
        )
        .add_shared_dict(
            SharedDict::new("7-", StrEncoding::Plain)
                .opt("a", E::varint(), none())
                .opt("b", E::varint(), all_opt()),
        )
        .add_shared_dict(
            SharedDict::new("8-", StrEncoding::Plain)
                .opt("a", E::varint(), none())
                .opt("b", E::varint(), mixed()),
        )
        .no_v2()
        .write(w, "props_shared_dict_presence_variants");

    // Each child's codes are a stream of its own, so one can pack them into two bits
    // each while the other writes a varint apiece.
    // The corpus lengths follow the first child's encoder, keeping this fixture about the codes.
    let zone = |i: usize| format!("{}_zone_{i}", "A".repeat(28));
    let cycle = move |offset: usize| (0..6).map(move |i| zone((i + offset) % 3));
    points(6)
        .add_shared_dict(
            SharedDict::new("name:", StrEncoding::Plain)
                .col("de", E::varint(), cycle(0))
                .col("en", E::bitpacked(), cycle(1)),
        )
        .write_per_version(w, "props_shared_dict_codes-rust", "props_shared_dict_bp");
}

/// Elevations above mean sea level on a grid of 10^-1 m.
fn decimetres(metres: &[i32]) -> Vec<i32> {
    metres.iter().map(|m| m * 10).collect()
}

/// Vertices of three coordinates, which only v2 can hold.
fn generate_z(w: &mut SynthWriter) {
    geo_varint()
        .geo(P0)
        .z(-1, decimetres(&[12]))
        .write(w, "z_point");
    geo_varint()
        .geos([P0, P1, P2, P3])
        .z(-1, decimetres(&[12, 0, -4, 350]))
        .write(w, "z_points");
    geo_varint()
        .geo(line1())
        .z(-1, decimetres(&[3, 5, 8]))
        .write(w, "z_line");
    geo_fastpfor()
        .geo(line1())
        .z(-1, decimetres(&[3, 5, 8]))
        .write(w, "z_line_fpf");
    // A ring's closing vertex is not stored, so its six stored vertices carry six z.
    geo_varint()
        .geo(poly1h())
        .z(-1, decimetres(&[40, 41, 42, 10, 11, 12]))
        .write(w, "z_poly_hole");
    let mix: Vec<Geometry<i32>> = MIX_TYPES.iter().map(|(_, g)| g.clone()).collect();
    geo_varint()
        .geos(mix)
        .z(0, (0..30).map(|i| i * 3).collect())
        .write(w, "z_mix");
    geo_varint()
        .tessellate()
        .geo(poly1h())
        .z(-1, decimetres(&[40, 41, 42, 10, 11, 12]))
        .write(w, "z_poly_hole_tes");
    geo_varint()
        .triangles_only()
        .geo(poly1h())
        .z(-1, decimetres(&[40, 41, 42, 10, 11, 12]))
        .write(w, "z_poly_hole_tri");
    // The same line twice, its z read from sea level and from the terrain under each vertex.
    geo_varint()
        .geo(line1())
        .z(-1, decimetres(&[412, 415, 418]))
        .height_mode(HeightMode::Absolute)
        .write(w, "z_height_absolute");
    geo_varint()
        .geo(line1())
        .z(-1, decimetres(&[12, 15, 18]))
        .height_mode(HeightMode::Ground)
        .write(w, "z_height_ground");
    geo_varint()
        .geos([P0, P1])
        .z(-3, vec![0, 1])
        .write(w, "z_step_finest");
    geo_varint()
        .geos([P0, P1])
        .z(4, vec![1, 2])
        .write(w, "z_step_coarsest");
    geo_varint()
        .geo(line1())
        .z(-1, decimetres(&[3, 5, 8]))
        .add_m_value(
            E::delta_varint(),
            M::new("dist", None, MV::U32(vec![0, 10, 25])),
        )
        .write(w, "z_mvalues");
}

/// 3D triangle meshes, one per feature, which only v2 can hold.
fn generate_meshes(w: &mut SynthWriter) {
    geo_varint()
        .meshes(
            -2,
            [Mesh::new(
                &[[10, 10, 0], [10, 20, 0], [20, 10, 250]],
                &[[0, 1, 2]],
            )],
        )
        .write(w, "mesh_triangle");
    geo_varint()
        .meshes(0, [roof(), wall()])
        .write(w, "mesh_roof_wall");
    geo_varint()
        .meshes(-1, [roof()])
        .height_mode(HeightMode::Ground)
        .write(w, "mesh_height_ground");
    // Null on the wall, which therefore stores no values at all.
    geo_varint()
        .meshes(0, [roof(), wall()])
        .add_m_value(
            E::varint(),
            M::new(
                "shade",
                Some(vec![true, false]),
                MV::U32(vec![10, 11, 12, 13, 14]),
            ),
        )
        .write(w, "mesh_mvalues_vertex");
    // Given in the order the meshes list their triangles, which the triangle trees reorder.
    geo_varint()
        .meshes(0, [roof(), wall()])
        .add_m_value(
            E::plain(),
            M::new("part", None, MV::U8(vec![1, 2, 3, 4, 5, 6])).with_scope(MValueScope::Triangle),
        )
        .write(w, "mesh_mvalues_triangle");
    // Both scopes in one layer, each null on a different feature.
    geo_varint()
        .meshes(0, [wall(), roof()])
        .add_m_value(
            E::varint(),
            M::new("shade", Some(vec![true, false]), MV::U32(vec![7, 8, 9, 10])),
        )
        .add_m_value(
            E::plain(),
            M::new("part", Some(vec![false, true]), MV::U8(vec![1, 2, 3, 4]))
                .with_scope(MValueScope::Triangle),
        )
        .write(w, "mesh_mvalues_both");
}

fn roof() -> Mesh {
    Mesh::new(
        &[
            [10, 10, 0],
            [30, 10, 0],
            [30, 30, 0],
            [10, 30, 0],
            [20, 20, 15],
        ],
        &[[3, 2, 4], [2, 1, 4], [1, 0, 4], [0, 3, 4]],
    )
}

fn wall() -> Mesh {
    Mesh::new(
        &[[50, 30, 0], [70, 30, 0], [70, 30, 10], [50, 30, 10]],
        &[[0, 1, 2], [0, 2, 3]],
    )
}
