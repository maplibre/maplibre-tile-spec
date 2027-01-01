# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.5.6](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.5.5...python-mlt-v0.5.6) - 2027-01-01

### Other

- updated the following local packages: mlt-core

## [0.5.5](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.5.4...python-mlt-v0.5.5) - 2026-12-23

### Other

- updated the following local packages: mlt-core

## [0.5.4](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.5.3...python-mlt-v0.5.4) - 2026-12-23

### Other

- updated the following local packages: mlt-core

## [0.5.3](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.5.2...python-mlt-v0.5.3) - 2026-12-18

### Other

- update Cargo.lock dependencies

## [0.5.2](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.5.1...python-mlt-v0.5.2) - 2026-12-13

### Other

- updated the following local packages: mlt-core

## [0.5.1](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.5.0...python-mlt-v0.5.1) - 2026-12-13

### Other

- updated the following local packages: mlt-core

## [0.5.0](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.7...python-mlt-v0.5.0) - 2026-12-11

### Added

- *(v2)* [**breaking**] height modes are absolute, ground and none ([#2211](https://github.com/maplibre/maplibre-tile-spec/pull/2211))

### Fixed

- *(python)* preserve type stubs in wheels built from sdists ([#2216](https://github.com/maplibre/maplibre-tile-spec/pull/2216))

## [0.4.7](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.6...python-mlt-v0.4.7) - 2026-12-08

### Other

- update Cargo.lock dependencies

## [0.4.6](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.5...python-mlt-v0.4.6) - 2026-12-06

### Other

- update Cargo.lock dependencies

## [0.4.5](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.4...python-mlt-v0.4.5) - 2026-12-01

### Other

- update Cargo.lock dependencies

## [0.4.4](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.3...python-mlt-v0.4.4) - 2026-11-25

### Other

- updated the following local packages: mlt-core

## [0.4.3](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.2...python-mlt-v0.4.3) - 2026-11-22

### Added

- *(mlt-wasm)* decode v2 Meshes layers and vertex/triangle m-value columns ([#2086](https://github.com/maplibre/maplibre-tile-spec/pull/2086))
- *(rust)* implement v2 Meshes layout, triangle-scoped m-values, and cycle-ordered mesh encoding ([#2079](https://github.com/maplibre/maplibre-tile-spec/pull/2079))
- *(v2)* sea-level z and KML height modes ([#2053](https://github.com/maplibre/maplibre-tile-spec/pull/2053))

### Other

- *(rust)* v2 mesh synthetics ([#2081](https://github.com/maplibre/maplibre-tile-spec/pull/2081))
- commit the generated files Autofix missed while it hung ([#2071](https://github.com/maplibre/maplibre-tile-spec/pull/2071))
- *(rust)* merge split `crate::encoder` imports in tests ([#2069](https://github.com/maplibre/maplibre-tile-spec/pull/2069))

## [0.4.2](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.1...python-mlt-v0.4.2) - 2026-11-15

### Other

- update Cargo.lock dependencies

## [0.4.1](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.4.0...python-mlt-v0.4.1) - 2026-10-27

### Other

- update Cargo.lock dependencies

## [0.4.0](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.3.1...python-mlt-v0.4.0) - 2026-10-21

### Other

- *(rust)* [**breaking**] store string property values as `CompactString` ([#1973](https://github.com/maplibre/maplibre-tile-spec/pull/1973))
- *(rust)* import local items via `crate::` paths ([#1964](https://github.com/maplibre/maplibre-tile-spec/pull/1964))

## [0.3.1](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.3.0...python-mlt-v0.3.1) - 2026-10-18

### Other

- update Cargo.lock dependencies

## [0.3.0](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.13...python-mlt-v0.3.0) - 2026-10-16

### Added

- *(rust)* price tessellation per layer ([#1941](https://github.com/maplibre/maplibre-tile-spec/pull/1941))
- *(rust)* [**breaking**] pick encoder defaults by consumer profile ([#1940](https://github.com/maplibre/maplibre-tile-spec/pull/1940))

## [0.2.13](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.12...python-mlt-v0.2.13) - 2026-10-13

### Added

- *(rust)* wind polygon rings as MVT does ([#1900](https://github.com/maplibre/maplibre-tile-spec/pull/1900))

## [0.2.12](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.11...python-mlt-v0.2.12) - 2026-10-12

### Other

- update Cargo.lock dependencies

## [0.2.11](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.10...python-mlt-v0.2.11) - 2026-10-11

### Other

- updated the following local packages: mlt-core

## [0.2.10](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.9...python-mlt-v0.2.10) - 2026-10-10

### Other

- updated the following local packages: mlt-core

## [0.2.9](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.8...python-mlt-v0.2.9) - 2026-10-08

### Added

- feat!(rust): keep the source feature order by default ([#1867](https://github.com/maplibre/maplibre-tile-spec/pull/1867))

## [0.2.8](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.7...python-mlt-v0.2.8) - 2026-10-04

### Other

- update Cargo.lock dependencies

## [0.2.7](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.6...python-mlt-v0.2.7) - 2026-10-03

### Other

- updated the following local packages: mlt-core

## [0.2.6](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.5...python-mlt-v0.2.6) - 2026-10-03

### Other

- updated the following local packages: mlt-core

## [0.2.5](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.4...python-mlt-v0.2.5) - 2026-10-02

### Other

- updated the following local packages: mlt-core

## [0.2.4](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.3...python-mlt-v0.2.4) - 2026-10-02

### Other

- update Cargo.lock dependencies

## [0.2.3](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.2...python-mlt-v0.2.3) - 2026-10-01

### Added

- *(rust)* store z coordinates as a third component of each vertex if extension is set ([#1795](https://github.com/maplibre/maplibre-tile-spec/pull/1795))

## [0.2.2](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.1...python-mlt-v0.2.2) - 2026-09-27

### Other

- updated the following local packages: mlt-core

## [0.2.1](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.2.0...python-mlt-v0.2.1) - 2026-09-27

### Other

- updated the following local packages: mlt-core

## [0.2.0](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.38...python-mlt-v0.2.0) - 2026-09-25

### Other

- *(rust)* [**breaking**] split Layer01 and Layer02 ([#1771](https://github.com/maplibre/maplibre-tile-spec/pull/1771))

## [0.1.38](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.37...python-mlt-v0.1.38) - 2026-09-23

### Other

- updated the following local packages: mlt-core

## [0.1.37](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.36...python-mlt-v0.1.37) - 2026-09-22

### Other

- updated the following local packages: mlt-core

## [0.1.36](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.35...python-mlt-v0.1.36) - 2026-09-21

### Other

- updated the following local packages: mlt-core

## [0.1.35](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.34...python-mlt-v0.1.35) - 2026-09-20

### Other

- make autofix not self-cancel on release labels ([#1729](https://github.com/maplibre/maplibre-tile-spec/pull/1729))

## [0.1.34](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.33...python-mlt-v0.1.34) - 2026-09-18

### Other

- updated the following local packages: mlt-core

## [0.1.33](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.32...python-mlt-v0.1.33) - 2026-09-17

### Other

- updated the following local packages: mlt-core

## [0.1.32](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.31...python-mlt-v0.1.32) - 2026-09-14

### Other

- update Cargo.lock dependencies

## [0.1.31](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.30...python-mlt-v0.1.31) - 2026-09-07

### Other

- update Cargo.lock dependencies

## [0.1.30](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.29...python-mlt-v0.1.30) - 2026-09-06

### Other

- update Cargo.lock dependencies

## [0.1.29](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.28...python-mlt-v0.1.29) - 2026-09-04

### Added

- *(rust)* `mlt convert --bbox` to convert only part of an archive ([#1620](https://github.com/maplibre/maplibre-tile-spec/pull/1620))

## [0.1.28](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.27...python-mlt-v0.1.28) - 2026-08-31

### Other

- update Cargo.lock dependencies

## [0.1.27](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.26...python-mlt-v0.1.27) - 2026-08-21

### Other

- add an anti-vibing pre-commit to clean up weird unicode and tabs ([#1566](https://github.com/maplibre/maplibre-tile-spec/pull/1566))

## [0.1.26](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.25...python-mlt-v0.1.26) - 2026-08-19

### Added

- *(rust)* show MLT as hexdump ([#1521](https://github.com/maplibre/maplibre-tile-spec/pull/1521))

## [0.1.25](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.24...python-mlt-v0.1.25) - 2026-07-18

### Other

- update Cargo.toml dependencies

## [0.1.24](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.23...python-mlt-v0.1.24) - 2026-07-01

### Other

- update Cargo.lock dependencies

## [0.1.23](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.22...python-mlt-v0.1.23) - 2026-06-29

### Other

- [mlt-py]update docs for mlt py ([#1474](https://github.com/maplibre/maplibre-tile-spec/pull/1474))

## [0.1.22](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.21...python-mlt-v0.1.22) - 2026-06-20

### Other

- *(deps)* bump fast-mvt from 0.3.2 to 0.4.0 in /rust in the all-cargo-version-updates group ([#1452](https://github.com/maplibre/maplibre-tile-spec/pull/1452))

## [0.1.21](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.20...python-mlt-v0.1.21) - 2026-06-19

### Other

- *(rust)* rm pub fields, builder pattern ([#1428](https://github.com/maplibre/maplibre-tile-spec/pull/1428))

## [0.1.20](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.19...python-mlt-v0.1.20) - 2026-06-18

### Other

- *(deps-dev)* bump flatted from 3.3.3 to 3.4.2 in /ts in the all-npm-security-updates group across 1 directory ([#1184](https://github.com/maplibre/maplibre-tile-spec/pull/1184))

## [0.1.19](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.18...python-mlt-v0.1.19) - 2026-06-15

### Added

- *(py)* make `mlt.encode_geojson` configurable ([#1427](https://github.com/maplibre/maplibre-tile-spec/pull/1427))
- *(py)* add encode_mvt to encode a whole MVT tile to MLT ([#1425](https://github.com/maplibre/maplibre-tile-spec/pull/1425))

## [0.1.18](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.17...python-mlt-v0.1.18) - 2026-06-13

### Other

- updated the following local packages: mlt-core

## [0.1.17](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.16...python-mlt-v0.1.17) - 2026-06-08

### Added

- *(py)* simple, geojson based encoding ([#1416](https://github.com/maplibre/maplibre-tile-spec/pull/1416))

## [0.1.16](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.15...python-mlt-v0.1.16) - 2026-05-16

### Other

- update Cargo.toml dependencies

## [0.1.15](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.14...python-mlt-v0.1.15) - 2026-05-15

### Other

- updated the following local packages: mlt-core

## [0.1.14](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.13...python-mlt-v0.1.14) - 2026-05-14

### Other

- update Cargo.lock dependencies

## [0.1.13](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.12...python-mlt-v0.1.13) - 2026-05-05

### Other

- update Cargo.toml dependencies

## [0.1.12](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.11...python-mlt-v0.1.12) - 2026-04-29

### Other

- *(rust)* follow up to Presence cleanup ([#1337](https://github.com/maplibre/maplibre-tile-spec/pull/1337))

## [0.1.11](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.10...python-mlt-v0.1.11) - 2026-04-18

### Other

- *(rust)* Coord32 cleanup, dep update ([#1304](https://github.com/maplibre/maplibre-tile-spec/pull/1304))

## [0.1.10](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.9...python-mlt-v0.1.10) - 2026-04-13

### Other

- update Cargo.toml dependencies

## [0.1.9](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.8...python-mlt-v0.1.9) - 2026-04-13

### Added

- *(rust)* enhance property iteration ([#1225](https://github.com/maplibre/maplibre-tile-spec/pull/1225))

### Other

- *(rust)* move frames/v01 -> decoder, adj use ([#1246](https://github.com/maplibre/maplibre-tile-spec/pull/1246))
- *(rust)* mv tessellation to core ([#1220](https://github.com/maplibre/maplibre-tile-spec/pull/1220))
- *(rust)* implement feature/property iterator and more type state ([#1198](https://github.com/maplibre/maplibre-tile-spec/pull/1198))
- *(rust)* type state to represent fully-decoded layers ([#1171](https://github.com/maplibre/maplibre-tile-spec/pull/1171))
- *(rust)* cleanup Results, minor styling ([#1192](https://github.com/maplibre/maplibre-tile-spec/pull/1192))

## [0.1.8](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.7...python-mlt-v0.1.8) - 2026-03-23

### Other

- *(rust)* migrate to Rust fastpfor ([#1190](https://github.com/maplibre/maplibre-tile-spec/pull/1190))

## [0.1.7](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.6...python-mlt-v0.1.7) - 2026-03-17

### Other

- *(rust)* memory budgeting, codecs  ([#1168](https://github.com/maplibre/maplibre-tile-spec/pull/1168))
- *(rust)* introduce EncDec decode states ([#1166](https://github.com/maplibre/maplibre-tile-spec/pull/1166))
- *(rust)* rename EncDec variants ([#1165](https://github.com/maplibre/maplibre-tile-spec/pull/1165))
- *(rust)* add stateful decoder ([#1163](https://github.com/maplibre/maplibre-tile-spec/pull/1163))
- *(rust)* rename to IdValues and GeometryValues ([#1159](https://github.com/maplibre/maplibre-tile-spec/pull/1159))
- *(chore)* remove into_static, test fixes ([#1154](https://github.com/maplibre/maplibre-tile-spec/pull/1154))
- *(rust)* refactor parsing and encoding code ([#1144](https://github.com/maplibre/maplibre-tile-spec/pull/1144))
- *(rust)* simplify ID model ([#1139](https://github.com/maplibre/maplibre-tile-spec/pull/1139))
- *(rust)* move name into DecodedStrings ([#1108](https://github.com/maplibre/maplibre-tile-spec/pull/1108))

## [0.1.6](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.5...python-mlt-v0.1.6) - 2026-03-10

### Other

- *(rust)* rework our internal data model ([#1099](https://github.com/maplibre/maplibre-tile-spec/pull/1099))
- *(rust)* move all structs to structs.rs ([#1094](https://github.com/maplibre/maplibre-tile-spec/pull/1094))

## [0.1.5](https://github.com/maplibre/maplibre-tile-spec/compare/python-mlt-v0.1.4...python-mlt-v0.1.5) - 2026-03-08

### Other

- *(rust)* major rework of the shared dict ([#1066](https://github.com/maplibre/maplibre-tile-spec/pull/1066))

## [0.1.4](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-pyo3-v0.1.3...python-mlt-v0.1.4) - 2026-03-04

### Other

- *(rust)* rework string parsing ([#1026](https://github.com/maplibre/maplibre-tile-spec/pull/1026))

## [0.1.3](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-pyo3-v0.1.2...mlt-pyo3-v0.1.3) - 2026-02-25

### Other

- *(python)* Pyo3 type stub generation ([#966](https://github.com/maplibre/maplibre-tile-spec/pull/966))

## [0.1.2](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-pyo3-v0.1.1...mlt-pyo3-v0.1.2) - 2026-02-25

### Other

- updated the following local packages: mlt-core

## [0.1.1](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-pyo3-v0.1.0...mlt-pyo3-v0.1.1) - 2026-02-25

### Added

- *(rust)* add qgis plugin for MLT ([#886](https://github.com/maplibre/maplibre-tile-spec/pull/886))
