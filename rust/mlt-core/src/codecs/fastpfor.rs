#[cfg(feature = "fastpfor")]
use fastpfor::{AnyLenCodec, FastPForSequential32x256};
#[cfg(all(feature = "fastpfor", feature = "unstable-v2"))]
use fastpfor::{FastPForInterleaved32x128, FastPForInterleaved64x128};
#[cfg(feature = "fastpfor")]
use usize_cast::IntoUsize as _;

#[cfg(feature = "fastpfor")]
use crate::MltError;
use crate::decoder::FastPForKind;
use crate::{Decoder, MltResult};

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
    #[cfg(feature = "fastpfor")]
    match kind {
        FastPForKind::Block256Be => {
            decode_words::<FastPForSequential32x256>(data, num_values, u32::from_be_bytes, dec)
        }
        #[cfg(feature = "unstable-v2")]
        FastPForKind::Block128Le => {
            decode_words::<FastPForInterleaved32x128>(data, num_values, u32::from_le_bytes, dec)
        }
    }
    #[cfg(not(feature = "fastpfor"))]
    compact::decode_fastpfor(data, num_values, kind, dec)
}

/// Decode a v2 `FastPFOR` stream of 64-bit values.
/// Only v2 has this form: 128-value blocks of two `u64` lanes, in little-endian words.
#[cfg(feature = "unstable-v2")]
pub fn decode_fastpfor_u64(data: &[u8], num_values: u32, dec: &mut Decoder) -> MltResult<Vec<u64>> {
    #[cfg(feature = "fastpfor")]
    {
        decode_words::<FastPForInterleaved64x128>(data, num_values, u32::from_le_bytes, dec)
    }
    #[cfg(not(feature = "fastpfor"))]
    compact::decode_fastpfor_u64(data, num_values, dec)
}

#[cfg(feature = "fastpfor")]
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

/// Compact pure-Rust `FastPFOR` + `VariableByte` composite decoder.
///
/// Replaces the `fastpfor` crate's per-bit-width unrolled kernels with small
/// loops when the `fastpfor` feature is disabled (e.g. for size-constrained
/// Wasm builds), while preserving identical wire validation and decoding
/// semantics for both v1 (`Block256Be`) and v2 (`Block128Le`, `u32` and `u64`).
#[cfg(any(not(feature = "fastpfor"), test))]
mod compact {
    use core::ops::BitOrAssign;

    use usize_cast::IntoUsize as _;

    use crate::decoder::FastPForKind;
    use crate::{Decoder, FastPforError, MltError, MltResult};

    /// Maximum values per page, matching `fastpfor::DEFAULT_PAGE_SIZE`.
    const PAGE_SIZE: u32 = 65_536;

    /// Values per interleaved SIMD group in v2 `Block128Le`.
    #[cfg(feature = "unstable-v2")]
    const INTERLEAVED_GROUP: usize = 128;

    pub(super) fn decode_fastpfor(
        data: &[u8],
        num_values: u32,
        kind: FastPForKind,
        dec: &mut Decoder,
    ) -> MltResult<Vec<u32>> {
        match kind {
            FastPForKind::Block256Be => {
                decode_words::<u32, 256, false>(data, num_values, u32::from_be_bytes, dec)
            }
            #[cfg(feature = "unstable-v2")]
            FastPForKind::Block128Le => {
                decode_words::<u32, 128, true>(data, num_values, u32::from_le_bytes, dec)
            }
        }
    }

    #[cfg(feature = "unstable-v2")]
    pub(super) fn decode_fastpfor_u64(
        data: &[u8],
        num_values: u32,
        dec: &mut Decoder,
    ) -> MltResult<Vec<u64>> {
        decode_words::<u64, 128, true>(data, num_values, u32::from_le_bytes, dec)
    }

