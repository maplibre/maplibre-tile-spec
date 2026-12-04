//! Synthetic payloads of the v2 `FastPFOR` codec (128-value little-endian blocks), one per branch
//! of the decoder and of the encoder's choices.
//!
//! Each case is written to `test/fixtures/fastpfor/0x02` as `<name>.bin`, the payload, and `<name>.json`:
//! `{ "num_values": n, "values": [...] }` where `mlt-core` decodes it, or `{ "num_values": n, "error": "..." }`
//! where it rejects it. `"encoded": true` marks payloads written by the encoder from `values`.
//! Every other implementation must decode, reject and encode them exactly as `mlt-core` does.

use std::fs;
use std::path::Path;

use fastpfor::{AnyLenCodec as _, FastPFor128};
use mlt_core::__private::FastPForKind;
use mlt_core::__private::fastpfor::decode_fastpfor;
use mlt_core::Decoder;
use serde_json::json;

/// What a crafted payload is meant to do, checked against `mlt-core` so a case cannot silently stop testing its branch.
#[derive(Clone, Copy, PartialEq, Eq, Debug)]
enum Expect {
    Accept,
    Reject,
}

/// A fixed scramble of `i` (murmur3's finaliser), for values that look random but never change.
fn mix(i: u32) -> u32 {
    let mut h = (i ^ (i >> 16)).wrapping_mul(0x85eb_ca6b);
    h = (h ^ (h >> 13)).wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}

/// The top `width` bits of `v`, as a value of at most `width` bits.
fn low(v: u32, width: u32) -> u32 {
    if width == 0 { 0 } else { v >> (32 - width) }
}

/// A value of exactly `width` bits.
fn exact(v: u32, width: u32) -> u32 {
    if width == 0 {
        0
    } else {
        low(v, width) | (1 << (width - 1))
    }
}

fn fill(count: u32, f: impl Fn(u32) -> u32) -> Vec<u32> {
    (0..count).map(f).collect()
}

/// Encodes as `mlt-core`'s stream writer does: no values give an empty payload.
fn encode(values: &[u32]) -> Vec<u32> {
    let mut words = Vec::new();
    if !values.is_empty() {
        FastPFor128::default()
            .encode(values, &mut words)
            .expect("FastPFor128 encodes any u32 slice");
    }
    words
}

fn to_bytes(words: &[u32], tail: &[u8]) -> Vec<u8> {
    let mut bytes: Vec<u8> = words.iter().flat_map(|w| w.to_le_bytes()).collect();
    bytes.extend_from_slice(tail);
    // Tails are zero-padded to whole words, as encoders write them.
    bytes.resize(bytes.len().next_multiple_of(4), 0);
    bytes
}

/// The streams the encoder writes, each pinning an edge of the format or of the encoder's choice of width.
fn encoded_cases() -> Vec<(&'static str, Vec<u32>)> {
    let mut spec_example = fill(130, |i| i % 8);
    spec_example[5] = 300;
    spec_example[77] = 20;
    spec_example[128] = 5;
    spec_example[129] = 200;
    let tail_lengths = [0, 127, 128, 16383, 16384, 1 << 21, 1 << 28, u32::MAX];
    vec![
        ("empty", vec![]),
        ("one_value", vec![300]),
        (
            "tail_every_byte_length",
            fill(127, |i| tail_lengths[(i % 8) as usize]),
        ),
        ("block_width_0", fill(128, |_| 0)),
        ("block_width_32", fill(128, |i| 0x8000_0000 + i)),
        ("block_and_tail", fill(129, |i| i * 7)),
        ("spec_example", spec_example),
        (
            "block_widths_0_to_32",
            fill(128 * 33, |i| low(mix(i), i >> 7)),
        ),
        // A block whose values all share a width has no cheaper width with exceptions.
        ("block_of_one_width", fill(128, |i| exact(mix(i), 9))),
        // 14 values one bit wider are just cheaper as exceptions, thanks to the missing exception array.
        (
            "exceptions_one_bit_wider",
            fill(128, |i| if i < 14 { 0b111 } else { 0b11 }),
        ),
        // 15 cost exactly as much as widening the block, and a tie keeps the wider block.
        (
            "one_bit_wider_at_equal_cost",
            fill(128, |i| if i < 15 { 0b111 } else { 0b11 }),
        ),
        (
            "exceptions_at_first_and_last",
            fill(256, |i| {
                if i % 128 == 0 || i % 128 == 127 {
                    0xf_ffff
                } else {
                    i & 3
                }
            }),
        ),
        (
            "exception_array_31",
            fill(128, |i| if i < 31 { 1 << 10 } else { 3 }),
        ),
        (
            "exception_array_32",
            fill(128, |i| if i < 32 { 1 << 10 } else { 3 }),
        ),
        (
            "exception_array_33",
            fill(128, |i| if i < 33 { 1 << 10 } else { 3 }),
        ),
        (
            "exception_array_across_blocks",
            fill(
                128 * 8,
                |i| if i % 128 < 20 { (1 << 12) + i } else { i & 3 },
            ),
        ),
        (
            "exception_arrays_of_every_width",
            // Blocks of zeros, each with 4 exceptions of one width from 2 to 32: arrays of every width.
            fill(128 * 31, |i| {
                if i % 128 < 4 {
                    exact(mix(i), 2 + (i >> 7) % 31)
                } else {
                    0
                }
            }),
        ),
        (
            "one_full_page",
            fill(65536, |i| {
                if mix(i).is_multiple_of(100) {
                    exact(mix(i), 17)
                } else {
                    low(mix(i), 5)
                }
            }),
        ),
        // Exception arrays start afresh on every page.
        (
            "two_pages_and_a_tail",
            fill(65536 + 128 + 1, |i| {
                if mix(i).is_multiple_of(50) {
                    exact(mix(i), 23)
                } else {
                    low(mix(i), 4)
                }
            }),
        ),
    ]
}

