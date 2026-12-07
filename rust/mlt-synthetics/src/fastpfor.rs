//! Synthetic payloads of the `FastPFOR` codec, one per branch of the decoder and of the encoder's
//! choices, for both variants: v1 (256-value big-endian blocks, packed 32 values at a time) and v2
//! (128-value little-endian blocks, packed 128 values at a time across four lanes).
//!
//! Each case is written to `test/fixtures/fastpfor/<tag>` as `<name>.bin`, the payload, and `<name>.json`:
//! `{ "num_values": n, "values": [...] }` where `mlt-core` decodes it, or `{ "num_values": n, "error": "..." }`
//! where it rejects it. `"encoded": true` marks payloads written by the encoder from `values`.
//! Every other implementation must decode, reject and encode them exactly as `mlt-core` does.

use std::fs;
use std::path::Path;

use fastpfor::{AnyLenCodec as _, FastPForInterleaved32x128, FastPForSequential32x256};
use mlt_core::__private::FastPForKind;
use mlt_core::__private::fastpfor::decode_fastpfor;
use mlt_core::Decoder;
use serde_json::json;

/// One wire variant of the codec.
#[derive(Clone, Copy)]
struct Variant {
    kind: FastPForKind,
    /// Values per block.
    n: u32,
    big_endian: bool,
    /// Packs in interleaved groups of 128 values, and its encoder does not discount exceptions one bit wider.
    interleaved: bool,
}

const V1: Variant = Variant {
    kind: FastPForKind::Block256Be,
    n: 256,
    big_endian: true,
    interleaved: false,
};

const V2: Variant = Variant {
    kind: FastPForKind::Block128Le,
    n: 128,
    big_endian: false,
    interleaved: true,
};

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

/// A word holding four metadata or tail bytes, in the order the decoder reads them.
fn byte_word(bytes: [u8; 4]) -> u32 {
    u32::from_le_bytes(bytes)
}

impl Variant {
    /// Encodes as `mlt-core`'s stream writer does: no values give an empty payload.
    fn encode(self, values: &[u32]) -> Vec<u32> {
        let mut words = Vec::new();
        if !values.is_empty() {
            match self.kind {
                FastPForKind::Block256Be => {
                    FastPForSequential32x256::default().encode(values, &mut words)
                }
                FastPForKind::Block128Le => {
                    FastPForInterleaved32x128::default().encode(values, &mut words)
                }
            }
            .expect("FastPFOR encodes any u32 slice");
        }
        words
    }

    /// The payload of `words`, then of `tail` bytes zero-padded to whole words, in the variant's word order.
    /// Metadata and tail bytes are read from each word's little-endian bytes, whatever the word order.
    fn to_bytes(self, words: &[u32], tail: &[u8]) -> Vec<u8> {
        let mut tail = tail.to_vec();
        tail.resize(tail.len().next_multiple_of(4), 0);
        let tail_words = tail.as_chunks::<4>().0.iter().map(|c| byte_word(*c));
        words
            .iter()
            .copied()
            .chain(tail_words)
            .flat_map(|w| {
                if self.big_endian {
                    w.to_be_bytes()
                } else {
                    w.to_le_bytes()
                }
            })
            .collect()
    }

    fn decode(self, payload: &[u8], num_values: u32) -> Result<Vec<u32>, String> {
        let mut dec = Decoder::with_max_size(u32::MAX);
        decode_fastpfor(payload, num_values, self.kind, &mut dec).map_err(|e| e.to_string())
    }
}

