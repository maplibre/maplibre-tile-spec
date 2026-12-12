# Malformed MLT Test Fixtures

Tiles that a decoder must reject with an error it can recover from, instead of crashing, hanging, or
exhausting memory. Unlike `../synthetic/`, these have no expected `.json`: the only correct result is an error.

Each tile is a single layer named `layer` with only a geometry column whose topology does not match its data.
Most claim far more elements than they hold: a decoder that trusts the counts allocates one object per claimed
element and runs out of memory.

| File | Bytes | What it claims | What it holds |
|------|-------|----------------|---------------|
| `0x01/linestring_vertex_count_overflow.mlt` | 32 | One `LineString` whose `PARTS` length stream says 30,000,000 vertices | 1 vertex |
| `0x01/point_feature_count_overflow.mlt` | 33 | An RLE geometry-type stream with one run of 60,000,000 `Point` features | 1 vertex |
| `0x01/polygon_ring_count_overflow.mlt` | 42 | One `Polygon` whose `PARTS` length stream says 4,000,000,000 rings | 1 ring of 3 vertices |
| `0x01/polygon_without_rings.mlt` | 31 | One `Polygon` whose `PARTS` length stream says 0 rings | no rings |