/// Where the fields of a payload's first page are.
struct Page {
    meta_size_word: usize,
    meta_start_byte: usize,
    bitmap_word: usize,
}

fn first_page(words: &[u32]) -> Page {
    let meta_size_word = 1 + words[1] as usize;
    let bitmap_word = meta_size_word + 1 + (words[meta_size_word] as usize).div_ceil(4);
    Page {
        meta_size_word,
        meta_start_byte: (meta_size_word + 1) * 4,
        bitmap_word,
    }
}

/// Payloads written by hand to reach one decoder branch each.
fn crafted_cases() -> Vec<(&'static str, Expect, u32, Vec<u8>)> {
    use Expect::{Accept, Reject};

    // One block at width 2 with 33 exceptions 9 bits wider: one full and one partial group in array 9.
    // Its metadata is [width 2, 33 exceptions, max width 11, positions 0..33].
    let base = encode(&fill(128, |i| if i < 33 { 1 << 10 } else { 3 }));
    let page = first_page(&base);
    let patch_word = |word: usize, value: u32| {
        let mut w = base.clone();
        w[word] = value;
        to_bytes(&w, &[])
    };
    let patch_meta = |byte: usize, value: u8| {
        let mut b = to_bytes(&base, &[]);
        b[page.meta_start_byte + byte] = value;
        b
    };
    let truncate_words = |n: usize| to_bytes(&base[..base.len() - n], &[]);
    let valid = to_bytes(&base, &[]);
    let words = |w: &[u32], tail: &[u8]| to_bytes(w, tail);
    let mut block_width_33 = vec![128, 133];
    block_width_33.extend([0; 132]);
    block_width_33.extend([2, 33, 0]);
    // A width-0 block with one exception, and an array of 65537 two-bit values, all there.
    let mut array_above_a_page = vec![128, 1, 4, u32::from_le_bytes([0, 1, 2, 0]), 1 << 1, 65537];
    array_above_a_page.resize(array_above_a_page.len() + 4097, 0);
    // A width-2 block with one exception 31 bits wider: max width 33, and array 31 holds its value.
    let mut max_width_33 = vec![128, 9];
    max_width_33.extend([0; 8]);
    max_width_33.extend([4, u32::from_le_bytes([2, 1, 33, 0]), 1 << 30, 1, 1]);
    // One tail value, then three bytes that are not a whole word.
    let mut not_whole_words = to_bytes(&[0], &[0x81]);
    not_whole_words.truncate(7);

    vec![
        // The whole payload
        ("zero_values_with_a_payload", Reject, 0, words(&[0], &[])),
        ("payload_not_whole_words", Reject, 1, not_whole_words),
        (
            "more_values_than_1024_per_word",
            Reject,
            1152,
            words(&[1152], &[]),
        ),
        // The block value count, which must be the value count rounded down to whole blocks
        (
            "blocks_written_as_tail",
            Reject,
            130,
            words(&[0], &[0x81; 130]),
        ),
        (
            "block_count_not_a_multiple_of_128",
            Reject,
            129,
            words(&[129, 2, 2, 0, 0], &[0x81]),
        ),
        (
            "fewer_values_than_the_blocks_hold",
            Reject,
            127,
            valid.clone(),
        ),
        // The page header
        (
            "meta_offset_past_the_payload",
            Reject,
            128,
            patch_word(1, 0xffff),
        ),
        (
            "bitmap_past_the_payload",
            Reject,
            128,
            patch_word(page.meta_size_word, 0x1_0000),
        ),
        // meta_offset is not checked against the packed blocks, so metadata may sit inside them.
        (
            "metadata_inside_a_width_0_block",
            Accept,
            128,
            words(&[128, 1, 2, 0, 0], &[]),
        ),
        (
            "metadata_runs_past_the_payload",
            Reject,
            768,
            words(&[768, 1, 2, 0, 0], &[]),
        ),
        // Exception arrays
        (
            "bitmap_bit_for_width_1_is_ignored",
            Accept,
            128,
            patch_word(page.bitmap_word, base[page.bitmap_word] | 1),
        ),
        (
            "exception_array_not_in_the_bitmap",
            Reject,
            128,
            patch_word(page.bitmap_word, 0),
        ),
        (
            "exception_array_larger_than_a_page",
            Reject,
            128,
            words(&array_above_a_page, &[]),
        ),
        (
            "exception_array_partial_group_cut_short",
            Reject,
            128,
            truncate_words(1),
        ),
        (
            "exception_array_full_group_cut_short",
            Reject,
            128,
            truncate_words(5),
        ),
        // Blocks
        ("block_width_33", Reject, 128, words(&block_width_33, &[])),
        (
            "packed_block_runs_past_the_payload",
            Reject,
            128,
            words(&[128, 1, 2, 32, 0], &[]),
        ),
        ("max_width_not_above_width", Reject, 128, patch_meta(2, 2)),
        ("max_width_33", Reject, 128, words(&max_width_33, &[])),
        ("exception_position_128", Reject, 128, patch_meta(3, 128)),
        // The 34th exception finds array 9 empty.
        (
            "more_exceptions_than_the_array_holds",
            Reject,
            128,
            patch_meta(1, 34),
        ),
        // The tail
        (
            "tail_fifth_byte_without_end_bit",
            Accept,
            1,
            words(&[0], &[0x7f, 0x7f, 0x7f, 0x7f, 0x7f]),
        ),
        (
            "tail_fifth_byte_high_bits_ignored",
            Accept,
            1,
            words(&[0], &[0x7f, 0x7f, 0x7f, 0x7f, 0xff]),
        ),
        (
            "tail_unfinished_value_is_dropped",
            Accept,
            1,
            words(&[0], &[0x81, 0x05]),
        ),
        (
            "more_tail_values_than_the_stream",
            Reject,
            1,
            words(&[0], &[0x81, 0x82]),
        ),
        (
            "fewer_tail_values_than_the_stream",
            Reject,
            2,
            words(&[0], &[0x81]),
        ),
    ]
}

