/// Describes how the vertex buffer should be encoded.
#[derive(Debug, Clone, Copy, PartialEq, PartialOrd, Default)]
#[cfg_attr(test, derive(proptest_derive::Arbitrary))]
#[cfg_attr(all(not(test), feature = "arbitrary"), derive(arbitrary::Arbitrary))]
pub enum VertexBufferType {
    /// Every vertex in order: componentwise delta under v1, predicted residuals under v2.
    #[default]
    Plain,
    /// Morton (Z-order) dictionary encoding:
    /// Unique vertices are sorted by their Morton code and stored once.
    /// Each vertex position in the stream is replaced by its index into that dictionary.
    Morton,
    /// Hilbert curve dictionary encoding:
    /// Unique vertices are sorted by their Hilbert curve index and stored once,
    /// componentwise-delta encoded. Each vertex position in the stream is replaced
    /// by its index into that dictionary.
    Hilbert,
}
