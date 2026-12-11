#[derive(Debug, Clone, Copy, PartialEq, Eq, strum::EnumIter)]
#[cfg_attr(test, derive(proptest_derive::Arbitrary))]
#[cfg_attr(all(not(test), feature = "arbitrary"), derive(arbitrary::Arbitrary))]
pub enum PhysicalEncoder {
    None,
    /// Can produce better results in combination with a heavyweight compression scheme like `Gzip`.
    /// Simple compression scheme where the encoding is easier to implement compared to `FastPFOR`.
    VarInt,
    /// Preferred, tends to produce the best compression ratio and decoding performance.
    ///
    /// v1 has no `FastPFOR` of 64-bit integers.
    #[cfg(feature = "full-encoding")]
    FastPFOR,
    /// Every value in the same number of bits, which a leading width byte names.
    /// Only v2 has a code for it, so a v1 stream stores the values as varints instead.
    #[cfg(feature = "unstable-v2")]
    BitPacked,
}
