# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.12.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.12.1...rust-mlt-v0.12.2) - 2027-01-01

### Other

- updated the following local packages: mlt-core

## [0.12.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.12.0...rust-mlt-v0.12.1) - 2026-12-23

### Other

- updated the following local packages: mlt-core

## [0.12.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.11.0...rust-mlt-v0.12.0) - 2026-12-23

### Added

- [**breaking**] the v2 Morton dictionary no longer stores bits ([#2386](https://github.com/maplibre/maplibre-tile-spec/pull/2386))

### Other

- *(spec)* [**breaking**] merge v2 vertex encoding byte and predicted header ([#2385](https://github.com/maplibre/maplibre-tile-spec/pull/2385))

## [0.11.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.10.2...rust-mlt-v0.11.0) - 2026-12-18

### Fixed

- *(rust)* [**breaking**] a tessellated layer holds one triangle length per polygon feature ([#2282](https://github.com/maplibre/maplibre-tile-spec/pull/2282))

## [0.10.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.10.1...rust-mlt-v0.10.2) - 2026-12-13

### Other

- updated the following local packages: mlt-core

## [0.10.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.10.0...rust-mlt-v0.10.1) - 2026-12-13

### Other

- updated the following local packages: mlt-core

## [0.10.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.9.3...rust-mlt-v0.10.0) - 2026-12-11

### Added

- *(v2)* [**breaking**] height modes are absolute, ground and none ([#2211](https://github.com/maplibre/maplibre-tile-spec/pull/2211))

### Fixed

- *(rust)* hexdump and inspector show Boolean RLE nested presence as RLE ([#2225](https://github.com/maplibre/maplibre-tile-spec/pull/2225))

## [0.9.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.9.2...rust-mlt-v0.9.3) - 2026-12-08

### Other

- update Cargo.lock dependencies

## [0.9.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.9.1...rust-mlt-v0.9.2) - 2026-12-06

### Fixed

- *(rust)* update geo to 0.34, so dependents leave i_overlay 4.5.2 ([#2180](https://github.com/maplibre/maplibre-tile-spec/pull/2180))

### Other

- *(rust)* release mlt v0.9.1 ([#2168](https://github.com/maplibre/maplibre-tile-spec/pull/2168))

## [0.9.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.9.0...rust-mlt-v0.9.1) - 2026-12-01

### Added

- *(mlt)* cap elevated terrain intersections and add --flat-ground for city meshes ([#2164](https://github.com/maplibre/maplibre-tile-spec/pull/2164))

### Fixed

- *(mlt)* outline --flat-ground blocks by what lies above the ground ([#2166](https://github.com/maplibre/maplibre-tile-spec/pull/2166))

## [0.9.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.8.0...rust-mlt-v0.9.0) - 2026-12-01

### Added

- *(v2)* [**breaking**] drop componentwise delta vertices from v2 ([#2148](https://github.com/maplibre/maplibre-tile-spec/pull/2148))
- *(v2)* predicted vertices in every encoder profile but diffable ([#2144](https://github.com/maplibre/maplibre-tile-spec/pull/2144))
- *(v2)* predicted vertices over (x, y, z) triples ([#2135](https://github.com/maplibre/maplibre-tile-spec/pull/2135))
- *(v2)* chain feature sort ([#2110](https://github.com/maplibre/maplibre-tile-spec/pull/2110))
- *(v2)* predicted vertex coding ([#2060](https://github.com/maplibre/maplibre-tile-spec/pull/2060))
- *(v2)* [**breaking**] drop vertex None and Delta, renumber the vertex family ([#2138](https://github.com/maplibre/maplibre-tile-spec/pull/2138))
- *(v2)* [**breaking**] drop componentwise delta2 vertex coding ([#2116](https://github.com/maplibre/maplibre-tile-spec/pull/2116))
- *(v2)* [**breaking**] drop rANS vertex coding ([#2058](https://github.com/maplibre/maplibre-tile-spec/pull/2058))

### Fixed

- *(rust)* keep FastPFOR out of the diffable profile ([#2126](https://github.com/maplibre/maplibre-tile-spec/pull/2126))

## [0.8.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.7.0...rust-mlt-v0.8.0) - 2026-11-25

### Added

- *(v2)* [**breaking**] replace the Runs and Sparse presence codings with Boolean RLE ([#2123](https://github.com/maplibre/maplibre-tile-spec/pull/2123))
- *(v2)* narrow 64-bit nested leaves to 32 bits when every value fits ([#2121](https://github.com/maplibre/maplibre-tile-spec/pull/2121))
- *(v2)* [**breaking**] drop the float dictionary encoding ([#2115](https://github.com/maplibre/maplibre-tile-spec/pull/2115))
- *(mlt)* tile CityJSON like CityGML through one city model ([#2089](https://github.com/maplibre/maplibre-tile-spec/pull/2089))
- *(mlt)* tile CityGML 2.0/3.0 buildings into multi-zoom v2 Meshes layers ([#2087](https://github.com/maplibre/maplibre-tile-spec/pull/2087))

## [0.7.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.6.2...rust-mlt-v0.7.0) - 2026-11-22

### Added

- *(mlt-wasm)* decode v2 Meshes layers and vertex/triangle m-value columns ([#2086](https://github.com/maplibre/maplibre-tile-spec/pull/2086))
- *(rust)* opt-in vertex sort (--vertex-sort) ([#2064](https://github.com/maplibre/maplibre-tile-spec/pull/2064))
- *(rust)* implement v2 Meshes layout, triangle-scoped m-values, and cycle-ordered mesh encoding ([#2079](https://github.com/maplibre/maplibre-tile-spec/pull/2079))
- *(v2)* sea-level z and KML height modes ([#2053](https://github.com/maplibre/maplibre-tile-spec/pull/2053))

### Other

- *(hotpath)* judge Callgrind instruction counts alongside native timing ([#2096](https://github.com/maplibre/maplibre-tile-spec/pull/2096))
- *(rust)* v2 mesh synthetics ([#2081](https://github.com/maplibre/maplibre-tile-spec/pull/2081))
- *(rust)* bump pmtiles, fast-mvt, pyo3, hotpath to latest ([#2062](https://github.com/maplibre/maplibre-tile-spec/pull/2062))
- *(rust)* pass the layer by reference in the convert_fields helpers ([#2054](https://github.com/maplibre/maplibre-tile-spec/pull/2054))

## [0.6.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.6.1...rust-mlt-v0.6.2) - 2026-11-15

### Other

- *(deps)* bump mbtiles from 0.21.2 to 0.22.0 in /rust ([#2031](https://github.com/maplibre/maplibre-tile-spec/pull/2031))

## [0.6.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.6.0...rust-mlt-v0.6.1) - 2026-10-27

### Other

- update Cargo.toml dependencies

## [0.6.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.5.1...rust-mlt-v0.6.0) - 2026-10-21

### Fixed

- *(java)* wind polygon rings as MVT does ([#1980](https://github.com/maplibre/maplibre-tile-spec/pull/1980))

### Other

- *(rust)* [**breaking**] store string property values as `CompactString` ([#1973](https://github.com/maplibre/maplibre-tile-spec/pull/1973))
- benchmark v2 encoding and v1/v2 decoding with hotpath ([#1974](https://github.com/maplibre/maplibre-tile-spec/pull/1974))
- *(rust)* import local items via `crate::` paths ([#1964](https://github.com/maplibre/maplibre-tile-spec/pull/1964))

## [0.5.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.5.0...rust-mlt-v0.5.1) - 2026-10-18

### Other

- update Cargo.lock dependencies

## [0.5.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.4.4...rust-mlt-v0.5.0) - 2026-10-16

### Added

- *(cli)* add convert --profile, --network and --tessellate modes ([#1942](https://github.com/maplibre/maplibre-tile-spec/pull/1942))
- *(rust)* price tessellation per layer ([#1941](https://github.com/maplibre/maplibre-tile-spec/pull/1941))
- *(rust)* [**breaking**] pick encoder defaults by consumer profile ([#1940](https://github.com/maplibre/maplibre-tile-spec/pull/1940))
- *(rust)* [**breaking**] rework tesselation layout ([#1923](https://github.com/maplibre/maplibre-tile-spec/pull/1923))

## [0.4.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.4.3...rust-mlt-v0.4.4) - 2026-10-13

### Added

- *(rust)* wind polygon rings as MVT does ([#1900](https://github.com/maplibre/maplibre-tile-spec/pull/1900))

## [0.4.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.4.2...rust-mlt-v0.4.3) - 2026-10-12

### Other

- update Cargo.lock dependencies

## [0.4.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.4.1...rust-mlt-v0.4.2) - 2026-10-11

### Other

- updated the following local packages: mlt-core

## [0.4.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.4.0...rust-mlt-v0.4.1) - 2026-10-10

### Other

- updated the following local packages: mlt-core

## [0.4.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.3.5...rust-mlt-v0.4.0) - 2026-10-08

### Added

- *(v2)* replace the Indices presence coding with Sparse ([#1868](https://github.com/maplibre/maplibre-tile-spec/pull/1868))
- feat!(rust): keep the source feature order by default ([#1867](https://github.com/maplibre/maplibre-tile-spec/pull/1867))
- *(rust/mlt)* [**breaking**] bit-pack dictionary codes by default, add --no-bitpacking ([#1866](https://github.com/maplibre/maplibre-tile-spec/pull/1866))
- feat!(rust/mlt): Enable v2 by default ([#1860](https://github.com/maplibre/maplibre-tile-spec/pull/1860))

### Other

- *(deps)* bump martin-tile-utils from 0.7.8 to 0.8.1 in /rust ([#1862](https://github.com/maplibre/maplibre-tile-spec/pull/1862))

## [0.3.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.3.4...rust-mlt-v0.3.5) - 2026-10-04

### Added

- *(rust/mlt)* Convert 2D/3D GeoJSON to MLT ([#1832](https://github.com/maplibre/maplibre-tile-spec/pull/1832))

### Fixed

- *(rust)* label hotpath blocks with a braced expression ([#1849](https://github.com/maplibre/maplibre-tile-spec/pull/1849))

### Other

- *(rust)* cover mlt ls path handling, validation and detail columns ([#1848](https://github.com/maplibre/maplibre-tile-spec/pull/1848))
- *(rust)* speed up mlt convert, found with hotpath ([#1843](https://github.com/maplibre/maplibre-tile-spec/pull/1843))
- add hotpath Cloud benchmark and relay workflows ([#1841](https://github.com/maplibre/maplibre-tile-spec/pull/1841))

## [0.3.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.3.3...rust-mlt-v0.3.4) - 2026-10-03

### Other

- update Cargo.lock dependencies

## [0.3.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.3.2...rust-mlt-v0.3.3) - 2026-10-03

### Other

- updated the following local packages: mlt-core

## [0.3.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.3.1...rust-mlt-v0.3.2) - 2026-10-02

### Other

- updated the following local packages: mlt-core

## [0.3.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.3.0...rust-mlt-v0.3.1) - 2026-10-02

### Added

- *(rust)* allow parsing string properties into typed columns with `mlt convert --config`, and check round trips with `--verify` ([#1812](https://github.com/maplibre/maplibre-tile-spec/pull/1812))

### Other

- show geom types by name, fold repeat values, loading ([#1818](https://github.com/maplibre/maplibre-tile-spec/pull/1818))
- show xyz examples, filters ([#1813](https://github.com/maplibre/maplibre-tile-spec/pull/1813))

## [0.3.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.2.2...rust-mlt-v0.3.0) - 2026-10-01

### Added

- *(rust)* store z coordinates as a third component of each vertex if extension is set ([#1795](https://github.com/maplibre/maplibre-tile-spec/pull/1795))
- *(rust)* opt-in second-order delta encodings for v2 integer and vertex streams ([#1806](https://github.com/maplibre/maplibre-tile-spec/pull/1806))

### Fixed

- [**breaking**] remove not very sensible & not implemented MortonRle and plain Morton encodings ([#1777](https://github.com/maplibre/maplibre-tile-spec/pull/1777))
- *(rust)* fail MBTiles conversions that drop tiles and refresh agg_tiles_hash ([#1808](https://github.com/maplibre/maplibre-tile-spec/pull/1808))
- *(rust)* check vertex index arithmetic for overflow ([#1798](https://github.com/maplibre/maplibre-tile-spec/pull/1798))

### Other

- rename ALP to mach implementation ([#1810](https://github.com/maplibre/maplibre-tile-spec/pull/1810))
- *(rust)* fix clippy 1.99 lints and the wasm-bindgen install ([#1807](https://github.com/maplibre/maplibre-tile-spec/pull/1807))
- link each spec feature to a small tile in the inspector ([#1805](https://github.com/maplibre/maplibre-tile-spec/pull/1805))

## [0.2.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.2.1...rust-mlt-v0.2.2) - 2026-09-27

### Added

- *(rust,v2)* store only the triangles of an all-polygon tessellated layer ([#1780](https://github.com/maplibre/maplibre-tile-spec/pull/1780))
- *(rust,v2)* count triangle indices from the layer's first vertex ([#1784](https://github.com/maplibre/maplibre-tile-spec/pull/1784))
- *(docs)* inspector filter and layout improvements ([#1781](https://github.com/maplibre/maplibre-tile-spec/pull/1781))

## [0.2.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.2.0...rust-mlt-v0.2.1) - 2026-09-27

### Added

- *(docs)* show all possible filters with dynamic counts ([#1773](https://github.com/maplibre/maplibre-tile-spec/pull/1773))

## [0.2.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.38...rust-mlt-v0.2.0) - 2026-09-25

### Other

- *(rust)* [**breaking**] split Layer01 and Layer02 ([#1771](https://github.com/maplibre/maplibre-tile-spec/pull/1771))
- *(docs)* inspector m-value and types filter ([#1760](https://github.com/maplibre/maplibre-tile-spec/pull/1760))

## [0.1.38](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.37...rust-mlt-v0.1.38) - 2026-09-23

### Other

- *(rust)* cleanup cmd, rm aws-sdk dep from mlt ([#1757](https://github.com/maplibre/maplibre-tile-spec/pull/1757))

## [0.1.37](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.36...rust-mlt-v0.1.37) - 2026-09-22

### Other

- move the default extent in the synthetics to 64 instead of 80 ([#1751](https://github.com/maplibre/maplibre-tile-spec/pull/1751))
- *(rust)* increase coverage ([#1745](https://github.com/maplibre/maplibre-tile-spec/pull/1745))

## [0.1.36](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.35...rust-mlt-v0.1.36) - 2026-09-21

### Added

- *(rust)* allow annotating partial trees ([#1724](https://github.com/maplibre/maplibre-tile-spec/pull/1724))

## [0.1.35](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.34...rust-mlt-v0.1.35) - 2026-09-20

### Other

- update Cargo.toml dependencies

## [0.1.34](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.33...rust-mlt-v0.1.34) - 2026-09-18

### Other

- updated the following local packages: mlt-core

## [0.1.33](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.32...rust-mlt-v0.1.33) - 2026-09-17

### Added

- improve hexdump output ([#1707](https://github.com/maplibre/maplibre-tile-spec/pull/1707))
- *(rust)* support nested propeties ([#1682](https://github.com/maplibre/maplibre-tile-spec/pull/1682))
- *(rust)* bit-pack v2 dictionary codes when that beats a varint each ([#1630](https://github.com/maplibre/maplibre-tile-spec/pull/1630))

## [0.1.32](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.31...rust-mlt-v0.1.32) - 2026-09-14

### Added

- *(rust)* give v2 dictionary and tessellated geometry layouts ([#1614](https://github.com/maplibre/maplibre-tile-spec/pull/1614))
- *(rust)* give v2 Framed, Exception-Free ALP a frame of reference and let it race FastPFOR ([#1612](https://github.com/maplibre/maplibre-tile-spec/pull/1612))
- *(rust)* add `FPF128` with `u32::from_le_bytes` ([#1611](https://github.com/maplibre/maplibre-tile-spec/pull/1611))
- *(rust)* encode and decode v2 float columns as Framed, Exception-Free ALP ([#1603](https://github.com/maplibre/maplibre-tile-spec/pull/1603))
- *(rust)* decode dictionary-encoded v2 float columns ([#1601](https://github.com/maplibre/maplibre-tile-spec/pull/1601))

### Fixed

- *(rust)* stop silently dropping v2 layers when converting a tile ([#1629](https://github.com/maplibre/maplibre-tile-spec/pull/1629))
- *(rust)* reject float streams tagged with an encoding floats do not have ([#1597](https://github.com/maplibre/maplibre-tile-spec/pull/1597))

### Other

- *(rust)* split the logical encoding per value kind ([#1600](https://github.com/maplibre/maplibre-tile-spec/pull/1600))

## [0.1.31](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.30...rust-mlt-v0.1.31) - 2026-09-07

### Other

- update Cargo.toml dependencies

## [0.1.30](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.29...rust-mlt-v0.1.30) - 2026-09-07

### Added

- *(rust)* scroll the mlt ui tree sideways with < and > ([#1657](https://github.com/maplibre/maplibre-tile-spec/pull/1657))

## [0.1.29](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.28...rust-mlt-v0.1.29) - 2026-09-06

### Added

- *(rust)* scrollbars on every mlt ui panel and a sideways tree scroll ([#1626](https://github.com/maplibre/maplibre-tile-spec/pull/1626))

## [0.1.28](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.27...rust-mlt-v0.1.28) - 2026-09-05

### Added

- *(rust)* draw tessellation triangles in the mlt ui ([#1649](https://github.com/maplibre/maplibre-tile-spec/pull/1649))
- *(rust)* hover and click one level below the selection in the mlt ui ([#1647](https://github.com/maplibre/maplibre-tile-spec/pull/1647))
- *(rust)* summarize layers and the whole tile in the mlt ui info panels ([#1646](https://github.com/maplibre/maplibre-tile-spec/pull/1646))
- *(rust)* cache decoded tiles in the mlt ui ([#1643](https://github.com/maplibre/maplibre-tile-spec/pull/1643))

## [0.1.27](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.26...rust-mlt-v0.1.27) - 2026-09-04

### Added

- *(rust)* `mlt convert --bbox` to convert only part of an archive ([#1620](https://github.com/maplibre/maplibre-tile-spec/pull/1620))

### Fixed

- *(rust)* floor the mbtiles zoom level with a tolerance ([#1627](https://github.com/maplibre/maplibre-tile-spec/pull/1627))

### Other

- *(rust)* drive the mlt ui from tests through TestBackend ([#1638](https://github.com/maplibre/maplibre-tile-spec/pull/1638))
- *(rust)* enable clippy::wildcard_enum_match_arm ([#1610](https://github.com/maplibre/maplibre-tile-spec/pull/1610))
- remove the never-implemented Pseudodecimal encoding ([#1605](https://github.com/maplibre/maplibre-tile-spec/pull/1605))

## [0.1.26](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.25...rust-mlt-v0.1.26) - 2026-08-31

### Added

- *(rust)* inital v2 plumbing ([#1570](https://github.com/maplibre/maplibre-tile-spec/pull/1570))

## [0.1.25](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.24...rust-mlt-v0.1.25) - 2026-08-21

### Other

- *(rust)* fixes new issues uncovered by clippy with bumped rust-version ([#1568](https://github.com/maplibre/maplibre-tile-spec/pull/1568))
- add an anti-vibing pre-commit to clean up weird unicode and tabs ([#1566](https://github.com/maplibre/maplibre-tile-spec/pull/1566))

## [0.1.24](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.23...rust-mlt-v0.1.24) - 2026-08-19

### Added

- *(rust)* show MLT as hexdump ([#1521](https://github.com/maplibre/maplibre-tile-spec/pull/1521))

## [0.1.23](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.22...rust-mlt-v0.1.23) - 2026-07-18

### Fixed

- *(rust)* preserve PMTiles geographic header ([#1503](https://github.com/maplibre/maplibre-tile-spec/pull/1503))

### Other

- *(rust)* update dependencies, use CARGO_BUILD_WARNINGS ([#1515](https://github.com/maplibre/maplibre-tile-spec/pull/1515))
- Add PMTiles compression support to the Rust MVT-to-MLT converter ([#1498](https://github.com/maplibre/maplibre-tile-spec/pull/1498))

## [0.1.22](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.21...rust-mlt-v0.1.22) - 2026-07-01

### Other

- update Cargo.toml dependencies

## [0.1.21](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.20...rust-mlt-v0.1.21) - 2026-06-29

### Other

- update Cargo.toml dependencies

## [0.1.20](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.19...rust-mlt-v0.1.20) - 2026-06-20

### Other

- update Cargo.lock dependencies

## [0.1.19](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.18...rust-mlt-v0.1.19) - 2026-06-19

### Other

- *(rust)* rm pub fields, builder pattern ([#1428](https://github.com/maplibre/maplibre-tile-spec/pull/1428))

## [0.1.18](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.17...rust-mlt-v0.1.18) - 2026-06-18

### Other

- update Cargo.lock dependencies

## [0.1.17](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.16...rust-mlt-v0.1.17) - 2026-06-15

### Added

- *(rust)* pmtiles to pmtiles transcoding ([#1411](https://github.com/maplibre/maplibre-tile-spec/pull/1411))
- *(py)* make `mlt.encode_geojson` configurable ([#1427](https://github.com/maplibre/maplibre-tile-spec/pull/1427))

### Other

- *(rust)* use mimalloc as the global allocator for the mlt CLI ([#1433](https://github.com/maplibre/maplibre-tile-spec/pull/1433))
- *(rust)* split convert into from_files/from_mbtiles/common and add --sort all ([#1434](https://github.com/maplibre/maplibre-tile-spec/pull/1434))

## [0.1.16](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.15...rust-mlt-v0.1.16) - 2026-06-13

### Fixed

- wire `allow_fastpfor` and `allow_fsst` through the mlt implementations ([#1431](https://github.com/maplibre/maplibre-tile-spec/pull/1431))

## [0.1.15](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.14...rust-mlt-v0.1.15) - 2026-06-08

### Fixed

- *(rust)* accept .pbf in convert ([#1417](https://github.com/maplibre/maplibre-tile-spec/pull/1417))

### Other

- *(rust)* use `usize_cast` for casting ([#1414](https://github.com/maplibre/maplibre-tile-spec/pull/1414))
- *(rust)* migrate to fast-mvt crate ([#1415](https://github.com/maplibre/maplibre-tile-spec/pull/1415))
- *(deps)* bump the all-cargo-version-updates group across 1 directory with 7 updates ([#1419](https://github.com/maplibre/maplibre-tile-spec/pull/1419))
- Provide mlt cli version ([#1406](https://github.com/maplibre/maplibre-tile-spec/pull/1406))

## [0.1.14](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.13...rust-mlt-v0.1.14) - 2026-05-15

### Other

- *(deps)* bump hotpath from 0.15.1 to 0.16.0 in /rust in the all-cargo-version-updates group across 1 directory ([#1380](https://github.com/maplibre/maplibre-tile-spec/pull/1380))

## [0.1.13](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.12...rust-mlt-v0.1.13) - 2026-05-14

### Added

- *(rust)* add .pmtiles output format to convert ([#1354](https://github.com/maplibre/maplibre-tile-spec/pull/1354))

## [0.1.12](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.11...rust-mlt-v0.1.12) - 2026-05-05

### Added

- *(rust)* MLT -> MVT write support ([#1369](https://github.com/maplibre/maplibre-tile-spec/pull/1369))

## [0.1.11](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.10...rust-mlt-v0.1.11) - 2026-04-29

### Added

- *(rust)* add secondary Hilbert dictionary sorting on select tiles ([#1349](https://github.com/maplibre/maplibre-tile-spec/pull/1349))

### Other

- *(rust)* IdValues->ParsedId+StagedId, simplify presence ([#1334](https://github.com/maplibre/maplibre-tile-spec/pull/1334))
- *(rust)* Improve the performance of `mlt convert` by caching and special-casing ([#1286](https://github.com/maplibre/maplibre-tile-spec/pull/1286))

## [0.1.10](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.9...rust-mlt-v0.1.10) - 2026-04-18

### Added

- *(rust)* mlt UI to browse .mbtiles ([#1306](https://github.com/maplibre/maplibre-tile-spec/pull/1306))

### Other

- remove ALP everywhere - it was never implemented ([#1128](https://github.com/maplibre/maplibre-tile-spec/pull/1128))
- *(rust)* rm RawStreamData and EncodedStreamData ([#1309](https://github.com/maplibre/maplibre-tile-spec/pull/1309))
- *(rust)* Coord32 cleanup, dep update ([#1304](https://github.com/maplibre/maplibre-tile-spec/pull/1304))
- Add offline docs.rs-style workspace docs check to Rust CI and fix surfaced rustdoc links ([#1295](https://github.com/maplibre/maplibre-tile-spec/pull/1295))

## [0.1.9](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.8...rust-mlt-v0.1.9) - 2026-04-13

### Added

- *(rust)* mlt convert support for full mbtiles conversion ([#1259](https://github.com/maplibre/maplibre-tile-spec/pull/1259))
- *(rust)* mlt convert, encoder ([#1240](https://github.com/maplibre/maplibre-tile-spec/pull/1240))

### Other

- *(rust)* remove a few bad performance choices (+6% encoder gain) ([#1287](https://github.com/maplibre/maplibre-tile-spec/pull/1287))
- benchmark and fix various performance issues in the encoder ([#1273](https://github.com/maplibre/maplibre-tile-spec/pull/1273))
- *(rust)* Hotpath based profiling ([#1269](https://github.com/maplibre/maplibre-tile-spec/pull/1269))
- *(rust)* massive rewrite of the encoder ([#1254](https://github.com/maplibre/maplibre-tile-spec/pull/1254))
- *(rust)* consolidate utils ([#1248](https://github.com/maplibre/maplibre-tile-spec/pull/1248))
- *(rust)* move frames/v01 -> decoder, adj use ([#1246](https://github.com/maplibre/maplibre-tile-spec/pull/1246))
- *(rust)* move more code to encoder ([#1245](https://github.com/maplibre/maplibre-tile-spec/pull/1245))
- *(rust)* mv tessellation to core ([#1220](https://github.com/maplibre/maplibre-tile-spec/pull/1220))
- *(rust)* improve synthetics, geojson ([#1210](https://github.com/maplibre/maplibre-tile-spec/pull/1210))
- add large FastPFOR synthetics ([#1205](https://github.com/maplibre/maplibre-tile-spec/pull/1205))
- *(rust)* implement feature/property iterator and more type state ([#1198](https://github.com/maplibre/maplibre-tile-spec/pull/1198))
- *(rust)* type state to represent fully-decoded layers ([#1171](https://github.com/maplibre/maplibre-tile-spec/pull/1171))

## [0.1.8](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.7...rust-mlt-v0.1.8) - 2026-03-23

### Other

- *(rust)* migrate to Rust fastpfor ([#1190](https://github.com/maplibre/maplibre-tile-spec/pull/1190))

## [0.1.7](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.6...rust-mlt-v0.1.7) - 2026-03-17

### Other

- *(rust)* memory budgeting, codecs  ([#1168](https://github.com/maplibre/maplibre-tile-spec/pull/1168))
- *(rust)* minor noop cleanup ([#1167](https://github.com/maplibre/maplibre-tile-spec/pull/1167))
- *(rust)* rename EncDec variants ([#1165](https://github.com/maplibre/maplibre-tile-spec/pull/1165))
- *(rust)* add stateful decoder ([#1163](https://github.com/maplibre/maplibre-tile-spec/pull/1163))
- *(rust)* get rid of borrowme, add EncDec enum ([#1141](https://github.com/maplibre/maplibre-tile-spec/pull/1141))

## [0.1.6](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.5...rust-mlt-v0.1.6) - 2026-03-10

### Fixed

- *(rust)* migrate part of our lengths from usize to u32 ([#1078](https://github.com/maplibre/maplibre-tile-spec/pull/1078))

### Other

- *(rust)* rework our internal data model ([#1099](https://github.com/maplibre/maplibre-tile-spec/pull/1099))

## [0.1.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.4...rust-mlt-v0.1.5) - 2026-03-08

### Other

- *(rust)* bump fastpfor, enable SIMD test, cleanup ([#1052](https://github.com/maplibre/maplibre-tile-spec/pull/1052))

## [0.1.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-v0.1.3...rust-mlt-v0.1.4) - 2026-03-04

### Fixed

- *(rust)* LineString and MultiLineString geometries ([#989](https://github.com/maplibre/maplibre-tile-spec/pull/989))

### Other

- *(rust)* rename IntEncoder and add IntEncoding ([#1019](https://github.com/maplibre/maplibre-tile-spec/pull/1019))
- rename `Encoder` -> `IntegerEncoder` ([#1010](https://github.com/maplibre/maplibre-tile-spec/pull/1010))
- *(synthetic)* add Morton fixture synthetic test ([#960](https://github.com/maplibre/maplibre-tile-spec/pull/960))
- *(rust)* rm json5, inf floats to string ([#1000](https://github.com/maplibre/maplibre-tile-spec/pull/1000))

## [0.1.3](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-v0.1.2...mlt-v0.1.3) - 2026-02-25

### Fixed

- *(rust)* bugs in mlt UI visualizer ([#970](https://github.com/maplibre/maplibre-tile-spec/pull/970))

## [0.1.2](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-v0.1.1...mlt-v0.1.2) - 2026-02-25

### Added

- *(rust)* mlt ls wildcards, exclusions, throttle hover redraws, dependencies ([#967](https://github.com/maplibre/maplibre-tile-spec/pull/967))
- *(rust)* validate mlt-json with ls command ([#963](https://github.com/maplibre/maplibre-tile-spec/pull/963))

### Other

- *(rust)* fix another CI typo ([#959](https://github.com/maplibre/maplibre-tile-spec/pull/959))

## [0.1.1](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-v0.1.0...mlt-v0.1.1) - 2026-02-25

### Added

- *(rust)* add tile preview in cli dir view ([#943](https://github.com/maplibre/maplibre-tile-spec/pull/943))

### Other

- *(rust)* more renames ([#945](https://github.com/maplibre/maplibre-tile-spec/pull/945))
- *(rust)* rename encoding-related types for clarity ([#944](https://github.com/maplibre/maplibre-tile-spec/pull/944))
- *(rust)* optimize some UI code ([#939](https://github.com/maplibre/maplibre-tile-spec/pull/939))
- *(rust)* rename LogicalDecoder and PhysicalDecoder to codecs ([#923](https://github.com/maplibre/maplibre-tile-spec/pull/923))
- *(rust)* add basic benchmark infrastructure ([#912](https://github.com/maplibre/maplibre-tile-spec/pull/912))
- *(rust)* more cleanups ([#914](https://github.com/maplibre/maplibre-tile-spec/pull/914))
- *(ci)* cleanup ci workflows ([#908](https://github.com/maplibre/maplibre-tile-spec/pull/908))
