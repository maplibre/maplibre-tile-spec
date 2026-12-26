//! Stream-header wire codec for tag `0x01` (v1) layers.
//!
//! A v1 stream header is laid out as:
//!
//! ```text
//! [u8     stream_type]      category / subtype nibbles
//! [u8     encoding]         logical1 (bits 7-5), logical2 (bits 4-2), physical (bits 1-0)
//! [varint num_values]
//! [varint byte_length]
//! [varint runs]             RLE streams only (non-bool)
//! [varint num_rle_values]   RLE streams only (non-bool)
//! [varint bits]             Morton streams only
//! [varint shift]            Morton streams only
//! ```
//!
//! [`StreamMeta`] itself is a format-independent in-memory descriptor (see `model.rs`), so other layer
//! formats can parse into / write from the same types with their own header codec.

#[cfg(feature = "simple-encoding")]
use std::io;

#[cfg(feature = "simple-encoding")]
use integer_encoding::VarIntWriter as _;
use num_enum::TryFromPrimitive;
#[cfg(feature = "decoding")]
use usize_cast::IntoUsize as _;

#[cfg(all(
    any(feature = "decoding", feature = "unstable-v2"),
    any(feature = "decoding", feature = "simple-encoding")
))]
use crate::MltError;
#[cfg(feature = "decoding")]
use crate::MltError::ParsingStreamType;
#[cfg(feature = "simple-encoding")]
use crate::MltError::UnsupportedLogicalEncoding;
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::MltResult;
#[cfg(feature = "decoding")]
use crate::codecs::varint::parse_varint;
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
use crate::decoder::{
    BoolLogical, FastPForKind, FloatLogical, IntLogical, LogicalCombination, LogicalEncoding,
    PhysicalEncoding, RleMeta, StreamMeta, StreamType, VertexLogical,
};
#[cfg(feature = "decoding")]
use crate::decoder::{
    DictionaryType, IntEncoding, LengthType, LogicalTechnique, Morton, OffsetType, RawStream,
    ValueKind,
};
#[cfg(feature = "decoding")]
use crate::errors::{AsMltError as _, fail_if_invalid_stream_size};
#[cfg(feature = "simple-encoding")]
use crate::utils::BinarySerializer as _;
#[cfg(feature = "decoding")]
use crate::utils::{parse_u8, take};
#[cfg(feature = "decoding")]
use crate::{MltRefResult, Parser};

/// Mask of the `stream_type` byte holding the [`CategoryField`].
#[cfg(feature = "decoding")]
pub(crate) const CATEGORY_MASK: u8 = 0b1111_0000;

/// Mask of the `stream_type` byte holding the subtype.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) const SUBTYPE_MASK: u8 = 0b0000_1111;

/// Mask of the encoding byte holding the primary [`LogicalTechnique`].
#[cfg(feature = "decoding")]
pub(crate) const LOGICAL1_MASK: u8 = 0b1110_0000;

/// Mask of the encoding byte holding the secondary [`LogicalTechnique`].
#[cfg(feature = "decoding")]
pub(crate) const LOGICAL2_MASK: u8 = 0b0001_1100;

/// Distance between the primary logical field and the secondary one.
#[cfg(feature = "decoding")]
const LOGICAL2_SHIFT: u32 = 3;

/// Mask of the encoding byte holding both logical fields, i.e. a [`LogicalCombination`].
#[cfg(feature = "decoding")]
const LOGICAL_MASK: u8 = LOGICAL1_MASK | LOGICAL2_MASK;

/// Mask of the encoding byte holding the [`PhysicalEncoding`].
#[cfg(feature = "decoding")]
pub(crate) const PHYSICAL_MASK: u8 = 0b0000_0011;

/// Physical field of the encoding byte, already masked into place.
/// v1 codes only one `FastPFor` block size, so the field names it outright.
#[derive(Debug, Clone, Copy, PartialEq, TryFromPrimitive, strum::IntoStaticStr)]
#[repr(u8)]
pub(crate) enum PhysicalField {
    None = 0b0000_0000,
    FastPFor256 = 0b0000_0001,
    VarInt = 0b0000_0010,
}

#[cfg(feature = "decoding")]
impl PhysicalField {
    /// Read the physical field, for a caller that names the bits rather than decodes them.
    pub(crate) fn parse(encoding_byte: u8) -> MltResult<Self> {
        let field = encoding_byte & PHYSICAL_MASK;
        Self::try_from(field).or(Err(MltError::ParsingPhysicalEncoding(field)))
    }
}

