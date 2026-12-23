# MapLibre Tile Specification v2

> [!WARNING]
>
> **MLT v2 is experimental.** The layout on this page can change without a version bump, and no compatibility is promised between releases. Do not store v2 tiles in a cache that cannot be invalidated, and do not ship a v2 decoder that cannot be updated.
>
> v2 is implemented in the Rust `mlt-core` crate behind the `unstable-v2` cargo feature. This page describes that implementation. Where the two disagree, the implementation is authoritative.

## Differences from v1

v2 extends v1's [data model](<https://maplibre.org/maplibre-tile-spec/overview/index.md>) with Z and M values, nested properties and meshes, and adds a few minor restrictions. It also changes the byte layout to make tiles smaller.

- **Z-values.** Every vertex can carry an elevation or, in a mesh layer, a height above the ground. See [Z coordinates](<#z-coordinates>).
- **M-values.** Every vertex, or in a mesh layer every triangle, can carry any number of values, such as road lane count, a timestamp per GPS fix, or a building part per face. See [M-values](<#m-values>).
- **Nested properties.** Maps and lists stay maps and lists instead of being flattened into columns like `name:en` and `name:de`. See [nested properties](<#nested-properties>).
- **Meshes.** A layer can hold 3D triangle meshes, such as landmark buildings, with heights above the ground and [m-values](<#m-values>) per vertex or per triangle. See [meshes](<#meshes>).
- **Smaller metadata.** A stream needs one byte instead of four or more, since its role, value count and byte length are implied wherever they can be derived.

- **Extent in four bits.** Powers of two from `64` to `2097152` fit in the layer header byte. See [extent](<#extent>).
- **Uniform geometry type.** A layer where every feature has the same geometry type stores that type in the header and no geometry type stream. See [uniform geometry type](<#uniform-geometry-type>).
- **Cheaper nulls.** The presence of a column is stored as a bitmap or byte RLE and can be shared between columns. See [presence encodings](<#presence-encodings>).
- **Smaller triangles.** A tessellated layer stores about two bits per triangle and one index per outline vertex, instead of three indices per triangle. See [triangle trees](<#triangle-trees>).
- **More encodings.** Bit packing, [one-byte `Int8` and `UInt8` columns](<#8-bit-streams>), [ALP](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#alp>) for floats, [front coding](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#front-coding>) for strings and [predicted vertices](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#predicted-vertices>).

Over whole planets, an uncompressed v2 tile is 9-10% smaller than v1 and 4-8% smaller than gzipped MVT. Gzipped v2 is 10-18% smaller than gzipped MVT. See [benchmarks](<https://maplibre.org/maplibre-tile-spec/benchmarks/index.md>).

## Tile Layout

Unchanged from [v1](<https://maplibre.org/maplibre-tile-spec/specification/v1/index.md#tile-layout>), except that a v2 frame has `tag = 0x02`. A tile MAY contain both v1 and v2 layers. Unlike v1 layers, two v2 layers of a tile MUST NOT share a name, and a decoder MUST reject a tile where they do.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fpoint.mlt&at=size>) - a single `Point` and the layer around it.

## Layer Body

```text
body := [string name]                    non-empty, UTF-8, VarInt length prefix
        [u8 layer_header]                see Layer Header Byte
        [varint feature_count]
        [u8 layer_layout]
        [shared presence field] * n      n = the layout byte's shared presence count
        geometry_section
        [varint column_counts]           see Column Counts
        column * column_count
        m_value_section                  only when the header byte's m-value bit is set
```

The body MUST end exactly at the layer's `size`. Trailing bytes are an error.

`feature_count` is the default value count for every stream in the layer. See [value count](<#value-count>).

### Layer Header Byte

| Bits | Field |
| --- | --- |
| 7 | An [m-value section](<#m-values>) ends the body |
| 6-4 | [Uniform geometry type](<#uniform-geometry-type>) |
| 3-0 | [Extent code](<#extent>) |

`A0` from [`mvalues`](<#examples>):

A decoder needs these fields before it can read the rest of the layer.

#### Extent

v2 stores only power-of-two extents, so the nibble holds `log2(extent) - 6`:

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fextent_512.mlt&at=header>) - the extent nibble encoding `512`.

| Code | `0x0` | `0x1` | ... | `0xF` |
| --- | --- | --- | --- | --- |
| Extent | \\(2^6 = 64\\) | \\(2^7 = 128\\) | ... | \\(2^{21} = 2097152\\) |

Every code is assigned, so no extent nibble is rejected. An encoder given an extent v2 cannot encode MUST reject the layer rather than round it.

#### Uniform Geometry Type

| Code | Meaning |
| ---: | --- |
| `0x0` | The [geometry section](<#geometry-section>) leads with a types stream |
| `0x1`-`0x7` | No types stream, since every feature has [geometry type](<#geometry-types>) `code - 1` |

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fpoint.mlt&at=header>) - every feature is a `Point`, so no types stream is written.

To optimize for the common case of a layer with a single geometry type, the types stream can be omitted. The uniform geometry type MUST agree with the topology the [geometry layout](<#geometry-layout>) declares.

### Column Counts

A layer has two kinds of columns, so it stores how many of each it has.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmvalues_sp_prop.mlt&at=column_counts>) - one property column and one m-value column, counted apart.

`column_count` is the number of ids and properties, not counting geometry or m-values. `m_value_count` is the number of [m-value columns](<#m-values>).

To optimize transfer size, if the header byte's m-value bit:

- is `0`, `column_counts` is `column_count` as a plain varint and `m_value_count` is `0`.
- is `1`, `column_counts` is the Morton code of both counts as a varint. Bit `i` of `column_count` sits at bit `2i` and bit `i` of `m_value_count` at bit `2i + 1`. A layer with up to 15 counted columns and up to 7 m-value columns fits both counts in one byte. `m_value_count` MUST be non-zero when the bit is set, so a code whose odd bits are all clear MUST be rejected.

Five counted columns and two m-value columns:

### Layer Layout Byte

| Bits | Field |
| --- | --- |
| 7 | Shared encoding flag: each [shared presence field](<#shared-presence-fields>) names its encoding |
| 6-4 | Number of shared presence fields, `0`-`7` |
| 3-0 | [Geometry layout](<#geometry-layout>) |

A set encoding flag with a count of `0` MUST be rejected.

### Presence Encodings

A presence field says which of `N` values are present. `N` is `feature_count` for a column, and the parent's value count for a [nested node](<#node-presence-nibble>).

The same two encodings store every one-bit-per-value field: a presence field, a boolean column's data stream and a nested node's presence stream. Their codes are the members of the `Bool` [family](<#families>).

| Code | Encoding | Payload |
| ---: | --- | --- |
| `0` | `Bitmap` | `ceil(N / 8)` bytes, LSB-first: bit `i % 8` of byte `i / 8` is value `i`. Bits past `N` in the final byte are padding and MUST be ignored. |
| `1` | `Boolean RLE` | The `Bitmap` form's `B = ceil(N / 8)` bytes, stored in [byte RLE](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#boolean-rle>). |

`Boolean RLE` is self-delimiting: it is read run by run until exactly `B` bytes are produced, and no length or run count is stored. Decoders MUST reject a run that would produce more than `B` bytes. Bits past `N` in the last byte are padding and MUST be ignored, as for `Bitmap`.

`Boolean RLE` pays for long blocks of all-absent or all-present values.

Six present values among `N = 64`, at `10` to `15`:

Encoders MAY write either encoding. An encoder that writes `Boolean RLE` SHOULD only do so where it is smaller than `Bitmap`. This also applies to a boolean column's data stream and a nested node's presence stream.

### Shared Presence Fields

Several columns MAY reference the same presence field.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fprops_sp.mlt&at=shared_presence>) - two columns referencing one shared field.

```text
shared_presence := [u8 encoding] only when the layout byte's encoding flag is set; a Bool encoding byte, see below
                   [payload]     per that encoding, self-delimiting
```

The `n` shared fields follow the layout byte back to back, in index order. A shared field has no presence nibble to carry its encoding. Without the layout byte's encoding flag, every shared field is a `Bitmap`, and no byte naming it is stored. With it, every shared field leads with the byte naming its encoding. That byte is the [encoding byte](<#encoding-byte>) of a `Bool` stream, so the code sits in bits 6-4 and every other bit MUST be `0`: `0x00` or `0x10`.

Encoders MUST set the encoding flag only when some shared field's encoding is not `Bitmap`.

A column references a shared field through its [presence nibble](<#presence-nibble>). Encoders SHOULD only share a field that more than one column references. Encoders SHOULD store an unshared field inline. Shared fields are ordered by the first column that references each.

`a` and `b` from [`props_sp`](<#examples>), both referencing shared field `0`:

## Geometry Section

The geometry column is not counted in `column_count`. It always follows the shared presence fields. Which streams it contains is given by the geometry layout nibble.

```text
geometry_section := [types stream]              count = feature_count, only when the header
                                                byte names no uniform geometry type
                    [geo lengths]               \
                    [part lengths]               } present per the layout
                    [ring lengths]              /
                    [triangle lengths]          \
                    [tree symbols]               } tessellated and mesh layouts only
                    [tree cycles]               /
                    [vertex stream]             every vertex, or the distinct ones
                    [vertex offsets]            dictionary layouts only
```

Streams appear in exactly this order. Each stream's role is given by its position.

### Geometry Types

| Code | `0x0` | `0x1` | `0x2` | `0x3` | `0x4` | `0x5` | `0x6` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| Type | `Point` | `LineString` | `Polygon` | `MultiPoint` | `MultiLineString` | `MultiPolygon` | `Mesh` |

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmix_6_pt_line_poly_mpt_mline_mpoly.mlt&at=types>) - all six non-mesh kinds in one layer, so the types stream carries each.

The types stream holds one of codes `0x0`-`0x5` per feature. A layer whose features all share one type writes the [uniform geometry type](<#uniform-geometry-type>) nibble instead.

A `Mesh`, a set of `(x, y, z)` vertices and the triangles between them, is held only by the [`Meshes`](<#meshes>) layout, which names it through the [uniform geometry type](<#uniform-geometry-type>) `0x7`, type `6` plus one. A types stream therefore MUST NOT hold `6` or any unassigned code (`>= 7`), and a layer of any other layout MUST NOT name the uniform geometry type `0x7`.

### Geometry Layout

The low nibble of the layer layout byte:

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fpoly.mlt&at=layout>) - the `Polygons` layout: part and ring lengths, no vertex offsets.

Every layout leads with the types stream, unless the header byte names a [uniform geometry type](<#uniform-geometry-type>). The streams it writes after that, in column order:

| Code | Name | GeoLengths | PartLengths | RingLengths | TriLengths | TreeSymbols | TreeCycles | Vertices | VertexOffsets |
| ---: | --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| `0x0` | Points |  |  |  |  |  |  | all |  |
| `0x1` | PointsDict |  |  |  |  |  |  | distinct | ● |
| `0x2` | MultiPoints | ● |  |  |  |  |  | all |  |
| `0x3` | MultiPointsDict | ● |  |  |  |  |  | distinct | ● |
| `0x4` | Lines |  | ● |  |  |  |  | all |  |
| `0x5` | LinesDict |  | ● |  |  |  |  | distinct | ● |
| `0x6` | MultiLines | ● | ● |  |  |  |  | all |  |
| `0x7` | MultiLinesDict | ● | ● |  |  |  |  | distinct | ● |
| `0x8` | Polygons |  | ● | ● |  |  |  | all |  |
| `0x9` | PolygonsDict |  | ● | ● |  |  |  | distinct | ● |
| `0xA` | MultiPolygons | ● | ● | ● |  |  |  | all |  |
| `0xB` | MultiPolygonsDict | ● | ● | ● |  |  |  | distinct | ● |
| `0xC` | TessPolygons |  |  |  | ● | ● | ● | all |  |
| `0xD` | TessPolygonsWithOutlines | ● | ● | ● | ● | ● | ● | all |  |
| `0xE` | [Meshes](<#meshes>) | ● |  |  | ● | ● | ● | all |  |

`all` is every vertex in sequence, `distinct` the dictionary the vertex offsets index into. The vertex stream of a dictionary layout MUST be logical `Morton`. The vertex stream of every other layout is [predicted](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#predicted-vertices>), and its [encoding byte](<#vertex-encoding-byte>) has no logical field.

`0xF` is unassigned and MUST be rejected.

There is no layout with ring lengths but without part lengths. A tessellated layer either has no outline topology (`0xC`) or all three outline streams (`0xD`). A tessellated layer that needs only some of the outline streams uses `0xD` and writes the others as empty streams.

The meaning of the topology streams, the length threshold rules and Morton codes are unchanged from [v1](<https://maplibre.org/maplibre-tile-spec/specification/v1/index.md#geometry-column>). Only the Morton [parameters](<#parameters>) differ: v2 stores no `bits`.

### Polygon Rings

Rings take their roles from their order: the first ring of each polygon is its exterior, and any rings after it are its holes. A polygon of 0 rings has no exterior and MUST be rejected. A ring or a line of 0 vertices is valid, and decodes as an empty ring or line. The part and ring lengths of the [geometry layout](<#geometry-layout>) say which rings belong to which polygon. Decoders MUST take each polygon's exterior and holes from these lengths, not from winding, which only agrees with them.

A polygon ring is stored without its closing vertex, and its ring length does not count it. An encoder MUST NOT store the closing vertex. A decoder that returns polygon rings MUST close each non-empty ring by repeating its first vertex at the end.

**Winding follows MVT**: an exterior ring MUST have a positive signed area and a hole a negative one, as in [MVT](<https://github.com/mapbox/vector-tile-spec/tree/master/2.1#4344-polygon-geometry-type>). That is clockwise on a tile whose y axis points down. A ring that encloses no area MAY wind either way. Decoders MAY rely on this and need not check it.

### Tessellation

A tessellated layer stores the triangles its polygons were cut into, next to their vertices.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmix_2_poly_mpoly_tes.mlt&at=tri_lengths>) - the triangles and vertices drawn below.

Three streams carry the triangles of the example below:

Triangle lengths are in feature order. A `MultiPolygon` has one count for all its polygons together. A feature that is not a polygon has no count, so a layer with any other number of triangle lengths than polygon features MUST be rejected.

Symbols and cycles decode to a list of triangles, three vertex indices each, see [triangle trees](<#triangle-trees>). The triangles of each feature follow those of the one before it.

Each index is a position in the vertex stream. Indices count from the layer's first vertex, not the feature's, so the vertex stream and the decoded triangles go to a GPU as they are. An index MUST name a vertex of the layer.

The trees decode without the triangle lengths, which only split the decoded triangles into features. A feature's triangles are one contiguous run of the decoded triangles. Feature `i` starts at the sum of the triangle lengths before it, and spans its own length. The triangle lengths MUST sum to the number of symbols.

A tessellated layer either stores only the triangles (`0xC`) or keeps the outlines next to them (`0xD`).

A `Polygon` triangle, then a `MultiPolygon` of a polygon with a hole and a second triangle, from [`mix_2_poly_mpoly_tes`](<#examples>):

| Vertex | `0` | `1` | `2` | `3` | `4` | `5` | `6` | `7` | `8` | `9` | `10` | `11` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Point | `55,5` | `58,28` | `75,22` | `7,20` | `21,31` | `26,9` | `15,20` | `20,15` | `18,25` | `69,57` | `71,66` | `73,64` |
| Cut from | feature 0 |  |  | feature 1, shell |  |  | feature 1, hole |  |  | feature 1, 2nd polygon |  |  |

```text
triangle lengths: [1, 7]
tree symbols:     [0,  2, 1, 1, 2, 1, 0,  0]
tree cycles:      [0, 2, 1,  3, 6, 8, 7, 6, 3, 5, 4,  9, 11, 10]

triangles:        [0, 2, 1,                       feature 0: tree 0
                   3, 6, 8,  3, 8, 4,  4, 8, 5,   feature 1: tree 1
                   5, 8, 7,  5, 7, 3,  3, 7, 6,
                   9, 11, 10]                     feature 1: tree 2
```

#### Triangle Trees

> [!NOTE]
>
> **Why trees**
>
> Cutting non-tree shared edges unfolds any spanning tree of \\(n\\) edge-adjacent triangles into a topological disk bounded by a closed walk of \\(n + 2\\) corners. That works for both 2D earcut polygons and arbitrary 3D meshes, taking two symbol bits per triangle and \\(n + 2\\) cycle indices per tree instead of \\(3n\\) indices.

A triangle \\((\\mathit{from}, \\mathit{to}, \\mathit{apex})\\) has the edges \\(\\mathit{from} \\to \\mathit{to}\\), \\(\\mathit{to} \\to \\mathit{apex}\\) and \\(\\mathit{apex} \\to \\mathit{from}\\). Two triangles are neighbours when one has the edge \\(a \\to b\\) and the other \\(b \\to a\\). The triangles are stored as trees of neighbours, one after another. Each triangle of a tree but its root is the neighbour of its parent across an edge not already joined in the tree, and each input triangle appears at most once across the forest (so the dual graph has no cycles; non-tree shared edges and extra faces on non-manifold edges remain unjoined boundary edges of their cycles).

A triangle is entered across its edge \\(\\mathit{from} \\to \\mathit{to}\\), from its parent or, for a root, from the tree's cycle.

Bit `0` of its symbol is set when a child lies across \\(\\mathit{to} \\to \\mathit{apex}\\), and bit `1` when a child lies across \\(\\mathit{apex} \\to \\mathit{from}\\). A child has that edge the other way round, so the bit `0` child is entered across \\(\\mathit{apex} \\to \\mathit{to}\\) and the bit `1` child across \\(\\mathit{from} \\to \\mathit{apex}\\).

A tree's symbols are in preorder: a triangle, then the subtree of its bit `0` child, then the subtree of its bit `1` child. A tree ends once its symbols have entered every child they name. A symbol MUST be at most `3`.

A tree of \\(n\\) triangles has \\(n + 2\\) cycle entries: the root's \\(\\mathit{from}\\) and \\(\\mathit{to}\\), then the \\(\\mathit{apex}\\) of each triangle in order. That order is the subtree of the bit `0` child, then the triangle, then the subtree of the bit `1` child. The entries are the outline of the tree's triangles in winding order, starting with the root's edge \\(\\mathit{from} \\to \\mathit{to}\\). A vertex the outline passes twice, such as either end of the cut into a hole, is entered twice.

A decoder MUST reject symbols that end inside a tree, and cycles holding more or fewer entries than the trees take.

To decode a tree, let \\(p\\) be its cycle entries after the first two, and \\(\\operatorname{size}(t)\\) the number of triangles in the subtree of \\(t\\). Visit the root entered across \\(\\mathit{cycle}\[0\] \\to \\mathit{cycle}\[1\]\\), with \\(\\mathit{lo} = 0\\). To visit a triangle entered across \\(\\mathit{from} \\to \\mathit{to}\\):

1. Let \\(a\\) be the size of its bit `0` child, or `0` without one.
2. Let \\(\\mathit{apex} = p\[\\mathit{lo} + a\]\\), and output \\((\\mathit{from}, \\mathit{to}, \\mathit{apex})\\).
3. Visit its bit `0` child entered across \\(\\mathit{apex} \\to \\mathit{to}\\), with the same \\(\\mathit{lo}\\).
4. Visit its bit `1` child entered across \\(\\mathit{from} \\to \\mathit{apex}\\), with \\(\\mathit{lo} + a + 1\\).

Triangles come out in symbol order. A triangle with no neighbour in its tree is a tree of its own, with symbol `0` and three cycle entries.

Decoding keeps each feature's triangles and their winding. It does not keep their order within the feature, or the corner each starts at.

Encoders SHOULD join every triangle to a tree that it neighbours. Encoders SHOULD root each tree so that its cycle starts at its smallest index, so that consecutive cycles have small index deltas.

Tree 1 of the [example](<#tessellation>), the polygon with a hole:

Its decode, with \\(p = \[8, 7, 6, 3, 5, 4\]\\):

| Triangle | Symbol | Entered across | \\(\\mathit{lo}\\) | \\(a\\) | \\(\\mathit{apex}\\) | Output |
| --- | --- | --- | --- | --- | --- | --- |
| `1` | `2` | \\(3 \\to 6\\) | `0` | `0` | \\(p\[0\] = 8\\) | `3, 6, 8` |
| `2` | `1` | \\(3 \\to 8\\) | `1` | `4` | \\(p\[5\] = 4\\) | `3, 8, 4` |
| `3` | `1` | \\(4 \\to 8\\) | `1` | `3` | \\(p\[4\] = 5\\) | `4, 8, 5` |
| `4` | `2` | \\(5 \\to 8\\) | `1` | `0` | \\(p\[1\] = 7\\) | `5, 8, 7` |
| `5` | `1` | \\(5 \\to 7\\) | `2` | `1` | \\(p\[3\] = 3\\) | `5, 7, 3` |
| `6` | `0` | \\(3 \\to 7\\) | `2` | `0` | \\(p\[2\] = 6\\) | `3, 7, 6` |

#### Outlines

> [!IMPORTANT]
>
> Stroking a `0xC` cycle draws cuts too. A decoder cannot rebuild the rings the encoder was given, or count their vertices. That is why `0xC` cannot carry [m-values](<#m-values>).

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmix_2_poly_mpoly_tri.mlt&at=layout>) - the same two features as triangles alone, layout `0xC`.

`0xC` stores the triangles and no topology:

| Stream | Holds | Count |
| --- | --- | --- |
| Types | `Polygon` or `MultiPolygon` per feature, unless the header byte names a uniform type | `feature_count` |
| Triangle lengths | One triangle count per feature | `feature_count` |
| Tree symbols | One [symbol](<#triangle-trees>) per triangle | `triangle_count` |
| Tree cycles | The [cycle](<#triangle-trees>) of each tree of triangles | `cycle_count` |
| Vertices | The vertices the triangles index | `vertex_count` |

Every feature MUST be a `Polygon` or a `MultiPolygon`, so every feature has a triangle count. A decoder MUST reject any other type.

No topology stream says which vertices belong to which feature. The triangles are the only reader of the vertex stream, so a vertex belongs to whichever triangles name it.

A feature decodes as a `MultiPolygon` holding one polygon per triangle, in decoded order. Each polygon is a single ring: the triangle's three vertices in decoded order, then the first one again to close it. A `Polygon` feature decodes as a `MultiPolygon` too, since its shell and holes are not stored. A feature with a triangle count of `0`, such as a polygon whose vertices are collinear, decodes as an empty `MultiPolygon`.

A tree's cycle is the outline of its triangles, which differs from the feature's rings:

- A hole joins its shell through a cut, an edge the cycle holds in both directions.
- A vertex that no triangle names, such as one earcut drops as collinear, is in no cycle, and neither is a ring with no area.
- Parts of a `MultiPolygon` that share an edge can join into one tree, with one cycle around both.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmix_2_poly_mpoly_tes.mlt&at=layout>) - the same two features with their rings kept, layout `0xD`.

`0xD` keeps the full ring topology next to the triangles. Each feature decodes as the geometry it was encoded from, plus its triangles.

The vertex stream is the ring vertices, in feature order, as the topology streams lay them out. A ring's [closing vertex is not stored](<#polygon-rings>), so no index names it. A feature that is not a polygon stores no triangle count and owns no triangles.

A layer needs `0xD` to stroke its polygons' rings, to hold anything but polygons, or to carry [m-values](<#m-values>).

### Meshes

A `Meshes` layer (`0xE`) holds one 3D triangle mesh per feature, such as the model of a building. Every feature is a [`Mesh`](<#geometry-types>), so the header byte MUST name the [uniform geometry type](<#uniform-geometry-type>) `0x7`, and the layer writes no types stream.

> [!NOTE]
>
> **Why uniform geometry type `0x7`**
>
> `layer_header` precedes `layer_layout`, so naming `0x7` in `layer_header` tells a parser before reading `layer_layout` that no `types` stream leads the geometry section, matching every other single-type layer.

| Stream | Holds | Count |
| --- | --- | --- |
| Geo lengths | One vertex count per feature | `feature_count` |
| Triangle lengths | One triangle count per feature | `feature_count` |
| Tree symbols | One [symbol](<#triangle-trees>) per triangle | `triangle_count` |
| Tree cycles | The [cycle](<#triangle-trees>) of each tree of triangles | `cycle_count` |
| Vertices | `(x, y, z)` [triples](<#z-coordinates>) | `vertex_count` |

As on every stream of the [geometry section](<#value-count_1>), the implied count is `feature_count`, so `Tree symbols`, `Tree cycles` and `Vertices` write an explicit `num_values` varint unless their count happens to equal `feature_count`.

- The vertex stream MUST hold `(x, y, z)` triples, as elevations or as [heights above the ground](<#heights-above-the-ground>).
- Feature `f` owns the next `GeoLengths[f]` vertices, its vertex run, and the next `TriLengths[f]` triangles decoded from the [triangle trees](<#triangle-trees>).
- The geo lengths MUST sum without integer overflow to `vertex_count`, and the triangle lengths without integer overflow to `triangle_count` (the number of tree symbols).
- Each entry in `Tree cycles` is a 0-based index into the layer's vertex stream (`0` to `vertex_count - 1`), and every corner of a triangle of feature `f` MUST name a vertex in the run of `f` (so a feature with `GeoLengths[f] == 0` MUST have `TriLengths[f] == 0`).

A decoder MUST reject a `Meshes` layer that breaks one of these rules. An encoder SHOULD NOT write a vertex that no triangle names, a triangle with a repeated corner, or two vertices of a feature with the same `(x, y, z)` and vertex-scoped m-values, but a decoder MUST accept them.

The indices are layer-wide, so a whole layer goes to a GPU as one vertex buffer and one index buffer. Because each triangle stays within its feature's run, a feature can still be picked or extracted on its own.

A pyramid roof, then a wall:

The order of a feature's vertices and of its triangles carries no meaning, so an encoder MAY choose both, such as to compress better, as long as each m-value stays with its [vertex](<#the-vertex-sequence>) or [triangle](<#the-triangle-sequence>).

#### Tile Boundaries

A tileset SHOULD NOT clip discrete object meshes, such as buildings, to tile boundaries. A mesh's vertices MAY lie outside `0` to `extent`, as any vertex may, see [geometry and extent](<https://maplibre.org/maplibre-tile-spec/overview/index.md#geometry-and-extent>). For a feature with a non-empty vertex run (`GeoLengths[f] > 0`), the center of its `(x, y)` bounding box is the exact real midpoint \\(\\bigl(\\frac{x\_{\\min} + x\_{\\max}}{2},\\, \\frac{y\_{\\min} + y\_{\\max}}{2}\\bigr)\\) over all vertices in its run. A tileset SHOULD store each discrete mesh in only one tile per zoom level, the tile whose half-open bounds \\(\[0, \\text{extent}) \\times \[0, \\text{extent})\\) contain that center, so that a renderer draws it once. When `z` stores [heights above the ground](<#heights-above-the-ground>), that center is also the point the mesh's ground elevation is taken at (a 0-vertex mesh has no bounding box or ground lookup).

#### Front Faces

An encoder MUST wind each non-degenerate triangle `(a, b, c)` counter-clockwise in right-handed `(x, -y, z)` (east, north, up, scaled to meters) as seen from its front side (outside a closed mesh). Since tile `y` points south, a triangle facing up has a negative signed area in `(x, y)`, the opposite of an [exterior ring](<#polygon-rings>). A triangle that encloses no area MAY wind either way, and decoders MAY rely on winding and need not check it.

A renderer SHOULD NOT cull back faces unless it knows the mesh to be closed.

### Z Coordinates

A vertex stream MAY hold `(x, y, z)` triples instead of `(x, y)` pairs. Bit 0 of its [encoding byte](<#encoding-byte>) is `1` for triples and `0` for pairs. The z axis byte is the stream's [parameter](<#parameters>). `byte_length` does not count it.

Bits 2-0 hold `z_step + 3`, and bit 3 holds the height mode. Bits 7-4 are reserved, and a byte with any of them set MUST be rejected.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fz_point.mlt&at=vertices>) - a point 12 m up, its `z` one word after `x` and `y`.

\\\[ \\text{height} = z \\cdot 10^{\\,\\mathit{z\\\_step}}\\,\\text{m} \\\]

| `z_step` | `-3` | `-2` | `-1` | `0` | `1` | `2` | `3` | `4` |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Bits 2-0 | `0` | `1` | `2` | `3` | `4` | `5` | `6` | `7` |
| Step | 1 mm | 1 cm | 1 dm | 1 m | 10 m | 100 m | 1 km | 10 km |

The height mode says what `z = 0` stands for.

| Bit 3 | Mode | `z = 0` is |
| --- | --- | --- |
| `0` | `absolute` | mean sea level |
| `1` | `ground` | the terrain under the vertex, or [under the mesh's center](<#heights-above-the-ground>) on [`Meshes`](<#meshes>) |

A layer without `z` has the height mode `none`, and its vertices lie on the terrain. A renderer with no terrain reads the terrain as sea level, so `ground` reads as `absolute`.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fz_height_absolute.mlt&at=vertices>) - a line 412 m to 418 m above sea level, bit 3 clear.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fz_height_ground.mlt&at=vertices>) - a line 12 m to 18 m above the terrain, bit 3 set.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fz_poly_hole.mlt&at=vertices>) - a polygon with a hole at a `z_step` of `-1`, one unit per decimeter.

`z` is a signed 32-bit word like `x` and `y`, so a point below its base has a negative `z`. At the finest step the grid spans about 2147 km either side of the base.

The stream holds `3 * num_values` words for `num_values` vertices, with `x`, `y` and `z` interleaved.

`z_mvalues` at a `z_step` of 1 dm:

[Predicted vertices](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#predicted-triples>) guess `z` from the same vertices as `x` and `y`. A Morton code spans only `x` and `y`, so a vertex stream with bit 0 set and logical `Morton` MUST be rejected. A layer with z coordinates therefore has no dictionary layout.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fz_mix.mlt&at=vertices>) - all six non-mesh geometry types, each vertex an interleaved triple.

The vertex stream is indexed, so (\\(x\_1, y\_1, z\_1, x\_2, y\_2, z\_2, ..., x\_i, y\_i, z\_i\\)) has index \\(i\\):

- Under a tessellated layout, the triangles name triples. A `TessPolygons` feature holds the `z` of each triangle corner, in decoded order. [View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fz_poly_hole_tri.mlt&at=tri_cycles>) - a polygon with a hole, cut into six triangles over six `(x, y, z)` vertices.
- An [m-value](<#m-values>) runs over the same vertex sequence it does without `z`. [View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fz_mvalues.mlt&at=vertices>) - a line whose three vertices carry both a `z` and an m-value.

A decoder that renders in 2D MAY read `x` and `y` and step over `z`.

> [!NOTE]
>
> **Why no offset and powers of ten**
>
> `z` is signed, so heights below sea level need no offset to stay positive. A `z` of `0` is the base of the height mode on every grid, so a sea-level height and a height above the terrain read the same way.
>
> Elevation data is in decimal meters. A power-of-ten step represents such values exactly. `12.34 m` is `z = 1234` at 1 cm, where a \\(2^{-7}\\) m grid would read it back as `12.34375 m`.

> [!NOTE]
>
> **Why interleaved**
>
> Because each vertex is three adjacent words, a decoded vertex buffer can go directly to a GPU, with no lookup into another stream to find its `z`. A layer without `z` is unaffected, since bit 0 of the encoding byte marks which vertex streams carry it.

#### Heights Above the Ground

Bit 3 of the z axis byte (`8`-`15`, where \\(\\mathit{z\\\_step} = \\mathit{byte} - 11\\)) marks `z` as a `ground` height above the terrain instead of a sea-level elevation:

\\\[ \\text{height} = z \\cdot 10^{\\,\\mathit{z\\\_step}}\\,\\text{m} \\\]

Byte `9` is therefore a height on a 1 cm grid, and `z = 0` is the ground. On any layout other than [`Meshes`](<#meshes>), each vertex takes the terrain elevation directly under its `(x, y)`.

On [`Meshes`](<#meshes>), for a feature with a non-empty vertex run (`GeoLengths[f] > 0`), the ground of the mesh is the terrain elevation at the [center of the `(x, y)` bounding box](<#tile-boundaries>) of its vertex run. In source data, `z = 0` represents the ground elevation at that center, so subterranean structures and hillside vertices below that center ground have negative `z` (`z < 0`). The renderer adds its terrain elevation at that center (or `0 m` where the renderer has no terrain) to every vertex of the feature, so the mesh moves as a rigid body and is not draped over the terrain. A producer SHOULD extend a surface mesh's foundations below `z = 0`, down to at least the lowest terrain under its footprint, so that downhill walls do not float on a slope.

## Attribute Columns

`column_count` columns follow the geometry section.

```text
column := [u8 column_type]
          [string name]              unless the data type is Id or LongId
          [presence field]           only when the presence nibble names an encoding
          [data streams]             one, or a set, per the data type
```

An inline presence field is written in the [encoding](<#presence-encodings>) its nibble names.

### Column Names

A layer has one namespace of column names, so a name identifies exactly one column, and a style expression such as `["get", "foo"]` resolves to that column:

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fprops_sp_id.mlt&at=column%5B0%5D>) - an id, which has no name, beside a named `u32` column.

| Column | Name |
| --- | --- |
| A counted column of values | Its name field |
| A [shared dictionary](<#shared-dictionary-columns>) child | The group's prefix followed by the child's name, concatenated with nothing between |
| A [nested column](<#nested-properties>) | Its name field |
| An [m-value column](<#m-values>) | Its name field |

A name repeated by a second column MUST be rejected, whatever kinds of column repeat it, and an encoder MUST NOT write such a layer. An `Id` or `LongId` column has no name field, and the geometry column is not a counted column, so neither takes a name. A shared dictionary group's own name is a prefix rather than a column name, and MAY repeat one. A [struct](<#struct-nodes>) field name and a [map](<#map-nodes>) key name a value inside their column, not a column, and are unique only where their own sections say.

### Column Type Byte

| Bits | Field |
| --- | --- |
| 7-4 | [Presence](<#presence-nibble>), or the [dictionary kind](<#shared-dictionary-columns>) when the data type is `0xF` |
| 3-0 | Data type |

#### Data Types

| Code | Type | Notes |
| ---: | --- | --- |
| `0x0` | `Id` | Feature id, up to 32 bits. No name field. |
| `0x1` | `LongId` | Feature id, up to 64 bits. No name field. |
| `0x2` | `Bool` |  |
| `0x3` | `Int8` | One byte per value. See [8-bit streams](<#8-bit-streams>). |
| `0x4` | `UInt8` | One byte per value. See [8-bit streams](<#8-bit-streams>). |
| `0x5` | `Int32` |  |
| `0x6` | `UInt32` |  |
| `0x7` | `Int64` |  |
| `0x8` | `UInt64` |  |
| `0x9` | `Float` | IEEE 754 binary32 |
| `0xA` | `Double` | IEEE 754 binary64 |
| `0xB` | `String` | Layout given by the leading stream, see [string columns](<#string-columns>) |
| `0xC` | `Struct` | A fixed set of named fields, see [nested properties](<#nested-properties>) |
| `0xD` | `List` | A repeated value, see [nested properties](<#nested-properties>) |
| `0xE` | `Map` | String keys chosen per value, see [nested properties](<#nested-properties>) |
| `0xF` | Shared dictionary | See [shared dictionary columns](<#shared-dictionary-columns>) |

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fprops_mixed_np.mlt>) - seven of the data types in one layer.

There are no nullable variants of these codes. Nullability is given by the presence nibble. There is no geometry code, since the geometry column is not a counted column.

A layer MUST contain at most one `Id` or `LongId` column.

#### Presence Nibble

| Nibble | Meaning |
| ---: | --- |
| `0` | Every feature has a value. Nothing is stored. |
| `1`-`2` | An inline presence field, in the [encoding](<#presence-encodings>) whose code is `nibble - 1`, follows the type byte and the name, if any. |
| `3` | Reserved. MUST be rejected. |
| `4`-`10` | The layer's shared field at index `nibble - 4`. |
| `11`-`15` | Reserved. MUST be rejected. |

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fprop_i32.mlt&at=present>) - an optional column, so the nibble names an inline bitmap.

The encoding rides in the nibble rather than in a byte of its own because a bitmap is still the right answer for most columns, and a tag byte would charge every one of those columns for the other encoding.

A shared reference at or past the count in the layout byte MUST be rejected.

The presence nibble determines the column's value count: `feature_count` for nibble `0`, otherwise the number of present values the field names.

### Scalar Columns

Boolean, integer, id, float and double columns have a single data stream.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fprop_i32_delta_np.mlt&at=column%5B0%5D>) - a non-optional `i32` column.

### String Columns

The extension bits of the leading stream's encoding byte give the column's layout:

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fprops_str_plain_np.mlt&at=column%5B0%5D>) - the plain layout: the lengths, then the strings back to back.

| Extension | Layout | Streams, in order |
| ---: | --- | --- |
| `00` | Plain | Lengths, Values |
| `01` | Dict | Codes, DictLengths, DictValues |
| `10` | FSST | Lengths, SymbolLengths, SymbolTable, Corpus |
| `11` | FsstDict | Codes, DictLengths, SymbolLengths, SymbolTable, Corpus |

`Codes` holds one value per present value, and so does `Lengths` unless the `Values` blob is front-coded. The remaining streams carry their own counts, or, for byte blobs, take their count from `byte_length`. When the `Values`, `DictValues` or `Corpus` stream's encoding byte names [front coding](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#front-coding>), the preceding lengths stream holds `2N` values: `N` shared-prefix lengths, then `N` suffix lengths.

`city` over four features, null on feature 3:

The same column in each layout, then in byte order:

### Shared Dictionary Columns

Data type `0xF` introduces a dictionary followed by the columns that index into it. Its high nibble gives the dictionary kind instead of presence:

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fprops_shared_dict_bp.mlt&at=column%5B0%5D>) - child columns reading one dictionary.

| Nibble | Kind | Corpus streams, in order |
| ---: | --- | --- |
| `0` | Plain | DictLengths, DictValues |
| `1` | FSST | DictLengths, SymbolLengths, SymbolTable, Corpus |

Other nibbles are reserved and MUST be rejected.

```text
shared_dict := [u8 column_type]        low nibble 0xF
               [string name]           the group's shared prefix
               [varint child_count]
               [corpus streams]        per the kind above
               child * child_count
child       := [u8 column_type]        data type MUST be String
               [string name]
               [presence field]        only when the presence nibble names an encoding
               [codes stream]          one dictionary index per present value
```

`name:de` and `name:en` over four features, `name:en` null on feature 3:

The same two columns, stored with each kind of dictionary, then in byte order:

Each child has its own presence nibble and MAY reference any of the layer's shared fields.

Front coding of the dictionary is given by the encoding byte of the last corpus stream, as for a lone string column.

### Nested Properties

A nested property has a map or a list as its value, and these can nest.

v2 shreds a nested value the way [ORC](<https://orc.apache.org/specification/ORCv1/>) does. The column is a tree of nodes. Every leaf of the tree holds one flat stream set, encoded exactly as a [column](<#columns>) of its data type. The structure lives in the presence and length streams of the interior nodes, never beside the values. A key that every feature shares is written once, in the tree, rather than once per feature.

`obj` from [`nested_struct`](<#examples>), `rank` missing on feature 1:

The tree is written depth first, with each node's streams where the node sits, following v2's rule that a column's metadata and its data are adjacent.

```text
nested_column := [u8 column_type]        presence nibble over 0xC, 0xD or 0xE
                 [string name]
                 [presence field]        only when the presence nibble names an encoding
                 body                    of the kind the type byte named
```

A nested column is one entry of `column_count`, however many leaves it shreds into. Its name comes from the layer's one namespace of [column names](<#column-names>). The type byte is an ordinary [column type byte](<#column-type-byte>): the high nibble is the column's [presence](<#presence-nibble>) over the layer's features, and MAY name a shared field. The low nibble MUST be `0xC`, `0xD` or `0xE`; a scalar root is an ordinary column and MUST be written as one.

`items` from [`nested_list_struct`](<#examples>), in byte order:

#### Node Type Byte

Every node below the root begins with one:

| Bits | Field |
| --- | --- |
| 7-4 | [Node presence](<#node-presence-nibble>) |
| 3-0 | [Data type](<#data-types>) |

`0x2`-`0xB` name a leaf, `0xC`-`0xE` name an interior node. `0x0`, `0x1` and `0xF` MUST be rejected: a feature id belongs to a feature, and a shared dictionary introduces counted columns.

##### Node Presence Nibble

| Nibble | Meaning |
| ---: | --- |
| `0` | Every value the parent hands this node is present. Nothing is stored. |
| `1` | A presence stream follows the node type byte, and the field name if there is one. |
| `2`-`15` | Reserved, MUST be rejected. |

A node below the root cannot use the layer's shared fields. Those are `feature_count` bits long, and only the root of a nested column runs over features.

A presence stream is a [`Bool` stream](<#bool-streams>), one bit per value the parent hands the node. It is a stream rather than the bare field a column writes, because under a [`List`](<#list-nodes>) or a [`Map`](<#map-nodes>) the number of bits is not known until the lengths have been decoded, and the encoding byte can carry that count.

#### Counts

Each node is handed a number of values by its parent, its **parent count**:

| Node | Parent count |
| --- | --- |
| The root | The column's value count: `feature_count`, or the number of present values its presence field names |
| A struct field | The struct node's present count |
| A list element | The sum of the list node's lengths |
| A map key or map value | The sum of the map node's lengths |

A node's **present count** is its parent count under nibble `0`, and its presence stream's population count otherwise. Its data streams hold that many values.

A nullable list of `{id, tag}` structs, `tag` nullable, over a present, an empty, a null and a present list:

A node's streams take their [implied count](<#value-count>) from this context, exactly as a column's do, with one exception. The sum of a lengths stream is not known until its payload is decoded, which a decoder may defer, so nothing implies a count at or below the first `List` or `Map` on the path from the root. The boundary sits at that node rather than below it: the node's own streams are already past it. There, as in an [m-value column](<#m-values>), bit 7 of the [encoding byte](<#encoding-byte>) MUST be `1` on each of:

| Stream | Written by |
| --- | --- |
| The [lengths stream](<#list-nodes>) | Every `List` and `Map` node, the first one included |
| The leading [key stream](<#map-nodes>) | Every `Map` node |
| The [presence stream](<#node-presence-nibble>) | Every node that has one, the first `List` or `Map` included |
| The leading data stream | Every leaf |

A `List` or a `Map` writes a count on its own lengths and presence streams even where its parent count would imply one, so that reading a node's header never depends on what sat above the node. An encoder SHOULD set bit 7 on every other stream that can carry one, and a decoder MUST accept a count wherever one is written. The streams after a string stream set's leading one read as they do in a [string column](<#string-columns>). A byte blob is, as always, the exception: bit 7 MUST be `0` and its count stays `byte_length`.

A decoder that has decoded both a lengths stream and the counts below it MUST reject a disagreement.

A nested column MUST NOT nest more than 8 levels deep, counting the root as the first.

#### Struct Nodes

`0xC`. A fixed set of named, individually typed fields.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fnested_struct.mlt&at=column%5B0%5D>) - a struct column with two leaves.

```text
struct_body := [varint field_count]      non-zero
               field * field_count
field       := [u8 node_type]
               [string field_name]
               [presence stream]         only when the node presence nibble is 1
               body
```

A field reads like a counted column: its type byte, then its name, then its nulls, then its data. Field names MUST be unique within their struct. A field present on every value of its struct stores no presence at all, which is what makes a struct the cheap shredding of a stable key set: the key is paid for once, in the tree.

#### List Nodes

`0xD`. A repeated value of one type.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fnested_list_struct.mlt&at=column%5B0%5D>) - a list of structs.

```text
list_body := [lengths stream]            Int family, one length per present list
             [u8 node_type]              the element node
             [presence stream]           only when the node presence nibble is 1
             body
```

The lengths stream holds element counts, not offsets, as the geometry section's lengths streams do.

`items` from [`nested_list_struct`](<#examples>), a list of `{id, tag}` structs:

The element node has no name.

A list that is null and a list that is empty are different:

- a null list has its presence bit clear and no length
- an empty list has its presence bit set and a length of `0`.

#### Map Nodes

`0xE`. String keys chosen per value, over one value type.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fnested_map_str.mlt&at=column%5B0%5D>) - a map with string values.

```text
map_body := [lengths stream]             Int family, one length per present map
            [key streams]                a string column's stream set, one key per entry
            [u8 node_type]               the value node
            [presence stream]            only when the node presence nibble is 1
            body
```

The keys are the streams a [string column](<#string-columns>) holds, laid out per the extension bits of the leading one, holding one key per entry of every present map. They carry no node type byte and no presence stream. A key is always a string and never null, so there is nothing for either to express. The value node has no name.

`tags` from [`nested_map_str`](<#examples>), a map of strings:

A `Map` and a `Struct` express the same thing when every key holds the same type. A `Struct` spends one presence stream per key and nothing per entry; a `Map` spends one key per entry and nothing per key. Encoders MUST pick between them by comparing the stored size, as they do for every other encoding. A value whose keys hold different types is only a `Struct`.

The first three `tags` of [`nested_map`](<#examples>), both ways:

#### Leaf Nodes

`0x2`-`0xB`. A leaf holds exactly the data streams a [column](<#columns>) of the same data type holds: one stream for a boolean, integer or float, and the set its leading stream's extension bits name for a string. It reads them against its own count, and is otherwise identical to such a column.

#### Where Nested Columns May Appear

| Position | Nested |
| --- | --- |
| A counted column | Allowed |
| A node inside a nested column | Allowed |
| An [m-value column](<#m-values>) | MUST be rejected |
| A [shared dictionary](<#shared-dictionary-columns>) child | MUST be rejected, a child MUST be `String` |

### M-Values

An m-value is a measurement taken at a vertex, or in a [`Meshes`](<#meshes>) layer at a triangle, rather than at a feature:

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmvalues.mlt&at=m_value%5B0%5D>) - two m-value columns over the vertices.

- a distance along a road,
- a timestamp per GPS fix,
- a width that varies along a river,
- a color per mesh vertex, or a building part per mesh triangle.

A layer stores them as named columns that run over its vertices instead of its features. In a [`Meshes`](<#meshes>) layer, a column can instead run over the triangles, such as the building part, like a roof, each triangle belongs to. Its [scope](<#scope>) says which.

A renderer can upload a vertex-scoped column as a vertex attribute, such as a color, once it has filled in the features the column is [null](<#nulls>) on. The format gives no meaning to a column's name: which column becomes which attribute is up to the style or the renderer.

The section is present only when bit 7 of the [layer header byte](<#layer-header-byte>) is set, and is then the last thing in the layer body. Its column count comes from the layer's [column counts](<#column-counts>) varint, so the section itself starts with its first column.

```text
m_value_section := m_value_column * m_value_count
m_value_column  := [u8 column_type]           presence nibble over data type, as for a column
                   [u8 scope]                 only in a Meshes layer, see Scope
                   [string name]
                   [presence field]           only when the presence nibble names an encoding
                   [data streams]             one, or a set, per the data type
```

An m-value column reads the same [column type byte](<#column-type-byte>), the same [presence nibble](<#presence-nibble>) and the same data streams as a [column](<#columns>). Only its value count differs, and, in a `Meshes` layer, its [scope](<#scope>) byte. Its name comes from the layer's one namespace of [column names](<#column-names>), which the counted columns share. An m-value column is not counted in `column_count`.

#### Data Types in M-Value Columns

`Bool` through `String`, codes `0x2`-`0xB`, carry exactly the streams they carry in a property column. `0x0`, `0x1` and `0xC`-`0xF` are reserved and MUST be rejected. A vertex or a triangle carries a measurement, not a structure.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmvalues.mlt>) - an `i32` and a `u32` m-value column.

#### Scope

An m-value column of a [`Meshes`](<#meshes>) layer writes a scope byte after its column type byte:

| Byte | Scope | One value per | In the order of |
| --- | --- | --- | --- |
| `0` | Vertex | vertex | the [vertex sequence](<#the-vertex-sequence>) |
| `1` | Triangle | triangle | the [triangle sequence](<#the-triangle-sequence>) |
| `2`-`255` | Reserved, MUST be rejected |  |  |

An m-value column under any other layout writes no scope byte and is vertex-scoped. A `Meshes` layer MAY hold columns of both scopes.

`shade` and `part` over the [meshes](<#meshes>) example, with `shade` null on feature 1:

> [!NOTE]
>
> **Why a triangle scope**
>
> A building part such as `roof` or `window` belongs to a face, not a vertex. Storing it per vertex would duplicate every `(x, y, z)` position where two parts meet and split the [triangle tree](<#triangle-trees>) along that seam; storing it per triangle keeps each shared vertex once and splits vertices only on the client when needed.

#### The Vertex Sequence

A layer's vertex sequence is every vertex of every feature, in feature order, as the [geometry section](<#geometry-section>)'s topology streams lay them out. Each feature holds one contiguous run of it, of `vertex_count(f)` vertices.

A vertex-scoped m-value column holds one value per vertex of that run, in the same order.

`dist` and `height` from [`mvalues`](<#examples>), with `height` null on feature 1:

- A polygon ring's [closing vertex is not stored](<#polygon-rings>), so it has no m-value.
- Under a dictionary layout the sequence is the one the vertex offsets stream spells out, not the distinct vertices the vertex stream holds. Two vertices that share a dictionary entry still have an m-value each.
- Under `TessPolygonsWithOutlines` the sequence is the outline vertices, which the triangles index into.
- Under `Meshes` the sequence is the vertex stream, and `vertex_count(f)` is the geo length of feature `f`, its [vertex run](<#meshes>).

#### The Triangle Sequence

A `Meshes` layer's triangle sequence is every triangle of every feature, in the order the [triangle trees](<#triangle-trees>) decode them. Each feature holds one contiguous run of it, of `triangle_count(f)` triangles, the triangle length of feature `f`.

A triangle-scoped column holds one value per triangle of that run, in the same order. The tree symbols fix that order, which need not be the one the encoder was given the triangles in.

#### Nulls

M-value columns are nullable at the feature level, not the vertex or triangle level. A single vertex's or triangle's m-value cannot be null. A whole feature's m-values can be null.

#### Value Count

An m-value column's value count is the sum of `vertex_count(f)`, or of `triangle_count(f)` for a triangle-scoped column, over the features whose presence bit is set, which is every feature under presence nibble `0`.

That count is only known once the geometry topology has been decoded, which a decoder may defer, so it is not an implied count. An m-value column's leading data stream MUST set bit 7 of its [encoding byte](<#encoding-byte>) and write the count explicitly. The remaining streams of a string column carry their own counts, as they do on a counted column, and a decoder that reads a non-blob one without an explicit count takes the leading stream's count as the implied one. An encoder SHOULD write an explicit count on every stream that can carry one, since none of those counts are implied here. A byte blob is the exception. Bit 7 MUST be `0`, and its count stays `byte_length`, as on any other column. A decoder that has decoded both the geometry and an m-value column MUST reject a count that disagrees with the geometry.

Values are one flat sequence across feature boundaries. Delta encoding and RLE run through them without a break at each feature.

#### Geometry Layouts

An m-value section requires a [geometry layout](<#geometry-layout>) whose topology gives every feature's vertex or triangle count.

| Layout | M-values |
| --- | --- |
| `0x0` Points, `0x1` PointsDict | MUST be rejected |
| `0x2`-`0xB` | Allowed |
| `0xC` TessPolygons | MUST be rejected |
| `0xD` TessPolygonsWithOutlines | Allowed |
| `0xE` Meshes | Allowed, vertex- or triangle-scoped |

A point layer holds one vertex per feature, so a vertex-scoped column would be a property column with extra rules. Encode it as a property column. `TessPolygons` carries no outline topology, so no feature's vertex count can be read from it. A tessellated layer that needs m-values uses `0xD`.

## Streams

```text
stream := [u8 encoding_byte]
          [varint num_values]   only when bit 7 of the encoding byte is set
          [varint byte_length]  unless a Bool stream or logical `None` over physical `00`, see Byte Length
          [parameters]          per the encoding byte, see Parameters
          [u8 payload[byte_length]]
```

### Encoding Byte

| Bits | Field |
| --- | --- |
| 7 | An explicit `num_values` varint follows |
| 6-4 | Logical encoding, numbered within the stream's [family](<#families>) |
| 3-2 | [Physical encoding](<#physical-field>), interpreted per logical encoding |
| 1-0 | Extension.<br>For a string column's leading stream, this is the layout.<br>For the vertex stream of a dictionary layout, bit 0 set means [`(x, y, z)`](<#z-coordinates>) instead of `(x, y)`, and bit 1 MUST be `0`.<br>MUST be `0` on every other stream. |

A vertex stream outside a dictionary layout uses the [vertex encoding byte](<#vertex-encoding-byte>) instead.

#### Vertex Encoding Byte

Outside a dictionary layout, the vertex stream is always [predicted](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#predicted-vertices>). Its encoding byte has no logical or physical field:

| Bits | Field |
| --- | --- |
| 7 | An explicit `num_values` varint follows |
| 6-1 | The [predicted header](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#header>), from bit 1 up: start guess, line guess, copies, line references, run-aligned |
| 0 | `1` for [`(x, y, z)`](<#z-coordinates>) triples, `0` for `(x, y)` pairs |

The encoding byte `81` of the vertex stream of `z_mvalues`: an explicit count, every header field `0`, and triples.

#### Value Count

Bit 7 is set only when the stream's value count differs from the implied count. The implied count is:

- `byte_length`, for a byte blob
- the leading stream's count, for every stream after the leading one of a [string](<#string-columns>) stream set
- `feature_count`, for every stream of the [geometry section](<#geometry-section>)
- `feature_count`, for the data stream of a column with presence nibble `0`
- the number of present values the presence field names, for the data stream of any other column
- the [parent or present count](<#counts>), for the streams of a nested node above the first `List` or `Map`

An id or property column holds exactly one value per feature, or per present value, so an explicit count that differs on its leading stream MUST be rejected, unless that stream is the `Lengths` of a front-coded `Values` blob, which holds exactly two lengths per value.

Bit 7 MUST be `0` on a byte blob. Bit 7 MUST be `1` on a [shared dictionary](<#shared-dictionary-columns>)'s corpus streams other than its blobs, which have no implied count. Bit 7 MUST be `1` on an [m-value column](<#m-values>)'s leading data stream, which has none either. Bit 7 MUST be `1` on the streams a [nested node](<#counts>) at or below a `List` or `Map` writes, which have none either.

A vertex stream counts vertices: one per `(x, y)` pair, [`(x, y, z)`](<#z-coordinates>) triple or Morton code.

For an RLE stream the value count is the decoded element count. The number of `(run, value)` pairs is not stored. A decoder reads pairs until `byte_length` is exhausted. The run lengths MUST sum to the value count, and a decoder MUST check that before it allocates the values.

Inconsistent value count vs lenghts MUST be rejected before anything is allocated for the values:

| Encoding | At most |
| --- | --- |
| [VarInt](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#varint>) | 1 value per byte |
| [Bit packing](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#bit-packing>), [bitmap](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#bitmap>) | 8 values per byte |
| [Predicted vertices](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#predicted-vertices>) without copies | 8 vertices per byte |
| [FastPFOR](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#fastpfor>) | 1024 values per 32-bit word |
| [Boolean RLE](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#boolean-rle>) | 520 values per byte |

#### Byte Length

`byte_length` is present unless the stream is a [`Bool` stream](<#bool-streams>) or logical `None` over [physical](<#physical-field>) `00`. A `Bool` stream's payload delimits itself, so it never writes one. On logical `None` the payload is the raw elements, so with that pattern the length follows from the value count and the element width fixed by the stream's type:

| Stream | `byte_length` |
| --- | --- |
| The data stream of an `Int8` or `UInt8` column | `num_values * 1` |
| The data stream of an `Int64`, `UInt64` or `LongId` column | `num_values * 8` |
| Any other `Int` or `Str` stream, which holds 32-bit words | `num_values * 4` |
| A `Float` column's values | `num_values * 4` |
| A `Double` column's values | `num_values * 8` |

A byte blob takes its count from `byte_length`, so it MUST NOT use the pattern. Every other logical encoding that reads the physical field MUST reject it. `RLE`, `DeltaRLE` and `BitPacked` reserve the field as `0` and still write `byte_length`. A [predicted](<#vertex-encoding-byte>) vertex stream has no physical field and always writes `byte_length`. An encoder SHOULD use it wherever it is allowed, since it is one varint shorter.

### Families

The logical encodings available to a stream depend on what it holds. Each family numbers its own members from `0`, with no unassigned code between them.

| Family | Used by | `0` | `1` | `2` | `3` | `4` | `5` |
| --- | --- | --- | --- | --- | --- | --- | --- |
| **Int** | Lengths, offsets, ids, integer columns, geometry topology, nested list and map lengths | None | Delta | RLE | DeltaRLE | BitPacked | [Delta2](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#delta2>) |
| **Str** | A string column's leading stream | None | Delta | RLE | DeltaRLE | BitPacked | [Delta2](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#delta2>) |
| **Bool** | A boolean column's data stream, a nested node's presence stream | Bitmap | [Boolean RLE](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#boolean-rle>) |  |  |  |  |
| **Float** | A float or double column's data stream | None | [Framed, Exception-Free ALP](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#alp>) |  |  |  |  |
| **Vertex** | The vertex stream of a dictionary layout | Morton |  |  |  |  |  |
| **Bytes** | Byte blobs: string values, dictionaries, FSST symbol tables | None | [FrontCoded](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#front-coding>) |  |  |  |  |

The `Str` family has the same members as `Int`. It differs only in the use of the extension bits. A code not listed for the stream's family MUST be rejected.

The data stream of an `Int8` or `UInt8` column is an `Int` stream of [8-bit words](<#8-bit-streams>).

### Bool Streams

A `Bool` stream holds one bit per value, in the [encoding](<#presence-encodings>) its logical field names. Its value count is its [implied count](<#value-count>), or the explicit one when bit 7 is set, and it is the `N` of the encoding. Its physical field and extension bits MUST be `0`. It has no `byte_length`.

### 8-bit Streams

An `Int8` or `UInt8` column stores each value in one byte. This applies to counted columns, [m-value columns](<#m-values>) and [leaf nodes](<#leaf-nodes>) of nested columns. Every byte decodes to a valid value, so a decoder does not need a range check.

[View example](<https://maplibre.org/maplibre-tile-spec/inspector/app/index.md?fixture=0x02%2Fmvalues_i8.mlt&at=m_value%5B0%5D>) - eight `Int8` m-values, each stored as one zigzag-encoded byte.

Each word is one byte. For `None`, `RLE` and `BitPacked`, a `UInt8` word is the value itself and an `Int8` word is the value [zigzag](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#zigzag>)-encoded at 8 bits.

| Logical | Payload |
| --- | --- |
| `None` | One word per value. |
| [`Delta`](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#delta>), [`Delta2`](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#delta2>) | One word per difference. Each difference is taken modulo \\(2^8\\) and zigzag-encoded at 8 bits, for `UInt8` as well as `Int8`. |
| [`RLE`](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#rle>) | `(run_length, value)` pairs. `run_length` is a varint and `value` is one word. |
| [`DeltaRLE`](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#delta-rle>) | `(run_length, value)` pairs as in `RLE`, where each `value` is a difference as in `Delta`. |
| [`BitPacked`](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#bit-packing>) | Words packed at a `width` of `1` to `8` bits. |

A decoder adds the differences of `Delta`, `Delta2` and `DeltaRLE` back with wrapping 8-bit arithmetic. Wrapping keeps every difference in one byte.

For example, the `UInt8` values `250`, `2` and `5` encoded with `Delta`:

```text
values:       [250, 2, 5]
differences:  [250, 8, 3]     2 - 250 = -248, which is 8 modulo 256
as Int8:      [-6, 8, 3]
stored bytes: [11, 16, 6]     zigzag-encoded at 8 bits
```

A `None`, `Delta` or `Delta2` stream uses [physical](<#physical-field>) `01`, or `00` where [byte length](<#byte-length>) allows it. Physical `10` (VarInt) and `11` (FastPFOR) MUST be rejected. A varint is never shorter than the raw byte. To store small values in fewer than 8 bits, an encoder uses `BitPacked`.

### Physical Field

For a stream of integer words, meaning the `Int`, `Str` and `Vertex` families and the scaled-integer stream of a `Float` `Alp` encoding:

| Bits | Physical |
| --- | --- |
| `00` | None, without `byte_length`. Only on logical `None`, see [byte length](<#byte-length>) |
| `01` | None: fixed-width little-endian words |
| `10` | VarInt |
| `11` | SIMD-FastPFOR, 128-value little-endian blocks |

[8-bit streams](<#8-bit-streams>) use only `00` and `01`.

For a stream of opaque fixed-width elements, meaning raw `Float` values or a `Bytes` blob:

| Bits | Physical |
| --- | --- |
| `00` | Elements as they are, without `byte_length`. Only on logical `None`, and never on a blob, see [byte length](<#byte-length>) |
| `01` | Elements as they are |
| `10`, `11` | Unassigned, MUST be rejected |

`RLE`, `DeltaRLE`, `BitPacked` and every `Bool` encoding define their own physical layout. The physical field MUST be `0` for them.

> [!NOTE]
>
> v1 FastPFOR uses 256-value big-endian blocks and v2 FastPFOR uses 128-value little-endian blocks. They are not interchangeable. A decoder MUST select the variant by the layer tag.

### Parameters

Parameters sit between `byte_length`, where written, and the payload:

| Encoding | Parameters |
| --- | --- |
| Framed, Exception-Free ALP | `scale` (byte), `base` (ZigZag varint). See [framed, exception-free ALP](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#alp>). |
| Morton | `shift` (varint). No `bits`: a decoder decodes all 16 bits of each axis. See [Morton](<https://maplibre.org/maplibre-tile-spec/encodings/index.md#morton>). |
| Any, on a vertex stream with bit 0 set | The z axis byte. See [Z coordinates](<#z-coordinates>). |

## Examples

Every fixture under `test/synthetic/0x02/` can be annotated as a hexdump below. A decoder MUST produce the matching `.json` snapshot from each one.

The same annotation can be produced for any tile with the [`mlt` CLI](<https://github.com/maplibre/maplibre-tile-spec/blob/main/rust/mlt/README.md>):

```bash
mlt hexdump path/to/tile.mlt
```

> [!NOTE]
>
> **Annotated hexdumps**
>
> A single `Point` at `(13, 42)` with id `100`.
>
> Every feature is a `Point`, so the header byte's uniform type nibble replaces the types stream. The vertex stream holds one vertex, which `feature_count` implies, so it writes no count.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (22 B)
> 00000000  15                                                .                |   size: 21 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  10                                                .                |   header: extent = 64, every feature is a Point
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 001 -> every feature is a Point, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  01                                                .                |   feature_count: 1
> 0000000b  00                                                .                |   layout: 0x00 Points
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 0000 -> geometry layout = Points
> 0000000c                                                                     |   geometry (5 B)
> 0000000c                                                                     |     vertices (5 B)
> 0000000c  00                                                .                |       encoding: 0x00 predicted
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 1 values from context
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 0000000d  03                                                .                |       byte_length: 3
> 0000000e  54 2a 29                                          T*)              |       data [Data(Vertex) Vertex(Predicted)/None, 1 values, 3 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 3 B
> 00000011  01                                                .                |   column_count: 1
> 00000012                                                                     |   column[0] Id (4 B)
> 00000012  00                                                .                |     type: 0x00 AllPresent Id
>                                                                              |       └ bits 7-4 = 0000 -> presence = AllPresent
>                                                                              |       └ bits 3-0 = 0000 -> data type = Id
> 00000013                                                                     |     data (3 B)
> 00000013  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 1 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000014  01                                                .                |       byte_length: 1
> 00000015  64                                                d                |       data [Data(None) Int(None)/VarInt, 1 values, 1 B]
>                                                                              |         decoded: [100]
> ```
>
> The `Polygons` geometry layout: part and ring length streams, no `GeoLengths`, no vertex offsets.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (37 B)
> 00000000  24                                                $                |   size: 36 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  30                                                0                |   header: extent = 64, every feature is a Polygon
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 011 -> every feature is a Polygon, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  01                                                .                |   feature_count: 1
> 0000000b  08                                                .                |   layout: 0x08 Polygons
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 1000 -> geometry layout = Polygons
> 0000000c                                                                     |   geometry (24 B)
> 0000000c                                                                     |     part_lengths (3 B)
> 0000000c  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 1 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000000d  01                                                .                |       byte_length: 1
> 0000000e  02                                                .                |       data [Length(Parts) Int(None)/VarInt, 1 values, 1 B]
>                                                                              |         decoded: [2]
> 0000000f                                                                     |     ring_lengths (5 B)
> 0000000f  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000010  02                                                .                |       num_values: 2
> 00000011  02                                                .                |       byte_length: 2
> 00000012  03 03                                             ..               |       data [Length(Rings) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [3, 3]
> 00000014                                                                     |     vertices (16 B)
> 00000014  80                                                .                |       encoding: 0x80 predicted
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 00000015  06                                                .                |       num_values: 6
> 00000016  0d                                                .                |       byte_length: 13
> 00000017  53 65 34 22 24 f7 54 d2 5d e7 dd 13 05            Se4"$.T.]....    |       data [Data(Vertex) Vertex(Predicted)/None, 6 values, 13 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 13 B
> 00000024  00                                                .                |   column_count: 0
> ```
>
> The `TessPolygons` geometry layout: triangle lengths, tree symbols, tree cycles and the vertices, and no topology.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (73 B)
> 00000000  48                                                H                |   size: 72 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  00                                                .                |   header: extent = 64
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 000 -> a types stream leads the geometry section
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  02                                                .                |   feature_count: 2
> 0000000b  0c                                                .                |   layout: 0x0C TessPolygons
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 1100 -> geometry layout = TessPolygons
> 0000000c                                                                     |   geometry (60 B)
> 0000000c                                                                     |     types (4 B)
> 0000000c  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000000d  02                                                .                |       byte_length: 2
> 0000000e  02 05                                             ..               |       data [Length(VarBinary) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [2, 5]
> 00000010                                                                     |     tri_lengths (4 B)
> 00000010  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000011  02                                                .                |       byte_length: 2
> 00000012  01 07                                             ..               |       data [Length(Triangles) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [1, 7]
> 00000014                                                                     |     tri_symbols (11 B)
> 00000014  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000015  08                                                .                |       num_values: 8
> 00000016  08                                                .                |       byte_length: 8
> 00000017  00 03 02 01 02 00 00 00                           ........         |       data [Offset(TreeSymbols) Int(None)/VarInt, 8 values, 8 B]
>                                                                              |         decoded: [0, 3, 2, 1, 2, 0, 0, 0]
> 0000001f                                                                     |     tri_cycles (17 B)
> 0000001f  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000020  0e                                                .                |       num_values: 14
> 00000021  0e                                                .                |       byte_length: 14
> 00000022  00 01 02 03 04 05 03 06 07 08 06 09 0a 0b         ..............   |       data [Offset(TreeCycles) Int(None)/VarInt, 14 values, 14 B]
>                                                                              |         decoded: [0, 1, 2, 3, 4, 5, 3, 6, 7, 8, 6, 9, 10, 11]
> 00000030                                                                     |     vertices (24 B)
> 00000030  80                                                .                |       encoding: 0x80 predicted
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 00000031  0c                                                .                |       num_values: 12
> 00000032  15                                                .                |       byte_length: 21
> 00000033  44 40 af 44 0a 23 03 eb d3 ac 49 be 56 ab c9 01   D@.D.#....I.V... |       data [Data(Vertex) Vertex(Predicted)/None, 12 values, 21 B]
> 00000043  0a 48 b1 9f 04                                    .H...            |
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 21 B
> 00000048  00                                                .                |   column_count: 0
> ```
>
> A polygon with a hole, each of its six stored vertices at a height on a grid of 1 dm.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (46 B)
> 00000000  2d                                                -                |   size: 45 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  30                                                0                |   header: extent = 64, every feature is a Polygon
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 011 -> every feature is a Polygon, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  01                                                .                |   feature_count: 1
> 0000000b  08                                                .                |   layout: 0x08 Polygons
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 1000 -> geometry layout = Polygons
> 0000000c                                                                     |   geometry (33 B)
> 0000000c                                                                     |     part_lengths (3 B)
> 0000000c  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 1 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000000d  01                                                .                |       byte_length: 1
> 0000000e  02                                                .                |       data [Length(Parts) Int(None)/VarInt, 1 values, 1 B]
>                                                                              |         decoded: [2]
> 0000000f                                                                     |     ring_lengths (5 B)
> 0000000f  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000010  02                                                .                |       num_values: 2
> 00000011  02                                                .                |       byte_length: 2
> 00000012  03 03                                             ..               |       data [Length(Rings) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [3, 3]
> 00000014                                                                     |     vertices (25 B)
> 00000014  81                                                .                |       encoding: 0x81 predicted
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 1 -> xyz = true -> (x, y, z) triples, a z axis byte follows
> 00000015  06                                                .                |       num_values: 6
> 00000016  15                                                .                |       byte_length: 21
> 00000017  02                                                .                |       z_axis: 1 dm, absolute
> 00000018  53 09 65 03 34 22 41 22 b9 93 a9 24 e9 2e ff 9c   S.e.4"A"...$.... |       data [Data(Vertex) Vertex(PredictedXyz(ZAxis { step: ZStep(-1), mode: Absolute }))/None, 6 values, 21 B]
> 00000028  77 d2 13 25 01                                    w..%.            |
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 21 B
> 0000002d  00                                                .                |   column_count: 0
> ```
>
> Two columns referencing one shared field, which the layout byte counts.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (37 B)
> 00000000  24                                                $                |   size: 36 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  10                                                .                |   header: extent = 64, every feature is a Point
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 001 -> every feature is a Point, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  04                                                .                |   feature_count: 4
> 0000000b  10                                                .                |   layout: 0x10 Points
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 001 -> shared presence bitfields = 1
>                                                                              |     └ bits 3-0 = 0000 -> geometry layout = Points
> 0000000c                                                                     |   shared_presence (1 B)
> 0000000c  05                                                .                |     present[0] [Present Bool(None)/None, 4 values, 1 B]
>                                                                              |       decoded: 4 present-bits: 1010
> 0000000d                                                                     |   geometry (9 B)
> 0000000d                                                                     |     vertices (9 B)
> 0000000d  00                                                .                |       encoding: 0x00 predicted
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 4 values from context
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 0000000e  07                                                .                |       byte_length: 7
> 0000000f  42 40 41 4a 48 48 00                              B@AJHH.          |       data [Data(Vertex) Vertex(Predicted)/None, 4 values, 7 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 7 B
> 00000016  02                                                .                |   column_count: 2
> 00000017                                                                     |   column[0] OptU32 "a" (7 B)
> 00000017  46                                                F                |     type: 0x46 Shared(0) U32
>                                                                              |       └ bits 7-4 = 0100 -> presence = Shared(0)
>                                                                              |       └ bits 3-0 = 0110 -> data type = U32
> 00000018  01 61                                             .a               |     name: "a"
> 0000001a                                                                     |     data (4 B)
> 0000001a  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000001b  02                                                .                |       byte_length: 2
> 0000001c  00 02                                             ..               |       data [Data(None) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [0, 2]
> 0000001e                                                                     |   column[1] OptU32 "b" (7 B)
> 0000001e  46                                                F                |     type: 0x46 Shared(0) U32
>                                                                              |       └ bits 7-4 = 0100 -> presence = Shared(0)
>                                                                              |       └ bits 3-0 = 0110 -> data type = U32
> 0000001f  01 62                                             .b               |     name: "b"
> 00000021                                                                     |     data (4 B)
> 00000021  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000022  02                                                .                |       byte_length: 2
> 00000023  00 02                                             ..               |       data [Data(None) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [0, 2]
> ```
>
> A `Dict` string column. The extension bits of the leading stream give the layout.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (66 B)
> 00000000  41                                                A                |   size: 65 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  10                                                .                |   header: extent = 64, every feature is a Point
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 001 -> every feature is a Point, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  02                                                .                |   feature_count: 2
> 0000000b  00                                                .                |   layout: 0x00 Points
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 0000 -> geometry layout = Points
> 0000000c                                                                     |   geometry (7 B)
> 0000000c                                                                     |     vertices (7 B)
> 0000000c  00                                                .                |       encoding: 0x00 predicted
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 0000000d  05                                                .                |       byte_length: 5
> 0000000e  65 ad 28 e2 28                                    e.(.(            |       data [Data(Vertex) Vertex(Predicted)/None, 2 values, 5 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 5 B
> 00000013  01                                                .                |   column_count: 1
> 00000014                                                                     |   column[0] OptStr "val" (46 B)
> 00000014  1b                                                .                |     type: 0x1B Inline(Bitmap) Str
>                                                                              |       └ bits 7-4 = 0001 -> presence = Inline(Bitmap)
>                                                                              |       └ bits 3-0 = 1011 -> data type = Str
> 00000015  03 76 61 6c                                       .val             |     name: "val"
> 00000019  03                                                .                |     present [Present Bool(None)/None, 2 values, 1 B]
>                                                                              |       decoded: 2 present-bits: 11
> 0000001a                                                                     |     codes (4 B)
> 0000001a  21                                                !                |       encoding: 0x21 logical=Rle physical=implied
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bits 6-4 = 010 -> logical = Rle, numbered for string column
>                                                                              |         └ bits 3-2 = 00 -> physical = implied
>                                                                              |         └ bits 1-0 = 01 -> string layout = Dict
> 0000001b  02                                                .                |       byte_length: 2
> 0000001c  02 00                                             ..               |       data [Offset(String) Int(Rle(Interleaved { num_rle_values: 2 }))/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [0, 0]
> 0000001e                                                                     |     dict_lengths (4 B)
> 0000001e  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000001f  01                                                .                |       num_values: 1
> 00000020  01                                                .                |       byte_length: 1
> 00000021  1e                                                .                |       data [Length(Dictionary) Int(None)/VarInt, 1 values, 1 B]
>                                                                              |         decoded: [30]
> 00000022                                                                     |     dict_values (32 B)
> 00000022  04                                                .                |       encoding: 0x04 logical=None physical=WithLen
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> a blob's byte length is its value count
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for byte blob
>                                                                              |         └ bits 3-2 = 01 -> physical = WithLen
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000023  1e                                                .                |       byte_length: 30
> 00000024  41 41 41 41 41 41 41 41 41 41 41 41 41 41 41 41   AAAAAAAAAAAAAAAA |       data [Data(Single) Int(None)/None, 30 values, 30 B]
> 00000034  41 41 41 41 41 41 41 41 41 41 41 41 41 41         AAAAAAAAAAAAAA   |
>                                                                              |         decoded: utf-8 "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAA"
> ```
>
> A double column stored as scaled integers, with the `scale` byte and `base` following the byte length.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (41 B)
> 00000000  28                                                (                |   size: 40 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  10                                                .                |   header: extent = 64, every feature is a Point
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 001 -> every feature is a Point, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  06                                                .                |   feature_count: 6
> 0000000b  00                                                .                |   layout: 0x00 Points
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 0000 -> geometry layout = Points
> 0000000c                                                                     |   geometry (10 B)
> 0000000c                                                                     |     vertices (10 B)
> 0000000c  10                                                .                |       encoding: 0x10 predicted
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 6 values from context
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 1 -> copies = true -> the payload holds vertex copies
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 0000000d  08                                                .                |       byte_length: 8
> 0000000e  05 54 02 2a 29 01 02 04                           .T.*)...         |       data [Data(Vertex) Vertex(Predicted)/None, 6 values, 8 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, copies, 8 B
> 00000016  01                                                .                |   column_count: 1
> 00000017                                                                     |   column[0] OptF64 "val" (18 B)
> 00000017  1a                                                .                |     type: 0x1A Inline(Bitmap) F64
>                                                                              |       └ bits 7-4 = 0001 -> presence = Inline(Bitmap)
>                                                                              |       └ bits 3-0 = 1010 -> data type = F64
> 00000018  03 76 61 6c                                       .val             |     name: "val"
> 0000001c  2d                                                -                |     present [Present Bool(None)/None, 6 values, 1 B]
>                                                                              |       decoded: 6 present-bits: 101101
> 0000001d                                                                     |     data (12 B)
> 0000001d  18                                                .                |       encoding: 0x18 logical=Alp physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 4 values from context
>                                                                              |         └ bits 6-4 = 001 -> logical = Alp, numbered for float column
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000001e  07                                                .                |       byte_length: 7
> 0000001f  03                                                .                |       alp_scale: e=2, f=0
> 00000020  c1 03                                             ..               |       alp_base: -225
> 00000022  96 01 fa 01 f7 02 00                              .......          |       data [Data(None) Float(Alp(Alp { e: 2, f: 0, base: -225 }))/VarInt, 4 values, 7 B]
>                                                                              |         decoded: [-75, 25, 150, -225]
> ```
>
> Two vertex-scoped columns over a line layer, one of them null on some features.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (73 B)
> 00000000  48                                                H                |   size: 72 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  a0                                                .                |   header: extent = 64, every feature is a LineString, m-values
>                                                                              |     └ bit 7 = 1 -> an m-value section ends the body
>                                                                              |     └ bits 6-4 = 010 -> every feature is a LineString, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  03                                                .                |   feature_count: 3
> 0000000b  04                                                .                |   layout: 0x04 Lines
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 0100 -> geometry layout = Lines
> 0000000c                                                                     |   geometry (26 B)
> 0000000c                                                                     |     part_lengths (5 B)
> 0000000c  08                                                .                |       encoding: 0x08 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 3 values from context
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000000d  03                                                .                |       byte_length: 3
> 0000000e  03 03 02                                          ...              |       data [Length(Parts) Int(None)/VarInt, 3 values, 3 B]
>                                                                              |         decoded: [3, 3, 2]
> 00000011                                                                     |     vertices (21 B)
> 00000011  80                                                .                |       encoding: 0x80 predicted
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 00000012  08                                                .                |       num_values: 8
> 00000013  12                                                .                |       byte_length: 18
> 00000014  54 46 65 1a 22 71 e2 e9 08 37 96 c4 c5 1b fd 79   TFe."q...7.....y |       data [Data(Vertex) Vertex(Predicted)/None, 8 values, 18 B]
> 00000024  a7 03                                             ..               |
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 18 B
> 00000026  08                                                .                |   column_counts: columns = 0, m-values = 2
> 00000027                                                                     |   m_value[0] U32 "dist" (17 B)
> 00000027  06                                                .                |     type: 0x06 AllPresent U32
>                                                                              |       └ bits 7-4 = 0000 -> presence = AllPresent
>                                                                              |       └ bits 3-0 = 0110 -> data type = U32
> 00000028  04 64 69 73 74                                    .dist            |     name: "dist"
> 0000002d                                                                     |     data (11 B)
> 0000002d  98                                                .                |       encoding: 0x98 logical=Delta physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 001 -> logical = Delta, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000002e  08                                                .                |       num_values: 8
> 0000002f  08                                                .                |       byte_length: 8
> 00000030  00 14 1e 31 1e 32 4f 18                           ...1.2O.         |       data [Data(None) Int(Delta)/VarInt, 8 values, 8 B]
>                                                                              |         decoded: [0, 10, 25, 0, 15, 40, 0, 12]
> 00000038                                                                     |   m_value[1] OptI32 "height" (17 B)
> 00000038  15                                                .                |     type: 0x15 Inline(Bitmap) I32
>                                                                              |       └ bits 7-4 = 0001 -> presence = Inline(Bitmap)
>                                                                              |       └ bits 3-0 = 0101 -> data type = I32
> 00000039  06 68 65 69 67 68 74                              .height          |     name: "height"
> 00000040  05                                                .                |     present [Present Bool(None)/None, 3 values, 1 B]
>                                                                              |       decoded: 3 present-bits: 101
> 00000041                                                                     |     data (8 B)
> 00000041  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 00000042  05                                                .                |       num_values: 5
> 00000043  05                                                .                |       byte_length: 5
> 00000044  05 08 12 04 0e                                    .....            |       data [Data(None) Int(None)/VarInt, 5 values, 5 B]
>                                                                              |         decoded: [-3, 4, 9, 2, 7]
> ```
>
> A `Struct` column of two fields, one of them null on some features. The field names are written once, in the tree. The nullable field's presence stream is a bitmap, so its header carries no byte length.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (59 B)
> 00000000  3a                                                :                |   size: 58 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  10                                                .                |   header: extent = 64, every feature is a Point
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 001 -> every feature is a Point, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  03                                                .                |   feature_count: 3
> 0000000b  00                                                .                |   layout: 0x00 Points
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 0000 -> geometry layout = Points
> 0000000c                                                                     |   geometry (9 B)
> 0000000c                                                                     |     vertices (9 B)
> 0000000c  00                                                .                |       encoding: 0x00 predicted
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 3 values from context
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 0000000d  07                                                .                |       byte_length: 7
> 0000000e  65 ad 28 e2 e8 e9 08                              e.(....          |       data [Data(Vertex) Vertex(Predicted)/None, 3 values, 7 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 7 B
> 00000015  01                                                .                |   column_count: 1
> 00000016                                                                     |   column[0] Struct "obj" (37 B)
> 00000016  0c                                                .                |     type: 0x0C AllPresent Struct
>                                                                              |       └ bits 7-4 = 0000 -> presence = AllPresent
>                                                                              |       └ bits 3-0 = 1100 -> data type = Struct
> 00000017  03 6f 62 6a                                       .obj             |     name: "obj"
> 0000001b  02                                                .                |     field_count: 2
> 0000001c                                                                     |     field[0] Str "name" (19 B)
> 0000001c  0b                                                .                |       type: 0x0B AllPresent Str
>                                                                              |         └ bits 7-4 = 0000 -> node presence = AllPresent
>                                                                              |         └ bits 3-0 = 1011 -> data type = Str
> 0000001d  04 6e 61 6d 65                                    .name            |       name: "name"
> 00000022                                                                     |       lengths (5 B)
> 00000022  08                                                .                |         encoding: 0x08 logical=None physical=VarInt
>                                                                              |           └ bit 7 = 0 -> has_explicit_count = false -> 3 values from context
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for string column
>                                                                              |           └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |           └ bits 1-0 = 00 -> string layout = Plain
> 00000023  03                                                .                |         byte_length: 3
> 00000024  02 02 02                                          ...              |         data [Length(VarBinary) Int(None)/VarInt, 3 values, 3 B]
>                                                                              |           decoded: [2, 2, 2]
> 00000027                                                                     |       values (8 B)
> 00000027  04                                                .                |         encoding: 0x04 logical=None physical=WithLen
>                                                                              |           └ bit 7 = 0 -> has_explicit_count = false -> a blob's byte length is its value count
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for byte blob
>                                                                              |           └ bits 3-2 = 01 -> physical = WithLen
>                                                                              |           └ bits 1-0 = 00 -> extension = 0
> 00000028  06                                                .                |         byte_length: 6
> 00000029  61 62 63 64 65 66                                 abcdef           |         data [Data(None) Int(None)/None, 6 values, 6 B]
>                                                                              |           decoded: utf-8 "abcdef"
> 0000002f                                                                     |     field[1] I32 "rank" (12 B)
> 0000002f  15                                                .                |       type: 0x15 Stream I32
>                                                                              |         └ bits 7-4 = 0001 -> node presence = Stream
>                                                                              |         └ bits 3-0 = 0101 -> data type = I32
> 00000030  04 72 61 6e 6b                                    .rank            |       name: "rank"
> 00000035                                                                     |       present (2 B)
> 00000035  00                                                .                |         encoding: 0x00 logical=None physical=implied
>                                                                              |           └ bit 7 = 0 -> has_explicit_count = false -> 3 values from context
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for bool column
>                                                                              |           └ bits 3-2 = 00 -> physical = implied
>                                                                              |           └ bits 1-0 = 00 -> extension = 0
> 00000036  05                                                .                |         data [Present Bool(None)/None, 3 values, 1 B]
>                                                                              |           decoded: 3 present-bits: 101
> 00000037                                                                     |       data (4 B)
> 00000037  08                                                .                |         encoding: 0x08 logical=None physical=VarInt
>                                                                              |           └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |           └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |           └ bits 1-0 = 00 -> extension = 0
> 00000038  02                                                .                |         byte_length: 2
> 00000039  0e 12                                             ..               |         data [Data(None) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |           decoded: [7, 9]
> ```
>
> A `List` of structs. The lengths stream counts elements per feature, and it and every stream below it write their own count.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (63 B)
> 00000000  3e                                                >                |   size: 62 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  10                                                .                |   header: extent = 64, every feature is a Point
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 001 -> every feature is a Point, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  02                                                .                |   feature_count: 2
> 0000000b  00                                                .                |   layout: 0x00 Points
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 0000 -> geometry layout = Points
> 0000000c                                                                     |   geometry (7 B)
> 0000000c                                                                     |     vertices (7 B)
> 0000000c  00                                                .                |       encoding: 0x00 predicted
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 0000000d  05                                                .                |       byte_length: 5
> 0000000e  65 ad 28 e2 28                                    e.(.(            |       data [Data(Vertex) Vertex(Predicted)/None, 2 values, 5 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 5 B
> 00000013  01                                                .                |   column_count: 1
> 00000014                                                                     |   column[0] List "items" (43 B)
> 00000014  0d                                                .                |     type: 0x0D AllPresent List
>                                                                              |       └ bits 7-4 = 0000 -> presence = AllPresent
>                                                                              |       └ bits 3-0 = 1101 -> data type = List
> 00000015  05 69 74 65 6d 73                                 .items           |     name: "items"
> 0000001b                                                                     |     lengths (5 B)
> 0000001b  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000001c  02                                                .                |       num_values: 2
> 0000001d  02                                                .                |       byte_length: 2
> 0000001e  02 01                                             ..               |       data [Length(Nested) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [2, 1]
> 00000020                                                                     |     element Struct (31 B)
> 00000020  0c                                                .                |       type: 0x0C AllPresent Struct
>                                                                              |         └ bits 7-4 = 0000 -> node presence = AllPresent
>                                                                              |         └ bits 3-0 = 1100 -> data type = Struct
> 00000021  02                                                .                |       field_count: 2
> 00000022                                                                     |       field[0] I32 "id" (10 B)
> 00000022  05                                                .                |         type: 0x05 AllPresent I32
>                                                                              |           └ bits 7-4 = 0000 -> node presence = AllPresent
>                                                                              |           └ bits 3-0 = 0101 -> data type = I32
> 00000023  02 69 64                                          .id              |         name: "id"
> 00000026                                                                     |         data (6 B)
> 00000026  88                                                .                |           encoding: 0x88 logical=None physical=VarInt
>                                                                              |             └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |             └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |             └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |             └ bits 1-0 = 00 -> extension = 0
> 00000027  03                                                .                |           num_values: 3
> 00000028  03                                                .                |           byte_length: 3
> 00000029  02 04 06                                          ...              |           data [Data(None) Int(None)/VarInt, 3 values, 3 B]
>                                                                              |             decoded: [1, 2, 3]
> 0000002c                                                                     |       field[1] Str "tag" (19 B)
> 0000002c  0b                                                .                |         type: 0x0B AllPresent Str
>                                                                              |           └ bits 7-4 = 0000 -> node presence = AllPresent
>                                                                              |           └ bits 3-0 = 1011 -> data type = Str
> 0000002d  03 74 61 67                                       .tag             |         name: "tag"
> 00000031                                                                     |         lengths (6 B)
> 00000031  88                                                .                |           encoding: 0x88 logical=None physical=VarInt
>                                                                              |             └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |             └ bits 6-4 = 000 -> logical = None, numbered for string column
>                                                                              |             └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |             └ bits 1-0 = 00 -> string layout = Plain
> 00000032  03                                                .                |           num_values: 3
> 00000033  03                                                .                |           byte_length: 3
> 00000034  02 02 02                                          ...              |           data [Length(VarBinary) Int(None)/VarInt, 3 values, 3 B]
>                                                                              |             decoded: [2, 2, 2]
> 00000037                                                                     |         values (8 B)
> 00000037  04                                                .                |           encoding: 0x04 logical=None physical=WithLen
>                                                                              |             └ bit 7 = 0 -> has_explicit_count = false -> a blob's byte length is its value count
>                                                                              |             └ bits 6-4 = 000 -> logical = None, numbered for byte blob
>                                                                              |             └ bits 3-2 = 01 -> physical = WithLen
>                                                                              |             └ bits 1-0 = 00 -> extension = 0
> 00000038  06                                                .                |           byte_length: 6
> 00000039  68 69 6c 6f 68 69                                 hilohi           |           data [Data(None) Int(None)/None, 6 values, 6 B]
>                                                                              |             decoded: utf-8 "hilohi"
> ```
>
> A `Map` of strings, its keys a dictionary-encoded string stream set.
>
> ```text
> 00000000                                                                     | layer[0] "layer1" (74 B)
> 00000000  49                                                I                |   size: 73 (varint) - tag + body
> 00000001  02                                                .                |   tag: 0x02 -> Tag02
> 00000002  06 6c 61 79 65 72 31                              .layer1          |   name: "layer1"
> 00000009  10                                                .                |   header: extent = 64, every feature is a Point
>                                                                              |     └ bit 7 = 0 -> no m-value section
>                                                                              |     └ bits 6-4 = 001 -> every feature is a Point, no types stream
>                                                                              |     └ bits 3-0 = 0000 -> extent 2^(n+6) = 64
> 0000000a  02                                                .                |   feature_count: 2
> 0000000b  00                                                .                |   layout: 0x00 Points
>                                                                              |     └ bit 7 = 0 -> shared bitfields are bitmaps
>                                                                              |     └ bits 6-4 = 000 -> shared presence bitfields = 0
>                                                                              |     └ bits 3-0 = 0000 -> geometry layout = Points
> 0000000c                                                                     |   geometry (7 B)
> 0000000c                                                                     |     vertices (7 B)
> 0000000c  00                                                .                |       encoding: 0x00 predicted
>                                                                              |         └ bit 7 = 0 -> has_explicit_count = false -> 2 values from context
>                                                                              |         └ bit 6 = 0 -> run-aligned = false
>                                                                              |         └ bit 5 = 0 -> line references = false
>                                                                              |         └ bit 4 = 0 -> copies = false
>                                                                              |         └ bits 3-2 = 00 -> line guess = the previous vertex
>                                                                              |         └ bit 1 = 0 -> start guess = the previous vertex
>                                                                              |         └ bit 0 = 0 -> xyz = false -> (x, y) pairs
> 0000000d  05                                                .                |       byte_length: 5
> 0000000e  65 ad 28 e2 28                                    e.(.(            |       data [Data(Vertex) Vertex(Predicted)/None, 2 values, 5 B]
>                                                                              |         decoded: starts from the previous vertex, lines from the previous vertex, 5 B
> 00000013  01                                                .                |   column_count: 1
> 00000014                                                                     |   column[0] Map "tags" (54 B)
> 00000014  0e                                                .                |     type: 0x0E AllPresent Map
>                                                                              |       └ bits 7-4 = 0000 -> presence = AllPresent
>                                                                              |       └ bits 3-0 = 1110 -> data type = Map
> 00000015  04 74 61 67 73                                    .tags            |     name: "tags"
> 0000001a                                                                     |     lengths (5 B)
> 0000001a  88                                                .                |       encoding: 0x88 logical=None physical=VarInt
>                                                                              |         └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |         └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |         └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |         └ bits 1-0 = 00 -> extension = 0
> 0000001b  02                                                .                |       num_values: 2
> 0000001c  02                                                .                |       byte_length: 2
> 0000001d  02 02                                             ..               |       data [Length(Nested) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |         decoded: [2, 2]
> 0000001f                                                                     |     keys (18 B)
> 0000001f                                                                     |       codes (7 B)
> 0000001f  89                                                .                |         encoding: 0x89 logical=None physical=VarInt
>                                                                              |           └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for string column
>                                                                              |           └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |           └ bits 1-0 = 01 -> string layout = Dict
> 00000020  04                                                .                |         num_values: 4
> 00000021  04                                                .                |         byte_length: 4
> 00000022  00 01 00 01                                       ....             |         data [Offset(String) Int(None)/VarInt, 4 values, 4 B]
>                                                                              |           decoded: [0, 1, 0, 1]
> 00000026                                                                     |       dict_lengths (5 B)
> 00000026  88                                                .                |         encoding: 0x88 logical=None physical=VarInt
>                                                                              |           └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for integer stream
>                                                                              |           └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |           └ bits 1-0 = 00 -> extension = 0
> 00000027  02                                                .                |         num_values: 2
> 00000028  02                                                .                |         byte_length: 2
> 00000029  02 02                                             ..               |         data [Length(Dictionary) Int(None)/VarInt, 2 values, 2 B]
>                                                                              |           decoded: [2, 2]
> 0000002b                                                                     |       dict_values (6 B)
> 0000002b  04                                                .                |         encoding: 0x04 logical=None physical=WithLen
>                                                                              |           └ bit 7 = 0 -> has_explicit_count = false -> a blob's byte length is its value count
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for byte blob
>                                                                              |           └ bits 3-2 = 01 -> physical = WithLen
>                                                                              |           └ bits 1-0 = 00 -> extension = 0
> 0000002c  04                                                .                |         byte_length: 4
> 0000002d  65 6e 64 65                                       ende             |         data [Data(Single) Int(None)/None, 4 values, 4 B]
>                                                                              |           decoded: utf-8 "ende"
> 00000031                                                                     |     value Str (25 B)
> 00000031  0b                                                .                |       type: 0x0B AllPresent Str
>                                                                              |         └ bits 7-4 = 0000 -> node presence = AllPresent
>                                                                              |         └ bits 3-0 = 1011 -> data type = Str
> 00000032                                                                     |       lengths (7 B)
> 00000032  88                                                .                |         encoding: 0x88 logical=None physical=VarInt
>                                                                              |           └ bit 7 = 1 -> has_explicit_count = true -> a num_values varint follows
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for string column
>                                                                              |           └ bits 3-2 = 10 -> physical = VarInt
>                                                                              |           └ bits 1-0 = 00 -> string layout = Plain
> 00000033  04                                                .                |         num_values: 4
> 00000034  04                                                .                |         byte_length: 4
> 00000035  03 04 04 04                                       ....             |         data [Length(VarBinary) Int(None)/VarInt, 4 values, 4 B]
>                                                                              |           decoded: [3, 4, 4, 4]
> 00000039                                                                     |       values (17 B)
> 00000039  04                                                .                |         encoding: 0x04 logical=None physical=WithLen
>                                                                              |           └ bit 7 = 0 -> has_explicit_count = false -> a blob's byte length is its value count
>                                                                              |           └ bits 6-4 = 000 -> logical = None, numbered for byte blob
>                                                                              |           └ bits 3-2 = 01 -> physical = WithLen
>                                                                              |           └ bits 1-0 = 00 -> extension = 0
> 0000003a  0f                                                .                |         byte_length: 15
> 0000003b  73 65 61 6d 65 65 72 68 69 6c 6c 62 65 72 67      seameerhillberg  |         data [Data(None) Int(None)/None, 15 values, 15 B]
>                                                                              |           decoded: utf-8 "seameerhillberg"
> ```
