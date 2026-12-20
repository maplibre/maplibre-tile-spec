//! Fixed-width bit packing, the physical layout v2 dictionary code streams compete with.
//!
//! The payload is `[u8 width][ceil(count * width / 8) bytes]`, the values laid
//! LSB-first end to end, so value `i` occupies bits `i * width ..` of the byte run.

#[cfg(feature = "decoding")]
use crate::MltError::{InvalidDecodingStreamSize, ParsingBitWidth};
#[cfg(feature = "decoding")]
use crate::MltResult;
#[cfg(feature = "decoding")]
use crate::codecs::bytes::PhysicalWord;

/// Largest width the codec packs, which is what keeps the shift accumulator in range.
#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) const MAX_WIDTH: u32 = 32;

/// How many bits every value of `values` needs, or [`None`] when bit packing cannot express them.
///
/// An empty stream and a stream of zeros both take one bit, since a width of zero
/// would leave the value count as the only thing the payload says.
#[cfg(feature = "simple-encoding")]
pub(crate) fn bit_width<T: Copy + Into<u64>>(values: &[T]) -> Option<u32> {
    let max = values.iter().copied().map(Into::into).max().unwrap_or(0);
    let width = max.bit_width().max(1);
    (width <= MAX_WIDTH).then_some(width)
}

/// The byte length [`pack`] produces for `count` values of `width` bits, the leading byte included.
#[cfg(feature = "decoding")]
pub(crate) fn packed_len(count: usize, width: u32) -> usize {
    1 + (count * width as usize).div_ceil(8)
}

/// Pack `values` at `width` bits each into `out`, which the width byte leads.
#[expect(
    clippy::cast_possible_truncation,
    reason = "the low byte of the accumulator is what is being written"
)]
#[cfg(feature = "simple-encoding")]
pub(crate) fn pack<T: Copy + Into<u64>>(values: &[T], width: u32, out: &mut Vec<u8>) {
    debug_assert!((1..=MAX_WIDTH).contains(&width));
    out.push(u8::try_from(width).expect("width is at most MAX_WIDTH"));
    let mut acc: u64 = 0;
    let mut bits = 0_u32;
    for &value in values {
        acc |= value.into() << bits;
        bits += width;
        while bits >= 8 {
            out.push(acc as u8);
            acc >>= 8;
            bits -= 8;
        }
    }
    if bits > 0 {
        out.push(acc as u8);
    }
}

