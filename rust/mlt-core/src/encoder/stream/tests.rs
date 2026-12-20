#[cfg(feature = "unstable-v2")]
use num_traits::AsPrimitive;
use proptest::prelude::*;
use rstest::rstest;

use crate::MltError;
#[cfg(feature = "unstable-v2")]
use crate::decoder::DataType02;
#[cfg(feature = "unstable-v2")]
use crate::decoder::stream::decode::DecodeByte;
use crate::decoder::stream::header01;
#[cfg(feature = "unstable-v2")]
use crate::decoder::stream::header02::{self, Count02, StreamCtx02};
use crate::decoder::{
    BoolLogical, DictionaryType, FastPForKind, IntEncoding, IntLogical, LengthType,
    LogicalEncoding, LogicalValue, Morton, OffsetType, PhysicalEncoding, RawStream, RleMeta,
    StreamMeta, StreamType, ValueKind, VertexLogical,
};
#[cfg(feature = "unstable-v2")]
use crate::encoder::WireVersion;
use crate::encoder::model::StreamCtx;
#[cfg(feature = "unstable-v2")]
use crate::encoder::write::ByteValue;
use crate::encoder::{
    Codecs, EncodedStream, Encoder, EncoderConfig, ExplicitEncoder, IntEncoder, Network,
    PhysicalEncoder, Profile,
};
use crate::test_helpers::{assert_empty, dec, parser};
use crate::utils::BinarySerializer as _;

fn roundtrip_stream<'a>(buffer: &'a mut Vec<u8>, stream: &EncodedStream) -> RawStream<'a> {
    buffer.clear();
    buffer.write_stream(stream).unwrap();
    let hint = stream.meta.encoding.logical.kind();
    assert_empty(header01::parse_stream(buffer, hint, &mut parser()))
}

fn roundtrip_stream_u32s(wire: &[u8]) -> Vec<u32> {
    let parsed_stream = assert_empty(header01::parse_stream(wire, ValueKind::Int, &mut parser()));

    let mut decoder = dec();
    let values = parsed_stream.decode_ints::<u32>(&mut decoder).unwrap();
    if !values.is_empty() {
        assert!(
            decoder.consumed() > 0,
            "decoder should consume bytes after decode"
        );
    }
    values
}

fn make_logical_val(logical_encoding: LogicalEncoding, num_values: usize) -> LogicalValue {
    let stream_type = match logical_encoding.kind() {
        ValueKind::Vertex => StreamType::Data(DictionaryType::Vertex),
        ValueKind::Int | ValueKind::Bool | ValueKind::Float => {
            StreamType::Data(DictionaryType::None)
        }
    };
    LogicalValue::new(
        StreamMeta::new2(
            stream_type,
            logical_encoding,
            PhysicalEncoding::VarInt,
            num_values,
        )
        .unwrap(),
    )
}

/// Test case for stream decoding tests
#[derive(Debug)]
struct StreamTestCase {
    meta: StreamMeta,
    data: &'static [u8],
    /// Expected contents of the physical decode buffer after `decode_bits::<u32>`.
    expected_u32_logical_value: Option<Vec<u32>>,
}

/// Generator function that creates a set of test cases for stream decoding
fn generate_stream_test_cases() -> Vec<StreamTestCase> {
    vec![
        // Basic VarInt test case
        StreamTestCase {
            meta: StreamMeta::new(
                StreamType::Data(DictionaryType::None),
                IntEncoding::new(
                    LogicalEncoding::Int(IntLogical::None),
                    PhysicalEncoding::VarInt,
                ),
                4,
            ),
            data: &[0x04, 0x03, 0x02, 0x01],
            expected_u32_logical_value: Some(vec![4, 3, 2, 1]),
        },
        // Basic Encoded test case
        StreamTestCase {
            meta: StreamMeta::new(
                StreamType::Data(DictionaryType::None),
                IntEncoding::none(ValueKind::Int),
                1,
            ),
            data: &[0x04, 0x03, 0x02, 0x01],
            expected_u32_logical_value: Some(vec![0x0102_0304]),
        },
    ]
}

fn create_stream_from_test_case(test_case: &StreamTestCase) -> RawStream<'_> {
    RawStream::new(test_case.meta, test_case.data)
}

