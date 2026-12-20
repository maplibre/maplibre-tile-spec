#[cfg(feature = "simple-encoding")]
use num_traits::PrimInt;
#[cfg(feature = "decoding")]
use usize_cast::IntoUsize as _;

#[cfg(feature = "decoding")]
use crate::codecs::varint::parse_varint;
#[cfg(feature = "decoding")]
use crate::errors::fail_if_invalid_stream_size;
#[cfg(feature = "decoding")]
use crate::utils::parse_u8;
#[cfg(feature = "decoding")]
use crate::{Decoder, MltError, MltRefResult, MltResult};

/// Generic run-length encode: returns `(run_lengths, values)`.
#[cfg(feature = "simple-encoding")]
#[must_use]
pub fn encode_rle<T: PrimInt>(data: &[T]) -> (Vec<T>, Vec<T>) {
    if data.is_empty() {
        return (Vec::new(), Vec::new());
    }

    let mut runs = Vec::new();
    let mut values = Vec::new();

    let mut current_val = data[0];
    let mut current_run = T::one();

    for &val in &data[1..] {
        if val == current_val {
            current_run = current_run.saturating_add(T::one());
        } else {
            runs.push(current_run);
            values.push(current_val);
            current_val = val;
            current_run = T::one();
        }
    }
    runs.push(current_run);
    values.push(current_val);

    (runs, values)
}

/// Encode byte-level RLE as used in ORC for boolean and present streams.
///
/// Format: control byte determines the run type:
/// - `control >= 128`: literal run of `(256 - control)` bytes follow
/// - `control < 128`: repeating run of `(control + 3)` copies of the next byte
#[cfg(feature = "simple-encoding")]
pub fn encode_byte_rle<'a>(data: &[u8], target: &'a mut Vec<u8>) -> &'a [u8] {
    target.clear();
    let mut pos = 0;

    while pos < data.len() {
        // Look ahead for repeating run
        let mut repeat_count = 1;
        while pos + repeat_count < data.len()
            && data[pos + repeat_count] == data[pos]
            && repeat_count < 130
        {
            repeat_count += 1;
        }

        if repeat_count >= 3 {
            // Encode repeating run
            #[expect(clippy::cast_possible_truncation, reason = "3 <= repeat_count < 130")]
            let control = (repeat_count - 3) as u8;
            target.push(control);
            target.push(data[pos]);
            pos += repeat_count;
        } else {
            // Encode literal run
            let mut literal_count = 0;
            // Scan ahead to see where the next repeating run starts
            while pos + literal_count < data.len() && literal_count < 128 {
                let mut inner_repeat = 1;
                while let next_idx = pos + literal_count
                    && next_idx + inner_repeat < data.len()
                    && data[next_idx + inner_repeat] == data[next_idx]
                    && inner_repeat < 3
                {
                    inner_repeat += 1;
                }

                if inner_repeat >= 3 {
                    break;
                }
                literal_count += 1;
            }

            #[expect(
                clippy::cast_possible_truncation,
                reason = "literal_count is always smaller than 128"
            )]
            let control = (256 - literal_count) as u8;
            target.push(control);
            target.extend_from_slice(&data[pos..pos + literal_count]);
            pos += literal_count;
        }
    }
    target
}

/// Decode byte-level RLE as used in ORC for boolean and present streams.
///
/// Format: control byte determines the run type:
/// - `control >= 128`: literal run of `(256 - control)` bytes follow
/// - `control < 128`: repeating run of `(control + 3)` copies of the next byte
#[cfg(feature = "decoding")]
pub fn decode_byte_rle(input: &[u8], num_bytes: usize, dec: &mut Decoder) -> MltResult<Vec<u8>> {
    let mut output = dec.alloc(num_bytes)?;
    let mut pos = 0;
    while output.len() < num_bytes && pos < input.len() {
        let control = input[pos];
        pos += 1;
        if control >= 128 {
            let count = u32::from(control ^ 0xFF) + 1;
            let end = pos + count.into_usize();
            let slice = input
                .get(pos..end)
                .ok_or_else(|| MltError::BufferUnderflow(count, input.len().saturating_sub(pos)))?;
            output.extend_from_slice(slice);
            pos = end;
        } else {
            let count = usize::from(control) + 3;
            #[expect(
                clippy::unnecessary_lazy_evaluations,
                reason = "an eager error is dropped on every success"
            )]
            let &value = input
                .get(pos)
                .ok_or_else(|| MltError::BufferUnderflow(1, 0))?;
            pos += 1;
            output.extend(std::iter::repeat_n(value, count));
        }
    }
    dec.adjust_alloc(&output, num_bytes)?;
    Ok(output)
}

