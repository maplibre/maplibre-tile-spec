#[cfg(feature = "decoding")]
mod analyze;
#[cfg(all(not(test), feature = "arbitrary", feature = "decoding"))]
pub mod fuzzing;
mod geometry;
mod id;
#[cfg(feature = "decoding")]
mod into_tile;
#[cfg(feature = "decoding")]
mod iterators;
#[cfg(feature = "decoding")]
mod layer;
mod limits;
mod model;
mod model01;
#[cfg(feature = "unstable-v2")]
mod model02;
#[cfg(feature = "unstable-v2")]
mod mvalue;
#[cfg(feature = "unstable-v2")]
pub(crate) mod nested;
mod property;
#[cfg(feature = "decoding")]
mod root01;
#[cfg(all(feature = "decoding", feature = "unstable-v2"))]
pub(crate) mod root02;
pub(crate) mod stream;

// ── Public API ────────────────────────────────────────────────────────────────

// ── Crate-internal re-exports ─────────────────────────────────────────────────
// Allow internal modules to keep using `crate::decoder::*` paths without
// reaching into sub-module paths explicitly.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) use geometry::topology::{Levels, decode_topology};
#[cfg(all(
    feature = "unstable-v2",
    any(feature = "decoding", feature = "simple-encoding")
))]
pub(crate) use geometry::topology::{point_features, vertex_runs};
#[cfg(all(
    feature = "unstable-v2",
    any(feature = "decoding", feature = "full-encoding")
))]
pub(crate) use model02::{Column02, SharedDictKind};
#[cfg(all(
    feature = "unstable-v2",
    any(feature = "decoding", feature = "simple-encoding")
))]
pub(crate) use model02::{
    ColumnCounts, ColumnType02, Extent02, LayerHeader02, NodeKind02, NodePresence, NodeType02,
    Presence02, ValueType02,
};
#[cfg(all(feature = "unstable-v2", feature = "decoding"))]
pub(crate) use model02::{ColumnKind02, IdWidth02, Interior02, ValuesColumn02};
#[cfg(feature = "unstable-v2")]
pub(crate) use model02::{ColumnValues, DataType02};
#[cfg(all(feature = "simple-encoding", feature = "unstable-v2"))]
pub(crate) use model02::{Topology, VertexStorage};
#[cfg(feature = "decoding")]
pub(crate) use property::strings;

pub(crate) use crate::decoder::geometry::Geometry;
#[cfg(feature = "decoding")]
pub(crate) use crate::decoder::geometry::{GeoTypes, IndexBase, RawGeometry};
pub use crate::decoder::geometry::{GeometryLayout, GeometryType, GeometryValues};
// pub (not pub(crate)) so __private module can re-export it
pub(crate) use crate::decoder::id::Id;
pub use crate::decoder::id::ParsedId;
#[cfg(feature = "decoding")]
pub(crate) use crate::decoder::id::{RawId, RawIdValue};
#[cfg(feature = "decoding")]
pub use crate::decoder::iterators::{
    ColNames, ColumnRef, FeatureRef, Layer01FeatureIter, LendingIterator, PropName, PropNamesIter,
};
// Without `decoding` the memory budget still bounds what the encoder rebuilds, but is not public.
#[cfg(all(
    not(feature = "decoding"),
    any(feature = "decoding", feature = "simple-encoding")
))]
pub(crate) use crate::decoder::limits::Decoder;
#[cfg(feature = "decoding")]
pub(crate) use crate::decoder::limits::sum_bytes;
#[cfg(feature = "decoding")]
pub use crate::decoder::limits::{Decoder, Parser};
pub use crate::decoder::model::{Layer, LayerBytes, ParsedLayer, Unknown};
#[cfg(feature = "decoding")]
pub(crate) use crate::decoder::model01::{BASE_TYPE_MASK, Column, OPTIONAL_FLAG};
pub use crate::decoder::model01::{ColumnType, Layer01, ParsedLayer01};
#[cfg(feature = "unstable-v2")]
pub use crate::decoder::model02::{GeoLayout, Layer02, LayerLayout, ParsedLayer02};
#[cfg(feature = "unstable-v2")]
pub use crate::decoder::mvalue::{MValueColumn, MValueSpans, MValues, ParsedMValue, RawMValue};
#[cfg(feature = "unstable-v2")]
pub use crate::decoder::nested::{
    Nested, ParsedInterior, ParsedLeaf, ParsedList, ParsedMap, ParsedNested, ParsedNode,
    ParsedStruct, RawInterior, RawLeaf, RawList, RawMap, RawNested, RawNode, RawStruct,
};
#[cfg(feature = "decoding")]
pub(crate) use crate::decoder::property::RawFloatsEncoding;
#[cfg(feature = "decoding")]
pub(crate) use crate::decoder::property::RawSharedDictItem;
pub use crate::decoder::property::{
    ColumnDecl, ColumnStorage, DictLayout, ParsedProperty, ParsedScalar, ParsedSharedDict,
    ParsedSharedDictItem, ParsedStrings, StringLayout,
};
pub(crate) use crate::decoder::property::{
    Property, RawFsstData, RawPlainData, RawPresence, RawSharedDict, RawSharedDictEncoding,
    RawStrings, RawStringsEncoding,
};
#[cfg(any(feature = "decoding", feature = "unstable-v2"))]
pub(crate) use crate::decoder::property::{RawFloats, RawProperty, RawScalar};
#[cfg(feature = "unstable-v2")]
pub(crate) use crate::decoder::stream::model::Alp;
#[cfg(all(
    feature = "unstable-v2",
    any(feature = "decoding", feature = "full-encoding")
))]
pub(crate) use crate::decoder::stream::model::AlpScale;
#[cfg(all(
    any(feature = "decoding", feature = "unstable-v2"),
    any(feature = "decoding", feature = "simple-encoding")
))]
pub(crate) use crate::decoder::stream::model::IntEncoding;
#[cfg(feature = "decoding")]
pub(crate) use crate::decoder::stream::model::LogicalValue;
#[cfg(all(
    feature = "unstable-v2",
    any(feature = "decoding", feature = "simple-encoding")
))]
pub(crate) use crate::decoder::stream::model::Morton02;
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) use crate::decoder::stream::model::OffsetType;
#[cfg(feature = "simple-encoding")]
pub(crate) use crate::decoder::stream::model::RleLayout;
#[cfg(any(
    feature = "decoding",
    feature = "simple-encoding",
    feature = "unstable-v2"
))]
pub(crate) use crate::decoder::stream::model::{BoolLogical, DictionaryType, LengthType};
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) use crate::decoder::stream::model::{
    FastPForKind, FloatLogical, IntLogical, Morton, RleMeta, VertexLogical,
};
pub(crate) use crate::decoder::stream::model::{
    LogicalCombination, LogicalEncoding, LogicalTechnique, PhysicalEncoding, RawStream, StreamMeta,
    StreamType, ValueKind,
};