/// Category field (bits 7-4 of the `stream_type` byte), already shifted into place.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
#[derive(Debug, Clone, Copy, PartialEq, TryFromPrimitive)]
#[repr(u8)]
enum CategoryField {
    Present = 0b0000_0000,
    Data = 0b0001_0000,
    Offset = 0b0010_0000,
    Length = 0b0011_0000,
}

/// Read both logical fields of the encoding byte as the combination they spell out.
///
/// Combinations that are not legal on the wire are reported as [`MltError::InvalidLogicalEncodings`]
/// naming both fields, so decompose the byte again on that path.
#[cfg(feature = "decoding")]
fn parse_logical(encoding_byte: u8) -> MltResult<LogicalCombination> {
    LogicalCombination::try_from(encoding_byte & LOGICAL_MASK).or_else(|_| {
        let primary = LogicalTechnique::parse(encoding_byte & LOGICAL1_MASK)?;
        let secondary = LogicalTechnique::parse((encoding_byte & LOGICAL2_MASK) << LOGICAL2_SHIFT)?;
        Err(MltError::InvalidLogicalEncodings(primary, secondary))
    })
}

/// Read the physical field of the encoding byte, v1 coding `FastPFor` as 256-value big-endian blocks.
#[cfg(feature = "decoding")]
fn parse_physical(encoding_byte: u8) -> MltResult<PhysicalEncoding> {
    Ok(match PhysicalField::parse(encoding_byte)? {
        PhysicalField::None => PhysicalEncoding::None,
        PhysicalField::FastPFor256 => PhysicalEncoding::FastPFor(FastPForKind::Block256Be),
        PhysicalField::VarInt => PhysicalEncoding::VarInt,
    })
}

/// Assemble the encoding byte from its logical and physical fields.
#[cfg(feature = "simple-encoding")]
fn encoding_byte(logical: LogicalCombination, physical: PhysicalEncoding) -> MltResult<u8> {
    let field = match physical {
        PhysicalEncoding::None => PhysicalField::None,
        PhysicalEncoding::FastPFor(FastPForKind::Block256Be) => PhysicalField::FastPFor256,
        PhysicalEncoding::VarInt => PhysicalField::VarInt,
        #[cfg(feature = "unstable-v2")]
        PhysicalEncoding::FastPFor(FastPForKind::Block128Le) => {
            return Err(MltError::UnsupportedPhysicalEncodingForType(
                physical,
                "v1, whose FastPFor streams are 256-value big-endian blocks",
            ));
        }
        #[cfg(feature = "unstable-v2")]
        PhysicalEncoding::BitPacked => {
            return Err(MltError::UnsupportedPhysicalEncodingForType(
                physical,
                "v1, which has no bit-packed streams",
            ));
        }
    };
    Ok(logical as u8 | field as u8)
}

/// Parse the v1 `stream_type` byte: category in the high nibble, subtype in the low nibble.
#[cfg(feature = "decoding")]
fn stream_type_from_byte(value: u8) -> Option<StreamType> {
    let category = CategoryField::try_from(value & CATEGORY_MASK).ok()?;
    let subtype = value & SUBTYPE_MASK;
    // when fuzzing, we cannot have ignored bits, to preserve roundtrip-ability
    #[cfg(fuzzing)]
    if category == CategoryField::Present && subtype != 0 {
        return None;
    }
    Some(match category {
        CategoryField::Present => StreamType::Present,
        CategoryField::Data => StreamType::Data(DictionaryType::try_from(subtype).ok()?),
        CategoryField::Offset => StreamType::Offset(OffsetType::try_from(subtype).ok()?),
        CategoryField::Length => StreamType::Length(LengthType::try_from(subtype).ok()?),
    })
}

/// Serialize to the v1 `stream_type` byte.
#[cfg(feature = "simple-encoding")]
fn stream_type_to_byte(stream_type: StreamType) -> u8 {
    let (category, subtype) = match stream_type {
        StreamType::Present => (CategoryField::Present, 0),
        StreamType::Data(i) => (CategoryField::Data, i as u8),
        StreamType::Offset(i) => (CategoryField::Offset, i as u8),
        StreamType::Length(i) => (CategoryField::Length, i as u8),
    };
    debug_assert!(
        subtype <= SUBTYPE_MASK,
        "secondary types should not exceed 4 bit"
    );
    category as u8 | subtype
}

/// The kind of values a v1 stream holds.
/// The stream type byte fixes it for everything but a column's data stream, where the caller's column type decides.
#[cfg(feature = "decoding")]
fn kind_of(stream_type: StreamType, hint: ValueKind) -> ValueKind {
    match stream_type {
        StreamType::Present => ValueKind::Bool,
        StreamType::Data(DictionaryType::Vertex | DictionaryType::Morton) => ValueKind::Vertex,
        StreamType::Offset(_) | StreamType::Length(_) => ValueKind::Int,
        StreamType::Data(_) => hint,
    }
}

