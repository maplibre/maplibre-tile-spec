//! What the encoder needs to know about a float type.

/// A float the encoders understand, compared by its bit pattern rather than its value.
/// `-0.0` must stay distinct from `0.0`, and a NaN is equal to no float at all, itself included.
#[cfg_attr(
    not(feature = "unstable-v2"),
    allow(dead_code, reason = "only the tag 0x02 ALP encoding uses these")
)]
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub trait FloatValue: Copy {
    /// Widen to `f64`, so scaling arithmetic happens at full precision.
    #[cfg(feature = "full-encoding")]
    fn widen(self) -> f64;

    #[cfg(any(feature = "decoding", feature = "full-encoding"))]
    fn narrow(value: f64) -> Self;

    #[cfg(feature = "full-encoding")]
    fn same_bits(self, other: Self) -> bool;
}

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
impl FloatValue for f32 {
    #[cfg(feature = "full-encoding")]
    fn widen(self) -> f64 {
        f64::from(self)
    }

    #[expect(
        clippy::cast_possible_truncation,
        reason = "narrowing is the point; the caller verifies the value returns bit-for-bit"
    )]
    #[cfg(any(feature = "decoding", feature = "full-encoding"))]
    fn narrow(value: f64) -> Self {
        value as Self
    }

    #[cfg(feature = "full-encoding")]
    fn same_bits(self, other: Self) -> bool {
        self.to_bits() == other.to_bits()
    }
}

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
impl FloatValue for f64 {
    #[cfg(feature = "full-encoding")]
    fn widen(self) -> Self {
        self
    }

    #[cfg(any(feature = "decoding", feature = "full-encoding"))]
    fn narrow(value: f64) -> Self {
        value
    }

    #[cfg(feature = "full-encoding")]
    fn same_bits(self, other: Self) -> bool {
        self.to_bits() == other.to_bits()
    }
}
