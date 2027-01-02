# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.4.9](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.8...rust-mlt-ffi-v0.4.9) - 2027-01-01

### Other

- update Cargo.toml dependencies

## [0.4.8](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.7...rust-mlt-ffi-v0.4.8) - 2026-12-23

### Other

- updated the following local packages: mlt-core

## [0.4.7](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.6...rust-mlt-ffi-v0.4.7) - 2026-12-23

### Other

- updated the following local packages: mlt-core

## [0.4.6](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.5...rust-mlt-ffi-v0.4.6) - 2026-12-18

### Other

- updated the following local packages: mlt-core

## [0.4.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.4...rust-mlt-ffi-v0.4.5) - 2026-12-13

### Other

- updated the following local packages: mlt-core

## [0.4.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.3...rust-mlt-ffi-v0.4.4) - 2026-12-13

### Other

- updated the following local packages: mlt-core

## [0.4.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.2...rust-mlt-ffi-v0.4.3) - 2026-12-11

### Other

- *(rust)* v2 nested properties drop row shapes ([#2223](https://github.com/maplibre/maplibre-tile-spec/pull/2223))

## [0.4.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.1...rust-mlt-ffi-v0.4.2) - 2026-12-08

### Other

- updated the following local packages: mlt-core

## [0.4.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.4.0...rust-mlt-ffi-v0.4.1) - 2026-12-06

### Other

- updated the following local packages: mlt-core

## [0.4.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.3.0...rust-mlt-ffi-v0.4.0) - 2026-12-01

### Added

- *(v2)* [**breaking**] drop componentwise delta2 vertex coding ([#2116](https://github.com/maplibre/maplibre-tile-spec/pull/2116))
- *(v2)* [**breaking**] drop rANS vertex coding ([#2058](https://github.com/maplibre/maplibre-tile-spec/pull/2058))

## [0.3.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.2.5...rust-mlt-ffi-v0.3.0) - 2026-11-25

### Added

- *(v2)* [**breaking**] replace the Runs and Sparse presence codings with Boolean RLE ([#2123](https://github.com/maplibre/maplibre-tile-spec/pull/2123))
- *(v2)* [**breaking**] drop the float dictionary encoding ([#2115](https://github.com/maplibre/maplibre-tile-spec/pull/2115))

## [0.2.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.2.4...rust-mlt-ffi-v0.2.5) - 2026-11-22

### Added

- *(mlt-wasm)* decode v2 Meshes layers and vertex/triangle m-value columns ([#2086](https://github.com/maplibre/maplibre-tile-spec/pull/2086))
- *(rust)* implement v2 Meshes layout, triangle-scoped m-values, and cycle-ordered mesh encoding ([#2079](https://github.com/maplibre/maplibre-tile-spec/pull/2079))
- *(v2)* sea-level z and KML height modes ([#2053](https://github.com/maplibre/maplibre-tile-spec/pull/2053))

### Other

- *(rust)* v2 mesh synthetics ([#2081](https://github.com/maplibre/maplibre-tile-spec/pull/2081))

## [0.2.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.2.3...rust-mlt-ffi-v0.2.4) - 2026-11-15

### Fixed

- *(ffi)* delete extracted Java native libraries left behind by exited JVMs ([#2044](https://github.com/maplibre/maplibre-tile-spec/pull/2044))
- *(ffi)* declare MIT OR Apache-2.0 in the Java and Kotlin POMs ([#2043](https://github.com/maplibre/maplibre-tile-spec/pull/2043))

### Other

- *(deps)* bump the all-actions-version-updates group with 5 updates ([#2012](https://github.com/maplibre/maplibre-tile-spec/pull/2012))

## [0.2.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.2.2...rust-mlt-ffi-v0.2.3) - 2026-10-27

### Added

- *(ffi)* package ffi on freebsd for aarch64 ([#1996](https://github.com/maplibre/maplibre-tile-spec/pull/1996))

## [0.2.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.2.1...rust-mlt-ffi-v0.2.2) - 2026-10-21

### Other

- run pre-commit hooks with prek in autofix instead of pre-commit.ci ([#1967](https://github.com/maplibre/maplibre-tile-spec/pull/1967))

## [0.2.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.2.0...rust-mlt-ffi-v0.2.1) - 2026-10-18

### Other

- updated the following local packages: mlt-core

## [0.2.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.40...rust-mlt-ffi-v0.2.0) - 2026-10-16

### Added

- *(rust)* price tessellation per layer ([#1941](https://github.com/maplibre/maplibre-tile-spec/pull/1941))
- *(rust)* [**breaking**] pick encoder defaults by consumer profile ([#1940](https://github.com/maplibre/maplibre-tile-spec/pull/1940))
- *(rust)* [**breaking**] rework tesselation layout ([#1923](https://github.com/maplibre/maplibre-tile-spec/pull/1923))
- *(ffi)* linux aarch64 musl and windows aarch64 ([#1936](https://github.com/maplibre/maplibre-tile-spec/pull/1936))

## [0.1.40](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.39...rust-mlt-ffi-v0.1.40) - 2026-10-14

### Added

- *(ffi)* package macOS and freebsd for x86_64 ([#1926](https://github.com/maplibre/maplibre-tile-spec/pull/1926), [#1930](https://github.com/maplibre/maplibre-tile-spec/pull/1930))

## [0.1.39](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.38...rust-mlt-ffi-v0.1.39) - 2026-10-13

### Other

- updated the following local packages: mlt-core

## [0.1.38](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.37...rust-mlt-ffi-v0.1.38) - 2026-10-12

### Other

- *(rust)* release mlt-ffi v0.1.37 ([#1915](https://github.com/maplibre/maplibre-tile-spec/pull/1915))

## [0.1.37](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.36...rust-mlt-ffi-v0.1.37) - 2026-10-12

- make the builder more "java native" ([#1914](https://github.com/maplibre/maplibre-tile-spec/pull/1914))
- use java-style properties in the ffi API ([#1913](https://github.com/maplibre/maplibre-tile-spec/pull/1913))

## [0.1.36](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.35...rust-mlt-ffi-v0.1.36) - 2026-10-11

### Added

- *(rust)* per-layer byte stats in mlt-ffi ([#1907](https://github.com/maplibre/maplibre-tile-spec/pull/1907))

## [0.1.35](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.34...rust-mlt-ffi-v0.1.35) - 2026-10-10

### Added

- *(rust)* add an Java panama ffi wrapper ([#1905](https://github.com/maplibre/maplibre-tile-spec/pull/1905))
- *(rust)* Add an feature based ffi builder ([#1904](https://github.com/maplibre/maplibre-tile-spec/pull/1904))

## [0.1.34](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.33...rust-mlt-ffi-v0.1.34) - 2026-10-08

### Added

- feat!(rust): keep the source feature order by default ([#1867](https://github.com/maplibre/maplibre-tile-spec/pull/1867))

## [0.1.33](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.32...rust-mlt-ffi-v0.1.33) - 2026-10-04

### Other

- updated the following local packages: mlt-core

## [0.1.32](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.31...rust-mlt-ffi-v0.1.32) - 2026-10-03

### Other

- updated the following local packages: mlt-core

## [0.1.31](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.30...rust-mlt-ffi-v0.1.31) - 2026-10-03

### Other

- updated the following local packages: mlt-core

## [0.1.30](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.29...rust-mlt-ffi-v0.1.30) - 2026-10-02

### Other

- updated the following local packages: mlt-core

## [0.1.29](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.28...rust-mlt-ffi-v0.1.29) - 2026-10-02

### Other

- updated the following local packages: mlt-core

## [0.1.28](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.27...rust-mlt-ffi-v0.1.28) - 2026-10-01

### Other

- updated the following local packages: mlt-core

## [0.1.27](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.26...rust-mlt-ffi-v0.1.27) - 2026-09-27

### Other

- updated the following local packages: mlt-core

## [0.1.26](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.25...rust-mlt-ffi-v0.1.26) - 2026-09-27

### Other

- updated the following local packages: mlt-core

## [0.1.25](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.24...rust-mlt-ffi-v0.1.25) - 2026-09-25

### Other

- updated the following local packages: mlt-core

## [0.1.24](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.23...rust-mlt-ffi-v0.1.24) - 2026-09-23

### Other

- updated the following local packages: mlt-core

## [0.1.23](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.22...rust-mlt-ffi-v0.1.23) - 2026-09-22

### Other

- updated the following local packages: mlt-core

## [0.1.22](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.21...rust-mlt-ffi-v0.1.22) - 2026-09-21

### Other

- updated the following local packages: mlt-core

## [0.1.21](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.20...rust-mlt-ffi-v0.1.21) - 2026-09-20

### Other

- updated the following local packages: mlt-core

## [0.1.20](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.19...rust-mlt-ffi-v0.1.20) - 2026-09-18

### Other

- updated the following local packages: mlt-core

## [0.1.19](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.18...rust-mlt-ffi-v0.1.19) - 2026-09-17

### Other

- updated the following local packages: mlt-core

## [0.1.18](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.17...rust-mlt-ffi-v0.1.18) - 2026-09-14

### Other

- updated the following local packages: mlt-core

## [0.1.17](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.16...rust-mlt-ffi-v0.1.17) - 2026-09-07

### Other

- updated the following local packages: mlt-core

## [0.1.16](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.15...rust-mlt-ffi-v0.1.16) - 2026-09-04

### Other

- updated the following local packages: mlt-core

## [0.1.15](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.14...rust-mlt-ffi-v0.1.15) - 2026-08-31

### Other

- updated the following local packages: mlt-core

## [0.1.14](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.13...rust-mlt-ffi-v0.1.14) - 2026-08-21

### Other

- *(rust)* fixes new issues uncovered by clippy with bumped rust-version ([#1568](https://github.com/maplibre/maplibre-tile-spec/pull/1568))
- add an anti-vibing pre-commit to clean up weird unicode and tabs ([#1566](https://github.com/maplibre/maplibre-tile-spec/pull/1566))

## [0.1.13](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.12...rust-mlt-ffi-v0.1.13) - 2026-08-19

### Other

- *(rust)* speed up MVT-to-MLT ~30% by not calling fast-mvt's to_tile() ([#1545](https://github.com/maplibre/maplibre-tile-spec/pull/1545))

## [0.1.12](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.11...rust-mlt-ffi-v0.1.12) - 2026-07-18

### Other

- updated the following local packages: mlt-core

## [0.1.11](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.10...rust-mlt-ffi-v0.1.11) - 2026-07-01

### Other

- updated the following local packages: mlt-core

## [0.1.10](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.9...rust-mlt-ffi-v0.1.10) - 2026-06-29

### Other

- updated the following local packages: mlt-core

## [0.1.9](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.8...rust-mlt-ffi-v0.1.9) - 2026-06-20

### Other

- updated the following local packages: mlt-core

## [0.1.8](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.7...rust-mlt-ffi-v0.1.8) - 2026-06-19

### Other

- *(rust)* rm pub fields, builder pattern ([#1428](https://github.com/maplibre/maplibre-tile-spec/pull/1428))

## [0.1.7](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.6...rust-mlt-ffi-v0.1.7) - 2026-06-18

### Other

- updated the following local packages: mlt-core

## [0.1.6](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.5...rust-mlt-ffi-v0.1.6) - 2026-06-15

### Added

- *(py)* make `mlt.encode_geojson` configurable ([#1427](https://github.com/maplibre/maplibre-tile-spec/pull/1427))

## [0.1.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.4...rust-mlt-ffi-v0.1.5) - 2026-06-13

### Other

- updated the following local packages: mlt-core

## [0.1.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.3...rust-mlt-ffi-v0.1.4) - 2026-06-08

### Other

- *(rust)* migrate to fast-mvt crate ([#1415](https://github.com/maplibre/maplibre-tile-spec/pull/1415))

## [0.1.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-ffi-v0.1.0...rust-mlt-ffi-v0.1.1) - 2026-05-15

### Other

- *(release)* Add gradle config ([#1383](https://github.com/maplibre/maplibre-tile-spec/pull/1383))
