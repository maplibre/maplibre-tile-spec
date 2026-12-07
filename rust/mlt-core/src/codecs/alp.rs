//! Framed, Exception-Free ALP (Adaptive Lossless floating-Point compression), storing `v` as the integer `i = round(v * 10^e / 10^f)`.

#[cfg(any(feature = "decoding", feature = "full-encoding"))]
use crate::codecs::float::FloatValue;
#[cfg(any(feature = "decoding", feature = "full-encoding"))]
use crate::decoder::AlpScale;

/// Powers of ten, indexed by exponent.
/// Stopping at `10^18` keeps `v * 10^e` inside the `i64` range.
/// Codes themselves have [`MAX_CODE`].
#[cfg(any(feature = "decoding", feature = "full-encoding"))]
const POW10: [f64; 19] = [
    1e0, 1e1, 1e2, 1e3, 1e4, 1e5, 1e6, 1e7, 1e8, 1e9, 1e10, 1e11, 1e12, 1e13, 1e14, 1e15, 1e16,
    1e17, 1e18,
];

/// Rounded reciprocals of [`POW10`]
#[cfg(any(feature = "decoding", feature = "full-encoding"))]
const FRAC10: [f64; 19] = [
    1e0, 1e-1, 1e-2, 1e-3, 1e-4, 1e-5, 1e-6, 1e-7, 1e-8, 1e-9, 1e-10, 1e-11, 1e-12, 1e-13, 1e-14,
    1e-15, 1e-16, 1e-17, 1e-18,
];

/// The two powers of ten a scale moves by, each with its reciprocal, looked up once per column.
///
/// Deliberately two factors rather than one `10^(e - f)`: scaling up then down rounds twice,
/// and that second rounding is exactly what makes some `(e, f > 0)` exact where `(e - f, 0)`
/// is not. Folding them would collapse the grid [`candidates`] walks.
#[cfg(any(feature = "decoding", feature = "full-encoding"))]
#[derive(Debug, Clone, Copy)]
pub struct Powers {
    #[cfg_attr(
        not(feature = "full-encoding"),
        expect(
            dead_code,
            reason = "only the ALP encoder scales a float up to its code"
        )
    )]
    up: f64,
    up_recip: f64,
    down: f64,
    #[cfg_attr(
        not(feature = "full-encoding"),
        expect(
            dead_code,
            reason = "only the ALP encoder scales a float up to its code"
        )
    )]
    down_recip: f64,
}

#[cfg(any(feature = "decoding", feature = "full-encoding"))]
impl From<AlpScale> for Powers {
    fn from(scale: AlpScale) -> Self {
        Self {
            up: POW10[usize::from(scale.e)],
            up_recip: FRAC10[usize::from(scale.e)],
            down: POW10[usize::from(scale.f)],
            down_recip: FRAC10[usize::from(scale.f)],
        }
    }
}

/// Largest code magnitude this encoder emits, `2^53 - 1`, past which consecutive `f64`
/// values are `2` apart: a true code such as `2^53 + 1` then lands on a neighbour, and
/// [`decode_one`] undoes that error with the same arithmetic, certifying a wrong integer.
/// The format allows the whole `i64` range; exact integer scaling could use it.
///
/// Only the codes are bounded, not the offsets from `base` the stream stores: a column
/// spanning `[-2, 2^53 - 1]` has an offset of `2^53 + 1`, which `f64` cannot hold, so a decoder
/// must add `base` and offset in integer arithmetic before converting.
#[cfg(feature = "full-encoding")]
const MAX_CODE: f64 = 9_007_199_254_740_991.0;

/// Encode one value, or [`None`] if it does not fit [`MAX_CODE`].
#[cfg(feature = "full-encoding")]
fn encode_one<T: FloatValue>(value: T, powers: Powers) -> Option<i64> {
    let scaled = value.widen() * powers.up * powers.down_recip;
    let rounded = scaled.round_ties_even();
    #[expect(
        clippy::cast_possible_truncation,
        reason = "the bound below keeps the value well inside the i64 range"
    )]
    let code = rounded as i64;
    // Written as the accepting comparison: NaN compares false against everything, so it fails
    // this along with the infinities and needs no separate finiteness check.
    (rounded.abs() <= MAX_CODE).then_some(code)
}

/// Recover one value.
#[cfg(any(feature = "decoding", feature = "full-encoding"))]
#[must_use]
pub fn decode_one<T: FloatValue>(code: i64, powers: Powers) -> T {
    #[expect(
        clippy::cast_precision_loss,
        reason = "exactness is verified on encode"
    )]
    let value = code as f64 * powers.down * powers.up_recip;
    T::narrow(value)
}

/// Encode one value, or [`None`] unless it returns bit-for-bit.
#[cfg(feature = "full-encoding")]
fn exact_one<T: FloatValue>(value: T, powers: Powers) -> Option<i64> {
    let code = encode_one(value, powers)?;
    decode_one::<T>(code, powers)
        .same_bits(value)
        .then_some(code)
}