#[test]
fn test_decode_bits_u32() {
    let test_cases = generate_stream_test_cases();

    for test_case in test_cases {
        if let Some(expected_buf) = &test_case.expected_u32_logical_value {
            let stream = create_stream_from_test_case(&test_case);
            let mut buf = Vec::new();
            stream
                .decode_bits::<u32>(&mut buf, &mut dec())
                .expect("Should successfully decode u32 values");
            assert_eq!(
                &buf, expected_buf,
                "Should produce decoded u32 values correctly"
            );
        }
    }
}

#[rstest]
// ZigZag pairs: [(0,0),(2,4),(2,4)] -> [(0,0),(1,2),(1,2)]
// Delta: [(0,0),(1,2),(1,2)] -> [(0,0),(1,2),(2,4)]
#[case::componentwise_delta(LogicalEncoding::Vertex(VertexLogical::ComponentwiseDelta), vec![0u32, 0, 2, 4, 2, 4], vec![0i32, 0, 1, 2, 2, 4]
)]
// ZigZag: [0,1,2,1,2] -> [0,-1,1,-1,1]
// Delta: [0,-1,1,-1,1] -> [0,-1,0,-1,0]
#[case::delta(LogicalEncoding::Int(IntLogical::Delta), vec![0u32, 1, 2, 1, 2], vec![0i32, -1, 0, -1, 0])]
// RLE: [3,2] [0,2] -> [0,0,0,2,2]
// ZigZag: [0,0,0,2,2] -> [0,0,0,1,1]
// Delta: [0,0,0,1,1] -> [0,0,0,1,2]
#[case::delta_rle(LogicalEncoding::Int(IntLogical::DeltaRle(RleMeta::Split { runs: 2, num_rle_values: 5 })), vec![3u32, 2, 0, 2], vec![0i32, 0, 0, 1, 2]
)]
#[case::delta_empty(LogicalEncoding::Int(IntLogical::Delta), vec![], vec![])]
fn test_decode_i32(
    #[case] logical_encoding: LogicalEncoding,
    #[case] input_data: Vec<u32>,
    #[case] expected: Vec<i32>,
) {
    let result =
        make_logical_val(logical_encoding, input_data.len()).decode_i32(&input_data, &mut dec());
    assert!(result.is_ok(), "should decode successfully");
    assert_eq!(result.unwrap(), expected, "should match expected output");
}

#[rstest]
#[case::empty(LogicalEncoding::Int(IntLogical::None), vec![], vec![])]
#[case::new_encoded(LogicalEncoding::Int(IntLogical::None), vec![10u32, 20, 30, 40], vec![10u32, 20, 30, 40])]
#[case::rle(LogicalEncoding::Int(IntLogical::Rle(RleMeta::Split { runs: 3, num_rle_values: 6 })), vec![3u32, 2, 1, 10, 20, 30], vec![10u32, 10, 10, 20, 20, 30]
)]
// ZigZag: [0,2,2,2,2] -> [0,1,1,1,1]
// Delta: [0,1,1,1,1] -> [0,1,2,3,4]
#[case::delta(LogicalEncoding::Int(IntLogical::Delta), vec![0u32, 2, 2, 2, 2], vec![0u32, 1, 2, 3, 4])]
fn test_decode_u32(
    #[case] logical_encoding: LogicalEncoding,
    #[case] input_data: Vec<u32>,
    #[case] expected: Vec<u32>,
) {
    let result =
        make_logical_val(logical_encoding, input_data.len()).decode_u32(&input_data, &mut dec());
    assert!(result.is_ok(), "should decode successfully");
    assert_eq!(result.unwrap(), expected, "should match expected output");
}

#[rstest]
#[case::basic(vec![1, 2, 3, 4, 5, 100, 1000])]
#[case::large(vec![1_000_000; 256])]
#[case::edge_values(vec![0, 1, 2, 4, 8, 16, 1024, 65535, 1_000_000_000, u32::MAX])]
#[case::empty(vec![])]
fn test_fastpfor_roundtrip(#[case] values: Vec<u32>) {
    let mut enc = Encoder::explicit(ExplicitEncoder::all(IntEncoder::fastpfor()));
    let codecs = &mut Codecs::default();
    let ctx = StreamCtx::prop_data("test");
    codecs.write_int_stream(&values, &ctx, &mut enc).unwrap();
    let decoded_values = roundtrip_stream_u32s(enc.data());
    assert_eq!(decoded_values, values);
}