    fn decode_words<T: CompactInt, const N: usize, const INTERLEAVED: bool>(
        data: &[u8],
        num_values: u32,
        word: impl Fn([u8; 4]) -> u32,
        dec: &mut Decoder,
    ) -> MltResult<Vec<T>> {
        if num_values == 0 {
            return if data.is_empty() {
                Ok(Vec::new())
            } else {
                Err(MltError::InvalidFastPforByteLength(0))
            };
        }

        let (chunks, rest) = data.as_chunks::<4>();
        if !rest.is_empty() {
            return Err(MltError::InvalidFastPforByteLength(data.len()));
        }
        dec.consume_items::<u32>(chunks.len())?;
        dec.consume_items::<T>(num_values.into_usize())?;

        let input: Vec<u32> = chunks.iter().copied().map(word).collect();
        decode_composite::<T, N, INTERLEAVED>(&input, num_values).map_err(MltError::FastPfor)
    }

    /// Reads byte `byte_idx` from a slice of `u32` words, least-significant byte first.
    #[inline]
    #[expect(
        clippy::cast_possible_truncation,
        reason = "intentionally extracting the low byte after shifting"
    )]
    fn word_byte(words: &[u32], byte_idx: usize) -> Option<u8> {
        let word = *words.get(byte_idx >> 2)?;
        Some((word >> ((byte_idx & 3) * 8)) as u8)
    }

    trait CompactInt: Copy + Default + BitOrAssign {
        const WIDTH: u8;
        const BITMAP_WORDS: usize;

        fn one_shifted(shift: u8) -> Self;
        fn shifted(self, shift: u8) -> Self;
        fn read_bitmap(words: &[u32], pos: usize) -> Result<u64, FastPforError>;
        fn unpack_sequential(input: &[u32], bits: u8, count: usize, out: &mut Vec<Self>);
        #[cfg(feature = "unstable-v2")]
        fn unpack_interleaved(input: &[u32], bits: u8, out: &mut Vec<Self>);
        fn decode_vbyte_tail(
            input: &[u32],
            expected_total: usize,
            out: &mut Vec<Self>,
        ) -> Result<usize, FastPforError>;
    }

    impl CompactInt for u32 {
        const WIDTH: u8 = 32;
        const BITMAP_WORDS: usize = 1;

        #[inline]
        fn one_shifted(shift: u8) -> Self {
            1 << shift
        }

        #[inline]
        fn shifted(self, shift: u8) -> Self {
            self << shift
        }

        #[inline]
        fn read_bitmap(words: &[u32], pos: usize) -> Result<u64, FastPforError> {
            words
                .get(pos)
                .copied()
                .map(u64::from)
                .ok_or(FastPforError::NotEnoughData)
        }

        #[expect(
            clippy::cast_possible_truncation,
            reason = "mask limits the extracted value to <= 31 bits"
        )]
        fn unpack_sequential(input: &[u32], bits: u8, count: usize, out: &mut Vec<Self>) {
            if bits == 0 {
                out.resize(out.len() + count, 0);
                return;
            }
            if bits == 32 {
                out.extend_from_slice(&input[..count]);
                return;
            }
            let b = Self::from(bits);
            let mask = (1_u64 << b) - 1;
            let mut acc = 0_u64;
            let mut avail = 0_u32;
            let mut words = input.iter();
            let start = out.len();
            out.resize(start + count, 0);
            for slot in &mut out[start..] {
                if avail < b {
                    let next_word = words.next().copied().unwrap_or(0);
                    acc |= u64::from(next_word) << avail;
                    avail += 32;
                }
                *slot = (acc & mask) as Self;
                acc >>= b;
                avail -= b;
            }
        }

        #[cfg(feature = "unstable-v2")]
        #[expect(
            clippy::cast_possible_truncation,
            reason = "bit_pos % 32 is always in 0..32"
        )]
        fn unpack_interleaved(input: &[u32], bits: u8, out: &mut Vec<Self>) {
            let start = out.len();
            out.resize(start + INTERLEAVED_GROUP, 0);
            if bits == 0 {
                return;
            }
            let dst = &mut out[start..];
            let b = Self::from(bits);
            let mask = if bits == 32 { Self::MAX } else { (1 << b) - 1 };
            let bits_usize = usize::from(bits);
            for r in 0..32_usize {
                let bit_pos = r * bits_usize;
                let w = bit_pos >> 5;
                let s = (bit_pos & 31) as Self;
                let crosses = s + b > 32;
                for lane in 0..4_usize {
                    let lo = input[4 * w + lane] >> s;
                    let val = if crosses {
                        lo | (input[4 * (w + 1) + lane] << (32 - s))
                    } else {
                        lo
                    };
                    dst[4 * r + lane] = val & mask;
                }
            }
        }

        fn decode_vbyte_tail(
            input: &[u32],
            expected_total: usize,
            out: &mut Vec<Self>,
        ) -> Result<usize, FastPforError> {
            let byte_len = input.len() * 4;
            let mut byte_pos = 0_usize;
            let mut decoded_count = 0_usize;
            while byte_pos < byte_len {
                let mut v = 0;
                let mut decoded = false;
                for i in 0..5_usize {
                    let Some(c) = word_byte(input, byte_pos) else {
                        break;
                    };
                    byte_pos += 1;
                    if i < 4 {
                        v |= Self::from(c & 0x7F) << (i * 7);
                        if c >= 0x80 {
                            decoded = true;
                            break;
                        }
                    } else {
                        if c < 0x80 {
                            return Err(FastPforError::NotEnoughData);
                        }
                        v |= Self::from(c & 0x0F) << 28;
                        decoded = true;
                    }
                }
                if decoded {
                    decoded_count += 1;
                    if out.len() < expected_total {
                        out.push(v);
                    }
                }
            }
            Ok(decoded_count)
        }
    }

    #[cfg(feature = "unstable-v2")]
    impl CompactInt for u64 {
        const WIDTH: u8 = 64;
        const BITMAP_WORDS: usize = 2;

        #[inline]
        fn one_shifted(shift: u8) -> Self {
            1 << shift
        }

        #[inline]
        fn shifted(self, shift: u8) -> Self {
            self << shift
        }

        #[inline]
        fn read_bitmap(words: &[u32], pos: usize) -> Result<u64, FastPforError> {
            let lo = *words.get(pos).ok_or(FastPforError::NotEnoughData)?;
            let hi = pos
                .checked_add(1)
                .and_then(|p| words.get(p))
                .copied()
                .ok_or(FastPforError::NotEnoughData)?;
            Ok(Self::from(lo) | (Self::from(hi) << 32))
        }

        #[expect(
            clippy::cast_possible_truncation,
            reason = "bit_pos % 32 is always in 0..32"
        )]
        fn unpack_sequential(input: &[u32], bits: u8, count: usize, out: &mut Vec<Self>) {
            let start = out.len();
            out.resize(start + count, 0);
            if bits == 0 {
                return;
            }
            let b = u32::from(bits);
            let mask = if bits == 64 { Self::MAX } else { (1 << b) - 1 };
            let bits_usize = usize::from(bits);
            let mut bit_pos = 0_usize;
            for slot in &mut out[start..] {
                let w = bit_pos >> 5;
                let s = (bit_pos & 31) as u32;
                let mut val = Self::from(input[w]) >> s;
                if s + b > 32 {
                    val |= Self::from(input[w + 1]) << (32 - s);
                }
                if s + b > 64 {
                    val |= Self::from(input[w + 2]) << (64 - s);
                }
                *slot = val & mask;
                bit_pos += bits_usize;
            }
        }

        #[expect(
            clippy::cast_possible_truncation,
            reason = "bit_pos % 64 is always in 0..64"
        )]
        fn unpack_interleaved(input: &[u32], bits: u8, out: &mut Vec<Self>) {
            let start = out.len();
            out.resize(start + INTERLEAVED_GROUP, 0);
            if bits == 0 {
                return;
            }
            let dst = &mut out[start..];
            let b = u32::from(bits);
            let mask = if bits == 64 { Self::MAX } else { (1 << b) - 1 };
            let lane_u64 = |w: usize, lane: usize| -> Self {
                let idx = 4 * w + 2 * lane;
                Self::from(input[idx]) | (Self::from(input[idx + 1]) << 32)
            };
            let bits_usize = usize::from(bits);
            for r in 0..64_usize {
                let bit_pos = r * bits_usize;
                let w = bit_pos >> 6;
                let s = (bit_pos & 63) as u32;
                let crosses = s + b > 64;
                for lane in 0..2_usize {
                    let lo = lane_u64(w, lane) >> s;
                    let val = if crosses {
                        lo | (lane_u64(w + 1, lane) << (64 - s))
                    } else {
                        lo
                    };
                    dst[2 * r + lane] = val & mask;
                }
            }
        }

        fn decode_vbyte_tail(
            input: &[u32],
            expected_total: usize,
            out: &mut Vec<Self>,
        ) -> Result<usize, FastPforError> {
            let byte_len = input.len() * 4;
            let mut byte_pos = 0_usize;
            let mut decoded_count = 0_usize;
            while byte_pos < byte_len {
                let mut v = 0;
                let mut shift = 0_u32;
                loop {
                    let Some(c) = word_byte(input, byte_pos) else {
                        return Ok(decoded_count);
                    };
                    byte_pos += 1;
                    if shift >= 64 {
                        return Err(FastPforError::NotEnoughData);
                    }
                    if c >= 0x80 {
                        v |= Self::from(c & 0x7F) << shift;
                        decoded_count += 1;
                        if out.len() < expected_total {
                            out.push(v);
                        }
                        break;
                    }
                    v |= Self::from(c) << shift;
                    shift += 7;
                }
            }
            Ok(decoded_count)
        }
    }

    fn decode_composite<T: CompactInt, const N: usize, const INTERLEAVED: bool>(
        input: &[u32],
        expected_len: u32,
    ) -> Result<Vec<T>, FastPforError> {
        let max = input.len().saturating_mul(1024);
        let expected = expected_len.into_usize();
        if expected > max {
            return Err(FastPforError::ExpectedCountExceedsMax { expected, max });
        }
        if input.is_empty() {
            return Ok(Vec::new());
        }

        let (&block_n_values, rest) = input.split_first().ok_or(FastPforError::NotEnoughData)?;
        let block_n_usize = block_n_values.into_usize();
        if !block_n_usize.is_multiple_of(N) {
            return Err(FastPforError::NotEnoughData);
        }
        let block_expected = (expected / N) * N;
        if block_n_usize != block_expected {
            return Err(FastPforError::DecodedCountMismatch {
                actual: block_n_usize,
                expected: block_expected,
            });
        }

        let mut out = Vec::with_capacity(expected);
        let mut in_pos = 0_usize;
        if block_n_values > 0 {
            let mut exceptions = Vec::new();
            let mut remaining = block_n_values;
            while remaining > 0 {
                let this_size = remaining.min(PAGE_SIZE);
                decode_page::<T, N, INTERLEAVED>(
                    rest,
                    &mut in_pos,
                    &mut out,
                    this_size,
                    &mut exceptions,
                )?;
                remaining -= this_size;
            }
        }

        let tail_input = rest.get(in_pos..).ok_or(FastPforError::NotEnoughData)?;
        let tail_count = T::decode_vbyte_tail(tail_input, expected, &mut out)?;
        let total = block_n_usize.saturating_add(tail_count);
        if total != expected {
            return Err(FastPforError::DecodedCountMismatch {
                actual: total,
                expected,
            });
        }
        Ok(out)
    }

    fn decode_page<T: CompactInt, const N: usize, const INTERLEAVED: bool>(
        rest: &[u32],
        in_pos: &mut usize,
        out: &mut Vec<T>,
        this_size: u32,
        exceptions: &mut Vec<T>,
    ) -> Result<(), FastPforError> {
        let init_pos = *in_pos;
        let where_meta = rest
            .get(init_pos)
            .copied()
            .ok_or(FastPforError::NotEnoughData)?
            .into_usize();
        if where_meta == 0 {
            return Err(FastPforError::NotEnoughData);
        }
        let mut packed_pos = init_pos
            .checked_add(1)
            .ok_or(FastPforError::NotEnoughData)?;
        let meta_size_pos = init_pos
            .checked_add(where_meta)
            .ok_or(FastPforError::NotEnoughData)?;

        let bytesize_u32 = rest
            .get(meta_size_pos)
            .copied()
            .ok_or(FastPforError::NotEnoughData)?;
        let bytesize = bytesize_u32.into_usize();
        let meta_words_start = meta_size_pos
            .checked_add(1)
            .ok_or(FastPforError::NotEnoughData)?;
        let meta_word_len = bytesize_u32.div_ceil(4).into_usize();
        let meta_end_word = meta_words_start
            .checked_add(meta_word_len)
            .ok_or(FastPforError::NotEnoughData)?;
        let meta_words = rest
            .get(meta_words_start..meta_end_word)
            .ok_or(FastPforError::NotEnoughData)?;

        let mut inexcept = meta_end_word;
        let bitmap = T::read_bitmap(rest, inexcept)?;
        inexcept = inexcept
            .checked_add(T::BITMAP_WORDS)
            .ok_or(FastPforError::NotEnoughData)?;

        // Decode all exception arrays for this page into a single flat scratch buffer.
        exceptions.clear();
        let mut buckets = [(0_usize, 0_usize); 65];
        for k in 2..=T::WIDTH {
            if bitmap & (1_u64 << (k - 1)) != 0 {
                let size_u32 = rest
                    .get(inexcept)
                    .copied()
                    .ok_or(FastPforError::NotEnoughData)?;
                inexcept = inexcept
                    .checked_add(1)
                    .ok_or(FastPforError::NotEnoughData)?;
                if size_u32 > PAGE_SIZE {
                    return Err(FastPforError::NotEnoughData);
                }
                let size = size_u32.into_usize();
                let start = exceptions.len();
                #[cfg_attr(not(feature = "unstable-v2"), expect(unused_mut))]
                let mut decoded = 0_usize;

                #[cfg(feature = "unstable-v2")]
                if INTERLEAVED {
                    let group_words = 4 * usize::from(k);
                    while decoded + INTERLEAVED_GROUP <= size {
                        let end = inexcept
                            .checked_add(group_words)
                            .ok_or(FastPforError::NotEnoughData)?;
                        let slice = rest
                            .get(inexcept..end)
                            .ok_or(FastPforError::NotEnoughData)?;
                        T::unpack_interleaved(slice, k, exceptions);
                        inexcept = end;
                        decoded += INTERLEAVED_GROUP;
                    }
                }

                let rem = size - decoded;
                if rem > 0 {
                    let words_needed = (rem * usize::from(k)).div_ceil(32);
                    let end = inexcept
                        .checked_add(words_needed)
                        .ok_or(FastPforError::NotEnoughData)?;
                    let slice = rest
                        .get(inexcept..end)
                        .ok_or(FastPforError::NotEnoughData)?;
                    T::unpack_sequential(slice, k, rem, exceptions);
                    inexcept = end;
                }

                buckets[usize::from(k)] = (start, exceptions.len());
            }
        }

        let mut byte_pos = 0_usize;
        let next_meta_byte = |pos: &mut usize| -> Result<u8, FastPforError> {
            if *pos >= bytesize {
                return Err(FastPforError::NotEnoughData);
            }
            let b = word_byte(meta_words, *pos).ok_or(FastPforError::NotEnoughData)?;
            *pos += 1;
            Ok(b)
        };

        let num_blocks = this_size.into_usize() / N;
        for _ in 0..num_blocks {
            let bits = next_meta_byte(&mut byte_pos)?;
            if bits > T::WIDTH {
                return Err(FastPforError::NotEnoughData);
            }
            let num_exceptions = next_meta_byte(&mut byte_pos)?;

            let block_words = usize::from(bits) * (N / 32);
            let block_end = packed_pos
                .checked_add(block_words)
                .ok_or(FastPforError::NotEnoughData)?;
            if block_end > meta_size_pos {
                return Err(FastPforError::NotEnoughData);
            }
            let packed_slice = rest
                .get(packed_pos..block_end)
                .ok_or(FastPforError::NotEnoughData)?;
            packed_pos = block_end;

            let block_start = out.len();
            #[cfg(feature = "unstable-v2")]
            if INTERLEAVED {
                debug_assert_eq!(N, INTERLEAVED_GROUP);
                T::unpack_interleaved(packed_slice, bits, out);
            } else {
                T::unpack_sequential(packed_slice, bits, N, out);
            }
            #[cfg(not(feature = "unstable-v2"))]
            {
                let _ = INTERLEAVED;
                T::unpack_sequential(packed_slice, bits, N, out);
            }

            if num_exceptions > 0 {
                let maxbits = next_meta_byte(&mut byte_pos)?;
                let index = maxbits
                    .checked_sub(bits)
                    .ok_or(FastPforError::NotEnoughData)?;
                if maxbits > T::WIDTH || index == 0 {
                    return Err(FastPforError::NotEnoughData);
                }
                let count = usize::from(num_exceptions);
                let block = &mut out[block_start..block_start + N];
                if index == 1 {
                    let patch = T::one_shifted(bits);
                    for _ in 0..count {
                        let pos = next_meta_byte(&mut byte_pos)?;
                        let slot = block
                            .get_mut(usize::from(pos))
                            .ok_or(FastPforError::NotEnoughData)?;
                        *slot |= patch;
                    }
                } else {
                    let (cur, end) = buckets[usize::from(index)];
                    let next = cur.checked_add(count).ok_or(FastPforError::NotEnoughData)?;
                    if next > end {
                        return Err(FastPforError::NotEnoughData);
                    }
                    let values = &exceptions[cur..next];
                    for &exc in values {
                        let pos = next_meta_byte(&mut byte_pos)?;
                        let slot = block
                            .get_mut(usize::from(pos))
                            .ok_or(FastPforError::NotEnoughData)?;
                        *slot |= exc.shifted(bits);
                    }
                    buckets[usize::from(index)].0 = next;
                }
            }
        }

        if packed_pos < meta_size_pos {
            return Err(FastPforError::NotEnoughData);
        }
        *in_pos = inexcept;
        Ok(())
    }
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
            let num_values = data.len().try_into().unwrap();
            let decoded = decode_fastpfor_u64(&encoded, num_values, &mut dec()).unwrap();
            let compact_decoded = compact::decode_fastpfor_u64(&encoded, num_values, &mut dec()).unwrap();
            prop_assert_eq!(&data, &decoded);
            prop_assert_eq!(&data, &compact_decoded);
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
        assert_eq!(
            compact::decode_fastpfor_u64(&payload, 128, &mut dec()).unwrap(),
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
        assert_eq!(
            compact::decode_fastpfor_u64(&payload, 130, &mut dec()).unwrap(),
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
        let compact_err =
            compact::decode_fastpfor_u64(&payload, 128, &mut starved_dec()).unwrap_err();
        assert!(
            matches!(compact_err, MltError::MemoryLimitExceeded { .. }),
            "{compact_err:?}"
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
            let num_values = data.len().try_into().unwrap();
            let decoded = decode_fastpfor(&encoded, num_values, kind, &mut dec()).unwrap();
            let compact_decoded = compact::decode_fastpfor(&encoded, num_values, kind, &mut dec()).unwrap();
            prop_assert_eq!(&data, &decoded);
            prop_assert_eq!(&data, &compact_decoded);
        }
    }

    #[rstest]
    #[case(FastPForKind::Block256Be)]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le))]
    fn compact_matches_fastpfor_across_multiple_pages(#[case] kind: FastPForKind) {
        // Exceeds PAGE_SIZE (65_536) with exceptions across multiple bit widths and a VByte tail.
        let data: Vec<u32> = (0..70_013_u32)
            .map(|i| match i % 17 {
                0 => 1_u32 << (i % 32),
                1 => u32::MAX - i,
                _ => i % 29,
            })
            .collect();
        let encoded = encode(kind, &data);
        let num_values = u32::try_from(data.len()).unwrap();
        assert_eq!(
            compact::decode_fastpfor(&encoded, num_values, kind, &mut dec()).unwrap(),
            data
        );
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn compact_u64_matches_fastpfor_across_multiple_pages() {
        let data: Vec<u64> = (0..70_013_u64)
            .map(|i| match i % 19 {
                0 => 1_u64 << (i % 64),
                1 => u64::MAX - i,
                _ => i % 37,
            })
            .collect();
        let mut words = Vec::new();
        FastPForInterleaved64x128::default()
            .encode(&data, &mut words)
            .unwrap();
        let encoded: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
        let num_values = u32::try_from(data.len()).unwrap();
        assert_eq!(
            compact::decode_fastpfor_u64(&encoded, num_values, &mut dec()).unwrap(),
            data
        );
    }

    #[rstest]
    #[case(FastPForKind::Block256Be, "0x01")]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le, "0x02"))]
    fn compact_matches_all_fastpfor_fixtures(#[case] kind: FastPForKind, #[case] dir_name: &str) {
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR"))
            .join("../../test/fixtures/fastpfor")
            .join(dir_name);
        let mut count = 0_usize;
        for entry in std::fs::read_dir(&dir).unwrap() {
            let path = entry.unwrap().path();
            if path.extension().and_then(|e| e.to_str()) != Some("json") {
                continue;
            }
            let meta: serde_json::Value =
                serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
            let bin = std::fs::read(path.with_extension("bin")).unwrap();
            let num_values = u32::try_from(meta["num_values"].as_u64().unwrap()).unwrap();
            let got_fast = decode_fastpfor(&bin, num_values, kind, &mut dec());
            let got_compact = compact::decode_fastpfor(&bin, num_values, kind, &mut dec());
            match (got_fast, got_compact) {
                (Ok(a), Ok(b)) => assert_eq!(a, b, "value mismatch for {}", path.display()),
                (Err(a), Err(b)) => assert_eq!(
                    a.to_string(),
                    b.to_string(),
                    "error mismatch for {}",
                    path.display()
                ),
                (a, b) => panic!(
                    "result mismatch for {}: fast={a:?} compact={b:?}",
                    path.display()
                ),
            }
            count += 1;
        }
        assert!(count > 0, "no fixtures found in {}", dir.display());
    }

    #[rstest]
    #[case(FastPForKind::Block256Be)]
    #[cfg_attr(feature = "unstable-v2", case(FastPForKind::Block128Le))]
    fn test_decode_fastpfor_empty(#[case] kind: FastPForKind) {
        let decoded = decode_fastpfor(&[], 0, kind, &mut dec()).unwrap();
        assert_eq!(decoded, [] as [u32; 0]);
        let compact_decoded = compact::decode_fastpfor(&[], 0, kind, &mut dec()).unwrap();
        assert_eq!(compact_decoded, [] as [u32; 0]);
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
            Some(data.clone())
        );
        assert_ne!(
            compact::decode_fastpfor(&encoded, num_values, other, &mut dec()).ok(),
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
        let compact_err = compact::decode_fastpfor(&[0, 0, 0, 0], 0, kind, &mut dec()).unwrap_err();
        assert!(
            matches!(compact_err, MltError::InvalidFastPforByteLength(0)),
            "{compact_err:?}"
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
        let compact_err = compact::decode_fastpfor(&[0, 0, 0], 1, kind, &mut dec()).unwrap_err();
        assert!(
            matches!(compact_err, MltError::InvalidFastPforByteLength(3)),
            "{compact_err:?}"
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
        let compact_err = compact::decode_fastpfor(&encoded, 600, kind, &mut dec()).unwrap_err();
        assert!(
            matches!(compact_err, MltError::FastPfor(_)),
            "the compact codec must reject a short decode itself: {compact_err:?}"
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
        let compact_err =
            compact::decode_fastpfor(&encoded, 500, kind, &mut starved_dec()).unwrap_err();
        assert!(
            matches!(compact_err, MltError::MemoryLimitExceeded { .. }),
            "{compact_err:?}"
        );
    }
}