/// The streams the encoder writes, each pinning an edge of the format or of the encoder's choice of width.
fn encoded_cases(v: Variant) -> Vec<(&'static str, Vec<u32>)> {
    let n = v.n;
    let mut example = fill(n + 2, |i| i % 8);
    example[5] = 300;
    example[77] = 20;
    example[n as usize] = 5;
    example[n as usize + 1] = 200;
    let tail_lengths = [0, 127, 128, 16383, 16384, 1 << 21, 1 << 28, u32::MAX];
    let one_bit_wider = |count: u32| fill(n, move |i| if i < count { 0b111 } else { 0b11 });
    // Exceptions cost a position byte each, plus their extra bits, and the block a byte for its max
    // width. v1's encoder does not count the extra bit of an exception one bit wider, which needs no
    // exception array; v2's does. A tie keeps the wider block, which has no exceptions.
    let width_cases = if v.interleaved {
        // 13 exceptions one bit wider cost 13 * 9 + 8 = 125 bits, less than the 128 of widening the
        // block, and 14 cost 134. Four bits wider, 42 cost 42 * 12 + 8 = 512 bits, as much as widening by 4.
        vec![
            ("exceptions_one_bit_wider", one_bit_wider(13)),
            ("one_bit_wider_widens_the_block", one_bit_wider(14)),
            (
                "four_bits_wider_at_equal_cost",
                fill(n, |i| if i < 42 { 0b11_1111 } else { 0b11 }),
            ),
        ]
    } else {
        // 30 exceptions one bit wider cost 30 * 8 + 8 = 248 bits, less than the 256 of widening the
        // block, and 31 cost 256.
        vec![
            ("exceptions_one_bit_wider", one_bit_wider(30)),
            ("one_bit_wider_at_equal_cost", one_bit_wider(31)),
        ]
    };
    let mut cases = vec![
        ("empty", vec![]),
        ("one_value", vec![300]),
        (
            "tail_every_byte_length",
            fill(n - 1, |i| tail_lengths[(i % 8) as usize]),
        ),
        ("block_width_0", fill(n, |_| 0)),
        ("block_width_32", fill(n, |i| 0x8000_0000 + i)),
        ("block_and_tail", fill(n + 1, |i| i * 7)),
        ("spec_example", example),
        ("block_widths_0_to_32", fill(n * 33, |i| low(mix(i), i / n))),
        // A block whose values all share a width has no cheaper width with exceptions.
        ("block_of_one_width", fill(n, |i| exact(mix(i), 9))),
        (
            "exceptions_at_first_and_last",
            fill(2 * n, |i| {
                if i % n == 0 || i % n == n - 1 {
                    0xf_ffff
                } else {
                    i & 3
                }
            }),
        ),
        (
            "exception_array_31",
            fill(n, |i| if i < 31 { 1 << 10 } else { 3 }),
        ),
        (
            "exception_array_32",
            fill(n, |i| if i < 32 { 1 << 10 } else { 3 }),
        ),
        (
            "exception_array_33",
            fill(n, |i| if i < 33 { 1 << 10 } else { 3 }),
        ),
        (
            "exception_array_across_blocks",
            fill(n * 8, |i| if i % n < 20 { (1 << 12) + i } else { i & 3 }),
        ),
        (
            "exception_arrays_of_every_width",
            // Blocks of zeros, each with 4 exceptions of one width from 2 to 32: arrays of every width.
            fill(n * 31, |i| {
                if i % n < 4 {
                    exact(mix(i), 2 + (i / n) % 31)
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
            fill(65536 + n + 1, |i| {
                if mix(i).is_multiple_of(50) {
                    exact(mix(i), 23)
                } else {
                    low(mix(i), 4)
                }
            }),
        ),
    ];
    cases.extend(width_cases);
    cases
}

/// The word after the page starting at word `start`: past its packed blocks, metadata, bitmap and
/// exception arrays. Also returns where its bitmap is.
fn page_end(words: &[u32], start: usize) -> (usize, usize) {
    let meta_size_word = start + words[start] as usize;
    let bitmap_word = meta_size_word + 1 + (words[meta_size_word] as usize).div_ceil(4);
    let mut end = bitmap_word + 1;
    for k in 2..=32 {
        if words[bitmap_word] & (1 << (k - 1)) != 0 {
            end += 1 + (words[end] as usize * k).div_ceil(32);
        }
    }
    (bitmap_word, end)
}

/// Payloads written by hand to reach one decoder branch each.
fn crafted_cases(v: Variant) -> Vec<(&'static str, Expect, u32, Vec<u8>)> {
    use Expect::{Accept, Reject};
    let n = v.n;
    let nu = n as usize;
    // Words a block packs at `width` bits.
    let packed = |width: usize| u32::try_from(nu / 32 * width).expect("fits u32");

    // One block at width 2 with 33 exceptions 9 bits wider: one full and one partial group in array 9.
    // Its metadata is [width 2, 33 exceptions, max width 11, positions 0..33].
    let base = v.encode(&fill(n, |i| if i < 33 { 1 << 10 } else { 3 }));
    let meta_size_word = 1 + base[1] as usize;
    let meta_word = meta_size_word + 1;
    let bitmap_word = meta_word + (base[meta_size_word] as usize).div_ceil(4);
    let patch_word = |word: usize, value: u32| {
        let mut w = base.clone();
        w[word] = value;
        v.to_bytes(&w, &[])
    };
    let patch_meta = |byte: usize, value: u8| {
        let mut w = base.clone();
        let mut bytes = w[meta_word + byte / 4].to_le_bytes();
        bytes[byte % 4] = value;
        w[meta_word + byte / 4] = byte_word(bytes);
        v.to_bytes(&w, &[])
    };
    let truncate_words = |count: usize| v.to_bytes(&base[..base.len() - count], &[]);
    let words = |w: &[u32], tail: &[u8]| v.to_bytes(w, tail);

    let mut block_width_33 = vec![n, 1 + packed(33)];
    block_width_33.resize(block_width_33.len() + packed(33) as usize, 0);
    block_width_33.extend([2, byte_word([33, 0, 0, 0]), 0]);
    // A width-0 block, and an array of a page of two-bit values, all there, that no block uses.
    let mut array_of_a_page = vec![n, 1, 2, 0, 1 << 1, 65536];
    array_of_a_page.resize(array_of_a_page.len() + 4096, 0);
    // A width-0 block with one exception, and an array of 65537 two-bit values, all there.
    let mut array_above_a_page = vec![n, 1, 4, byte_word([0, 1, 2, 0]), 1 << 1, 65537];
    array_above_a_page.resize(array_above_a_page.len() + 4097, 0);
    // A width-2 block with one exception 31 bits wider: max width 33, and array 31 holds its value.
    let mut max_width_33 = vec![n, 1 + packed(2)];
    max_width_33.resize(max_width_33.len() + packed(2) as usize, 0);
    max_width_33.extend([4, byte_word([2, 1, 33, 0]), 1 << 30, 1, 1]);
    // A whole payload of one tail value, then three more bytes.
    let mut not_whole_words = v.to_bytes(&[0], &[0x81]);
    not_whole_words.extend([0; 3]);
    // The fewest whole blocks above 1024 values, for a payload of one word.
    let above_1024 = (1024 / n + 1) * n;
    // A width-1 block whose packed words run on over its metadata, bitmap and four 0x80 tail bytes,
    // each a value of 0, per word the block reads beyond those three.
    let pad = packed(1) as usize - 3;
    let mut into_metadata = vec![n, 1, 2, byte_word([1, 0, 0, 0]), 0];
    into_metadata.resize(into_metadata.len() + pad, byte_word([0x80; 4]));
    let into_metadata_values = n + 4 * u32::try_from(pad).expect("fits u32");
    // The same, a word short of what the block reads.
    let one_word_past = &into_metadata[..into_metadata.len() - 1];
    // A full page whose first block takes exceptions from array 9, then one block that needs
    // array 9 too, while its own page has no such array.
    let two_pages = v.encode(&fill(
        65536 + n,
        |i| if i % 65536 < 33 { 1 << 10 } else { 3 },
    ));
    let (_, second_page) = page_end(&two_pages, 1);
    let (second_bitmap, second_end) = page_end(&two_pages, second_page);
    let mut array_of_an_earlier_page = two_pages[..second_bitmap].to_vec();
    array_of_an_earlier_page.push(0);
    array_of_an_earlier_page.extend_from_slice(&two_pages[second_end..]);
    assert!(
        second_end == two_pages.len(),
        "no tail after the second page"
    );

    let mut cases = vec![
        // The whole payload
        ("zero_values_with_a_payload", Reject, 0, words(&[0], &[])),
        ("payload_not_whole_words", Reject, 1, not_whole_words),
        (
            "more_values_than_1024_per_word",
            Reject,
            above_1024,
            words(&[above_1024], &[]),
        ),
        // The block value count, which must be the value count rounded down to whole blocks
        (
            "blocks_written_as_tail",
            Reject,
            n + 2,
            words(&[0], &vec![0x81; nu + 2]),
        ),
        (
            "block_count_not_a_multiple_of_the_block_size",
            Reject,
            n + 1,
            words(&[n + 1, 2, 2, 0, 0], &[0x81]),
        ),
        (
            "fewer_values_than_the_blocks_hold",
            Reject,
            n - 1,
            v.to_bytes(&base, &[]),
        ),
        // The page header
        (
            "meta_offset_past_the_payload",
            Reject,
            n,
            patch_word(1, 0xffff),
        ),
        // Metadata of one word for a width-0 block, and nothing after it.
        (
            "bitmap_past_the_payload",
            Reject,
            n,
            words(&[n, 1, 4, 0], &[]),
        ),
        // Read as a signed integer, an offset of 2 GiB would point before the page.
        (
            "meta_offset_2_gib",
            Reject,
            n,
            words(&[n, 0x8000_0000, 0, 0], &[]),
        ),
        // The packed blocks end exactly at meta_offset, with no gap and no overlap.
        (
            "packed_blocks_end_before_the_metadata",
            Reject,
            n,
            words(&[n, 2, 0, 2, byte_word([0, 0, 0, 0]), 0], &[]),
        ),
        (
            "packed_block_runs_over_the_metadata",
            Reject,
            into_metadata_values,
            words(&into_metadata, &[]),
        ),
        (
            "packed_block_runs_one_word_past_the_payload",
            Reject,
            into_metadata_values - 4,
            words(one_word_past, &[]),
        ),
        // meta_offset counts from its own word, so 0 would make that word its own metadata size.
        ("meta_offset_0", Reject, n, words(&[n, 0, 0], &[])),
        // Blocks read no metadata past meta_size.
        (
            "metadata_read_past_its_size",
            Reject,
            n,
            words(&[n, 1, 1, byte_word([0, 0, 0, 0]), 0], &[]),
        ),
        // Rounded up to whole words in 32 bits, this size would wrap to 0 and find a bitmap of zeros.
        (
            "metadata_size_near_4_gib",
            Reject,
            n,
            words(&[n, 1, u32::MAX, 0], &[]),
        ),
        // Metadata of 4 bytes, read on through the bitmap and the tail: the last block's
        // max width, or its second exception position, would be the byte after the payload.
        (
            "max_width_past_the_payload",
            Reject,
            6 * n,
            words(&[6 * n, 1, 4, 0, 0, byte_word([0, 0, 0, 1])], &[]),
        ),
        (
            "exception_position_past_the_payload",
            Reject,
            5 * n,
            words(&[5 * n, 1, 4, 0, 0, byte_word([0, 2, 1, 0])], &[]),
        ),
        (
            "metadata_runs_past_the_payload",
            Reject,
            6 * n,
            words(&[6 * n, 1, 2, 0, 0], &[]),
        ),
        // Exception arrays
        (
            "bitmap_bit_for_width_1_is_ignored",
            Accept,
            n,
            patch_word(bitmap_word, base[bitmap_word] | 1),
        ),
        (
            "exception_array_not_in_the_bitmap",
            Reject,
            n,
            patch_word(bitmap_word, 0),
        ),
        (
            "exception_array_of_a_page",
            Accept,
            n,
            words(&array_of_a_page, &[]),
        ),
        (
            "exception_array_larger_than_a_page",
            Reject,
            n,
            words(&array_above_a_page, &[]),
        ),
        // The bitmap names array 2, whose value count would be the word after the payload.
        (
            "exception_array_count_past_the_payload",
            Reject,
            n,
            words(&[n, 1, 2, 0, 1 << 1], &[]),
        ),
        (
            "exception_array_of_an_earlier_page",
            Reject,
            65536 + n,
            words(&array_of_an_earlier_page, &[]),
        ),
        (
            "exception_array_partial_group_cut_short",
            Reject,
            n,
            truncate_words(1),
        ),
        (
            "exception_array_full_group_cut_short",
            Reject,
            n,
            truncate_words(5),
        ),
        // Blocks
        ("block_width_33", Reject, n, words(&block_width_33, &[])),
        (
            "packed_block_runs_past_the_payload",
            Reject,
            n,
            words(&[n, 1, 2, 32, 0], &[]),
        ),
        ("max_width_not_above_width", Reject, n, patch_meta(2, 2)),
        ("max_width_33", Reject, n, words(&max_width_33, &[])),
        // The 34th exception finds array 9 empty.
        (
            "more_exceptions_than_the_array_holds",
            Reject,
            n,
            patch_meta(1, 34),
        ),
        // The tail
        // A u32 takes at most five bytes, so the fifth must end the value.
        (
            "tail_fifth_byte_without_end_bit",
            Reject,
            1,
            words(&[0], &[0x7f, 0x7f, 0x7f, 0x7f, 0x7f]),
        ),
        // The fifth byte carries the top 4 bits, and its other bits are ignored.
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
            "tail_value_after_whole_blocks",
            Reject,
            n,
            v.to_bytes(&base, &[0x81]),
        ),
        (
            "fewer_tail_values_than_the_stream",
            Reject,
            2,
            words(&[0], &[0x81]),
        ),
    ];
    // A position byte cannot reach 256, so only a block of fewer values has positions outside it.
    if let Ok(outside) = u8::try_from(n) {
        cases.push((
            "exception_position_outside_the_block",
            Reject,
            n,
            patch_meta(3, outside),
        ));
    }
    // Only v2 packs exception arrays in interleaved groups of 128. Two blocks of 64 exceptions 9 bits
    // wider fill array 9 with exactly one such group, at the end of the payload.
    if v.interleaved {
        let one_group = v.encode(&fill(2 * n, |i| if i % n < 64 { 1 << 10 } else { 3 }));
        cases.push((
            "exception_array_group_of_128_cut_short",
            Reject,
            2 * n,
            v.to_bytes(&one_group[..one_group.len() - 1], &[]),
        ));
    }
    cases
}

fn write(
    v: Variant,
    dir: &Path,
    name: &str,
    payload: &[u8],
    num_values: u32,
    encoded: bool,
) -> Result<Vec<u32>, String> {
    let result = v.decode(payload, num_values);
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

/// Rewrites every case of one variant in `dir`, and panics where `mlt-core` does not do what a case is meant to show.
fn generate_variant(v: Variant, dir: &Path) {
    fs::create_dir_all(dir).expect("create fixture dir");
    for entry in fs::read_dir(dir).expect("read fixture dir") {
        let path = entry.expect("dir entry").path();
        if path.is_file()
            && matches!(
                path.extension().and_then(|e| e.to_str()),
                Some("bin" | "json")
            )
        {
            fs::remove_file(path).expect("remove old fixture");
        }
    }
    for (name, values) in encoded_cases(v) {
        let num_values = u32::try_from(values.len()).expect("fits u32");
        let decoded = write(
            v,
            dir,
            name,
            &v.to_bytes(&v.encode(&values), &[]),
            num_values,
            true,
        );
        assert_eq!(
            decoded.as_deref(),
            Ok(&values[..]),
            "{name} does not round-trip"
        );
    }
    for (name, expect, num_values, payload) in crafted_cases(v) {
        let got = if write(v, dir, name, &payload, num_values, false).is_ok() {
            Expect::Accept
        } else {
            Expect::Reject
        };
        assert_eq!(got, expect, "mlt-core does not {expect:?} {name}");
    }
}

/// The v1 vectors from the C++ `FastPFor` tests, as `(encoded, decoded)` big-endian words,
/// embedded so they do not depend on where the cases are written.
const CPP_VECTORS: [(&[u8], &[u8]); 4] = [
    (
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector1_encoded.bin"),
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector1_decoded.bin"),
    ),
    (
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector2_encoded.bin"),
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector2_decoded.bin"),
    ),
    (
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector3_encoded.bin"),
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector3_decoded.bin"),
    ),
    (
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector4_encoded.bin"),
        include_bytes!("../../../test/fixtures/fastpfor/0x01/cpp/vector4_decoded.bin"),
    ),
];

/// Adds the C++ vectors as cases: `mlt-core` must decode each to the C++ values, and encode those
/// values to the C++ bytes.
fn generate_cpp_vectors(dir: &Path) {
    for (i, (payload, decoded)) in CPP_VECTORS.iter().enumerate() {
        let values: Vec<u32> = decoded
            .as_chunks::<4>()
            .0
            .iter()
            .map(|c| u32::from_be_bytes(*c))
            .collect();
        let num_values = u32::try_from(values.len()).expect("fits u32");
        let name = format!("cpp_vector{}", i + 1);
        let encoded = V1.to_bytes(&V1.encode(&values), &[]) == *payload;
        let result = write(V1, dir, &name, payload, num_values, encoded);
        assert_eq!(
            result.as_deref(),
            Ok(&values[..]),
            "{name} decodes differently from C++"
        );
        assert!(encoded, "{name} encodes differently from C++");
    }
}

/// Writes the cases of both variants under `dir`, in `0x01` and `0x02`.
pub fn generate(dir: &Path) {
    generate_variant(V1, &dir.join("0x01"));
    generate_cpp_vectors(&dir.join("0x01"));
    generate_variant(V2, &dir.join("0x02"));
}