/// Auto-encode `values` (no explicit override) under `cfg` and return the
/// physical encoding the competition selected.
fn auto_physical(values: &[u32], cfg: EncoderConfig) -> PhysicalEncoding {
    let mut enc = Encoder::new(cfg);
    let codecs = &mut Codecs::default();
    let ctx = StreamCtx::prop_data("test");
    codecs.write_int_stream(values, &ctx, &mut enc).unwrap();
    let parsed = assert_empty(header01::parse_stream(
        enc.data(),
        ValueKind::Int,
        &mut parser(),
    ));
    parsed.meta.encoding.physical
}

#[rstest]
#[case::u32_zero(0u32, PhysicalEncoding::VarInt)]
#[case::u32_small(5u32, PhysicalEncoding::VarInt)]
#[case::u32_two_bytes(1000u32, PhysicalEncoding::VarInt)]
#[case::u32_boundary_lo((1u32 << 28) - 1, PhysicalEncoding::VarInt)]
#[case::u32_boundary_hi(1u32 << 28, PhysicalEncoding::None)]
#[case::u32_max(u32::MAX, PhysicalEncoding::None)]
fn single_value_u32_picks_smaller_physical(
    #[case] v: u32,
    #[case] expected_physical: PhysicalEncoding,
) {
    let mut enc = Encoder::new(EncoderConfig::from_profile(Profile::Native(
        Network::Cellular4G,
    )));
    let codecs = &mut Codecs::default();
    let ctx = StreamCtx::prop_data("test");
    codecs.write_int_stream(&[v], &ctx, &mut enc).unwrap();

    let parsed = assert_empty(header01::parse_stream(
        enc.data(),
        ValueKind::Int,
        &mut parser(),
    ));
    assert_eq!(
        parsed.meta.encoding.logical,
        LogicalEncoding::Int(IntLogical::None)
    );
    assert_eq!(parsed.meta.encoding.physical, expected_physical);
    assert_eq!(parsed.meta.num_values, 1);
    assert_eq!(roundtrip_stream_u32s(enc.data()), vec![v]);
}

#[rstest]
#[case::i32_zero(0i32, PhysicalEncoding::VarInt)]
#[case::i32_neg_one(-1i32, PhysicalEncoding::VarInt)]
#[case::i32_small_neg(-1000i32, PhysicalEncoding::VarInt)]
#[case::i32_large_pos(i32::MAX, PhysicalEncoding::None)]
#[case::i32_large_neg(i32::MIN, PhysicalEncoding::None)]
fn single_value_i32_picks_smaller_physical(
    #[case] v: i32,
    #[case] expected_physical: PhysicalEncoding,
) {
    let mut enc = Encoder::new(EncoderConfig::from_profile(Profile::Native(
        Network::Cellular4G,
    )));
    let codecs = &mut Codecs::default();
    let ctx = StreamCtx::prop_data("test");
    codecs.write_int_stream(&[v], &ctx, &mut enc).unwrap();

    let parsed = assert_empty(header01::parse_stream(
        enc.data(),
        ValueKind::Int,
        &mut parser(),
    ));
    assert_eq!(
        parsed.meta.encoding.logical,
        LogicalEncoding::Int(IntLogical::None)
    );
    assert_eq!(parsed.meta.encoding.physical, expected_physical);
}

/// Regression: `EncoderConfig::allow_fastpfor` must actually gate `FastPFOR` selection in the auto path.
/// Previously the flag was dead - `FastPFOR` was always tried.
#[test]
fn allow_fastpfor_gates_fastpfor_selection() {
    // 12-bit pseudo-random values: not sequential and not run-heavy.
    // FastPFOR bit-packing beats VarInt here, so it wins the competition when allowed.
    let values: Vec<u32> = (0..2000u32)
        .map(|i| i.wrapping_mul(2_654_435_761) % 4096)
        .collect();

    let on = EncoderConfig::from_profile(Profile::Native(Network::Cellular4G)).with_fastpfor(true);
    let off =
        EncoderConfig::from_profile(Profile::Native(Network::Cellular4G)).with_fastpfor(false);

    assert_eq!(
        auto_physical(&values, on),
        PhysicalEncoding::FastPFor(FastPForKind::Block256Be),
        "FastPFOR should win for this data when allow_fastpfor = true"
    );
    assert_ne!(
        auto_physical(&values, off),
        PhysicalEncoding::FastPFor(FastPForKind::Block256Be),
        "allow_fastpfor = false must prevent FastPFOR from being selected"
    );
}