/// Parse the metadata portion of a v1 stream header (everything before the payload).
///
/// If `is_bool` is true, compute RLE parameters for boolean streams automatically
/// instead of reading them from the input.
///
/// Returns the stream metadata, the size of the payload in bytes, and an upper-bound
/// estimate of decoded bytes (`num_values * 8`) for the caller to reserve once the payload is checked.
/// RLE uses `num_rle_values * 8` since that is the actual expanded count.
#[cfg(feature = "decoding")]
pub(crate) fn parse_stream_meta(
    input: &[u8],
    hint: ValueKind,
    is_bool: bool,
) -> MltRefResult<'_, (StreamMeta, u32, u32)> {
    use LogicalCombination as LC;

    let (input, st_byte) = parse_u8(input)?;
    #[expect(
        clippy::unnecessary_lazy_evaluations,
        reason = "an eager error is dropped on every success"
    )]
    let stream_type = stream_type_from_byte(st_byte).ok_or_else(|| ParsingStreamType(st_byte))?;
    let kind = kind_of(stream_type, hint);

    let (input, val) = parse_u8(input)?;
    let logical = parse_logical(val)?;
    let physical_encoding = parse_physical(val)?;

    let (input, num_values) = parse_varint::<u32>(input)?;
    let (input, byte_length) = parse_varint::<u32>(input)?;

    let mut input = input;
    let decoded_bytes;
    let not_in_kind = || MltError::LogicalEncodingNotInKind(logical, kind);
    let logical_encoding = match logical {
        LC::None | LC::Delta | LC::ComponentwiseDelta => {
            // Decoded memory upper bound: worst case u64 = 8 bytes per value
            decoded_bytes = num_values.saturating_mul(8);
            match (kind, logical) {
                (ValueKind::Int, LC::None) => LogicalEncoding::Int(IntLogical::None),
                (ValueKind::Int, LC::Delta) => LogicalEncoding::Int(IntLogical::Delta),
                (ValueKind::Bool, LC::None) => LogicalEncoding::Bool(BoolLogical::None),
                (ValueKind::Float, LC::None) => LogicalEncoding::Float(FloatLogical::None),
                (ValueKind::Vertex, LC::None) => LogicalEncoding::Vertex(VertexLogical::None),
                (ValueKind::Vertex, LC::Delta) => LogicalEncoding::Vertex(VertexLogical::Delta),
                (ValueKind::Vertex, LC::ComponentwiseDelta) => {
                    LogicalEncoding::Vertex(VertexLogical::ComponentwiseDelta)
                }
                _ => return Err(not_in_kind()),
            }
        }
        LC::Rle | LC::DeltaRle => {
            let runs;
            let num_rle_values;
            if is_bool {
                runs = num_values.div_ceil(8);
                num_rle_values = byte_length;
            } else {
                (input, runs) = parse_varint::<u32>(input)?;
                (input, num_rle_values) = parse_varint::<u32>(input)?;
            }
            // Decoded memory (worst case: u64 = 8 bytes per value)
            decoded_bytes = num_rle_values.saturating_mul(8);
            let rle = RleMeta::Split {
                runs,
                num_rle_values,
            };
            match (kind, logical) {
                (ValueKind::Int, LC::Rle) => LogicalEncoding::Int(IntLogical::Rle(rle)),
                (ValueKind::Int, LC::DeltaRle) => LogicalEncoding::Int(IntLogical::DeltaRle(rle)),
                (ValueKind::Bool, LC::Rle) => LogicalEncoding::Bool(BoolLogical::ByteRle(rle)),
                _ => return Err(not_in_kind()),
            }
        }
        LC::MortonDelta => {
            // Decoded memory upper bound: worst case u64 = 8 bytes per value
            decoded_bytes = num_values.saturating_mul(8);
            let bits;
            let shift;
            (input, bits) = parse_varint::<u32>(input)?;
            (input, shift) = parse_varint::<u32>(input)?;
            let morton = Morton::new(bits, shift)?;
            if kind != ValueKind::Vertex {
                return Err(not_in_kind());
            }
            LogicalEncoding::Vertex(VertexLogical::MortonDelta(morton))
        }
    };

    let morton_codes = matches!(
        logical_encoding,
        LogicalEncoding::Vertex(VertexLogical::MortonDelta(_))
    );
    if stream_type == StreamType::Data(DictionaryType::Morton) && !morton_codes {
        return Err(MltError::MortonStreamNotMortonDelta(logical_encoding));
    }
    if stream_type != StreamType::Data(DictionaryType::Morton) && morton_codes {
        return Err(MltError::MortonDeltaOutsideMortonStream(stream_type));
    }

    // The v1 wire counts words, which a vertex stream holds in memory as vertices.
    let per_value = logical_encoding.words_per_value();
    if !num_values.is_multiple_of(per_value) {
        return Err(MltError::PartialVertex(num_values, per_value));
    }
    let meta = StreamMeta::new(
        stream_type,
        IntEncoding::new(logical_encoding, physical_encoding),
        num_values / per_value,
    );
    Ok((input, (meta, byte_length, decoded_bytes)))
}

