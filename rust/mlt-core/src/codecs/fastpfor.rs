use fastpfor::{AnyLenCodec, FastPForSequential32x256};
#[cfg(all(feature = "unstable-v2", any(test, not(feature = "pfor-proto"))))]
use fastpfor::{FastPForInterleaved32x128, FastPForInterleaved64x128};
use usize_cast::IntoUsize as _;

use crate::decoder::FastPForKind;
use crate::{Decoder, MltError, MltResult};

/// Decode `FastPFOR`-compressed data using the composite codec protocol.
///
/// The Java MLT encoder uses `Composition(FastPFOR(), VariableByte())`, matching
/// the C++ `CompositeCodec<FastPFor<8>, VariableByte>`. The wire format is:
///
/// 1. First u32 = number of compressed u32 words from the primary codec (`FastPFor`)
/// 2. Next N u32 words = primary codec (`FastPFor`) compressed data
/// 3. Remaining u32 words = secondary codec (`VByte`) compressed data
///
/// [`FastPForKind`] fixes both the block size and the order the words are stored in.
pub fn decode_fastpfor(
    data: &[u8],
    num_values: u32,
    kind: FastPForKind,
    dec: &mut Decoder,
) -> MltResult<Vec<u32>> {
    match kind {
        FastPForKind::Block256Be => {
            decode_words::<FastPForSequential32x256>(data, num_values, u32::from_be_bytes, dec)
        }
        #[cfg(all(feature = "unstable-v2", feature = "pfor-proto"))]
        FastPForKind::Block128Le => decode_pfor(data, num_values, dec),
        #[cfg(all(feature = "unstable-v2", not(feature = "pfor-proto")))]
        FastPForKind::Block128Le => {
            decode_words::<FastPForInterleaved32x128>(data, num_values, u32::from_le_bytes, dec)
        }
    }
}

/// Decode a `pfor-proto` v2 stream: `fastpfor::Pfor` over 128-value chunks.
#[cfg(feature = "pfor-proto")]
fn decode_pfor<T: fastpfor::PforInt + Default>(
    data: &[u8],
    num_values: u32,
    dec: &mut Decoder,
) -> MltResult<Vec<T>> {
    let pfor = fastpfor::Pfor::new(128).expect("128 is a valid chunk size");
    if pfor.max_values(data.len()) < num_values.into_usize() {
        return Err(MltError::InvalidFastPforByteLength(data.len()));
    }
    dec.consume_items::<T>(num_values.into_usize())?;
    let mut out = vec![T::default(); num_values.into_usize()];
    let used = pfor.decode(data, &mut out)?;
    if used != data.len() {
        return Err(MltError::InvalidFastPforByteLength(data.len()));
    }
    Ok(out)
}

/// Decode a v2 `FastPFOR` stream of 64-bit values.
/// Only v2 has this form: 128-value blocks of two `u64` lanes, in little-endian words.
#[cfg(feature = "unstable-v2")]
pub fn decode_fastpfor_u64(data: &[u8], num_values: u32, dec: &mut Decoder) -> MltResult<Vec<u64>> {
    #[cfg(feature = "pfor-proto")]
    return decode_pfor(data, num_values, dec);
    #[cfg(not(feature = "pfor-proto"))]
    decode_words::<FastPForInterleaved64x128>(data, num_values, u32::from_le_bytes, dec)
}