/// Test roundtrip: write -> parse -> equality for stream serialization
#[rstest]
#[case::new_encoded(StreamType::Data(DictionaryType::None), 2, LogicalEncoding::Int(IntLogical::None), PhysicalEncoding::None, vec![0x01, 0x02, 0x03, 0x04, 0x05, 0x06, 0x07, 0x08], false
)]
#[case::new_encoded(StreamType::Data(DictionaryType::Vertex), 2, LogicalEncoding::Vertex(VertexLogical::ComponentwiseDelta), PhysicalEncoding::None, vec![0x00, 0x00, 0x00, 0x00, 0x02, 0x00, 0x00, 0x00], false
)]
#[case::new_encoded(StreamType::Offset(OffsetType::Vertex), 3, LogicalEncoding::Int(IntLogical::None), PhysicalEncoding::None, vec![0x00, 0x00, 0x00, 0x00, 0x04, 0x00, 0x00, 0x00, 0x08, 0x00, 0x00, 0x00], false
)]
#[case::varint(StreamType::Data(DictionaryType::None), 4, LogicalEncoding::Int(IntLogical::None), PhysicalEncoding::VarInt, vec![0x0A, 0x14, 0x1E, 0x28], false
)]
#[case::varint(StreamType::Data(DictionaryType::None), 5, LogicalEncoding::Int(IntLogical::Delta), PhysicalEncoding::VarInt, vec![0x00, 0x02, 0x02, 0x02, 0x02], false
)]
#[case::varint(StreamType::Length(LengthType::VarBinary), 3, LogicalEncoding::Int(IntLogical::Delta), PhysicalEncoding::VarInt, vec![0x00, 0x02, 0x02], false
)]
#[case::rle(StreamType::Data(DictionaryType::None), 6, LogicalEncoding::Int(IntLogical::Rle(RleMeta::Split { runs: 3, num_rle_values: 6 })), PhysicalEncoding::VarInt, vec![0x03, 0x02, 0x01, 0x0A, 0x14, 0x1E], false
)]
#[case::rle(StreamType::Data(DictionaryType::None), 4, LogicalEncoding::Int(IntLogical::DeltaRle(RleMeta::Split { runs: 2, num_rle_values: 5 })), PhysicalEncoding::VarInt, vec![0x03, 0x02, 0x00, 0x02], false
)]
#[case::morton(StreamType::Data(DictionaryType::Morton), 4, LogicalEncoding::Vertex(VertexLogical::MortonDelta(Morton { bits: 16, shift: 0 })), PhysicalEncoding::VarInt, vec![0x01, 0x02, 0x03, 0x04], false
)]
#[case::boolean(StreamType::Present, 16, LogicalEncoding::Bool(BoolLogical::ByteRle(RleMeta::Split { runs: 2, num_rle_values: 2 })), PhysicalEncoding::VarInt, vec![0xFF, 0x00], true
)]
fn test_stream_roundtrip(
    #[case] stream_type: StreamType,
    #[case] num_values: u32,
    #[case] logical_encoding: LogicalEncoding,
    #[case] physical_encoding: PhysicalEncoding,
    #[case] data_bytes: Vec<u8>,
    #[case] is_bool: bool,
) {
    let stream = EncodedStream {
        meta: StreamMeta::new(
            stream_type,
            IntEncoding::new(logical_encoding, physical_encoding),
            num_values,
        ),
        data: data_bytes,
    };

    // Write to buffer
    let mut buffer = Vec::new();
    if is_bool {
        buffer.write_boolean_stream(&stream).unwrap();
    } else {
        buffer.write_stream(&stream).unwrap();
    }

    // Parse back
    let hint = stream.meta.encoding.logical.kind();
    let parsed = assert_empty(if is_bool {
        header01::parse_bool_stream(&buffer, &mut parser())
    } else {
        header01::parse_stream(&buffer, hint, &mut parser())
    });

    assert_eq!(parsed.meta, stream.meta, "metadata mismatch");
    assert_eq!(stream.data.as_slice(), parsed.data, "data mismatch");
}

