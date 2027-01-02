# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.7.1...rust-mlt-wasm-v0.7.2) - 2027-01-01

### Other

- updated the following local packages: mlt-core

## [0.7.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.7.0...rust-mlt-wasm-v0.7.1) - 2026-12-23

### Other

- updated the following local packages: mlt-core

## [0.7.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.6.0...rust-mlt-wasm-v0.7.0) - 2026-12-23

### Added

- [**breaking**] v2 Int8 and UInt8 columns store one byte per value ([#2371](https://github.com/maplibre/maplibre-tile-spec/pull/2371))

### Other

- *(spec)* [**breaking**] merge v2 vertex encoding byte and predicted header ([#2385](https://github.com/maplibre/maplibre-tile-spec/pull/2385))

## [0.6.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.5.2...rust-mlt-wasm-v0.6.0) - 2026-12-18

### Fixed

- *(rust)* [**breaking**] a tessellated layer holds one triangle length per polygon feature ([#2282](https://github.com/maplibre/maplibre-tile-spec/pull/2282))

### Other

- add synthetic tiles for an empty multi-geometry and raw string lengths ([#2327](https://github.com/maplibre/maplibre-tile-spec/pull/2327))

## [0.5.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.5.1...rust-mlt-wasm-v0.5.2) - 2026-12-13

### Fixed

- *(rust)* reject two v2 layers of the same name ([#2276](https://github.com/maplibre/maplibre-tile-spec/pull/2276))

### Other

- add synthetics for valid but unusual tiles every decoder must accept ([#2251](https://github.com/maplibre/maplibre-tile-spec/pull/2251))

## [0.5.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.5.0...rust-mlt-wasm-v0.5.1) - 2026-12-13

### Other

- updated the following local packages: mlt-core

## [0.5.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.4.2...rust-mlt-wasm-v0.5.0) - 2026-12-11

### Added

- *(v2)* [**breaking**] height modes are absolute, ground and none ([#2211](https://github.com/maplibre/maplibre-tile-spec/pull/2211))

### Fixed

- *(rust)* hexdump and inspector show Boolean RLE nested presence as RLE ([#2225](https://github.com/maplibre/maplibre-tile-spec/pull/2225))

## [0.4.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.4.1...rust-mlt-wasm-v0.4.2) - 2026-12-08

### Other

- updated the following local packages: mlt-core

## [0.4.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.4.0...rust-mlt-wasm-v0.4.1) - 2026-12-06

### Other

- updated the following local packages: mlt-core

## [0.4.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.3.0...rust-mlt-wasm-v0.4.0) - 2026-12-01

### Added

- *(v2)* [**breaking**] drop componentwise delta vertices from v2 ([#2148](https://github.com/maplibre/maplibre-tile-spec/pull/2148))
- *(v2)* predicted vertex coding ([#2060](https://github.com/maplibre/maplibre-tile-spec/pull/2060))
- *(v2)* [**breaking**] drop vertex None and Delta, renumber the vertex family ([#2138](https://github.com/maplibre/maplibre-tile-spec/pull/2138))
- *(v2)* [**breaking**] drop rANS vertex coding ([#2058](https://github.com/maplibre/maplibre-tile-spec/pull/2058))

## [0.3.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.2.5...rust-mlt-wasm-v0.3.0) - 2026-11-25

### Added

- *(v2)* [**breaking**] drop the float dictionary encoding ([#2115](https://github.com/maplibre/maplibre-tile-spec/pull/2115))

## [0.2.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.2.4...rust-mlt-wasm-v0.2.5) - 2026-11-22

### Added

- *(mlt-wasm)* decode v2 Meshes layers and vertex/triangle m-value columns ([#2086](https://github.com/maplibre/maplibre-tile-spec/pull/2086))
- *(v2)* sea-level z and KML height modes ([#2053](https://github.com/maplibre/maplibre-tile-spec/pull/2053))

### Other

- *(rust)* v2 mesh synthetics ([#2081](https://github.com/maplibre/maplibre-tile-spec/pull/2081))
- commit the generated files Autofix missed while it hung ([#2071](https://github.com/maplibre/maplibre-tile-spec/pull/2071))

## [0.2.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.2.3...rust-mlt-wasm-v0.2.4) - 2026-11-15

### Other

- *(ci)* Use `wasm-pack --no-gitignore` ([#2011](https://github.com/maplibre/maplibre-tile-spec/pull/2011))

## [0.2.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.2.2...rust-mlt-wasm-v0.2.3) - 2026-10-27

### Other

- updated the following local packages: mlt-core

## [0.2.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.2.1...rust-mlt-wasm-v0.2.2) - 2026-10-21

### Other

- updated the following local packages: mlt-core

## [0.2.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.2.0...rust-mlt-wasm-v0.2.1) - 2026-10-18

### Other

- updated the following local packages: mlt-core

## [0.2.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.46...rust-mlt-wasm-v0.2.0) - 2026-10-16

### Added

- *(rust)* [**breaking**] rework tesselation layout ([#1923](https://github.com/maplibre/maplibre-tile-spec/pull/1923))

## [0.1.46](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.45...rust-mlt-wasm-v0.1.46) - 2026-10-13

### Other

- updated the following local packages: mlt-core

## [0.1.45](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.44...rust-mlt-wasm-v0.1.45) - 2026-10-12

### Fixed

- *(mlt-wasm)* Remove wasm-pack's .gitignore on building the NPM package ([#1919](https://github.com/maplibre/maplibre-tile-spec/pull/1919))

## [0.1.44](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.43...rust-mlt-wasm-v0.1.44) - 2026-10-12

### Added

- feat!(rust/mlt-wasm): low-level, columnar decoder API ([#1901](https://github.com/maplibre/maplibre-tile-spec/pull/1901))

## [0.1.43](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.42...rust-mlt-wasm-v0.1.43) - 2026-10-11

### Other

- updated the following local packages: mlt-core

## [0.1.42](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.41...rust-mlt-wasm-v0.1.42) - 2026-10-10

### Other

- updated the following local packages: mlt-core

## [0.1.41](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.40...rust-mlt-wasm-v0.1.41) - 2026-10-08

### Other

- *(deps-dev)* bump source-map-js from 1.2.1 to 1.2.2 in /rust/mlt-wasm ([#1883](https://github.com/maplibre/maplibre-tile-spec/pull/1883))

## [0.1.40](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.39...rust-mlt-wasm-v0.1.40) - 2026-10-04

### Other

- updated the following local packages: mlt-core

## [0.1.39](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.38...rust-mlt-wasm-v0.1.39) - 2026-10-03

### Added

- *(mlt-wasm)* Add `decodeTile3D()` for decoding 3D MLT ([#1837](https://github.com/maplibre/maplibre-tile-spec/pull/1837))

## [0.1.38](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.37...rust-mlt-wasm-v0.1.38) - 2026-10-03

### Fixed

- *(mlt-wasm)* Make decoder return closed polygons ([#1831](https://github.com/maplibre/maplibre-tile-spec/pull/1831))

## [0.1.37](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.36...rust-mlt-wasm-v0.1.37) - 2026-10-03

### Other

- updated the following local packages: mlt-core

## [0.1.36](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.35...rust-mlt-wasm-v0.1.36) - 2026-10-02

### Other

- *(docs)* show fsst data in inspector ([#1825](https://github.com/maplibre/maplibre-tile-spec/pull/1825))

## [0.1.35](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.34...rust-mlt-wasm-v0.1.35) - 2026-10-02

### Other

- show geom types by name, fold repeat values, loading ([#1818](https://github.com/maplibre/maplibre-tile-spec/pull/1818))

## [0.1.34](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.33...rust-mlt-wasm-v0.1.34) - 2026-10-01

### Added

- *(rust)* store z coordinates as a third component of each vertex if extension is set ([#1795](https://github.com/maplibre/maplibre-tile-spec/pull/1795))

### Fixed

- *(rust)* decode v2 wasm layers in `decode_tile` behind the `unstable-v2` feature ([#1804](https://github.com/maplibre/maplibre-tile-spec/pull/1804))
- *(rust)* vertex count as `n` instead of `2*bytes` ([#1800](https://github.com/maplibre/maplibre-tile-spec/pull/1800))
- *(rust)* check vertex index arithmetic for overflow ([#1798](https://github.com/maplibre/maplibre-tile-spec/pull/1798))

### Other

- rename ALP to mach implementation ([#1810](https://github.com/maplibre/maplibre-tile-spec/pull/1810))

## [0.1.33](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.32...rust-mlt-wasm-v0.1.33) - 2026-09-27

### Added

- *(docs)* inspector filter and layout improvements ([#1781](https://github.com/maplibre/maplibre-tile-spec/pull/1781))

## [0.1.32](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.31...rust-mlt-wasm-v0.1.32) - 2026-09-27

### Other

- updated the following local packages: mlt-core

## [0.1.31](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.30...rust-mlt-wasm-v0.1.31) - 2026-09-25

### Added

- *(docs)* add layer name to the inspector ([#1767](https://github.com/maplibre/maplibre-tile-spec/pull/1767))
- *(docs)* show geometry visualization in inspector ([#1763](https://github.com/maplibre/maplibre-tile-spec/pull/1763))

### Other

- *(rust)* re-add ByteRLE for presence variants ([#1768](https://github.com/maplibre/maplibre-tile-spec/pull/1768))

## [0.1.30](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.29...rust-mlt-wasm-v0.1.30) - 2026-09-23

### Added

- *(rust)* fill the v2 layer header byte's reserved nibble ([#1753](https://github.com/maplibre/maplibre-tile-spec/pull/1753))

### Fixed

- minor issues in the tile inspector ([#1755](https://github.com/maplibre/maplibre-tile-spec/pull/1755))

### Other

- *(rust)* cleanup cmd, rm aws-sdk dep from mlt ([#1757](https://github.com/maplibre/maplibre-tile-spec/pull/1757))

## [0.1.29](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.28...rust-mlt-wasm-v0.1.29) - 2026-09-22

### Added

- *(rust)* code the v2 extent as one nibble ([#1749](https://github.com/maplibre/maplibre-tile-spec/pull/1749))

### Other

- move the default extent in the synthetics to 64 instead of 80 ([#1751](https://github.com/maplibre/maplibre-tile-spec/pull/1751))
- *(java)* drop the 0x02-java synthetic fixtures ([#1744](https://github.com/maplibre/maplibre-tile-spec/pull/1744))
- *(rust)* maybe increase coverage in CI by being more accurate ([#1743](https://github.com/maplibre/maplibre-tile-spec/pull/1743))

## [0.1.28](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.27...rust-mlt-wasm-v0.1.28) - 2026-09-21

### Added

- *(rust)* implement an inspector ([#1735](https://github.com/maplibre/maplibre-tile-spec/pull/1735))
- *(rust)* wasm annotate binding ([#1725](https://github.com/maplibre/maplibre-tile-spec/pull/1725))

## [0.1.27](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.26...rust-mlt-wasm-v0.1.27) - 2026-09-20

### Other

- make autofix not self-cancel on release labels ([#1729](https://github.com/maplibre/maplibre-tile-spec/pull/1729))

## [0.1.26](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.25...rust-mlt-wasm-v0.1.26) - 2026-09-18

### Other

- updated the following local packages: mlt-core

## [0.1.25](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.24...rust-mlt-wasm-v0.1.25) - 2026-09-17

### Other

- updated the following local packages: mlt-core

## [0.1.24](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.23...rust-mlt-wasm-v0.1.24) - 2026-09-14

### Other

- updated the following local packages: mlt-core

## [0.1.23](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.22...rust-mlt-wasm-v0.1.23) - 2026-09-07

### Other

- updated the following local packages: mlt-core

## [0.1.22](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.21...rust-mlt-wasm-v0.1.22) - 2026-09-04

### Other

- updated the following local packages: mlt-core

## [0.1.21](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.20...rust-mlt-wasm-v0.1.21) - 2026-08-31

### Added

- *(rust)* implement basic header and metadata format ([#1571](https://github.com/maplibre/maplibre-tile-spec/pull/1571))

### Fixed

- *(java)* move the Java nested-property fixtures to 0x02-java ([#1582](https://github.com/maplibre/maplibre-tile-spec/pull/1582))

## [0.1.20](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.19...rust-mlt-wasm-v0.1.20) - 2026-08-21

### Other

- add an anti-vibing pre-commit to clean up weird unicode and tabs ([#1566](https://github.com/maplibre/maplibre-tile-spec/pull/1566))

## [0.1.19](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.18...rust-mlt-wasm-v0.1.19) - 2026-08-19

### Other

- updated the following local packages: mlt-core

## [0.1.18](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.17...rust-mlt-wasm-v0.1.18) - 2026-07-18

### Other

- updated the following local packages: mlt-core

## [0.1.17](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.16...rust-mlt-wasm-v0.1.17) - 2026-07-01

### Other

- updated the following local packages: mlt-core

## [0.1.16](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.15...rust-mlt-wasm-v0.1.16) - 2026-06-29

### Added

- *(java)* Nested property values ([#1379](https://github.com/maplibre/maplibre-tile-spec/pull/1379))

### Other

- *(deps-dev)* bump protocol-buffers-schema from 3.6.0 to 3.6.1 in /rust/mlt-wasm ([#1478](https://github.com/maplibre/maplibre-tile-spec/pull/1478))
- *(deps-dev)* bump postcss from 8.5.8 to 8.5.16 in /rust/mlt-wasm ([#1477](https://github.com/maplibre/maplibre-tile-spec/pull/1477))

## [0.1.15](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.14...rust-mlt-wasm-v0.1.15) - 2026-06-20

### Other

- make sure that marked-failing synthetics actually fail ([#1451](https://github.com/maplibre/maplibre-tile-spec/pull/1451))
- *(deps)* bump fast-mvt from 0.3.2 to 0.4.0 in /rust in the all-cargo-version-updates group ([#1452](https://github.com/maplibre/maplibre-tile-spec/pull/1452))

## [0.1.14](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.13...rust-mlt-wasm-v0.1.14) - 2026-06-19

### Other

- *(rust)* rm pub fields, builder pattern ([#1428](https://github.com/maplibre/maplibre-tile-spec/pull/1428))

## [0.1.13](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.12...rust-mlt-wasm-v0.1.13) - 2026-06-18

### Other

- *(deps-dev)* bump flatted from 3.3.3 to 3.4.2 in /ts in the all-npm-security-updates group across 1 directory ([#1184](https://github.com/maplibre/maplibre-tile-spec/pull/1184))
- *(deps-dev)* bump vite from 7.3.1 to 7.3.5 in /rust/mlt-wasm ([#1441](https://github.com/maplibre/maplibre-tile-spec/pull/1441))

## [0.1.12](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.11...rust-mlt-wasm-v0.1.12) - 2026-06-15

### Other

- updated the following local packages: mlt-core

## [0.1.11](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.10...rust-mlt-wasm-v0.1.11) - 2026-06-13

### Other

- updated the following local packages: mlt-core

## [0.1.10](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.9...rust-mlt-wasm-v0.1.10) - 2026-06-08

### Other

- *(deps-dev)* bump vitest, @vitest/coverage-v8 and @vitest/ui in /rust/mlt-wasm ([#1426](https://github.com/maplibre/maplibre-tile-spec/pull/1426))

## [0.1.9](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.8...rust-mlt-wasm-v0.1.9) - 2026-05-15

### Other

- updated the following local packages: mlt-core

## [0.1.8](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.7...rust-mlt-wasm-v0.1.8) - 2026-05-14

### Other

- updated the following local packages: mlt-core

## [0.1.7](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.6...rust-mlt-wasm-v0.1.7) - 2026-05-05

### Other

- updated the following local packages: mlt-core

## [0.1.6](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.5...rust-mlt-wasm-v0.1.6) - 2026-04-29

### Other

- *(rust)* rm "01" from TileLayer01, StagedLayer01 ([#1345](https://github.com/maplibre/maplibre-tile-spec/pull/1345))

## [0.1.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.4...rust-mlt-wasm-v0.1.5) - 2026-04-18

### Fixed

- *(rust)* geo builds on wasm, remove unnecessary feature gates ([#1297](https://github.com/maplibre/maplibre-tile-spec/pull/1297))

### Other

- *(rust)* rm RawStreamData and EncodedStreamData ([#1309](https://github.com/maplibre/maplibre-tile-spec/pull/1309))
- *(rust)* Coord32 cleanup, dep update ([#1304](https://github.com/maplibre/maplibre-tile-spec/pull/1304))
- *(rust)* update geo, simplify tessellation ([#1305](https://github.com/maplibre/maplibre-tile-spec/pull/1305))
- *(java)* Extend synthetic tests to include rings ([#1292](https://github.com/maplibre/maplibre-tile-spec/pull/1292))
- Add offline docs.rs-style workspace docs check to Rust CI and fix surfaced rustdoc links ([#1295](https://github.com/maplibre/maplibre-tile-spec/pull/1295))

## [0.1.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.3...rust-mlt-wasm-v0.1.4) - 2026-04-13

### Other

- *(rust)* move frames/v01 -> decoder, adj use ([#1246](https://github.com/maplibre/maplibre-tile-spec/pull/1246))
- *(rust)* mv tessellation to core ([#1220](https://github.com/maplibre/maplibre-tile-spec/pull/1220))
- more tessellated synthetics ([#1218](https://github.com/maplibre/maplibre-tile-spec/pull/1218))
- *(rust)* implement feature/property iterator and more type state ([#1198](https://github.com/maplibre/maplibre-tile-spec/pull/1198))

## [0.1.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.2...rust-mlt-wasm-v0.1.3) - 2026-03-23

### Other

- *(rust)* migrate to Rust fastpfor ([#1190](https://github.com/maplibre/maplibre-tile-spec/pull/1190))

## [0.1.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.1...rust-mlt-wasm-v0.1.2) - 2026-03-17

### Other

- *(rust)* memory budgeting, codecs  ([#1168](https://github.com/maplibre/maplibre-tile-spec/pull/1168))
- *(rust)* introduce EncDec decode states ([#1166](https://github.com/maplibre/maplibre-tile-spec/pull/1166))
- *(rust)* add stateful decoder ([#1163](https://github.com/maplibre/maplibre-tile-spec/pull/1163))
- *(rust)* rename to IdValues and GeometryValues ([#1159](https://github.com/maplibre/maplibre-tile-spec/pull/1159))
- *(rust)* mv impls out of models, use full wire round-trips ([#1158](https://github.com/maplibre/maplibre-tile-spec/pull/1158))
- *(rust)* rework WASM code to use TileLayer ([#1153](https://github.com/maplibre/maplibre-tile-spec/pull/1153))
- *(rust)* remove unnecessary to_owned calls ([#1151](https://github.com/maplibre/maplibre-tile-spec/pull/1151))
- *(rust)* introduce staging types in Rust layer implementation ([#1149](https://github.com/maplibre/maplibre-tile-spec/pull/1149))
- *(rust)* introduce staging types ([#1148](https://github.com/maplibre/maplibre-tile-spec/pull/1148))
- *(rust)* refactor parsing and encoding code ([#1144](https://github.com/maplibre/maplibre-tile-spec/pull/1144))
- *(rust)* get rid of borrowme, add EncDec enum ([#1141](https://github.com/maplibre/maplibre-tile-spec/pull/1141))
- *(rust)* simplify ID model ([#1139](https://github.com/maplibre/maplibre-tile-spec/pull/1139))
- *(rust)* make wasm bench more stable ([#1120](https://github.com/maplibre/maplibre-tile-spec/pull/1120))
- *(rust)* move name into DecodedStrings ([#1108](https://github.com/maplibre/maplibre-tile-spec/pull/1108))

## [0.1.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-wasm-v0.1.0...rust-mlt-wasm-v0.1.1) - 2026-03-10

### Other

- updated the following local packages: mlt-core