fn decode_words<C: AnyLenCodec>(
    data: &[u8],
    num_values: u32,
    word: impl Fn([u8; 4]) -> u32,
    dec: &mut Decoder,
) -> MltResult<Vec<C::Elem>> {
    if num_values == 0 {
        // FIXME: eventually there should not be a header anywhere at all
        return if data.is_empty() {
            Ok(vec![])
        } else {
            Err(MltError::InvalidFastPforByteLength(0))
        };
    }

    let (words, rest) = data.as_chunks::<4>();
    if !rest.is_empty() {
        return Err(MltError::InvalidFastPforByteLength(data.len()));
    }
    dec.consume_items::<u32>(words.len())?;
    dec.consume_items::<C::Elem>(num_values.into_usize())?;

    let input: Vec<u32> = words.iter().copied().map(word).collect();
    let mut result = Vec::new();
    C::default().decode(&input, &mut result, Some(num_values))?;
    Ok(result)
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use proptest::prelude::*;
    use rstest::rstest;

    use super::*;
    use crate::test_helpers::{dec, starved_dec};

    fn encode(kind: FastPForKind, data: &[u32]) -> Vec<u8> {
        let mut words = Vec::new();
        match kind {
            FastPForKind::Block256Be => {
                FastPForSequential32x256::default()
                    .encode(data, &mut words)
                    .unwrap();
                words.iter().flat_map(|w| w.to_be_bytes()).collect()
            }
            #[cfg(feature = "unstable-v2")]
            FastPForKind::Block128Le => {
                FastPForInterleaved32x128::default()
                    .encode(data, &mut words)
                    .unwrap();
                words.iter().flat_map(|w| w.to_le_bytes()).collect()
            }
        }
    }

    #[cfg(feature = "unstable-v2")]
    proptest! {
        #[test]
        fn u64_roundtrip(data in prop::collection::vec((any::<u64>(), 0..64_u32).prop_map(|(v, s)| v >> s), 1..1000)) {
            let mut words = Vec::new();
            FastPForInterleaved64x128::default().encode(&data, &mut words).unwrap();
            let encoded: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
            let decoded = decode_fastpfor_u64(&encoded, data.len().try_into().unwrap(), &mut dec()).unwrap();
            prop_assert_eq!(data, decoded);
        }
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn u64_lanes_are_word_pairs_low_word_first() {
        let values: Vec<u64> = (0..128).map(|i| i % 2).collect();
        let expected_words = [128, 5, 0, 0, 0xFFFF_FFFF, 0xFFFF_FFFF, 2, 1, 0, 0];
        let mut words = Vec::new();
        FastPForInterleaved64x128::default()
            .encode(&values, &mut words)
            .unwrap();
        assert_eq!(words, expected_words);
        let payload: Vec<u8> = expected_words
            .iter()
            .flat_map(|w| w.to_le_bytes())
            .collect();
        assert_eq!(
            decode_fastpfor_u64(&payload, 128, &mut dec()).unwrap(),
            values
        );
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn the_spec_example_as_u64_takes_22_words() {
        let mut values: Vec<u64> = (0..130).map(|i| i % 8).collect();
        values[5] = 300;
        values[77] = 20;
        values[128] = 5;
        values[129] = 200;
        let mut words = Vec::new();
        FastPForInterleaved64x128::default()
            .encode(&values, &mut words)
            .unwrap();
        assert_eq!(words.len(), 22);
        let payload: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
        assert_eq!(
            decode_fastpfor_u64(&payload, 130, &mut dec()).unwrap(),
            values
        );
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn decoding_u64_past_the_memory_budget_is_rejected() {
        let zeros_at_width_0 = [128_u32, 1, 2, 0, 0, 0];
        let payload: Vec<u8> = zeros_at_width_0
            .iter()
            .flat_map(|w| w.to_le_bytes())
            .collect();
        let err = decode_fastpfor_u64(&payload, 128, &mut starved_dec()).unwrap_err();
        assert!(
            matches!(err, MltError::MemoryLimitExceeded { .. }),
            "{err:?}"
        );
    }

    proptest! {
        #[test]
        fn test_fastpfor_roundtrip(data: Vec<u32>, block128: bool) {
            // FastPFor produces a non-empty output (VByte header) even for empty input,
            // but decode_fastpfor requires zero bytes when num_values == 0 - consistent
            // with how PhysicalEncoder guards `if !values.is_empty()`.
            prop_assume!(!data.is_empty());
            #[cfg(feature = "unstable-v2")]
            let kind = if block128 { FastPForKind::Block128Le } else { FastPForKind::Block256Be };
            #[cfg(not(feature = "unstable-v2"))]
            let kind = { let _ = block128; FastPForKind::Block256Be };
            let encoded = encode(kind, &data);
            let decoded = decode_fastpfor(&encoded, data.len().try_into().unwrap(), kind, &mut dec()).unwrap();
            prop_assert_eq!(data, decoded);
        }
    }

    #[rstest]
    #[case(FastPForKind::Block256Be)]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le))]
    fn test_decode_fastpfor_empty(#[case] kind: FastPForKind) {
        let decoded = decode_fastpfor(&[], 0, kind, &mut dec()).unwrap();
        assert_eq!(decoded, [] as [u32; 0]);
    }

    #[cfg(feature = "unstable-v2")]
    #[rstest]
    fn test_word_order_is_not_interchangeable(
        #[values(FastPForKind::Block256Be, FastPForKind::Block128Le)] kind: FastPForKind,
    ) {
        let other = match kind {
            FastPForKind::Block256Be => FastPForKind::Block128Le,
            FastPForKind::Block128Le => FastPForKind::Block256Be,
        };
        let data: Vec<u32> = (0..500).map(|i| i * 7 + 3).collect();
        let encoded = encode(kind, &data);
        let num_values = u32::try_from(data.len()).unwrap();
        assert_ne!(
            decode_fastpfor(&encoded, num_values, other, &mut dec()).ok(),
            Some(data)
        );
    }

    #[rstest]
    #[case(FastPForKind::Block256Be)]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le))]
    fn a_zero_value_stream_carrying_a_payload_is_rejected(#[case] kind: FastPForKind) {
        let err = decode_fastpfor(&[0, 0, 0, 0], 0, kind, &mut dec()).unwrap_err();
        assert!(
            matches!(err, MltError::InvalidFastPforByteLength(0)),
            "{err:?}"
        );
    }

    #[rstest]
    #[case(FastPForKind::Block256Be)]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le))]
    fn a_payload_that_is_not_whole_words_is_rejected(#[case] kind: FastPForKind) {
        let err = decode_fastpfor(&[0, 0, 0], 1, kind, &mut dec()).unwrap_err();
        assert!(
            matches!(err, MltError::InvalidFastPforByteLength(3)),
            "{err:?}"
        );
    }

    #[rstest]
    #[case(FastPForKind::Block256Be)]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le))]
    fn a_declared_count_the_codec_cannot_meet_is_rejected(#[case] kind: FastPForKind) {
        let data: Vec<u32> = (0..500).map(|i| i * 7 + 3).collect();
        let encoded = encode(kind, &data);
        let err = decode_fastpfor(&encoded, 600, kind, &mut dec()).unwrap_err();
        assert!(
            matches!(err, MltError::FastPfor(_)),
            "the codec must reject a short decode itself: {err:?}"
        );
    }

    #[rstest]
    #[case(FastPForKind::Block256Be)]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le))]
    fn decoding_past_the_memory_budget_is_rejected(#[case] kind: FastPForKind) {
        let data: Vec<u32> = (0..500).map(|i| i * 7 + 3).collect();
        let encoded = encode(kind, &data);
        let err = decode_fastpfor(&encoded, 500, kind, &mut starved_dec()).unwrap_err();
        assert!(
            matches!(err, MltError::MemoryLimitExceeded { .. }),
            "{err:?}"
        );
    }
}