#[test]
fn test_morton_parse_rejects_too_many_bits() {
    let stream = EncodedStream {
        meta: StreamMeta::new(
            StreamType::Data(DictionaryType::Morton),
            IntEncoding::new(
                LogicalEncoding::Vertex(VertexLogical::MortonDelta(Morton { bits: 17, shift: 0 })),
                PhysicalEncoding::VarInt,
            ),
            1,
        ),
        data: vec![0],
    };
    let mut buffer = Vec::new();
    buffer.write_stream(&stream).unwrap();

    let err = header01::parse_stream(&buffer, ValueKind::Int, &mut parser()).unwrap_err();
    assert!(matches!(err, MltError::InvalidMortonBits(17)));
}

/// OOM regression: `VarInt` stream with huge `num_values` but `byte_length=0`.
///
/// `Wire: stream_type=0x00 | enc=0x02(VarInt) | num_values=0xd5_ff_d5_ff_03 | byte_length=0x00`
/// Before the budget fix, `parse_varint_vec` called `Vec::with_capacity(1_073_053_653)` -> ~4 GB OOM.
/// Now the memory budget is checked at parse time: `num_values * 8 = ~8 GB > 10 MB limit`.
#[test]
fn test_varint_stream_huge_num_values_empty_data() {
    // enc_byte = 0x02 -> logical1=0(None), logical2=0(None), physical=2(VarInt)
    // num_values = 0xd5 0xff 0xd5 0xff 0x03 = 1_073_053_653 (valid u32, 5-byte varint)
    // byte_length = 0x00 -> 0 bytes of data
    let wire: &[u8] = &[0x00, 0x02, 0xd5, 0xff, 0xd5, 0xff, 0x03, 0x00];
    // Parsing must fail: budget reserves num_values * 8 ≈ 8 GB which exceeds the 10 MB limit.
    let result = header01::parse_stream(wire, ValueKind::Int, &mut parser());
    assert!(
        result.is_err(),
        "parse must fail when num_values * 8 exceeds the memory budget"
    );
}

/// RLE mismatch regression: `num_rle_values` in stream header doesn't equal sum of runs.
///
/// `RleMeta::decode` must return an error instead of allocating based on the
/// header-declared `num_rle_values` when the actual run sum differs.
#[test]
fn test_rle_num_rle_values_mismatch() {
    // runs=1, num_rle_values=u32::MAX (declared), but the single run has value 1.
    // Sum of runs = 1 ≠ u32::MAX -> must error before allocating ~16 GB.
    let rle = RleMeta::Split {
        runs: 1,
        num_rle_values: u32::MAX,
    };
    // data = [run_len=1, value=42] (1 run of length 1 with value 42)
    let data = [1u32, 42u32];
    let result = rle.decode::<u32>(&data, &mut dec());
    assert!(
        result.is_err(),
        "must reject mismatched num_rle_values before allocating"
    );
}

fn encoding_no_fastpfor() -> impl Strategy<Value = IntEncoder> {
    any::<IntEncoder>().prop_filter("not fastpfor", |v| v.physical != PhysicalEncoder::FastPFOR)
}

/// Deduplicate strings and return (`offset_indices`, `unique_lengths`).
fn dedup_and_get_parts(values: &[&str]) -> (Vec<u32>, Vec<u32>) {
    use crate::encoder::stream::dedup_strings;
    use crate::utils::strings_to_lengths;
    let (unique, offset_indices) = dedup_strings(values).unwrap();
    let lengths = strings_to_lengths(&unique).unwrap();
    (offset_indices, lengths)
}