/// Whether `params` carries this one value, the cheapest test that can rule a scale out.
#[cfg(feature = "full-encoding")]
pub fn carries<T: FloatValue>(value: T, params: AlpScale) -> bool {
    exact_one(value, Powers::from(params)).is_some()
}

/// Encode `values` with `params`, or the index of the first value that would not return
/// bit-for-bit, which lets a caller retry that one value against the scales it tries next.
#[cfg(feature = "full-encoding")]
pub fn encode_exact<T: FloatValue>(
    values: &[T],
    params: AlpScale,
    out: &mut Vec<i64>,
) -> Result<(), usize> {
    let powers = Powers::from(params);
    out.clear();
    out.reserve(values.len());
    for (i, &value) in values.iter().enumerate() {
        out.push(exact_one(value, powers).ok_or(i)?);
    }
    Ok(())
}

/// Decode a whole stream.
#[cfg(feature = "decoding")]
#[must_use]
pub fn decode<T: FloatValue>(codes: &[i64], params: AlpScale) -> Vec<T> {
    let powers = Powers::from(params);
    codes.iter().map(|&c| decode_one(c, powers)).collect()
}

/// Every `(e, f)` worth trying for `T`, ordered by ascending net scale.
/// `f` never exceeds `e`, since it only divides out trailing zeros that `e` introduced.
///
/// Codes grow tenfold with each net scale, so the first scale that encodes every value is
/// the cheapest one, and a search may stop there rather than walking the whole grid.
/// Within a scale the pairs still differ: double rounding makes some `(e, f > 0)` exact
/// where `(e - f, 0)` is not, so every pair earns its place.
#[cfg(feature = "full-encoding")]
pub fn candidates() -> impl Iterator<Item = AlpScale> {
    (0..=AlpScale::MAX_EXPONENT)
        .flat_map(|net| (net..=AlpScale::MAX_EXPONENT).map(move |e| AlpScale { e, f: e - net }))
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use rstest::rstest;

    use super::*;

    /// The first parameters that fit, which ascending net scale makes the smallest ones.
    fn best<T: FloatValue>(values: &[T]) -> Option<(AlpScale, Vec<i64>)> {
        let mut out = Vec::new();
        candidates().find_map(|params| {
            encode_exact(values, params, &mut out)
                .ok()
                .map(|()| (params, out.clone()))
        })
    }

    #[rstest]
    #[case::one_decimal(&[1.5, 2.5, -3.5])]
    #[case::two_decimals(&[1.25, 100.75, -0.25])]
    #[case::whole_numbers(&[1.0, 2.0, 1e15])]
    #[case::coordinates(&[13.404_954, 52.520_008, -74.006])]
    fn exception_free_parameters_round_trip_bit_for_bit(#[case] values: &[f64]) {
        let (params, codes) = best(values).expect("some parameters fit");
        let decoded: Vec<f64> = decode(&codes, params);
        let bits: Vec<u64> = decoded.iter().map(|v| v.to_bits()).collect();
        let expected: Vec<u64> = values.iter().map(|v| v.to_bits()).collect();
        assert_eq!(bits, expected);
    }

    #[rstest]
    #[case::nan(&[1.5, f64::NAN])]
    #[case::infinity(&[1.5, f64::INFINITY])]
    #[case::neg_infinity(&[1.5, f64::NEG_INFINITY])]
    #[case::negative_zero(&[1.5, -0.0])]
    #[case::too_many_digits(&[f64::MIN_POSITIVE])]
    fn values_that_cannot_return_bit_for_bit_have_no_parameters(#[case] values: &[f64]) {
        assert!(best(values).is_none(), "{values:?}");
    }

    /// `2^53`, the first integer `f64` cannot distinguish from its neighbour.
    const BEYOND_F64_INTEGER_PRECISION: f64 = 9_007_199_254_740_992.0;

    #[rstest]
    #[case::two_pow_53(BEYOND_F64_INTEGER_PRECISION)]
    #[case::negative_two_pow_53(-BEYOND_F64_INTEGER_PRECISION)]
    #[case::two_pow_53_plus_two(BEYOND_F64_INTEGER_PRECISION + 2.0)]
    #[case::inside_i64_but_beyond_two_pow_53(1e18)]
    fn codes_beyond_f64_integer_precision_are_rejected(#[case] value: f64) {
        assert!(best(&[value]).is_none(), "{value:?} must not carry");
    }

    /// Rejected by the range check itself, not only by the certification in `exact_one`.
    #[rstest]
    #[case::nan(f64::NAN)]
    #[case::infinity(f64::INFINITY)]
    #[case::neg_infinity(f64::NEG_INFINITY)]
    fn non_finite_values_have_no_code_at_all(#[case] value: f64) {
        for params in candidates() {
            assert_eq!(
                encode_one(value, Powers::from(params)),
                None,
                "{value:?} {params:?}"
            );
        }
    }

    /// `-0.0` does get a code, `0`, and only the bit-for-bit certification rejects it.
    #[test]
    fn negative_zero_is_caught_by_certification_not_the_range_check() {
        let powers = Powers::from(AlpScale { e: 0, f: 0 });
        assert_eq!(encode_one(-0.0, powers), Some(0));
        assert_eq!(exact_one(-0.0, powers), None);
    }

    #[test]
    fn decoding_multiplies_by_the_reciprocal() {
        let powers = Powers::from(AlpScale { e: 1, f: 0 });
        let decoded: f64 = decode_one(3, powers);
        assert_eq!(decoded.to_bits(), (3.0_f64 * 1e-1).to_bits());
        assert_eq!(decoded.to_bits(), 0.300_000_000_000_000_04_f64.to_bits());
        assert_ne!(decoded.to_bits(), 0.3_f64.to_bits());
    }

    #[test]
    fn a_value_one_scale_cannot_hold_moves_to_another() {
        assert!(!carries(0.3, AlpScale { e: 1, f: 0 }));
        let (scale, codes) = best(&[0.3_f64]).expect("some scale holds 0.3");
        assert_eq!(decode::<f64>(&codes, scale), [0.3]);
    }

    #[test]
    fn codes_up_to_the_last_exact_f64_integer_are_accepted() {
        let value = BEYOND_F64_INTEGER_PRECISION - 1.0;
        let (params, codes) = best(&[value, -value]).expect("2^53 - 1 fits");
        assert_eq!(params, AlpScale { e: 0, f: 0 });
        assert_eq!(codes, [9_007_199_254_740_991, -9_007_199_254_740_991]);
    }

    #[test]
    fn scales_that_push_a_small_value_past_f64_integer_precision_do_not_carry_it() {
        let value = 1.5;
        assert!(carries(value, AlpScale { e: 1, f: 0 }));
        assert!(carries(value, AlpScale { e: 14, f: 0 }), "1.5e14 < 2^53");
        assert!(!carries(value, AlpScale { e: 16, f: 0 }), "1.5e16 > 2^53");
        assert!(!carries(value, AlpScale { e: 18, f: 0 }));
    }

    #[test]
    fn f32_values_round_trip_through_the_widened_arithmetic() {
        let values: &[f32] = &[1.5, -2.25, 100.0, 0.125];
        let (params, codes) = best(values).expect("some parameters fit");
        assert_eq!(decode::<f32>(&codes, params), values);
    }

    #[test]
    fn small_magnitude_f32_values_reach_the_exponents_they_need() {
        let values: &[f32] = &[1.234_567_8e-6, 9.876_543e-6, 4.444_444_6e-6];
        let (params, codes) = best(values).expect("some parameters fit");
        assert!(
            params.e > 10,
            "{params:?} should exceed the old f32-only cap"
        );
        assert_eq!(decode::<f32>(&codes, params), values);
    }

    #[test]
    fn every_candidate_keeps_f_no_greater_than_e() {
        for p in candidates() {
            assert!(p.f <= p.e, "f exceeds e in {p:?}");
            assert!(p.e <= AlpScale::MAX_EXPONENT, "e exceeds the cap in {p:?}");
        }
    }

    #[test]
    fn candidates_walk_net_exponents_in_ascending_order() {
        let nets: Vec<u8> = candidates().map(AlpScale::net).collect();
        assert!(nets.windows(2).all(|w| w[0] <= w[1]), "{nets:?}");
    }

    #[test]
    fn candidates_cover_every_pair_exactly_once() {
        let mut pairs: Vec<(u8, u8)> = candidates().map(|p| (p.e, p.f)).collect();
        let found = pairs.len();
        pairs.sort_unstable();
        pairs.dedup();
        assert_eq!(pairs.len(), found);
        let max = usize::from(AlpScale::MAX_EXPONENT);
        assert_eq!(found, (max + 1) * (max + 2) / 2);
    }

    #[test]
    fn scale_bytes_number_every_candidate_densely() {
        let mut bytes: Vec<u8> = candidates().map(AlpScale::to_byte).collect();
        bytes.sort_unstable();
        assert_eq!(bytes, (0..190).collect::<Vec<u8>>());
    }

    #[test]
    fn scale_byte_round_trips_every_candidate() {
        for p in candidates() {
            assert_eq!(AlpScale::from_byte(p.to_byte()).unwrap(), p);
        }
    }

    #[test]
    fn scale_bytes_past_the_last_pair_are_rejected() {
        for byte in 190..=u8::MAX {
            let err = AlpScale::from_byte(byte).unwrap_err();
            assert_eq!(
                err.to_string(),
                format!("invalid Framed, Exception-Free ALP scale byte {byte}")
            );
        }
    }
}
