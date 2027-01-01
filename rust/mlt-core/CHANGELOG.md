# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.31.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.30.1...rust-mlt-core-v0.31.0) - 2027-01-01

### Other

- *(errors)* [**breaking**] make MltError a third smaller in Wasm ([#2452](https://github.com/maplibre/maplibre-tile-spec/pull/2452))

## [0.30.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.30.0...rust-mlt-core-v0.30.1) - 2026-12-23

### Fixed

- *(rust)* reject a nested node whose data does not match its presence ([#2390](https://github.com/maplibre/maplibre-tile-spec/pull/2390))

### Other

- add v2 tiles for nested column edge cases ([#2389](https://github.com/maplibre/maplibre-tile-spec/pull/2389))

## [0.30.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.29.0...rust-mlt-core-v0.30.0) - 2026-12-23

### Added

- [**breaking**] the v2 Morton dictionary no longer stores bits ([#2386](https://github.com/maplibre/maplibre-tile-spec/pull/2386))
- [**breaking**] v2 Int8 and UInt8 columns store one byte per value ([#2371](https://github.com/maplibre/maplibre-tile-spec/pull/2371))

### Other

- *(spec)* [**breaking**] merge v2 vertex encoding byte and predicted header ([#2385](https://github.com/maplibre/maplibre-tile-spec/pull/2385))
- add v2 tiles for plain string edge cases ([#2384](https://github.com/maplibre/maplibre-tile-spec/pull/2384))
- *(rust)* delta-decoded integer streams allocate their output once ([#2373](https://github.com/maplibre/maplibre-tile-spec/pull/2373))
- add v2 malformed tiles for integer column ranges, counts and ids ([#2366](https://github.com/maplibre/maplibre-tile-spec/pull/2366))

## [0.29.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.28.1...rust-mlt-core-v0.29.0) - 2026-12-18

### Fixed

- *(rust)* [**breaking**] a tessellated layer holds one triangle length per polygon feature ([#2282](https://github.com/maplibre/maplibre-tile-spec/pull/2282))
- *(rust)* reject byte-RLE presence that names more bits than its bytes can expand to ([#2317](https://github.com/maplibre/maplibre-tile-spec/pull/2317))
- *(rust)* reject a stream count its payload cannot hold before allocating ([#2285](https://github.com/maplibre/maplibre-tile-spec/pull/2285))
- *(rust)* check that RLE runs add up before reserving memory for them ([#2316](https://github.com/maplibre/maplibre-tile-spec/pull/2316))
- *(rust)* reject a v1 FSST string column without offsets ([#2340](https://github.com/maplibre/maplibre-tile-spec/pull/2340))
- *(rust)* reject a v1 geometry column missing a topology stream its types need ([#2281](https://github.com/maplibre/maplibre-tile-spec/pull/2281))
- *(rust)* reject an id or property column without one entry per feature ([#2280](https://github.com/maplibre/maplibre-tile-spec/pull/2280))
- *(rust)* reject a string row that ends past its corpus ([#2279](https://github.com/maplibre/maplibre-tile-spec/pull/2279))

### Other

- add malformed tiles for RLE payloads no tile reached ([#2323](https://github.com/maplibre/maplibre-tile-spec/pull/2323))
- add malformed tiles for stream encodings and counts no tile reached ([#2322](https://github.com/maplibre/maplibre-tile-spec/pull/2322))
- add malformed tiles for v2 nested, m-value and predicted payloads ([#2326](https://github.com/maplibre/maplibre-tile-spec/pull/2326))
- add malformed tiles for string, dictionary and presence streams ([#2325](https://github.com/maplibre/maplibre-tile-spec/pull/2325))
- add malformed tiles for geometry streams no tile reached ([#2324](https://github.com/maplibre/maplibre-tile-spec/pull/2324))
- add v2 malformed tiles for a polygon without rings and unread lengths ([#2314](https://github.com/maplibre/maplibre-tile-spec/pull/2314))
- *(rust)* decode every string column through one checked string table ([#2295](https://github.com/maplibre/maplibre-tile-spec/pull/2295))

## [0.28.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.28.0...rust-mlt-core-v0.28.1) - 2026-12-13

### Fixed

- *(rust)* reject geometry lengths that do not sum exactly to the level below ([#2283](https://github.com/maplibre/maplibre-tile-spec/pull/2283))
- *(rust)* a v1 shared dictionary child must be a string column ([#2278](https://github.com/maplibre/maplibre-tile-spec/pull/2278))
- *(rust)* reject two v2 layers of the same name ([#2276](https://github.com/maplibre/maplibre-tile-spec/pull/2276))
- *(rust)* reject a v1 column name repeated by a second column ([#2275](https://github.com/maplibre/maplibre-tile-spec/pull/2275))
- *(rust)* reject a Morton shift above 2^31 - 1 ([#2274](https://github.com/maplibre/maplibre-tile-spec/pull/2274))
- *(rust)* report an overflowing varint as an overflow, not an underflow ([#2273](https://github.com/maplibre/maplibre-tile-spec/pull/2273))
- *(rust)* reject a v2 uniform geometry type its layout cannot hold ([#2272](https://github.com/maplibre/maplibre-tile-spec/pull/2272))
- *(rust)* reject a v2 feature count above i32::MAX ([#2271](https://github.com/maplibre/maplibre-tile-spec/pull/2271))
- *(rust)* check the stream types of v1 plain and dictionary strings ([#2270](https://github.com/maplibre/maplibre-tile-spec/pull/2270))
- *(rust)* reject triangle counts without a triangle index and vice versa ([#2269](https://github.com/maplibre/maplibre-tile-spec/pull/2269))
- *(rust)* reject v1 triangle indices past their feature's vertices ([#2268](https://github.com/maplibre/maplibre-tile-spec/pull/2268))
- *(rust)* require Predicted vertices outside v2 dictionary layouts ([#2267](https://github.com/maplibre/maplibre-tile-spec/pull/2267))
- *(rust)* reject a Morton vertex dictionary without vertex offsets ([#2266](https://github.com/maplibre/maplibre-tile-spec/pull/2266))
- *(rust)* pair v1 Data(Morton) streams with MortonDelta codes ([#2265](https://github.com/maplibre/maplibre-tile-spec/pull/2265))
- *(rust)* reject FSST symbol tables of more than 255 symbols ([#2264](https://github.com/maplibre/maplibre-tile-spec/pull/2264))
- *(rust)* reject v1 ring lengths without part lengths ([#2263](https://github.com/maplibre/maplibre-tile-spec/pull/2263))
- *(rust)* reject geometry offsets that end past the vertex stream ([#2250](https://github.com/maplibre/maplibre-tile-spec/pull/2250))

### Other

- reject Int8 column codes, overlong varints and trailing v1 layer bytes ([#2253](https://github.com/maplibre/maplibre-tile-spec/pull/2253))
- add synthetics for valid but unusual tiles every decoder must accept ([#2251](https://github.com/maplibre/maplibre-tile-spec/pull/2251))
- add 71 v2 malformed tiles ([#2258](https://github.com/maplibre/maplibre-tile-spec/pull/2258))
- add 31 string, dictionary and FSST malformed tiles ([#2261](https://github.com/maplibre/maplibre-tile-spec/pull/2261))
- add 11 presence malformed tiles ([#2260](https://github.com/maplibre/maplibre-tile-spec/pull/2260))
- add 38 geometry and tessellation malformed tiles ([#2257](https://github.com/maplibre/maplibre-tile-spec/pull/2257))
- add 57 codec malformed tiles ([#2256](https://github.com/maplibre/maplibre-tile-spec/pull/2256))
- add 64 framing malformed tiles ([#2249](https://github.com/maplibre/maplibre-tile-spec/pull/2249))
- list the malformed tiles each decoder still accepts ([#2254](https://github.com/maplibre/maplibre-tile-spec/pull/2254))
- generate malformed tiles by editing synthetic tiles ([#2248](https://github.com/maplibre/maplibre-tile-spec/pull/2248))
- *(rust)* reject every tile in test/malformed ([#2236](https://github.com/maplibre/maplibre-tile-spec/pull/2236))

## [0.28.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.27.0...rust-mlt-core-v0.28.0) - 2026-12-13

### Added

- *(rust)* add ParsedLayer01::into_geometry_values to move owned geometry buffers ([#2231](https://github.com/maplibre/maplibre-tile-spec/pull/2231))
- *(rust)* [**breaking**] v2 FastPFOR covers 64-bit integer streams ([#2228](https://github.com/maplibre/maplibre-tile-spec/pull/2228))

## [0.27.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.26.0...rust-mlt-core-v0.27.0) - 2026-12-11

### Added

- *(rust)* integer streams can be forced to Delta2, and v2 synthetics cover it and 64-bit BitPacked ([#2220](https://github.com/maplibre/maplibre-tile-spec/pull/2220))
- *(v2)* [**breaking**] height modes are absolute, ground and none ([#2211](https://github.com/maplibre/maplibre-tile-spec/pull/2211))

### Fixed

- *(rust)* the v2 encoder no longer writes an all-empty Morton dictionary layer it can't read ([#2224](https://github.com/maplibre/maplibre-tile-spec/pull/2224))
- *(rust)* hexdump and inspector show Boolean RLE nested presence as RLE ([#2225](https://github.com/maplibre/maplibre-tile-spec/pull/2225))

### Other

- *(rust)* v2 nested properties drop row shapes ([#2223](https://github.com/maplibre/maplibre-tile-spec/pull/2223))

## [0.26.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.25.1...rust-mlt-core-v0.26.0) - 2026-12-08

### Added

- *(v2)* [**breaking**] FastPFOR packs each 128-value block interleaved across four lanes ([#2208](https://github.com/maplibre/maplibre-tile-spec/pull/2208))
- *(rust)* split mlt-core into decoding, simple-encoding and full-encoding features ([#2192](https://github.com/maplibre/maplibre-tile-spec/pull/2192))

### Fixed

- *(rust)* mlt-core rejects FastPFOR pages and tails that contradict themselves ([#2207](https://github.com/maplibre/maplibre-tile-spec/pull/2207))

## [0.25.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.25.0...rust-mlt-core-v0.25.1) - 2026-12-06

### Other

- synthetic FastPFOR v2 payloads cover every codec branch ([#2174](https://github.com/maplibre/maplibre-tile-spec/pull/2174))

## [0.25.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.24.0...rust-mlt-core-v0.25.0) - 2026-12-01

### Added

- *(v2)* [**breaking**] drop componentwise delta vertices from v2 ([#2148](https://github.com/maplibre/maplibre-tile-spec/pull/2148))
- *(v2)* run-aligned predicted vertices for the diffable profile ([#2147](https://github.com/maplibre/maplibre-tile-spec/pull/2147))
- *(v2)* predicted vertices in every encoder profile but diffable ([#2144](https://github.com/maplibre/maplibre-tile-spec/pull/2144))
- *(v2)* predicted vertices over (x, y, z) triples ([#2135](https://github.com/maplibre/maplibre-tile-spec/pull/2135))
- *(v2)* [**breaking**] interleave the predicted Rice codewords, drop the byte layout ([#2132](https://github.com/maplibre/maplibre-tile-spec/pull/2132))
- *(v2)* Rice code the predicted class streams ([#2131](https://github.com/maplibre/maplibre-tile-spec/pull/2131))
- *(v2)* chain feature sort ([#2110](https://github.com/maplibre/maplibre-tile-spec/pull/2110))
- *(v2)* vertex copies and line endpoint references for predicted vertices ([#2109](https://github.com/maplibre/maplibre-tile-spec/pull/2109))
- *(v2)* predicted vertex coding ([#2060](https://github.com/maplibre/maplibre-tile-spec/pull/2060))
- *(v2)* [**breaking**] drop the Hilbert vertex dictionary, keep Morton ([#2139](https://github.com/maplibre/maplibre-tile-spec/pull/2139))
- *(v2)* [**breaking**] drop vertex None and Delta, renumber the vertex family ([#2138](https://github.com/maplibre/maplibre-tile-spec/pull/2138))
- *(v2)* [**breaking**] number ALP as float code 1 ([#2141](https://github.com/maplibre/maplibre-tile-spec/pull/2141))
- *(v2)* [**breaking**] drop componentwise delta2 vertex coding ([#2116](https://github.com/maplibre/maplibre-tile-spec/pull/2116))
- *(v2)* [**breaking**] drop rANS vertex coding ([#2058](https://github.com/maplibre/maplibre-tile-spec/pull/2058))
- *(rust)* turn on ALP floats in the MinSize profile ([#2128](https://github.com/maplibre/maplibre-tile-spec/pull/2128))

### Fixed

- *(rust)* keep FastPFOR out of the diffable profile ([#2126](https://github.com/maplibre/maplibre-tile-spec/pull/2126))

### Other

- *(v2)* decode coverage for the predicted vertex pipeline ([#2111](https://github.com/maplibre/maplibre-tile-spec/pull/2111))

## [0.24.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.23.0...rust-mlt-core-v0.24.0) - 2026-11-25

### Added

- *(v2)* [**breaking**] replace the Runs and Sparse presence codings with Boolean RLE ([#2123](https://github.com/maplibre/maplibre-tile-spec/pull/2123))
- *(v2)* narrow 64-bit nested leaves to 32 bits when every value fits ([#2121](https://github.com/maplibre/maplibre-tile-spec/pull/2121))
- *(v2)* [**breaking**] drop the float dictionary encoding ([#2115](https://github.com/maplibre/maplibre-tile-spec/pull/2115))

### Other

- *(fuzz)* let z differ from the flat layer by Auto's choice to tessellate ([#2104](https://github.com/maplibre/maplibre-tile-spec/pull/2104))

## [0.23.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.22.2...rust-mlt-core-v0.23.0) - 2026-11-22

### Added

- *(mlt-wasm)* decode v2 Meshes layers and vertex/triangle m-value columns ([#2086](https://github.com/maplibre/maplibre-tile-spec/pull/2086))
- *(rust)* nested columns in LayerWriter ([#2092](https://github.com/maplibre/maplibre-tile-spec/pull/2092))
- *(rust)* opt-in vertex sort (--vertex-sort) ([#2064](https://github.com/maplibre/maplibre-tile-spec/pull/2064))
- *(rust)* implement v2 Meshes layout, triangle-scoped m-values, and cycle-ordered mesh encoding ([#2079](https://github.com/maplibre/maplibre-tile-spec/pull/2079))
- *(v2)* sea-level z and KML height modes ([#2053](https://github.com/maplibre/maplibre-tile-spec/pull/2053))
- *(rust)* m-value columns in `LayerWriter` ([#2050](https://github.com/maplibre/maplibre-tile-spec/pull/2050))

### Fixed

- *(rust)* tessellate polygons whose holes reach past their shell's bounding box ([#2051](https://github.com/maplibre/maplibre-tile-spec/pull/2051))

### Other

- *(fuzz)* compare restaged meshes up to vertex order ([#2101](https://github.com/maplibre/maplibre-tile-spec/pull/2101))
- *(rust)* add Hegel property tests for codecs, meshes and property columns ([#2095](https://github.com/maplibre/maplibre-tile-spec/pull/2095))
- *(rust)* v2 mesh synthetics ([#2081](https://github.com/maplibre/maplibre-tile-spec/pull/2081))
- *(rust)* merge split `crate::encoder` imports in tests ([#2069](https://github.com/maplibre/maplibre-tile-spec/pull/2069))
- *(rust)* bump pmtiles, fast-mvt, pyo3, hotpath to latest ([#2062](https://github.com/maplibre/maplibre-tile-spec/pull/2062))
- *(rust)* use as_chunks in the triangle canonicalisers ([#2055](https://github.com/maplibre/maplibre-tile-spec/pull/2055))
- *(deps)* bump earcut from 0.4.10 to 0.4.12 in /rust in the all-cargo-version-updates group ([#2052](https://github.com/maplibre/maplibre-tile-spec/pull/2052))

## [0.22.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.22.1...rust-mlt-core-v0.22.2) - 2026-11-15

### Other

- *(rust)* dedup shared-dictionary candidates with a hash set, FxHash for the encoder dictionaries ([#2004](https://github.com/maplibre/maplibre-tile-spec/pull/2004))

## [0.22.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.22.0...rust-mlt-core-v0.22.1) - 2026-10-27

### Other

- *(rust)* assign Hilbert dictionary slots in the sorted pass ([#1995](https://github.com/maplibre/maplibre-tile-spec/pull/1995))

## [0.22.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.21.1...rust-mlt-core-v0.22.0) - 2026-10-21

### Fixed

- *(java)* wind polygon rings as MVT does ([#1980](https://github.com/maplibre/maplibre-tile-spec/pull/1980))

### Other

- *(rust)* build error values only when a lookup fails ([#1979](https://github.com/maplibre/maplibre-tile-spec/pull/1979))
- *(rust)* expand the vertex dictionary with a plain loop ([#1978](https://github.com/maplibre/maplibre-tile-spec/pull/1978))
- *(rust)* reuse the feature iterator's geometry buffer ([#1972](https://github.com/maplibre/maplibre-tile-spec/pull/1972))
- *(rust)* [**breaking**] store string property values as `CompactString` ([#1973](https://github.com/maplibre/maplibre-tile-spec/pull/1973))
- benchmark v2 encoding and v1/v2 decoding with hotpath ([#1974](https://github.com/maplibre/maplibre-tile-spec/pull/1974))
- *(rust)* import local items via `crate::` paths ([#1964](https://github.com/maplibre/maplibre-tile-spec/pull/1964))

## [0.21.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.21.0...rust-mlt-core-v0.21.1) - 2026-10-18

### Fixed

- *(rust)* replace the vertex dictionary HyperLogLog with an exact count ([#1951](https://github.com/maplibre/maplibre-tile-spec/pull/1951))

## [0.21.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.20.4...rust-mlt-core-v0.21.0) - 2026-10-16

### Added

- *(rust)* price tessellation per layer ([#1941](https://github.com/maplibre/maplibre-tile-spec/pull/1941))
- *(rust)* [**breaking**] pick encoder defaults by consumer profile ([#1940](https://github.com/maplibre/maplibre-tile-spec/pull/1940))
- *(rust)* [**breaking**] rework tesselation layout ([#1923](https://github.com/maplibre/maplibre-tile-spec/pull/1923))

### Other

- *(rust)* cover the decoder and tile model gaps ([#1945](https://github.com/maplibre/maplibre-tile-spec/pull/1945))
- *(rust)* optimise v2 triangle decoding and ideomaticness of code ([#1944](https://github.com/maplibre/maplibre-tile-spec/pull/1944))

## [0.20.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.20.3...rust-mlt-core-v0.20.4) - 2026-10-13

### Added

- *(rust)* wind polygon rings as MVT does ([#1900](https://github.com/maplibre/maplibre-tile-spec/pull/1900))

## [0.20.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.20.2...rust-mlt-core-v0.20.3) - 2026-10-12

### Added

- feat!(rust/mlt-wasm): low-level, columnar decoder API ([#1901](https://github.com/maplibre/maplibre-tile-spec/pull/1901))

## [0.20.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.20.1...rust-mlt-core-v0.20.2) - 2026-10-11

### Added

- *(rust)* per-layer byte stats in mlt-ffi ([#1907](https://github.com/maplibre/maplibre-tile-spec/pull/1907))

## [0.20.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.20.0...rust-mlt-core-v0.20.1) - 2026-10-10

### Added

- *(rust)* Add an feature based ffi builder ([#1904](https://github.com/maplibre/maplibre-tile-spec/pull/1904))

## [0.20.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.19.3...rust-mlt-core-v0.20.0) - 2026-10-08

### Added

- *(rust)* LayerWriter builds a layer one feature at a time ([#1894](https://github.com/maplibre/maplibre-tile-spec/pull/1894))
- *(v2)* replace the Indices presence coding with Sparse ([#1868](https://github.com/maplibre/maplibre-tile-spec/pull/1868))
- feat!(rust): keep the source feature order by default ([#1867](https://github.com/maplibre/maplibre-tile-spec/pull/1867))
- *(rust/mlt)* [**breaking**] bit-pack dictionary codes by default, add --no-bitpacking ([#1866](https://github.com/maplibre/maplibre-tile-spec/pull/1866))
- feat!(rust/mlt): Enable v2 by default ([#1860](https://github.com/maplibre/maplibre-tile-spec/pull/1860))

### Other

- *(rust)* encoder reads layers through LayerSource ([#1890](https://github.com/maplibre/maplibre-tile-spec/pull/1890))
- *(rust)* stream MVT output with fast-mvt 0.7 ([#1889](https://github.com/maplibre/maplibre-tile-spec/pull/1889))
- *(rust)* materialise dictionary rows without re-validating UTF-8 ([#1855](https://github.com/maplibre/maplibre-tile-spec/pull/1855))
- *(rust)* expand FSST symbols with one fixed-width copy ([#1854](https://github.com/maplibre/maplibre-tile-spec/pull/1854))

## [0.19.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.19.2...rust-mlt-core-v0.19.3) - 2026-10-04

### Added

- *(rust/mlt)* Convert 2D/3D GeoJSON to MLT ([#1832](https://github.com/maplibre/maplibre-tile-spec/pull/1832))

### Fixed

- *(rust)* label hotpath blocks with a braced expression ([#1849](https://github.com/maplibre/maplibre-tile-spec/pull/1849))

### Other

- *(rust)* widen runs of single-byte varints eight at a time ([#1851](https://github.com/maplibre/maplibre-tile-spec/pull/1851))
- *(rust)* cover mlt ls path handling, validation and detail columns ([#1848](https://github.com/maplibre/maplibre-tile-spec/pull/1848))
- *(rust)* cover the nested stream and string-storage walkers ([#1847](https://github.com/maplibre/maplibre-tile-spec/pull/1847))
- *(rust/mlt-core)* Treat a float property mixed with integer as float ([#1845](https://github.com/maplibre/maplibre-tile-spec/pull/1845))
- *(rust)* speed up mlt convert, found with hotpath ([#1843](https://github.com/maplibre/maplibre-tile-spec/pull/1843))

## [0.19.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.19.1...rust-mlt-core-v0.19.2) - 2026-10-03

### Other

- *(docs)* show fsst data in inspector ([#1827](https://github.com/maplibre/maplibre-tile-spec/pull/1827))

## [0.19.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.19.0...rust-mlt-core-v0.19.1) - 2026-10-03

### Fixed

- *(rust)* raise the default decoder memory budget to 64 MiB ([#1835](https://github.com/maplibre/maplibre-tile-spec/pull/1835))

## [0.19.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.18.0...rust-mlt-core-v0.19.0) - 2026-10-02

### Other

- Add worst-case openmaptiles mvts ([#159](https://github.com/maplibre/maplibre-tile-spec/pull/159))
- *(docs)* show fsst data in inspector ([#1825](https://github.com/maplibre/maplibre-tile-spec/pull/1825))

## [0.18.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.17.0...rust-mlt-core-v0.18.0) - 2026-10-02

### Added

- *(rust)* allow parsing string properties into typed columns with `mlt convert --config`, and check round trips with `--verify` ([#1812](https://github.com/maplibre/maplibre-tile-spec/pull/1812))

### Fixed

- *(inspector)* document `z_step` as its own field, not the payload's varint ([#1816](https://github.com/maplibre/maplibre-tile-spec/pull/1816))

### Other

- show geom types by name, fold repeat values, loading ([#1818](https://github.com/maplibre/maplibre-tile-spec/pull/1818))

## [0.17.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.16.0...rust-mlt-core-v0.17.0) - 2026-10-01

### Added

- *(rust)* store z coordinates as a third component of each vertex if extension is set ([#1795](https://github.com/maplibre/maplibre-tile-spec/pull/1795))
- *(rust)* opt-in second-order delta encodings for v2 integer and vertex streams ([#1806](https://github.com/maplibre/maplibre-tile-spec/pull/1806))

### Fixed

- [**breaking**] remove not very sensible & not implemented MortonRle and plain Morton encodings ([#1777](https://github.com/maplibre/maplibre-tile-spec/pull/1777))
- *(rust)* vertex count as `n` instead of `2*bytes` ([#1800](https://github.com/maplibre/maplibre-tile-spec/pull/1800))
- *(rust)* check vertex index arithmetic for overflow ([#1798](https://github.com/maplibre/maplibre-tile-spec/pull/1798))
- *(rust)* skip rings without area when tessellating ([#1797](https://github.com/maplibre/maplibre-tile-spec/pull/1797))

### Other

- rename ALP to mach implementation ([#1810](https://github.com/maplibre/maplibre-tile-spec/pull/1810))
- *(rust)* fix clippy 1.99 lints and the wasm-bindgen install ([#1807](https://github.com/maplibre/maplibre-tile-spec/pull/1807))
- *(rust)* cover v1 header rejections, logical decoder fallbacks and geometry pushes ([#1803](https://github.com/maplibre/maplibre-tile-spec/pull/1803))
- *(rust)* inclrease coverage of coding error cases ([#1792](https://github.com/maplibre/maplibre-tile-spec/pull/1792))

## [0.16.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.15.1...rust-mlt-core-v0.16.0) - 2026-09-27

### Added

- *(rust,v2)* store only the triangles of an all-polygon tessellated layer ([#1780](https://github.com/maplibre/maplibre-tile-spec/pull/1780))
- *(rust,v2)* count triangle indices from the layer's first vertex ([#1784](https://github.com/maplibre/maplibre-tile-spec/pull/1784))
- *(docs)* inspector filter and layout improvements ([#1781](https://github.com/maplibre/maplibre-tile-spec/pull/1781))

### Other

- *(rust)* pull geometry topology decoding into decode_topology ([#1783](https://github.com/maplibre/maplibre-tile-spec/pull/1783))

## [0.15.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.15.0...rust-mlt-core-v0.15.1) - 2026-09-27

### Added

- *(rust,v2)* pack Framed, Exception-Free ALP e and f into one byte instead of two varints ([#1779](https://github.com/maplibre/maplibre-tile-spec/pull/1779))
- *(docs)* show all possible filters with dynamic counts ([#1773](https://github.com/maplibre/maplibre-tile-spec/pull/1773))

## [0.15.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.14.5...rust-mlt-core-v0.15.0) - 2026-09-25

### Added

- *(docs)* add layer name to the inspector ([#1767](https://github.com/maplibre/maplibre-tile-spec/pull/1767))

### Other

- *(rust)* [**breaking**] split Layer01 and Layer02 ([#1771](https://github.com/maplibre/maplibre-tile-spec/pull/1771))
- *(rust)* re-add ByteRLE for presence variants ([#1768](https://github.com/maplibre/maplibre-tile-spec/pull/1768))
- *(rust)* add i8 and u8 property synthetics, mark them as stable in v2 and remove them from v1 because broken ([#1769](https://github.com/maplibre/maplibre-tile-spec/pull/1769))
- *(docs)* inspector m-value and types filter ([#1760](https://github.com/maplibre/maplibre-tile-spec/pull/1760))

## [0.14.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.14.4...rust-mlt-core-v0.14.5) - 2026-09-23

### Added

- *(rust)* fill the v2 layer header byte's reserved nibble ([#1753](https://github.com/maplibre/maplibre-tile-spec/pull/1753))

### Fixed

- minor issues in the tile inspector ([#1755](https://github.com/maplibre/maplibre-tile-spec/pull/1755))

### Other

- *(rust)* cleanup cmd, rm aws-sdk dep from mlt ([#1757](https://github.com/maplibre/maplibre-tile-spec/pull/1757))

## [0.14.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.14.3...rust-mlt-core-v0.14.4) - 2026-09-22

### Added

- *(rust)* code the v2 extent as one nibble ([#1749](https://github.com/maplibre/maplibre-tile-spec/pull/1749))

### Other

- *(rust)* add more test coverage ([#1740](https://github.com/maplibre/maplibre-tile-spec/pull/1740))
- *(rust)* increase coverage ([#1745](https://github.com/maplibre/maplibre-tile-spec/pull/1745))
- *(java)* drop the 0x02-java synthetic fixtures ([#1744](https://github.com/maplibre/maplibre-tile-spec/pull/1744))
- migrate to cargo-nextest ([#1742](https://github.com/maplibre/maplibre-tile-spec/pull/1742))
- *(rust)* multiply don't divide Framed, Exception-Free ALP ([#1741](https://github.com/maplibre/maplibre-tile-spec/pull/1741))

## [0.14.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.14.2...rust-mlt-core-v0.14.3) - 2026-09-21

### Added

- *(rust)* implement an inspector ([#1735](https://github.com/maplibre/maplibre-tile-spec/pull/1735))
- *(rust)* wasm annotate binding ([#1725](https://github.com/maplibre/maplibre-tile-spec/pull/1725))
- *(rust)* allow annotating partial trees ([#1724](https://github.com/maplibre/maplibre-tile-spec/pull/1724))

### Fixed

- *(rust)* reject lossy cases in Framed, Exception-Free ALP ([#1732](https://github.com/maplibre/maplibre-tile-spec/pull/1732))

## [0.14.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.14.1...rust-mlt-core-v0.14.2) - 2026-09-20

### Other

- update Cargo.toml dependencies

## [0.14.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.14.0...rust-mlt-core-v0.14.1) - 2026-09-18

### Other

- omit byte_length on v2 raw streams whose element width is fixed ([#1704](https://github.com/maplibre/maplibre-tile-spec/pull/1704))

## [0.14.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.13.0...rust-mlt-core-v0.14.0) - 2026-09-17

### Added

- *(rust)* morton-code the v2 column and m-value counts into one varint ([#1714](https://github.com/maplibre/maplibre-tile-spec/pull/1714))
- *(rust)* code a nested node's structure per row, not per entry ([#1684](https://github.com/maplibre/maplibre-tile-spec/pull/1684))
- improve hexdump output ([#1707](https://github.com/maplibre/maplibre-tile-spec/pull/1707))
- *(rust)* support nested propeties ([#1682](https://github.com/maplibre/maplibre-tile-spec/pull/1682))
- *(rust)* m-value support ([#1680](https://github.com/maplibre/maplibre-tile-spec/pull/1680))
- *(rust)* bit-pack v2 dictionary codes when that beats a varint each ([#1630](https://github.com/maplibre/maplibre-tile-spec/pull/1630))
- *(rust)* share v2 presence bitfields with dictionary children ([#1625](https://github.com/maplibre/maplibre-tile-spec/pull/1625))

### Other

- more BitField cleanup ([#1713](https://github.com/maplibre/maplibre-tile-spec/pull/1713))
- name the parsed type in the not-decoded error ([#1703](https://github.com/maplibre/maplibre-tile-spec/pull/1703))
- require a raw word stream to be exactly its word count long ([#1702](https://github.com/maplibre/maplibre-tile-spec/pull/1702))
- *(rust)* increase condition coverage on codecs  ([#1705](https://github.com/maplibre/maplibre-tile-spec/pull/1705))
- Add v2 docs ([#1677](https://github.com/maplibre/maplibre-tile-spec/pull/1677))

## [0.13.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.9...rust-mlt-core-v0.13.0) - 2026-09-14

### Added

- *(rust)* give v2 dictionary and tessellated geometry layouts ([#1614](https://github.com/maplibre/maplibre-tile-spec/pull/1614))
- *(rust)* front-code v2 string dictionaries and give v2 a shared one ([#1613](https://github.com/maplibre/maplibre-tile-spec/pull/1613))
- *(rust)* give v2 Framed, Exception-Free ALP a frame of reference and let it race FastPFOR ([#1612](https://github.com/maplibre/maplibre-tile-spec/pull/1612))
- *(rust)* add `FPF128` with `u32::from_le_bytes` ([#1611](https://github.com/maplibre/maplibre-tile-spec/pull/1611))
- *(rust)* encode and decode v2 string columns ([#1609](https://github.com/maplibre/maplibre-tile-spec/pull/1609))
- *(rust)* encode and decode v2 float columns as Framed, Exception-Free ALP ([#1603](https://github.com/maplibre/maplibre-tile-spec/pull/1603))
- *(rust)* encode v2 float columns as a dictionary, behind a flag ([#1602](https://github.com/maplibre/maplibre-tile-spec/pull/1602))
- *(rust)* decode dictionary-encoded v2 float columns ([#1601](https://github.com/maplibre/maplibre-tile-spec/pull/1601))
- *(rust)* number the v2 encoding byte per stream family ([#1598](https://github.com/maplibre/maplibre-tile-spec/pull/1598))

### Fixed

- *(rust)* reject float streams tagged with an encoding floats do not have ([#1597](https://github.com/maplibre/maplibre-tile-spec/pull/1597))

### Other

- bound a v2 shared dictionary's child count by the bytes left ([#1690](https://github.com/maplibre/maplibre-tile-spec/pull/1690))
- *(rust)* cover the v2 float encodings with synthetics ([#1606](https://github.com/maplibre/maplibre-tile-spec/pull/1606))
- *(rust)* split the logical encoding per value kind ([#1600](https://github.com/maplibre/maplibre-tile-spec/pull/1600))
- *(rust)* give float columns their own raw model ([#1599](https://github.com/maplibre/maplibre-tile-spec/pull/1599))

## [0.12.9](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.8...rust-mlt-core-v0.12.9) - 2026-09-07

### Other

- update Cargo.toml dependencies

## [0.12.8](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.7...rust-mlt-core-v0.12.8) - 2026-09-04

### Added

- *(rust)* `mlt convert --bbox` to convert only part of an archive ([#1620](https://github.com/maplibre/maplibre-tile-spec/pull/1620))

### Fixed

- *(rust)* reject malformed FSST data instead of panicking ([#1621](https://github.com/maplibre/maplibre-tile-spec/pull/1621))

### Other

- *(rust)* enable clippy::wildcard_enum_match_arm ([#1610](https://github.com/maplibre/maplibre-tile-spec/pull/1610))
- *(rust)* generate every property column kind in the fuzz generator ([#1608](https://github.com/maplibre/maplibre-tile-spec/pull/1608))
- remove the never-implemented Pseudodecimal encoding ([#1605](https://github.com/maplibre/maplibre-tile-spec/pull/1605))
- *(rust)* decode boolean streams as packed bits instead of `Vec<bool>` ([#1596](https://github.com/maplibre/maplibre-tile-spec/pull/1596))

## [0.12.7](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.6...rust-mlt-core-v0.12.7) - 2026-08-31

### Added

- *(rust)* implement basic header and metadata format ([#1571](https://github.com/maplibre/maplibre-tile-spec/pull/1571))
- *(rust)* inital v2 plumbing ([#1570](https://github.com/maplibre/maplibre-tile-spec/pull/1570))

### Fixed

- *(java)* move the Java nested-property fixtures to 0x02-java ([#1582](https://github.com/maplibre/maplibre-tile-spec/pull/1582))

### Other

- *(rust)* share one encode/decode helper across the fuzz targets ([#1588](https://github.com/maplibre/maplibre-tile-spec/pull/1588))
- *(rust)* make RleMeta an enum over the RLE stream layout ([#1587](https://github.com/maplibre/maplibre-tile-spec/pull/1587))
- *(rust)* express wire enum discriminants as their bit patterns ([#1586](https://github.com/maplibre/maplibre-tile-spec/pull/1586))
- *(rust)* split the geometry encoder into encode01 and streams ([#1580](https://github.com/maplibre/maplibre-tile-spec/pull/1580))
- *(rust)* extract the v1 layer encoder into encoder::encode01 ([#1579](https://github.com/maplibre/maplibre-tile-spec/pull/1579))
- *(rust)* move the public tile model out of decoder into crate::tile ([#1578](https://github.com/maplibre/maplibre-tile-spec/pull/1578))
- *(rust)* split decoder::root into limits and root01 ([#1577](https://github.com/maplibre/maplibre-tile-spec/pull/1577))

## [0.12.6](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.5...rust-mlt-core-v0.12.6) - 2026-08-21

### Other

- *(rust)* refactor the header related code to be able to accept v2 ([#1569](https://github.com/maplibre/maplibre-tile-spec/pull/1569))
- *(rust)* fixes new issues uncovered by clippy with bumped rust-version ([#1568](https://github.com/maplibre/maplibre-tile-spec/pull/1568))
- add an anti-vibing pre-commit to clean up weird unicode and tabs ([#1566](https://github.com/maplibre/maplibre-tile-spec/pull/1566))

## [0.12.5](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.4...rust-mlt-core-v0.12.5) - 2026-08-19

### Added

- *(rust)* show MLT as hexdump ([#1521](https://github.com/maplibre/maplibre-tile-spec/pull/1521))

### Other

- *(rust)* implement FusedIterator, ExactSizeIterator and DoubleEndedIterator for the decoder iterators ([#1546](https://github.com/maplibre/maplibre-tile-spec/pull/1546))
- *(rust)* speed up MVT-to-MLT ~30% by not calling fast-mvt's to_tile() ([#1545](https://github.com/maplibre/maplibre-tile-spec/pull/1545))

## [0.12.4](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.3...rust-mlt-core-v0.12.4) - 2026-07-18

### Fixed

- *(rust)* gate trigram-based shared-dict merging on corpus size ([#1505](https://github.com/maplibre/maplibre-tile-spec/pull/1505))
- *(rust)* use Option::filter instead of manual and_then ([#1504](https://github.com/maplibre/maplibre-tile-spec/pull/1504))

### Other

- *(rust)* re-publish fast-mvt ([#1524](https://github.com/maplibre/maplibre-tile-spec/pull/1524))
- *(rust)* genericize some more fns ([#1519](https://github.com/maplibre/maplibre-tile-spec/pull/1519))
- *(rust)* simplify `decode_(i32|i64|u32|u64)` to `decode_ints::<T>` ([#1518](https://github.com/maplibre/maplibre-tile-spec/pull/1518))
- *(rust)* dedup some code with generics ([#1516](https://github.com/maplibre/maplibre-tile-spec/pull/1516))
- *(rust)* carve v1 wire-format seams to prep for v2 ([#1513](https://github.com/maplibre/maplibre-tile-spec/pull/1513))
- *(rust)* minor v1 cleanup v2 prep ([#1510](https://github.com/maplibre/maplibre-tile-spec/pull/1510))
- *(deps)* bump the all-cargo-version-updates group across 1 directory with 4 updates ([#1500](https://github.com/maplibre/maplibre-tile-spec/pull/1500))

## [0.12.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.2...rust-mlt-core-v0.12.3) - 2026-07-01

### Other

- update Cargo.toml dependencies

## [0.12.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.1...rust-mlt-core-v0.12.2) - 2026-06-29

### Added

- *(rust)* narrow 64-bit property columns to 32-bit when values fit ([#1465](https://github.com/maplibre/maplibre-tile-spec/pull/1465))

### Fixed

- *(rust)* Skip encoding competition for single-value int streams; pick smaller of VarInt/plain ([#1466](https://github.com/maplibre/maplibre-tile-spec/pull/1466))

### Other

- *(rust)* Add Rust <-> C++ differential decoder fuzzer ([#1471](https://github.com/maplibre/maplibre-tile-spec/pull/1471))

## [0.12.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.12.0...rust-mlt-core-v0.12.1) - 2026-06-20

### Other

- *(deps)* bump fast-mvt from 0.3.2 to 0.4.0 in /rust in the all-cargo-version-updates group ([#1452](https://github.com/maplibre/maplibre-tile-spec/pull/1452))

## [0.12.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.11.1...rust-mlt-core-v0.12.0) - 2026-06-19

### Other

- *(rust)* rm pub fields, builder pattern ([#1428](https://github.com/maplibre/maplibre-tile-spec/pull/1428))

## [0.11.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.11.0...rust-mlt-core-v0.11.1) - 2026-06-18

### Fixed

- *(rust)* `allow_fastpfor` not consulted for precomputed geometry stream ([#1446](https://github.com/maplibre/maplibre-tile-spec/pull/1446))

## [0.11.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.10.1...rust-mlt-core-v0.11.0) - 2026-06-15

### Added

- *(py)* make `mlt.encode_geojson` configurable ([#1427](https://github.com/maplibre/maplibre-tile-spec/pull/1427))

### Fixed

- *(rust)* clear losing sort-trial buffers between encode trials ([#1432](https://github.com/maplibre/maplibre-tile-spec/pull/1432))

### Other

- *(rust)* enforce non-empty layer name ([#1423](https://github.com/maplibre/maplibre-tile-spec/pull/1423))
- *(rust)* remove unnecessary conversions ([#1421](https://github.com/maplibre/maplibre-tile-spec/pull/1421))
allow_fastpfor
## [0.10.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.10.0...rust-mlt-core-v0.10.1) - 2026-06-13

### Fixed

- wire `allow_fastpfor` and `allow_fsst` through the mlt implementations ([#1431](https://github.com/maplibre/maplibre-tile-spec/pull/1431))

## [0.10.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.9.3...rust-mlt-core-v0.10.0) - 2026-06-08

### Added

- *(py)* simple, geojson based encoding ([#1416](https://github.com/maplibre/maplibre-tile-spec/pull/1416))

### Other

- *(rust)* use `usize_cast` for casting ([#1414](https://github.com/maplibre/maplibre-tile-spec/pull/1414))
- *(rust)* migrate to fast-mvt crate ([#1415](https://github.com/maplibre/maplibre-tile-spec/pull/1415))

## [0.9.3](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.9.2...rust-mlt-core-v0.9.3) - 2026-05-15

### Other

- update Cargo.toml dependencies

## [0.9.2](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.9.1...rust-mlt-core-v0.9.2) - 2026-05-14

### Other

- make errors more accurate ([#1370](https://github.com/maplibre/maplibre-tile-spec/pull/1370))

## [0.9.1](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.9.0...rust-mlt-core-v0.9.1) - 2026-05-05

### Added

- *(rust)* MLT -> MVT write support ([#1369](https://github.com/maplibre/maplibre-tile-spec/pull/1369))

## [0.9.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.8.0...rust-mlt-core-v0.9.0) - 2026-04-29

### Added

- *(rust)* add secondary Hilbert dictionary sorting on select tiles ([#1349](https://github.com/maplibre/maplibre-tile-spec/pull/1349))

### Fixed

- *(rust)* terrible fsst compression ratio due to reusing compressor results for unrelated shared dicts ([#1333](https://github.com/maplibre/maplibre-tile-spec/pull/1333))

### Other

- *(rust)* presence detection ([#1359](https://github.com/maplibre/maplibre-tile-spec/pull/1359))
- *(rust)* simplify encoding ([#1358](https://github.com/maplibre/maplibre-tile-spec/pull/1358))
- *(rust)* refactor low level encoding ([#1355](https://github.com/maplibre/maplibre-tile-spec/pull/1355))
- *(rust)* consolidate encoders with common buffers ([#1352](https://github.com/maplibre/maplibre-tile-spec/pull/1352))
- *(rust)* compute more stats before sort to enable deduplicating presence in v2 ([#1348](https://github.com/maplibre/maplibre-tile-spec/pull/1348))
- *(rust)* simplify StagingId ([#1347](https://github.com/maplibre/maplibre-tile-spec/pull/1347))
- *(rust)* new encoding methods ([#1346](https://github.com/maplibre/maplibre-tile-spec/pull/1346))
- *(rust)* rm "01" from TileLayer01, StagedLayer01 ([#1345](https://github.com/maplibre/maplibre-tile-spec/pull/1345))
- *(rust)* remove unused staging code and eq impl ([#1344](https://github.com/maplibre/maplibre-tile-spec/pull/1344))
- *(rust)* follow up to Presence cleanup ([#1337](https://github.com/maplibre/maplibre-tile-spec/pull/1337))
- *(rust)* simplify debug formatting ([#1336](https://github.com/maplibre/maplibre-tile-spec/pull/1336))
- *(rust)* IdValues->ParsedId+StagedId, simplify presence ([#1334](https://github.com/maplibre/maplibre-tile-spec/pull/1334))
- *(rust)* push fsst training up one level to not gain false statistics ([#1335](https://github.com/maplibre/maplibre-tile-spec/pull/1335))
- *(rust)* rework presence to use bitvec ([#1329](https://github.com/maplibre/maplibre-tile-spec/pull/1329))

## [0.8.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.7.0...rust-mlt-core-v0.8.0) - 2026-04-18

### Fixed

- fix(rust) from_tile tessellates when appropriate ([#1314](https://github.com/maplibre/maplibre-tile-spec/pull/1314))
- *(rust)* geo builds on wasm, remove unnecessary feature gates ([#1297](https://github.com/maplibre/maplibre-tile-spec/pull/1297))

### Other

- *(rust)* cleanup Morton structs ([#1310](https://github.com/maplibre/maplibre-tile-spec/pull/1310))
- *(rust)* cleanup dict ranges ([#1313](https://github.com/maplibre/maplibre-tile-spec/pull/1313))
- remove ALP everywhere - it was never implemented ([#1128](https://github.com/maplibre/maplibre-tile-spec/pull/1128))
- *(rust)* use Coord32 instead of tuple ([#1312](https://github.com/maplibre/maplibre-tile-spec/pull/1312))
- *(rust)* rm RawStreamData and EncodedStreamData ([#1309](https://github.com/maplibre/maplibre-tile-spec/pull/1309))
- *(rust)* Coord32 cleanup, dep update ([#1304](https://github.com/maplibre/maplibre-tile-spec/pull/1304))
- *(rust)* update geo, simplify tessellation ([#1305](https://github.com/maplibre/maplibre-tile-spec/pull/1305))
- Add offline docs.rs-style workspace docs check to Rust CI and fix surfaced rustdoc links ([#1295](https://github.com/maplibre/maplibre-tile-spec/pull/1295))
- docs(rust) Fix broken doc links ([#1293](https://github.com/maplibre/maplibre-tile-spec/pull/1293))

## [0.7.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.6.0...rust-mlt-core-v0.7.0) - 2026-04-13

### Added

- *(rust)* trigram based shared dictionary selection ([#1283](https://github.com/maplibre/maplibre-tile-spec/pull/1283))
- *(rust)* allow delta-rle picking in stream selection ([#1258](https://github.com/maplibre/maplibre-tile-spec/pull/1258))
- *(rust)* impl memory budget reset ([#1257](https://github.com/maplibre/maplibre-tile-spec/pull/1257))
- *(rust)* enable FPF for id encoding ([#1243](https://github.com/maplibre/maplibre-tile-spec/pull/1243))
- *(rust)* mlt convert, encoder ([#1240](https://github.com/maplibre/maplibre-tile-spec/pull/1240))
- *(rust)* enhance property iteration ([#1225](https://github.com/maplibre/maplibre-tile-spec/pull/1225))
- *(rust)* SharedDict/Plain string enc support ([#1213](https://github.com/maplibre/maplibre-tile-spec/pull/1213))

### Fixed

- don't unwrap in `adjust_alloc` ([#1275](https://github.com/maplibre/maplibre-tile-spec/pull/1275))
- *(rust)* overflow-panic found by the fuzzer ([#1268](https://github.com/maplibre/maplibre-tile-spec/pull/1268))
- *(rust)* fix geometry decoding fuzz bug ([#1264](https://github.com/maplibre/maplibre-tile-spec/pull/1264))
- *(rust)* fix decoding panic found by fuzz ([#1261](https://github.com/maplibre/maplibre-tile-spec/pull/1261))
- *(rust)* speed up encoding by 30% due to dup sort bug ([#1260](https://github.com/maplibre/maplibre-tile-spec/pull/1260))
- *(rust)* disallow mem leaks in rust, fix test ([#1256](https://github.com/maplibre/maplibre-tile-spec/pull/1256))
- *(rust)* test helper accidentally exposed ([#1250](https://github.com/maplibre/maplibre-tile-spec/pull/1250))

### Other

- Use `impl Iterator` in more places ([#1288](https://github.com/maplibre/maplibre-tile-spec/pull/1288))
- *(rust)* remove a few bad performance choices (+6% encoder gain) ([#1287](https://github.com/maplibre/maplibre-tile-spec/pull/1287))
- *(rust)* resolve most of the encoding quality + performance benefits of java ([#1281](https://github.com/maplibre/maplibre-tile-spec/pull/1281))
- *(rust)* Don't allocate for calculating the hilbert params and resulting parameters ([#1285](https://github.com/maplibre/maplibre-tile-spec/pull/1285))
- *(rust)* improve fuzzer ([#1278](https://github.com/maplibre/maplibre-tile-spec/pull/1278))
- *(rust)* make sure we benchmark ourselves against the compressed variants ([#1194](https://github.com/maplibre/maplibre-tile-spec/pull/1194))
- *(rust)* make staging differ optional from non-opt columns ([#1276](https://github.com/maplibre/maplibre-tile-spec/pull/1276))
- *(rust)* cache morton computation ([#1277](https://github.com/maplibre/maplibre-tile-spec/pull/1277))
- benchmark and fix various performance issues in the encoder ([#1273](https://github.com/maplibre/maplibre-tile-spec/pull/1273))
- fix weird unessary allocation ([#1272](https://github.com/maplibre/maplibre-tile-spec/pull/1272))
- *(rust)* reuse buffers, casting ([#1267](https://github.com/maplibre/maplibre-tile-spec/pull/1267))
- *(rust)* Hotpath based profiling ([#1269](https://github.com/maplibre/maplibre-tile-spec/pull/1269))
- *(rust)* add StreamCtx to simplify callbacks ([#1263](https://github.com/maplibre/maplibre-tile-spec/pull/1263))
- *(rust)* remove unused auto_u32/u64 ([#1265](https://github.com/maplibre/maplibre-tile-spec/pull/1265))
- *(rust)* rm obsolete encode_* funcs ([#1262](https://github.com/maplibre/maplibre-tile-spec/pull/1262))
- *(rust)* massive rewrite of the encoder ([#1254](https://github.com/maplibre/maplibre-tile-spec/pull/1254))
- *(rust)* re-enable the fuzzer in CI ([#1244](https://github.com/maplibre/maplibre-tile-spec/pull/1244))
- *(rust)* improve decoding benchmarks ([#1247](https://github.com/maplibre/maplibre-tile-spec/pull/1247))
- *(rust)* clean up utils ([#1251](https://github.com/maplibre/maplibre-tile-spec/pull/1251))
- *(rust)* consolidate utils ([#1248](https://github.com/maplibre/maplibre-tile-spec/pull/1248))
- *(rust)* move frames/v01 -> decoder, adj use ([#1246](https://github.com/maplibre/maplibre-tile-spec/pull/1246))
- *(rust)* move more code to encoder ([#1245](https://github.com/maplibre/maplibre-tile-spec/pull/1245))
- *(rust)* move all encoding code to separate dir ([#1241](https://github.com/maplibre/maplibre-tile-spec/pull/1241))
- *(rust)* streamline StagedStrings and StagedSharedDict ([#1236](https://github.com/maplibre/maplibre-tile-spec/pull/1236))
- *(rust)* add tests with no presence streams ([#1233](https://github.com/maplibre/maplibre-tile-spec/pull/1233))
- *(rust)* encoder rework, rm profiles ([#1232](https://github.com/maplibre/maplibre-tile-spec/pull/1232))
- *(rust)* mv tessellation to core ([#1220](https://github.com/maplibre/maplibre-tile-spec/pull/1220))
- *(rust)* improve synthetics, geojson ([#1210](https://github.com/maplibre/maplibre-tile-spec/pull/1210))
- add large FastPFOR synthetics ([#1205](https://github.com/maplibre/maplibre-tile-spec/pull/1205))
- *(rust)* use -ize spelling ([#1200](https://github.com/maplibre/maplibre-tile-spec/pull/1200))
- *(rust)* implement feature/property iterator and more type state ([#1198](https://github.com/maplibre/maplibre-tile-spec/pull/1198))
- *(rust)* type state to represent fully-decoded layers ([#1171](https://github.com/maplibre/maplibre-tile-spec/pull/1171))
- *(rust)* cleanup Results, minor styling ([#1192](https://github.com/maplibre/maplibre-tile-spec/pull/1192))

## [0.6.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.5.0...rust-mlt-core-v0.6.0) - 2026-03-23

### Other

- *(rust)* migrate to Rust fastpfor ([#1190](https://github.com/maplibre/maplibre-tile-spec/pull/1190))

## [0.5.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.4.0...rust-mlt-core-v0.5.0) - 2026-03-17

### Added

- *(rust)* allow resorting in the optimiser ([#1133](https://github.com/maplibre/maplibre-tile-spec/pull/1133))
- *(rust)* migrate the property optimiser to the PGO architecture ([#1118](https://github.com/maplibre/maplibre-tile-spec/pull/1118))
- *(rust)* migrate geometrys to allow for PGO ([#1112](https://github.com/maplibre/maplibre-tile-spec/pull/1112))
- *(rust)* PGO based Id optimiser ([#1105](https://github.com/maplibre/maplibre-tile-spec/pull/1105))

### Other

- *(rust)* memory budgeting, codecs  ([#1168](https://github.com/maplibre/maplibre-tile-spec/pull/1168))
- *(rust)* minor noop cleanup ([#1167](https://github.com/maplibre/maplibre-tile-spec/pull/1167))
- *(rust)* introduce EncDec decode states ([#1166](https://github.com/maplibre/maplibre-tile-spec/pull/1166))
- *(rust)* rename EncDec variants ([#1165](https://github.com/maplibre/maplibre-tile-spec/pull/1165))
- *(rust)* add stateful decoder ([#1163](https://github.com/maplibre/maplibre-tile-spec/pull/1163))
- *(rust)* rm TryFrom EncodedGeometry,EncodedId ([#1162](https://github.com/maplibre/maplibre-tile-spec/pull/1162))
- *(rust)* rm FromDecoded, use encode(...) ([#1161](https://github.com/maplibre/maplibre-tile-spec/pull/1161))
- *(rust)* finish big refactoring ([#1160](https://github.com/maplibre/maplibre-tile-spec/pull/1160))
- *(rust)* rename to IdValues and GeometryValues ([#1159](https://github.com/maplibre/maplibre-tile-spec/pull/1159))
- *(rust)* mv impls out of models, use full wire round-trips ([#1158](https://github.com/maplibre/maplibre-tile-spec/pull/1158))
- *(chore)* remove into_static, test fixes ([#1154](https://github.com/maplibre/maplibre-tile-spec/pull/1154))
- *(rust)* rework WASM code to use TileLayer ([#1153](https://github.com/maplibre/maplibre-tile-spec/pull/1153))
- *(rust)* remove unnecessary to_owned calls ([#1151](https://github.com/maplibre/maplibre-tile-spec/pull/1151))
- *(rust)* introduce staging types in Rust layer implementation ([#1149](https://github.com/maplibre/maplibre-tile-spec/pull/1149))
- *(rust)* introduce staging types ([#1148](https://github.com/maplibre/maplibre-tile-spec/pull/1148))
- *(rust)* code structure and remove NameRef ([#1147](https://github.com/maplibre/maplibre-tile-spec/pull/1147))
- *(rust)* refactor parsing and encoding code ([#1144](https://github.com/maplibre/maplibre-tile-spec/pull/1144))
- *(rust)* get rid of borrowme, add EncDec enum ([#1141](https://github.com/maplibre/maplibre-tile-spec/pull/1141))
- *(rust)* simplify ID model ([#1139](https://github.com/maplibre/maplibre-tile-spec/pull/1139))
- *(rust)* replace FromEncoded with Decode and decode_into ([#1134](https://github.com/maplibre/maplibre-tile-spec/pull/1134))
- *(rust)* move impls out of model, scalars ([#1132](https://github.com/maplibre/maplibre-tile-spec/pull/1132))
- *(rust)* rm borrowme from Layer01 ([#1129](https://github.com/maplibre/maplibre-tile-spec/pull/1129))
- *(rust)* remove unused defaults ([#1127](https://github.com/maplibre/maplibre-tile-spec/pull/1127))
- *(rust)* use enum_dispatch where appropriate, Cow for name ([#1125](https://github.com/maplibre/maplibre-tile-spec/pull/1125))
- *(rust)* streamline str decoding ([#1121](https://github.com/maplibre/maplibre-tile-spec/pull/1121))
- *(rust)* string performance benchmark ([#1123](https://github.com/maplibre/maplibre-tile-spec/pull/1123))
- refactor!(rust): make `FromEncoded` and `FromDecoded` `pub(crate)` ([#1119](https://github.com/maplibre/maplibre-tile-spec/pull/1119))
- *(rust)* use strum::IntoStaticStr ([#1122](https://github.com/maplibre/maplibre-tile-spec/pull/1122))
- *(rust)* simplify Morton code decoding with SIMD ([#1114](https://github.com/maplibre/maplibre-tile-spec/pull/1114))
- *(rust)* cleanup after big move ([#1113](https://github.com/maplibre/maplibre-tile-spec/pull/1113))
- *(rust)* clean up all module and mod files ([#1111](https://github.com/maplibre/maplibre-tile-spec/pull/1111))
- *(rust)* rename mod layer to frames ([#1110](https://github.com/maplibre/maplibre-tile-spec/pull/1110))
- *(rust)* rm PropValue, consistent Cows ([#1109](https://github.com/maplibre/maplibre-tile-spec/pull/1109))
- *(rust)* move name into DecodedStrings ([#1108](https://github.com/maplibre/maplibre-tile-spec/pull/1108))
- *(rust)* change tests to be based on the new trait based optimization api ([#1104](https://github.com/maplibre/maplibre-tile-spec/pull/1104))

## [0.4.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.3.0...rust-mlt-core-v0.4.0) - 2026-03-10

### Added

- plumbing for profile optimization ([#1101](https://github.com/maplibre/maplibre-tile-spec/pull/1101))
- *(rust)* trait based automatic optimiser ([#1093](https://github.com/maplibre/maplibre-tile-spec/pull/1093))

### Fixed

- *(rust)* migrate part of our lengths from usize to u32 ([#1078](https://github.com/maplibre/maplibre-tile-spec/pull/1078))

### Other

- *(rust)* rework our internal data model ([#1099](https://github.com/maplibre/maplibre-tile-spec/pull/1099))
- *(rust)* rename structs to model ([#1100](https://github.com/maplibre/maplibre-tile-spec/pull/1100))
- *(rust)* handle u32->usize, int overflows ([#1097](https://github.com/maplibre/maplibre-tile-spec/pull/1097))
- *(rust)* move all structs to structs.rs ([#1094](https://github.com/maplibre/maplibre-tile-spec/pull/1094))
- renamings in the encoder ([#1090](https://github.com/maplibre/maplibre-tile-spec/pull/1090))
- *(rust)* refactoring step 3 ([#1088](https://github.com/maplibre/maplibre-tile-spec/pull/1088))
- *(rust)* refactor name storage ([#1087](https://github.com/maplibre/maplibre-tile-spec/pull/1087))
- *(rust)* more core renames, rm EncodedValues::typ ([#1084](https://github.com/maplibre/maplibre-tile-spec/pull/1084))
- *(rust)* some more renames of internals ([#1082](https://github.com/maplibre/maplibre-tile-spec/pull/1082))
- *(rust)* noop, only renames for future refactoring ([#1081](https://github.com/maplibre/maplibre-tile-spec/pull/1081))
- make sure we write u32 varints instead of u64 varints ([#1080](https://github.com/maplibre/maplibre-tile-spec/pull/1080))
- use simd for morton decoding ([#1069](https://github.com/maplibre/maplibre-tile-spec/pull/1069))

## [0.3.0](https://github.com/maplibre/maplibre-tile-spec/compare/rust-mlt-core-v0.2.0...rust-mlt-core-v0.3.0) - 2026-03-08

### Added

- *(rust)* property encoder optimizer ([#1042](https://github.com/maplibre/maplibre-tile-spec/pull/1042))
- *(rust)* Id optimizer impl ([#1043](https://github.com/maplibre/maplibre-tile-spec/pull/1043))
- *(rust)* Geometry optimizer ([#1045](https://github.com/maplibre/maplibre-tile-spec/pull/1045))

### Other

- *(rust)* rm Dict and FsstDict from SharedDict encoding ([#1068](https://github.com/maplibre/maplibre-tile-spec/pull/1068))
- *(rust)* major rework of the shared dict ([#1066](https://github.com/maplibre/maplibre-tile-spec/pull/1066))
- *(rust)* a bit more geotype cleanup ([#1059](https://github.com/maplibre/maplibre-tile-spec/pull/1059))
- *(rust)* cleanup geotype code ([#1058](https://github.com/maplibre/maplibre-tile-spec/pull/1058))
- *(rust)* move geotype code to its own mod ([#1053](https://github.com/maplibre/maplibre-tile-spec/pull/1053))
- *(rust)* Fuzz the return path for roundtrip-ability ([#1044](https://github.com/maplibre/maplibre-tile-spec/pull/1044))
- *(rust)* bump fastpfor, enable SIMD test, cleanup ([#1052](https://github.com/maplibre/maplibre-tile-spec/pull/1052))
- move property tests to be based on the public API ([#1038](https://github.com/maplibre/maplibre-tile-spec/pull/1038))

## [0.2.0](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-core-v0.1.2...rust-mlt-core-v0.2.0) - 2026-03-04

### Added

- *(rust)* enable configuring the shared dictionarys fully ([#1015](https://github.com/maplibre/maplibre-tile-spec/pull/1015))
- *(rust)* shared dictionary encoding support ([#1006](https://github.com/maplibre/maplibre-tile-spec/pull/1006))
- *(rust)* add rust morton encoding ([#1005](https://github.com/maplibre/maplibre-tile-spec/pull/1005))
- *(rust)* implement `arbitrary::Arbitrary` for simpler fuzzing setups ([#991](https://github.com/maplibre/maplibre-tile-spec/pull/991))

### Fixed

- *(encoders)* F64 encoded as f64 ([#1009](https://github.com/maplibre/maplibre-tile-spec/pull/1009))
- *(rust)* LineString and MultiLineString geometries ([#989](https://github.com/maplibre/maplibre-tile-spec/pull/989))
- *(rust)* encoding of normalized mixed multi + regular geometrys panics ([#981](https://github.com/maplibre/maplibre-tile-spec/pull/981))

### Other

- *(rust)* rework string parsing ([#1026](https://github.com/maplibre/maplibre-tile-spec/pull/1026))
- *(rust)* move optional into EncodedPropValue ([#1024](https://github.com/maplibre/maplibre-tile-spec/pull/1024))
- *(rust)* prop strings mod ([#1023](https://github.com/maplibre/maplibre-tile-spec/pull/1023))
- *(rust)* rename IntEncoder and add IntEncoding ([#1019](https://github.com/maplibre/maplibre-tile-spec/pull/1019))
- *(rust)* move prop internals to "big enum" arch ([#1014](https://github.com/maplibre/maplibre-tile-spec/pull/1014))
- clean up how FromDecoded interacts with strings ([#1011](https://github.com/maplibre/maplibre-tile-spec/pull/1011))
- rename `Encoder` -> `PhysicalCodecs` ([#1010](https://github.com/maplibre/maplibre-tile-spec/pull/1010))
- *(rust)* start fixing rust synthetics ([#1002](https://github.com/maplibre/maplibre-tile-spec/pull/1002))
- *(synthetic)* add Morton fixture synthetic test ([#960](https://github.com/maplibre/maplibre-tile-spec/pull/960))
- More testing around geometry combinations ([#982](https://github.com/maplibre/maplibre-tile-spec/pull/982))
- *(rust)* remove AVX failing test ([#999](https://github.com/maplibre/maplibre-tile-spec/pull/999))
- *(rust)* rm json5, inf floats to string ([#1000](https://github.com/maplibre/maplibre-tile-spec/pull/1000))
- *(rust)* Add an encoding benchmark ([#997](https://github.com/maplibre/maplibre-tile-spec/pull/997))

## [0.1.2](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-core-v0.1.1...mlt-core-v0.1.2) - 2026-02-25

### Added

- Release done to test if some of the release automation is working. Should fix `cargo-binstall mlt`

## [0.1.1](https://github.com/maplibre/maplibre-tile-spec/compare/mlt-core-v0.1.0...mlt-core-v0.1.1) - 2026-02-25

### Added

- *(rust)* Stream encoding optimizer ([#950](https://github.com/maplibre/maplibre-tile-spec/pull/950))
- *(rust)* Synthetic generation ([#947](https://github.com/maplibre/maplibre-tile-spec/pull/947))
- *(rust)* FastPFOR encoding support ([#936](https://github.com/maplibre/maplibre-tile-spec/pull/936))
- *(rust)* implement geometry encoding functionality ([#933](https://github.com/maplibre/maplibre-tile-spec/pull/933))
- *(rust)* string encoding support ([#937](https://github.com/maplibre/maplibre-tile-spec/pull/937))
- *(rust)* Point Geometry encoding ([#932](https://github.com/maplibre/maplibre-tile-spec/pull/932))
- *(rust)* Property encoding ([#929](https://github.com/maplibre/maplibre-tile-spec/pull/929))
- *(rust)* impl stream encoding ([#924](https://github.com/maplibre/maplibre-tile-spec/pull/924))
- *(rust)* impl `encode_componentwise_delta_vec2s` ([#930](https://github.com/maplibre/maplibre-tile-spec/pull/930))
- *(rust)* Id encoder implementation ([#906](https://github.com/maplibre/maplibre-tile-spec/pull/906))

### Fixed

- *(rust)* simplify int parsing errors ([#921](https://github.com/maplibre/maplibre-tile-spec/pull/921))

### Other

- *(rust)* improve rust synthetics generation ([#951](https://github.com/maplibre/maplibre-tile-spec/pull/951))
- *(rust)* Reword the docs ([#946](https://github.com/maplibre/maplibre-tile-spec/pull/946))
- *(rust)* more renames ([#945](https://github.com/maplibre/maplibre-tile-spec/pull/945))
- *(rust)* rename encoding->encoder
- *(rust)* rename encoding-related types for clarity ([#944](https://github.com/maplibre/maplibre-tile-spec/pull/944))
- *(rust)* optimize some UI code ([#939](https://github.com/maplibre/maplibre-tile-spec/pull/939))
- *(rust)* simplify the proptest strategy ([#935](https://github.com/maplibre/maplibre-tile-spec/pull/935))
- *(rust)* remove unused variables and simplify buffer handling ([#925](https://github.com/maplibre/maplibre-tile-spec/pull/925))
- *(rust)* rename LogicalDecoder and PhysicalDecoder to codecs ([#923](https://github.com/maplibre/maplibre-tile-spec/pull/923))
- *(rust)* improve error handling and messaging in error types ([#920](https://github.com/maplibre/maplibre-tile-spec/pull/920))
- *(rust)* rename `UnsupportedLogicalTechniqueCombination` ([#919](https://github.com/maplibre/maplibre-tile-spec/pull/919))
- *(rust)* Shift id encoding to the stream ([#918](https://github.com/maplibre/maplibre-tile-spec/pull/918))
- *(rust)* add basic benchmark infrastructure ([#912](https://github.com/maplibre/maplibre-tile-spec/pull/912))
- *(rust)* cleanup errors and some namespaces ([#917](https://github.com/maplibre/maplibre-tile-spec/pull/917))
- *(rust)* cleanup around the property mod ([#915](https://github.com/maplibre/maplibre-tile-spec/pull/915))
- *(rust)* more cleanups ([#914](https://github.com/maplibre/maplibre-tile-spec/pull/914))
- *(rust)* rename raw -> encoded ([#910](https://github.com/maplibre/maplibre-tile-spec/pull/910))
- *(rust)* refactor and add plumbing for encoding ([#909](https://github.com/maplibre/maplibre-tile-spec/pull/909))
