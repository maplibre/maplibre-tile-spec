mod analyze;
#[cfg(feature = "full-encoding")]
mod cost;
mod encode01;
#[cfg(feature = "unstable-v2")]
mod encode02;
#[cfg(all(not(test), feature = "arbitrary", feature = "full-encoding"))]
mod fuzzing;
mod geometry;
mod id;
pub(crate) mod model;
#[cfg(feature = "unstable-v2")]
mod mvalue;
#[cfg(feature = "unstable-v2")]
mod nested;
mod optimizer;
mod property;
mod sort;
mod source;
mod stream;
#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
mod tests;
mod tile;
mod unknown;
mod writer;

pub(crate) use geometry::GeometryStager;
#[cfg(not(feature = "__private"))]
pub(crate) use geometry::VertexBufferType;
#[cfg(all(
    test,
    not(feature = "__private"),
    feature = "decoding",
    feature = "full-encoding"
))]
pub(crate) use model::{ExplicitEncoder, FloatEncoding, StagedLayer, StrEncoding};
#[cfg(all(feature = "unstable-v2", not(feature = "__private")))]
pub(crate) use mvalue::{StagedMValue, StagedValues};
#[cfg(all(feature = "unstable-v2", not(feature = "__private")))]
pub(crate) use nested::{
    StagedInterior, StagedLeaf, StagedList, StagedNested, StagedNode, StagedStruct,
};
pub(crate) use optimizer::encode_layer;
pub(crate) use property::*;
pub(crate) use source::LayerSource;
#[cfg(feature = "unstable-v2")]
pub(crate) use source::V2Layout;
pub(crate) use stream::*;

#[cfg(feature = "__private")]
pub use crate::encoder::geometry::VertexBufferType;
pub use crate::encoder::geometry::{wound_geometry, wound_layer};
pub use crate::encoder::id::StagedId;
#[cfg(feature = "full-encoding")]
pub use crate::encoder::model::{Client, Network, Tessellation};
#[cfg(feature = "__private")]
pub use crate::encoder::model::{
    ColumnKind, CurveParams, ExplicitEncoder, FloatEncoding, StagedLayer, StrEncoding, StreamCtx,
};
pub use crate::encoder::model::{EncodedUnknown, EncoderConfig, Profile};
#[cfg(feature = "unstable-v2")]
pub use crate::encoder::model::{PredictedVertices, WireVersion};
#[cfg(all(feature = "unstable-v2", feature = "__private"))]
pub use crate::encoder::mvalue::{StagedMValue, StagedValues};
#[cfg(all(feature = "unstable-v2", feature = "__private"))]
pub use crate::encoder::nested::{
    StagedInterior, StagedLeaf, StagedList, StagedMap, StagedNested, StagedNode, StagedStruct,
};
#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
pub use crate::encoder::optimizer::Presence;
#[cfg(feature = "__private")]
pub use crate::encoder::property::{StagedProperty, StagedSharedDict};
#[cfg(feature = "full-encoding")]
pub use crate::encoder::sort::SortStrategy;
#[cfg(feature = "__private")]
pub use crate::encoder::stream::{Codecs, IntEncoder, LogicalEncoder, PhysicalEncoder};
#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
pub use crate::encoder::tests::stage_tile;
pub use crate::encoder::writer::Encoder;