/// Serialize a v1 stream header for `meta`.
///
/// If `is_bool` is true, the RLE `runs` / `num_rle_values` varints are omitted
/// (the reader derives them from context, as boolean streams always do).
#[cfg(feature = "simple-encoding")]
pub(crate) fn write_stream_meta<W: io::Write>(
    meta: &StreamMeta,
    writer: &mut W,
    is_bool: bool,
    byte_length: u32,
) -> MltResult<()> {
    use BoolLogical as BL;
    use FloatLogical as FL;
    use IntLogical as IL;
    use LogicalCombination as LC;
    use LogicalEncoding as LE;
    use VertexLogical as VL;

    writer.write_u8(stream_type_to_byte(meta.stream_type))?;
    let logical = match meta.encoding.logical {
        LE::Int(IL::None) | LE::Bool(BL::None) | LE::Float(FL::None) | LE::Vertex(VL::None) => {
            LC::None
        }
        LE::Int(IL::Delta) | LE::Vertex(VL::Delta) => LC::Delta,
        LE::Int(IL::Rle(_)) | LE::Bool(BL::ByteRle(_)) => LC::Rle,
        LE::Int(IL::DeltaRle(_)) => LC::DeltaRle,
        LE::Vertex(VL::ComponentwiseDelta) => LC::ComponentwiseDelta,
        LE::Vertex(VL::MortonDelta(_)) => LC::MortonDelta,
        LE::Float(FL::Alp(_)) => {
            return Err(UnsupportedLogicalEncoding(
                meta.encoding.logical,
                "v1, whose float columns are stored raw",
            ));
        }
        #[cfg(feature = "unstable-v2")]
        LE::Vertex(VL::PredictedXyz(..)) => {
            return Err(UnsupportedLogicalEncoding(
                meta.encoding.logical,
                "v1, whose vertices are (x, y) pairs",
            ));
        }
        #[cfg(feature = "unstable-v2")]
        LE::Vertex(VL::MortonDelta02(_)) => {
            return Err(UnsupportedLogicalEncoding(
                meta.encoding.logical,
                "v1, whose Morton dictionary stores its bits",
            ));
        }
        LE::Int(IL::Delta2) => {
            return Err(UnsupportedLogicalEncoding(
                meta.encoding.logical,
                "v1, which has no second-order deltas",
            ));
        }
        #[cfg(feature = "unstable-v2")]
        LE::Vertex(VL::Predicted(_)) => {
            return Err(UnsupportedLogicalEncoding(
                meta.encoding.logical,
                "v1, which has no predicted vertices",
            ));
        }
        LE::Bool(BL::SelfDelimitedByteRle) => {
            return Err(UnsupportedLogicalEncoding(
                meta.encoding.logical,
                "v1, whose byte-RLE bool streams carry header counts",
            ));
        }
    };
    writer.write_u8(encoding_byte(logical, meta.encoding.physical)?)?;
    writer.write_varint(meta.num_words()?)?;
    writer.write_varint(byte_length)?;

    // some encoding have settings inside them
    match meta.encoding.logical {
        // v1 always uses the Split layout; interleaved is a v2-only concern.
        LE::Int(
            IL::Rle(RleMeta::Split {
                runs,
                num_rle_values,
            })
            | IL::DeltaRle(RleMeta::Split {
                runs,
                num_rle_values,
            }),
        )
        | LE::Bool(BL::ByteRle(RleMeta::Split {
            runs,
            num_rle_values,
        })) => {
            if !is_bool {
                writer.write_varint(runs)?;
                writer.write_varint(num_rle_values)?;
            }
        }
        #[cfg(feature = "unstable-v2")]
        LE::Int(
            IL::Rle(RleMeta::Interleaved { .. }) | IL::DeltaRle(RleMeta::Interleaved { .. }),
        )
        | LE::Bool(BL::ByteRle(RleMeta::Interleaved { .. })) => {
            return Err(UnsupportedLogicalEncoding(
                meta.encoding.logical,
                "v1 stream header codec requires the Split RLE layout",
            ));
        }
        LE::Vertex(VL::MortonDelta(m)) => {
            writer.write_varint(m.bits)?;
            writer.write_varint(m.shift)?;
        }
        LE::Int(IL::None | IL::Delta)
        | LE::Bool(BL::None)
        | LE::Float(_)
        | LE::Vertex(VL::None | VL::Delta | VL::ComponentwiseDelta) => {}
        // Rejected before the header is written.
        #[cfg(feature = "unstable-v2")]
        LE::Vertex(VL::Predicted(_) | VL::PredictedXyz(..) | VL::MortonDelta02(_)) => {}
        LE::Int(IL::Delta2) => {}
        LE::Bool(BL::SelfDelimitedByteRle) => {}
    }
    Ok(())
}