#[rstest]
#[case::with_duplicates(&["apple", "banana", "apple", "cherry", "banana", "apple"], &[0, 1, 0, 2, 1, 0], &[5, 6, 6]
)]
#[case::all_unique(&["a", "b", "c", "d"], &[0, 1, 2, 3], &[1, 1, 1, 1])]
#[case::all_same(&["same", "same", "same", "same"], &[0, 0, 0, 0], &[4])]
fn test_encode_strings_dict(
    #[case] values: &[&str],
    #[case] expected_offsets: &[u32],
    #[case] expected_lengths: &[u32],
) {
    let (offsets, lengths) = dedup_and_get_parts(values);
    assert_eq!(offsets, expected_offsets);
    assert_eq!(lengths, expected_lengths);
}

/// Write `values` as the data stream of a v2 column of `data_type`, then read the stream back.
/// `explicit` pins the encoding, which is otherwise the shortest.
#[cfg(feature = "unstable-v2")]
fn roundtrip_byte_stream<T>(
    values: &[T],
    data_type: DataType02,
    explicit: Option<IntEncoder>,
) -> Vec<T>
where
    T: ByteValue + DecodeByte,
    i8: AsPrimitive<T>,
{
    let cfg = EncoderConfig::from_profile(Profile::Native(Network::Cellular4G))
        .with_wire_version(WireVersion::V02);
    let mut enc = match explicit {
        Some(encoding) => Encoder::with_explicit(cfg, ExplicitEncoder::all(encoding)),
        None => Encoder::new(cfg),
    };
    let ctx = StreamCtx02::Property(data_type);
    let count = Count02::Implied(u32::try_from(values.len()).unwrap());
    enc.family_context = ctx.family();
    enc.count_context = count;
    let mut codecs = Codecs::default();
    codecs
        .write_byte_stream(values, &StreamCtx::prop_data("test"), &mut enc)
        .unwrap();
    let parsed = assert_empty(header02::parse_stream(
        enc.data(),
        ctx,
        count,
        &mut parser(),
    ));
    parsed.decode_8bit::<T>(&mut dec()).unwrap()
}

#[cfg(feature = "unstable-v2")]
proptest! {
    #[test]
    fn i8_stream_roundtrip(
        values in prop::collection::vec(any::<i8>(), 0..100),
        encoding in prop::option::of(any::<IntEncoder>()),
    ) {
        prop_assert_eq!(roundtrip_byte_stream(&values, DataType02::I8, encoding), values);
    }

    #[test]
    fn u8_stream_roundtrip(
        values in prop::collection::vec(any::<u8>(), 0..100),
        encoding in prop::option::of(any::<IntEncoder>()),
    ) {
        prop_assert_eq!(roundtrip_byte_stream(&values, DataType02::U8, encoding), values);
    }
}

/// Values that only round-trip if the steps and runs of an 8-bit stream wrap, hold a byte each, and run past 255.
#[cfg(feature = "unstable-v2")]
#[rstest]
#[case::extremes(vec![0, 255, 0, 128, 127])]
#[case::wrapping_steps(vec![255, 0, 255, 0, 1, 2, 3])]
#[case::long_run(vec![200; 300])]
#[case::long_rising_run((0..=255).chain(0..=255).collect())]
fn u8_stream_wraps_and_runs(
    #[case] values: Vec<u8>,
    #[values(
        None,
        Some(IntEncoder::plain()),
        Some(IntEncoder::bitpacked()),
        Some(IntEncoder::delta_varint()),
        Some(IntEncoder::rle_varint()),
        Some(IntEncoder::delta_rle_varint())
    )]
    encoding: Option<IntEncoder>,
) {
    assert_eq!(
        roundtrip_byte_stream(&values, DataType02::U8, encoding),
        values
    );
    let signed: Vec<i8> = values.iter().map(|&v| v.cast_signed()).collect();
    assert_eq!(
        roundtrip_byte_stream(&signed, DataType02::I8, encoding),
        signed
    );
}

/// An 8-bit stream stores each value or step in one byte, so neither a varint nor `FastPFOR` is ever written.
#[cfg(feature = "unstable-v2")]
#[test]
fn an_8bit_stream_writes_a_pinned_varint_as_its_bytes() {
    let cfg = EncoderConfig::from_profile(Profile::Native(Network::Cellular4G))
        .with_wire_version(WireVersion::V02);
    let mut enc = Encoder::with_explicit(cfg, ExplicitEncoder::all(IntEncoder::varint()));
    enc.family_context = StreamCtx02::Property(DataType02::U8).family();
    enc.count_context = Count02::Implied(2);
    Codecs::default()
        .write_byte_stream(&[200_u8, 1], &StreamCtx::prop_data("test"), &mut enc)
        .unwrap();
    assert_eq!(enc.data(), [0b0000_0000, 200, 1]);
}