fn decode(payload: &[u8], num_values: u32) -> Result<Vec<u32>, String> {
    let mut dec = Decoder::with_max_size(u32::MAX);
    decode_fastpfor(payload, num_values, FastPForKind::Block128Le, &mut dec)
        .map_err(|e| e.to_string())
}

fn write(
    dir: &Path,
    name: &str,
    payload: &[u8],
    num_values: u32,
    encoded: bool,
) -> Result<Vec<u32>, String> {
    let result = decode(payload, num_values);
    let mut doc = json!({ "num_values": num_values });
    match &result {
        Ok(values) => doc["values"] = json!(values),
        Err(error) => doc["error"] = json!(error),
    }
    if encoded {
        doc["encoded"] = json!(true);
    }
    fs::write(dir.join(format!("{name}.bin")), payload).expect("write payload");
    let text = serde_json::to_string(&doc).expect("serialize");
    fs::write(dir.join(format!("{name}.json")), format!("{text}\n")).expect("write json");
    result
}

/// Rewrites every case in `dir`, and panics where `mlt-core` does not do what a case is meant to show.
pub fn generate(dir: &Path) {
    fs::create_dir_all(dir).expect("create fixture dir");
    for entry in fs::read_dir(dir).expect("read fixture dir") {
        let path = entry.expect("dir entry").path();
        if matches!(
            path.extension().and_then(|e| e.to_str()),
            Some("bin" | "json")
        ) {
            fs::remove_file(path).expect("remove old fixture");
        }
    }
    for (name, values) in encoded_cases() {
        let num_values = u32::try_from(values.len()).expect("fits u32");
        let decoded = write(
            dir,
            name,
            &to_bytes(&encode(&values), &[]),
            num_values,
            true,
        );
        assert_eq!(
            decoded.as_deref(),
            Ok(&values[..]),
            "{name} does not round-trip"
        );
    }
    for (name, expect, num_values, payload) in crafted_cases() {
        let got = if write(dir, name, &payload, num_values, false).is_ok() {
            Expect::Accept
        } else {
            Expect::Reject
        };
        assert_eq!(got, expect, "mlt-core does not {expect:?} {name}");
    }
}