/// Parse one v1 stream (header + data), whose data stream holds `hint` values.
#[cfg(feature = "decoding")]
pub(crate) fn parse_stream<'a>(
    input: &'a [u8],
    hint: ValueKind,
    parser: &mut Parser,
) -> MltRefResult<'a, RawStream<'a>> {
    parse_stream_internal(input, hint, false, parser)
}

/// Parse `count` consecutive v1 streams, whose data streams hold `hint` values.
#[cfg(feature = "decoding")]
pub(crate) fn parse_multiple_streams<'a>(
    mut input: &'a [u8],
    count: usize,
    hint: ValueKind,
    parser: &mut Parser,
) -> MltRefResult<'a, Vec<RawStream<'a>>> {
    let mut result = Vec::with_capacity(count);
    for _ in 0..count {
        let stream;
        (input, stream) = parse_stream_internal(input, hint, false, parser)?;
        result.push(stream);
    }
    Ok((input, result))
}

/// Parse one v1 boolean stream (header + data), deriving RLE parameters from context.
#[cfg(feature = "decoding")]
pub(crate) fn parse_bool_stream<'a>(
    input: &'a [u8],
    parser: &mut Parser,
) -> MltRefResult<'a, RawStream<'a>> {
    parse_stream_internal(input, ValueKind::Bool, true, parser)
}

/// Parse stream from the input.
/// If `is_bool` is true, compute RLE parameters for boolean streams
/// automatically instead of reading them from the input.
/// For RLE streams with `VarInt` data, validates that run lengths sum to `num_rle_values`.
#[cfg(feature = "decoding")]
fn parse_stream_internal<'a>(
    input: &'a [u8],
    hint: ValueKind,
    is_bool: bool,
    parser: &mut Parser,
) -> MltRefResult<'a, RawStream<'a>> {
    let (input, (stream, decoded_bytes)) = parse_stream_unreserved(input, hint, is_bool)?;
    parser.reserve(decoded_bytes)?;
    Ok((input, stream))
}

/// Parse and check one v1 stream, handing back the decoded bytes it needs reserved.
#[cfg(feature = "decoding")]
pub(crate) fn parse_stream_unreserved(
    input: &[u8],
    hint: ValueKind,
    is_bool: bool,
) -> MltRefResult<'_, (RawStream<'_>, u32)> {
    use IntLogical as IL;
    use LogicalEncoding as LE;
    use PhysicalEncoding as PD;

    let (input, (meta, byte_length, decoded_bytes)) = parse_stream_meta(input, hint, is_bool)?;
    let (input, data) = take(input, byte_length)?;
    meta.encoding.check_count(meta.num_values, data)?;

    // For RLE with VarInt physical encoding, validate stream: run lengths must sum to num_rle_values.
    // v1 parsing only ever produces the Split layout.
    if let LE::Int(
        IL::Rle(RleMeta::Split {
            runs,
            num_rle_values,
        })
        | IL::DeltaRle(RleMeta::Split {
            runs,
            num_rle_values,
        }),
    ) = meta.encoding.logical
        && matches!(meta.encoding.physical, PD::VarInt)
        && !is_bool
    {
        validate_rle_varint_stream(data, runs, num_rle_values)?;
    }

    Ok((input, (RawStream::new(meta, data), decoded_bytes)))
}

