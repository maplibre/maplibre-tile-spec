pub(crate) mod analyze;
pub(crate) mod extensions;
pub(crate) mod formatter;
pub(crate) mod lazy_state;
mod parse;
pub mod presence;
mod serialize;
#[cfg(any(
    all(test, feature = "decoding", feature = "full-encoding"),
    feature = "__private"
))]
pub mod test_helpers;

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub use extensions::*;
#[cfg(feature = "decoding")]
pub(crate) use parse::*;
#[cfg(feature = "simple-encoding")]
pub use serialize::*;

pub use crate::utils::presence::*;
