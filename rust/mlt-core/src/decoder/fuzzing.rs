#[cfg(fuzzing)]
use crate::decoder::ColumnType;
#[allow(
    unused_imports,
    clippy::wildcard_imports,
    reason = "not worth for fuzzing"
)]
use crate::*;

/// To make sure we serialize out in the same order as the original file, we need to store the order in which we parsed the columns
#[cfg(fuzzing)]
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
#[cfg_attr(feature = "arbitrary", derive(arbitrary::Arbitrary))]
pub enum LayerOrdering {
    Id,
    Geometry,
    Property,
}

#[cfg(fuzzing)]
impl From<ColumnType> for LayerOrdering {
    fn from(typ: ColumnType) -> Self {
        use ColumnType::*;
        match typ {
            OptId | Id | LongId | OptLongId => Self::Id,
            Bool | OptBool | I32 | OptI32 | U32 | OptU32 | I64 | OptI64 | U64 | OptU64 | F32
            | OptF32 | F64 | OptF64 | Str | OptStr | SharedDict => Self::Property,
            Geometry => Self::Geometry,
        }
    }
}