/// Write `values` as the `(run, value)` pairs of a v2 8-bit RLE stream:
/// a varint run length, then the value's own byte.
#[cfg(all(feature = "simple-encoding", feature = "unstable-v2"))]
pub fn encode_byte_runs<'a>(values: &[u8], target: &'a mut Vec<u8>) -> &'a [u8] {
    use integer_encoding::VarInt as _;

    target.clear();
    let mut buf = [0_u8; 10];
    for run in values.chunk_by(|a, b| a == b) {
        let n = run.len().encode_var(&mut buf);
        target.extend_from_slice(&buf[..n]);
        target.push(run[0]);
    }
    target
}

/// Read one `(run, value)` pair of a v2 8-bit RLE stream: a varint run length, then the value's own byte.
#[cfg(feature = "decoding")]
pub(crate) fn parse_byte_run(input: &[u8]) -> MltRefResult<'_, (u64, u8)> {
    let (input, run) = parse_varint::<u64>(input)?;
    let (input, value) = parse_u8(input)?;
    Ok((input, (run, value)))
}

/// Expand the `(run, value)` pairs of a v2 8-bit RLE stream into its `num_values` bytes, charging `dec`.
#[cfg(feature = "decoding")]
pub(crate) fn decode_byte_runs(
    mut data: &[u8],
    num_values: u32,
    dec: &mut Decoder,
) -> MltResult<Vec<u8>> {
    let alloc_size = num_values.into_usize();
    let mut values = dec.alloc(alloc_size)?;
    while !data.is_empty() {
        let (run, value);
        (data, (run, value)) = parse_byte_run(data)?;
        let len = usize::try_from(run)
            .ok()
            .filter(|&len| len <= alloc_size - values.len())
            .ok_or_else(|| MltError::RleRunLenInvalid(i128::from(run)))?;
        values.extend(std::iter::repeat_n(value, len));
    }
    // The expanded count must exactly match the count declared by the stream context.
    fail_if_invalid_stream_size(values.len(), alloc_size)?;
    dec.adjust_alloc(&values, alloc_size)?;
    Ok(values)
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use proptest::prelude::*;

    use super::*;
    use crate::decoder::RleMeta;
    use crate::test_helpers::{dec, starved_dec};

    proptest! {
        #[test]
        fn test_rle_roundtrip_u32(data: Vec<u32>) {
            let (runs, vals) = encode_rle(&data);
            let mut combined = runs.clone();
            combined.extend(vals);
            let runs = u32::try_from(runs.len()).unwrap();
            let num_rle_values = u32::try_from(data.len()).unwrap();
            let rle = RleMeta::Split { runs, num_rle_values };
            let decoded = rle.decode(&combined, &mut dec()).unwrap();
            prop_assert_eq!(data, decoded);
        }

        #[test]
        fn test_byte_rle_roundtrip(data: Vec<u8>) {
            let mut encoded = Vec::new();
            let buf = encode_byte_rle(&data, &mut encoded);
            let decoded = decode_byte_rle(buf, data.len(), &mut dec()).unwrap();
            prop_assert_eq!(data, decoded);
        }
    }

    #[test]
    fn test_encode_rle_empty() {
        let (runs, vals) = encode_rle::<u8>(&[]);
        assert_eq!(runs, [] as [u8; 0]);
        assert_eq!(vals, [] as [u8; 0]);
    }

    #[test]
    fn test_encode_byte_rle_empty() {
        let mut buf = Vec::new();
        assert_eq!(encode_byte_rle(&[], &mut buf), [] as [u8; 0]);
    }

    #[test]
    fn test_decode_byte_rle_empty() {
        assert_eq!(decode_byte_rle(&[], 0, &mut dec()).unwrap(), [] as [u8; 0]);
    }

    #[test]
    fn a_truncated_literal_run_is_rejected() {
        let err = decode_byte_rle(&[0xFF], 1, &mut dec()).unwrap_err();
        assert!(matches!(err, MltError::BufferUnderflow(1, 0)), "{err:?}");
    }

    #[test]
    fn a_repeating_run_without_its_value_is_rejected() {
        let err = decode_byte_rle(&[0x00], 3, &mut dec()).unwrap_err();
        assert!(matches!(err, MltError::BufferUnderflow(1, 0)), "{err:?}");
    }

    #[test]
    fn a_run_overshooting_the_declared_length_is_rejected() {
        let err = decode_byte_rle(&[0x00, 0x41], 1, &mut dec()).unwrap_err();
        assert!(
            matches!(err, MltError::InvalidDecodingStreamSize(3, 1)),
            "{err:?}"
        );
    }

    #[test]
    fn decoding_past_the_memory_budget_is_rejected() {
        let err = decode_byte_rle(&[0x00, 0x41], 3, &mut starved_dec()).unwrap_err();
        assert!(
            matches!(err, MltError::MemoryLimitExceeded { .. }),
            "{err:?}"
        );
    }
}
