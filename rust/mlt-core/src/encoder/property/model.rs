#[cfg(feature = "full-encoding")]
use crate::MltResult;

/// Staged property column (encode-side, fully owned).
///
/// Unlike `ParsedProperty` (decode-side, potentially borrowed), all string names
/// and corpus data are owned strings.  No lifetime parameter needed.
#[derive(Debug, Clone, PartialEq, strum::IntoStaticStr, strum::EnumCount)]
#[strum(serialize_all = "snake_case")]
pub enum StagedProperty {
    Bool(StagedScalar<bool>),
    I8(StagedScalar<i8>),
    U8(StagedScalar<u8>),
    I32(StagedScalar<i32>),
    U32(StagedScalar<u32>),
    I64(StagedScalar<i64>),
    U64(StagedScalar<u64>),
    F32(StagedScalar<f32>),
    F64(StagedScalar<f64>),
    Str(StagedStrings),
    OptBool(StagedOptScalar<bool>),
    OptI8(StagedOptScalar<i8>),
    OptU8(StagedOptScalar<u8>),
    OptI32(StagedOptScalar<i32>),
    OptU32(StagedOptScalar<u32>),
    OptI64(StagedOptScalar<i64>),
    OptU64(StagedOptScalar<u64>),
    OptF32(StagedOptScalar<f32>),
    OptF64(StagedOptScalar<f64>),
    OptStr(StagedStrings),
    #[cfg(feature = "full-encoding")]
    SharedDict(StagedSharedDict),
}

impl StagedProperty {
    #[must_use]
    pub fn feature_count(&self) -> usize {
        match self {
            Self::Bool(s) => s.values.len(),
            Self::I8(s) => s.values.len(),
            Self::U8(s) => s.values.len(),
            Self::I32(s) => s.values.len(),
            Self::U32(s) => s.values.len(),
            Self::I64(s) => s.values.len(),
            Self::U64(s) => s.values.len(),
            Self::F32(s) => s.values.len(),
            Self::F64(s) => s.values.len(),
            Self::Str(s) | Self::OptStr(s) => s.feature_count(),
            Self::OptBool(s) => s.presence.len(),
            Self::OptI8(s) => s.presence.len(),
            Self::OptU8(s) => s.presence.len(),
            Self::OptI32(s) => s.presence.len(),
            Self::OptU32(s) => s.presence.len(),
            Self::OptI64(s) => s.presence.len(),
            Self::OptU64(s) => s.presence.len(),
            Self::OptF32(s) => s.presence.len(),
            Self::OptF64(s) => s.presence.len(),
            #[cfg(feature = "full-encoding")]
            Self::SharedDict(s) => s.feature_count(),
        }
    }
}

/// Owned non-optional scalar column prepared for encoding (bool, integer, or float).
///
/// Every feature in this column has a value; there are no nulls.
#[derive(Debug, Clone, PartialEq)]
#[cfg_attr(test, derive(proptest_derive::Arbitrary))]
pub struct StagedScalar<T: Copy + PartialEq> {
    pub(crate) name: String,
    pub values: Vec<T>,
}

/// Owned optional scalar column prepared for encoding (bool, integer, or float).
///
/// `values` contains only the non-null (present) values in dense order.
/// `presence[i]` is `true` when feature `i` has a value; the corresponding dense
/// entry is `values[k]` where `k` is the count of `true` entries before index `i`.
#[derive(Debug, Clone, PartialEq)]
pub struct StagedOptScalar<T: Copy + PartialEq> {
    pub(crate) name: String,
    pub presence: Vec<bool>,
    pub values: Vec<T>,
}

/// Owned non-optional string column prepared for encoding.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StagedStrings {
    pub(crate) name: String,
    /// Per-feature cumulative end offsets into `data` (same encoding as `ParsedStrings::lengths`).
    pub lengths: Vec<i32>,
    pub(crate) data: String,
}

/// Owned shared-dictionary column prepared for encoding.
#[cfg(feature = "full-encoding")]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StagedSharedDict {
    pub(crate) prefix: String,
    pub(crate) data: String,
    pub items: Vec<StagedSharedDictItem>,
}

/// Per-feature byte range into a staged shared dictionary corpus, or [`Self::NULL`] for a null.
///
/// Equal `start` and `end` indicate an empty string.
#[cfg(feature = "full-encoding")]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DictRange {
    pub start: i32,
    pub end: i32,
}

#[cfg(feature = "full-encoding")]
impl DictRange {
    pub const NULL: Self = Self { start: -1, end: -1 };

    pub(crate) fn new(start: u32, end: u32) -> MltResult<Self> {
        Ok(Self {
            start: i32::try_from(start)?,
            end: i32::try_from(end)?,
        })
    }

    /// The byte span, or [`None`] for a null.
    pub(crate) fn span(self) -> Option<(u32, u32)> {
        Some((
            u32::try_from(self.start).ok()?,
            u32::try_from(self.end).ok()?,
        ))
    }
}

/// A single child within a staged shared-dictionary column.
#[cfg(feature = "full-encoding")]
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct StagedSharedDictItem {
    pub(crate) suffix: String,
    /// Per-feature byte ranges into the shared corpus.
    pub ranges: Vec<DictRange>,
    /// It's OK to write unneeded one, but can't be false with nulls.
    pub(crate) has_presence: bool,
}
