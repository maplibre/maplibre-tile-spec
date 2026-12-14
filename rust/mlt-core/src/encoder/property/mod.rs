pub(crate) mod encode;
mod model;
#[cfg(feature = "full-encoding")]
mod shared_dict;
#[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
mod shared_dict02;
mod strings;
#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests;

#[cfg(feature = "full-encoding")]
pub(crate) use shared_dict::group_string_properties;

#[cfg(feature = "full-encoding")]
pub(crate) use crate::encoder::property::model::DictRange;
pub use crate::encoder::property::model::{
    StagedOptScalar, StagedProperty, StagedScalar, StagedStrings,
};
#[cfg(feature = "full-encoding")]
pub use crate::encoder::property::model::{StagedSharedDict, StagedSharedDictItem};