proptest! {
    #[test]
    fn test_u32_roundtrip(
        values in prop::collection::vec(any::<u32>(), 0..100),
        encoding in any::<IntEncoder>()
    ) {
        let mut enc = Encoder::explicit(ExplicitEncoder::all(encoding));
        let mut codecs = Codecs::default();
        codecs.write_int_stream(&values, &StreamCtx::prop_data("test"), &mut enc).unwrap();
        let decoded_values = roundtrip_stream_u32s(enc.data());
        assert_eq!(decoded_values, values);
    }

    #[test]
    fn test_i32_roundtrip(
        values in prop::collection::vec(any::<i32>(), 0..100),
        encoding in any::<IntEncoder>(),
    ) {
        let mut enc = Encoder::explicit(ExplicitEncoder::all(encoding));
        let mut codecs = Codecs::default();
        codecs.write_int_stream(&values, &StreamCtx::prop_data("test"), &mut enc).unwrap();
        let parsed_stream = assert_empty(header01::parse_stream(enc.data(), ValueKind::Int, &mut parser()));
        let decoded_values = parsed_stream.decode_ints::<i32>(&mut dec()).unwrap();

        assert_eq!(decoded_values, values);
    }

    #[test]
    fn test_u64_roundtrip(
        values in prop::collection::vec(any::<u64>(), 0..100),
        encoding in encoding_no_fastpfor()
    ) {
        let mut enc = Encoder::explicit(ExplicitEncoder::all(encoding));
        let mut codecs = Codecs::default();
        codecs.write_int_stream(&values, &StreamCtx::prop_data("test"), &mut enc).unwrap();
        let parsed_stream = assert_empty(header01::parse_stream(enc.data(), ValueKind::Int, &mut parser()));
        let decoded_values = parsed_stream.decode_ints::<u64>(&mut dec()).unwrap();

        assert_eq!(decoded_values, values);
    }

    #[test]
    fn test_i64_roundtrip(
        values in prop::collection::vec(any::<i64>(), 0..100),
        encoding in encoding_no_fastpfor()
    ) {
        let mut enc = Encoder::explicit(ExplicitEncoder::all(encoding));
        let mut codecs = Codecs::default();
        codecs.write_int_stream(&values, &StreamCtx::prop_data("test"), &mut enc).unwrap();
        let parsed_stream = assert_empty(header01::parse_stream(enc.data(), ValueKind::Int, &mut parser()));
        let decoded_values = parsed_stream.decode_ints::<i64>(&mut dec()).unwrap();

        assert_eq!(decoded_values, values);
    }

    #[test]
    fn test_f32_roundtrip(values in prop::collection::vec(any::<f32>(), 0..100)) {
        let owned_stream = EncodedStream::encode_floats(&values).unwrap();

        let mut buf = Vec::new();
        let parsed_stream = roundtrip_stream(&mut buf, &owned_stream);
        let decoded_values = parsed_stream.decode_floats::<f32>(&mut dec()).unwrap();

        assert_eq!(decoded_values.len(), values.len());
        for (v1, v2) in decoded_values.iter().zip(values.iter()) {
            assert_eq!(
                v1.to_bits(),
                v2.to_bits(),
                "despite being semantically equal, the values are not actually equal"
            );
        }
    }

    #[test]
    fn test_f64_roundtrip(values in prop::collection::vec(any::<f64>(), 0..100)) {
        let owned_stream = EncodedStream::encode_floats(&values).unwrap();

        let mut buf = Vec::new();
        let parsed_stream = roundtrip_stream(&mut buf, &owned_stream);
        let decoded_values = parsed_stream.decode_floats::<f64>(&mut dec()).unwrap();

        assert_eq!(decoded_values.len(), values.len());
        for (v1, v2) in decoded_values.iter().zip(values.iter()) {
            assert_eq!(
                v1.to_bits(),
                v2.to_bits(),
                "despite being semantically equal, the values are not actually equal"
            );
        }
    }
}
