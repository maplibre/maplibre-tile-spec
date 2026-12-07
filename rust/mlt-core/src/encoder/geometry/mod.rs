#[cfg(all(not(test), feature = "arbitrary"))]
mod arbitrary;
mod encode01;
#[cfg(feature = "unstable-v2")]
pub(crate) mod encode02;
mod geotype;
mod model;
mod stager;
mod streams;
#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests;

pub(crate) use geotype::coord_count;
pub use model::*;
pub(crate) use stager::{GeometryStager, distance};

pub use crate::encoder::geometry::geotype::{wound_geometry, wound_layer};