/// Validate RLE stream data: first `runs` varints must sum to `num_rle_values`.
#[cfg(feature = "decoding")]
fn validate_rle_varint_stream(data: &[u8], runs: u32, num_rle_values: u32) -> MltResult<()> {
    let mut rest = data;
    let mut sum: u64 = 0;
    for _ in 0..runs {
        let (next, len) = parse_varint::<u32>(rest)?;
        rest = next;
        sum = sum.checked_add(len.into()).or_overflow()?;
    }
    if sum != u64::from(num_rle_values) {
        let sum_usize = usize::try_from(sum).map_err(|_| MltError::IntegerOverflow)?;
        fail_if_invalid_stream_size(sum_usize, num_rle_values.into_usize())?;
    }
    Ok(())
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use rstest::rstest;

    use super::*;
    use crate::test_helpers::parser;

    const DATA: StreamType = StreamType::Data(DictionaryType::None);
    const VERTEX: StreamType = StreamType::Data(DictionaryType::Vertex);

    /// Place two techniques into the logical fields of the encoding byte.
    fn logical_bits(primary: LogicalTechnique, secondary: LogicalTechnique) -> u8 {
        primary as u8 | ((secondary as u8) >> LOGICAL2_SHIFT)
    }

    fn meta(
        stream_type: StreamType,
        logical: LogicalEncoding,
        physical: PhysicalEncoding,
        num: u32,
    ) -> StreamMeta {
        StreamMeta::new(stream_type, IntEncoding::new(logical, physical), num)
    }

    #[rstest]
    #[case::none_varint(
        meta(
            DATA,
            LogicalEncoding::Int(IntLogical::None),
            PhysicalEncoding::VarInt,
            5
        ),
        0x02
    )]
    #[case::none_raw(
        meta(
            DATA,
            LogicalEncoding::Int(IntLogical::None),
            PhysicalEncoding::None,
            5
        ),
        0x00
    )]
    #[case::delta(
        meta(
            DATA,
            LogicalEncoding::Int(IntLogical::Delta),
            PhysicalEncoding::VarInt,
            5
        ),
        0x22
    )]
    #[case::cw_delta(
        meta(
            VERTEX,
            LogicalEncoding::Vertex(VertexLogical::ComponentwiseDelta),
            PhysicalEncoding::VarInt,
            5
        ),
        0x42
    )]
    fn encoding_byte_values(#[case] meta: StreamMeta, #[case] expected: u8) {
        let mut buf = Vec::new();
        write_stream_meta(&meta, &mut buf, false, 0).unwrap();
        assert_eq!(buf[1], expected);
    }

    #[rstest]
    #[case::none_varint(meta(
        DATA,
        LogicalEncoding::Int(IntLogical::None),
        PhysicalEncoding::VarInt,
        5
    ))]
    #[case::none_raw(meta(
        DATA,
        LogicalEncoding::Int(IntLogical::None),
        PhysicalEncoding::None,
        5
    ))]
    #[case::delta(meta(
        DATA,
        LogicalEncoding::Int(IntLogical::Delta),
        PhysicalEncoding::VarInt,
        5
    ))]
    #[case::cw_delta(meta(
        VERTEX,
        LogicalEncoding::Vertex(VertexLogical::ComponentwiseDelta),
        PhysicalEncoding::VarInt,
        5
    ))]
    #[case::bool_raw(meta(
        DATA,
        LogicalEncoding::Bool(BoolLogical::None),
        PhysicalEncoding::None,
        5
    ))]
    #[case::vertex_raw(meta(
        VERTEX,
        LogicalEncoding::Vertex(VertexLogical::None),
        PhysicalEncoding::VarInt,
        5
    ))]
    #[case::vertex_delta(meta(
        VERTEX,
        LogicalEncoding::Vertex(VertexLogical::Delta),
        PhysicalEncoding::VarInt,
        5
    ))]
    #[case::morton_delta(meta(
        StreamType::Data(DictionaryType::Morton),
        LogicalEncoding::Vertex(VertexLogical::MortonDelta(Morton::new(4, 0).unwrap())),
        PhysicalEncoding::VarInt,
        5
    ))]
    fn header_roundtrip(#[case] meta: StreamMeta) {
        let payload = [1_u8; 16];
        let mut buf = Vec::new();
        let byte_length = u32::try_from(payload.len()).unwrap();
        write_stream_meta(&meta, &mut buf, false, byte_length).unwrap();
        buf.extend_from_slice(&payload);

        let hint = meta.encoding.logical.kind();
        let (rest, stream) = parse_stream(&buf, hint, &mut parser()).unwrap();
        assert_eq!(rest, b"");
        assert_eq!(stream.meta, meta);
        assert_eq!(stream.data, payload);
    }

    #[rstest]
    #[case::cw_delta_on_an_int_column(LogicalCombination::ComponentwiseDelta, ValueKind::Int)]
    #[case::delta_on_a_float_column(LogicalCombination::Delta, ValueKind::Float)]
    #[case::morton_on_an_int_column(LogicalCombination::MortonDelta, ValueKind::Int)]
    #[case::rle_on_a_vertex_column(LogicalCombination::Rle, ValueKind::Vertex)]
    fn rejects_an_encoding_the_kind_does_not_have(
        #[case] logical: LogicalCombination,
        #[case] hint: ValueKind,
    ) {
        let buf = [stream_type_to_byte(DATA), logical as u8, 0, 0, 0, 0];
        let err = parse_stream(&buf, hint, &mut parser()).unwrap_err();
        assert!(matches!(err, MltError::LogicalEncodingNotInKind(_, _)));
    }

    #[rstest]
    #[case::rle(true)]
    #[case::delta_rle(false)]
    fn rle_header_roundtrip(#[case] plain_rle: bool) {
        let run_lengths = [2_u8, 3];
        let values = [10_u8, 20];
        let rle = RleMeta::Split {
            runs: u32::try_from(run_lengths.len()).unwrap(),
            num_rle_values: u32::from(run_lengths.iter().sum::<u8>()),
        };
        let logical = if plain_rle {
            LogicalEncoding::Int(IntLogical::Rle(rle))
        } else {
            LogicalEncoding::Int(IntLogical::DeltaRle(rle))
        };
        let meta = meta(
            DATA,
            logical,
            PhysicalEncoding::VarInt,
            u32::try_from(run_lengths.len() + values.len()).unwrap(),
        );
        let payload = [run_lengths, values].concat();
        let mut buf = Vec::new();
        let byte_length = u32::try_from(payload.len()).unwrap();
        write_stream_meta(&meta, &mut buf, false, byte_length).unwrap();
        buf.extend_from_slice(&payload);

        let (rest, stream) = parse_stream(&buf, ValueKind::Int, &mut parser()).unwrap();
        assert_eq!(rest, b"");
        assert_eq!(stream.meta, meta);
        assert_eq!(stream.data, payload);
    }

    #[rstest]
    #[case::none(
        LogicalCombination::None,
        LogicalTechnique::None,
        LogicalTechnique::None
    )]
    #[case::delta(
        LogicalCombination::Delta,
        LogicalTechnique::Delta,
        LogicalTechnique::None
    )]
    #[case::delta_rle(
        LogicalCombination::DeltaRle,
        LogicalTechnique::Delta,
        LogicalTechnique::Rle
    )]
    #[case::cw_delta(
        LogicalCombination::ComponentwiseDelta,
        LogicalTechnique::ComponentwiseDelta,
        LogicalTechnique::None
    )]
    #[case::rle(LogicalCombination::Rle, LogicalTechnique::Rle, LogicalTechnique::None)]
    #[case::morton_delta(
        LogicalCombination::MortonDelta,
        LogicalTechnique::Morton,
        LogicalTechnique::Delta
    )]
    fn combination_holds_both_field_bits(
        #[case] combination: LogicalCombination,
        #[case] primary: LogicalTechnique,
        #[case] secondary: LogicalTechnique,
    ) {
        assert_eq!(combination as u8, logical_bits(primary, secondary));
    }

    #[rstest]
    #[case::delta2(
        LogicalEncoding::Int(IntLogical::Delta2),
        "unsupported logical encoding Int(Delta2) for v1, which has no second-order deltas"
    )]
    #[case::self_delimited_byte_rle(
        LogicalEncoding::Bool(BoolLogical::SelfDelimitedByteRle),
        "unsupported logical encoding Bool(SelfDelimitedByteRle) for v1, whose byte-RLE bool streams carry header counts"
    )]
    fn write_rejects_a_v2_logical_encoding(
        #[case] logical: LogicalEncoding,
        #[case] expected: &str,
    ) {
        let meta = meta(DATA, logical, PhysicalEncoding::VarInt, 4);
        let err = write_stream_meta(&meta, &mut Vec::new(), false, 0).unwrap_err();
        assert_eq!(err.to_string(), expected);
    }

    #[cfg(feature = "unstable-v2")]
    #[rstest]
    #[case::fastpfor_128le(
        PhysicalEncoding::FastPFor(FastPForKind::Block128Le),
        "unsupported physical encoding: FastPFor(Block128Le) for v1, whose FastPFor streams are 256-value big-endian blocks"
    )]
    #[case::bit_packed(
        PhysicalEncoding::BitPacked,
        "unsupported physical encoding: BitPacked for v1, which has no bit-packed streams"
    )]
    fn write_rejects_a_v2_physical_encoding(
        #[case] physical: PhysicalEncoding,
        #[case] expected: &str,
    ) {
        let meta = meta(DATA, LogicalEncoding::Int(IntLogical::None), physical, 5);
        let err = write_stream_meta(&meta, &mut Vec::new(), false, 0).unwrap_err();
        assert_eq!(err.to_string(), expected);
    }

    #[test]
    fn a_vertex_stream_of_an_odd_word_count_is_rejected() {
        let buf = [
            stream_type_to_byte(VERTEX),
            LogicalCombination::ComponentwiseDelta as u8,
            5,
            0,
        ];
        let err = parse_stream(&buf, ValueKind::Vertex, &mut parser()).unwrap_err();
        insta::assert_snapshot!(err, @"a vertex stream of 5 words does not hold whole vertices of 2 words");
    }

    #[test]
    fn rle_runs_that_miss_their_total_are_rejected() {
        let payload = [2_u8, 3, 10, 20];
        let buf = [
            [
                stream_type_to_byte(DATA),
                LogicalCombination::Rle as u8 | PhysicalField::VarInt as u8,
                4,
                4,
                2,
                6,
            ]
            .as_slice(),
            &payload,
        ]
        .concat();
        let err = parse_stream(&buf, ValueKind::Int, &mut parser()).unwrap_err();
        insta::assert_snapshot!(err, @"decodable stream size expected 6, got 5");
    }

    #[cfg(feature = "unstable-v2")]
    #[rstest]
    #[case::rle(true)]
    #[case::delta_rle(false)]
    fn write_rejects_interleaved_rle(#[case] plain_rle: bool) {
        let rle = RleMeta::Interleaved { num_rle_values: 5 };
        let logical = if plain_rle {
            LogicalEncoding::Int(IntLogical::Rle(rle))
        } else {
            LogicalEncoding::Int(IntLogical::DeltaRle(rle))
        };
        let meta = meta(DATA, logical, PhysicalEncoding::VarInt, 4);
        let mut buf = Vec::new();
        let err = write_stream_meta(&meta, &mut buf, false, 4).unwrap_err();
        assert!(matches!(err, UnsupportedLogicalEncoding(_, _)));
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn write_rejects_predicted_vertices() {
        let header = crate::codecs::predicted::Header::from_bits(0).unwrap();
        let logical = LogicalEncoding::Vertex(VertexLogical::Predicted(header));
        let meta = meta(VERTEX, logical, PhysicalEncoding::None, 2);
        let err = write_stream_meta(&meta, &mut Vec::new(), false, 4).unwrap_err();
        insta::assert_snapshot!(err, @"unsupported logical encoding Vertex(Predicted(Header { guesses: Guesses { start: Previous, line: Previous }, sharing: Sharing { copies: false, line_references: false }, run_aligned: false })) for v1, which has no predicted vertices");
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn write_rejects_xyz_vertices() {
        let step = crate::tile::ZStep::new(0).unwrap().into();
        let header = crate::codecs::predicted::Header::from_bits(0).unwrap();
        let logical = LogicalEncoding::Vertex(VertexLogical::PredictedXyz(step, header));
        let meta = meta(VERTEX, logical, PhysicalEncoding::None, 3);
        let err = write_stream_meta(&meta, &mut Vec::new(), false, 4).unwrap_err();
        insta::assert_snapshot!(err, @"unsupported logical encoding Vertex(PredictedXyz(ZAxis { step: ZStep(0), mode: Absolute }, Header { guesses: Guesses { start: Previous, line: Previous }, sharing: Sharing { copies: false, line_references: false }, run_aligned: false })) for v1, whose vertices are (x, y) pairs");
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn write_rejects_a_morton_grid_without_bits() {
        let morton = crate::decoder::Morton02::new(0).unwrap();
        let logical = LogicalEncoding::Vertex(VertexLogical::MortonDelta02(morton));
        let morton_dict = StreamType::Data(DictionaryType::Morton);
        let meta = meta(morton_dict, logical, PhysicalEncoding::VarInt, 1);
        let err = write_stream_meta(&meta, &mut Vec::new(), false, 1).unwrap_err();
        insta::assert_snapshot!(err, @"unsupported logical encoding Vertex(MortonDelta02(Morton02 { shift: 0 })) for v1, whose Morton dictionary stores its bits");
    }

    #[rstest]
    #[case::cw_delta_rle(LogicalTechnique::ComponentwiseDelta, LogicalTechnique::Rle)]
    #[case::plain_morton(LogicalTechnique::Morton, LogicalTechnique::None)]
    #[case::morton_rle(LogicalTechnique::Morton, LogicalTechnique::Rle)]
    fn rejects_invalid_logical_combination(
        #[case] primary: LogicalTechnique,
        #[case] secondary: LogicalTechnique,
    ) {
        let enc_byte = logical_bits(primary, secondary);
        let buf = [0u8, enc_byte, 0, 0];
        let err = parse_stream(&buf, ValueKind::Vertex, &mut parser()).unwrap_err();
        assert!(matches!(err, MltError::InvalidLogicalEncodings(_, _)));
    }
}