/// Read `count` values back out of a packed payload, each at most as wide as a `T`.
#[cfg(feature = "decoding")]
pub fn unpack<T: PhysicalWord>(data: &[u8], count: u32) -> MltResult<Vec<T>> {
    #[expect(
        clippy::unnecessary_lazy_evaluations,
        reason = "an eager error is dropped on every success"
    )]
    let (&width, packed) = data
        .split_first()
        .ok_or_else(|| InvalidDecodingStreamSize(0, 1))?;
    let width = u32::from(width);
    let max = MAX_WIDTH.min(T::WORD_BITS);
    if !(1..=max).contains(&width) {
        return Err(ParsingBitWidth { width, max });
    }
    let count = count as usize;
    let expected = packed_len(count, width) - 1;
    if packed.len() != expected {
        return Err(InvalidDecodingStreamSize(packed.len(), expected));
    }
    const { assert!(MAX_WIDTH < u64::BITS) };
    let mask = (1_u64 << width) - 1;
    let mut values = Vec::with_capacity(count);
    let mut acc: u64 = 0;
    let mut bits = 0_u32;
    let mut bytes = packed.iter();
    for _ in 0..count {
        while bits < width {
            // The length check above leaves a byte for every bit the values take.
            let byte = *bytes.next().expect("infallible: a byte per value");
            acc |= u64::from(byte) << bits;
            bits += 8;
        }
        values.push(T::from_u64(acc & mask));
        acc >>= width;
        bits -= width;
    }
    Ok(values)
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use rstest::rstest;

    use super::*;

    #[rstest]
    #[case::empty(&[])]
    #[case::zeros(&[0, 0, 0])]
    #[case::one_bit(&[1, 0, 1, 1, 0, 0, 1, 0, 1])]
    #[case::three_bits(&[0, 7, 3, 4, 5, 1])]
    #[case::byte_aligned(&[255, 0, 128, 7])]
    #[case::seventeen_bits(&[0, 131_071, 65_536, 1])]
    #[case::full_width(&[u32::MAX, 0, 1])]
    fn packed_values_read_back(#[case] values: &[u32]) {
        let width = bit_width(values).unwrap();
        let mut out = Vec::new();
        pack(values, width, &mut out);
        assert_eq!(out.len(), packed_len(values.len(), width));
        let count = u32::try_from(values.len()).unwrap();
        let back: Vec<u32> = unpack(&out, count).unwrap();
        assert_eq!(back, values);
        let wide: Vec<u64> = unpack(&out, count).unwrap();
        assert_eq!(
            wide,
            values.iter().copied().map(u64::from).collect::<Vec<_>>()
        );
    }

    #[test]
    fn u64_values_pack_at_the_width_their_largest_needs() {
        let values: &[u64] = &[0, 1_000_000, u64::from(u32::MAX)];
        let width = bit_width(values).unwrap();
        assert_eq!(width, 32);
        let mut out = Vec::new();
        pack(values, width, &mut out);
        assert_eq!(unpack::<u64>(&out, 3).unwrap(), values);
    }

    #[rstest]
    #[case::zero_width(&[0, 0])]
    #[case::past_max_width(&[33, 0])]
    fn a_width_outside_the_codec_is_rejected(#[case] payload: &[u8]) {
        let err = unpack::<u32>(payload, 1).unwrap_err();
        assert!(matches!(err, ParsingBitWidth { max: 32, .. }), "{err:?}");
    }

    #[test]
    fn a_byte_packs_at_most_eight_bits_wide() {
        assert_eq!(unpack::<u8>(&[8, 0xff], 1).unwrap(), [0xff]);
        let err = unpack::<u8>(&[9, 0xff, 0x01], 1).unwrap_err();
        assert!(
            matches!(err, ParsingBitWidth { width: 9, max: 8 }),
            "{err:?}"
        );
    }

    #[test]
    fn a_payload_without_a_width_byte_is_rejected() {
        let err = unpack::<u32>(&[], 0).unwrap_err();
        assert!(matches!(err, InvalidDecodingStreamSize(0, 1)), "{err:?}");
    }

    #[test]
    fn a_payload_of_the_wrong_length_is_rejected() {
        let err = unpack::<u32>(&[4, 0x21], 4).unwrap_err();
        assert!(matches!(err, InvalidDecodingStreamSize(1, 2)), "{err:?}");
    }

    #[test]
    fn a_value_wider_than_the_codec_has_no_width() {
        assert_eq!(bit_width(&[u64::from(u32::MAX) + 1]), None);
    }

    mod properties {
        use hegel::generators as gs;

        use super::*;

        #[hegel::composite]
        fn packable_values(tc: &hegel::TestCase) -> Vec<u32> {
            let bits = tc.draw(gs::integers::<u32>().max_value(32));
            let ceiling = u32::try_from((1_u64 << bits) - 1).unwrap();
            tc.draw(gs::vecs(gs::integers::<u32>().max_value(ceiling)).max_size(200))
        }

        #[hegel::test]
        fn values_packed_at_their_bit_width_unpack_to_themselves(tc: hegel::TestCase) {
            let values = tc.draw(packable_values());
            let width = bit_width(&values).expect("u32 values always have a width");
            let mut out = Vec::new();
            pack(&values, width, &mut out);
            let count = u32::try_from(values.len()).unwrap();
            assert_eq!(unpack::<u32>(&out, count).unwrap(), values);
        }

        #[hegel::test]
        fn packed_len_equals_the_packed_byte_length(tc: hegel::TestCase) {
            let values = tc.draw(packable_values());
            let width = bit_width(&values).expect("u32 values always have a width");
            let mut out = Vec::new();
            pack(&values, width, &mut out);
            assert_eq!(out.len(), packed_len(values.len(), width));
        }

        #[hegel::test]
        fn bit_width_fits_every_value_and_the_top_bit_is_needed(tc: hegel::TestCase) {
            let values = tc.draw(packable_values());
            let width = bit_width(&values).expect("u32 values always have a width");
            let limit = 1_u64 << width;
            assert_eq!(values.iter().filter(|&&v| u64::from(v) >= limit).count(), 0);
            if width > 1 {
                let top_bit = 1_u64 << (width - 1);
                assert!(values.iter().any(|&v| u64::from(v) >= top_bit));
            }
        }

        #[hegel::test]
        fn bit_width_of_u64_values_is_none_exactly_when_a_value_exceeds_u32(tc: hegel::TestCase) {
            let values = tc.draw(gs::vecs(gs::integers::<u64>()).max_size(8));
            let exceeds = values.iter().any(|&v| v > u64::from(u32::MAX));
            assert_eq!(bit_width(&values).is_none(), exceeds);
        }
    }
}
