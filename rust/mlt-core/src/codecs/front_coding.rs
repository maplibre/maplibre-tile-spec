//! Front coding, which stores a sorted dictionary as shared-prefix lengths and the suffixes that follow them.

#[cfg(feature = "decoding")]
use usize_cast::IntoUsize as _;

#[cfg(feature = "decoding")]
use crate::MltError::{
    FrontCodedOddLengthCount, FrontCodedPrefixTooLong, FrontCodedSuffixOutOfBounds,
    FrontCodedTrailingSuffixBytes,
};
#[cfg(feature = "decoding")]
use crate::{Decoder, MltResult};

/// A sorted dictionary with each entry's prefix shared with its predecessor factored out.
///
/// Reconstruction is sequential: entry `i` is the first `prefix_lengths[i]` bytes of entry
/// `i - 1` followed by its own suffix.
/// Prefixes are measured in bytes and may split a character, since only the concatenation
/// has to be valid UTF-8.
#[cfg(feature = "simple-encoding")]
#[derive(Debug, Clone, PartialEq, Eq, Default)]
pub(crate) struct FrontCoded {
    /// Bytes entry `i` shares with entry `i - 1`, always `0` for the first entry.
    pub prefix_lengths: Vec<u32>,
    /// Bytes of entry `i` that follow its shared prefix.
    pub suffix_lengths: Vec<u32>,
    /// The suffixes back to back.
    pub suffixes: Vec<u8>,
}

#[cfg(feature = "simple-encoding")]
impl FrontCoded {
    /// The two length runs as one stream, all prefix lengths then all suffix lengths.
    #[cfg(feature = "simple-encoding")]
    pub(crate) fn to_lengths(&self) -> Vec<u32> {
        let mut lengths = Vec::with_capacity(self.prefix_lengths.len() * 2);
        lengths.extend_from_slice(&self.prefix_lengths);
        lengths.extend_from_slice(&self.suffix_lengths);
        lengths
    }
}

/// Factor out each entry's prefix shared with its predecessor.
///
/// `sorted` is expected in lexicographic order, which is what makes neighbours share prefixes.
#[cfg(feature = "simple-encoding")]
pub(crate) fn front_code(sorted: &[&str]) -> FrontCoded {
    let mut coded = FrontCoded {
        prefix_lengths: Vec::with_capacity(sorted.len()),
        suffix_lengths: Vec::with_capacity(sorted.len()),
        suffixes: Vec::new(),
    };
    let mut previous: &[u8] = b"";
    for entry in sorted {
        let entry = entry.as_bytes();
        let shared = common_prefix_len(previous, entry);
        coded
            .prefix_lengths
            .push(u32::try_from(shared).expect("infallible: a tile's entries fit in u32 bytes"));
        coded.suffix_lengths.push(
            u32::try_from(entry.len() - shared)
                .expect("infallible: a tile's entries fit in u32 bytes"),
        );
        coded.suffixes.extend_from_slice(&entry[shared..]);
        previous = entry;
    }
    coded
}

/// The two length runs of a front-coded dictionary, split out of the one stream that carries them.
///
/// [`Self::split`] is the only place the stream's even count is checked, so walking the pairs
/// cannot meet a prefix length that has no suffix length beside it.
#[cfg(feature = "decoding")]
#[derive(Debug, Clone, Copy)]
pub(crate) struct FrontLengths<'a> {
    prefixes: &'a [u32],
    suffixes: &'a [u32],
}

#[cfg(feature = "decoding")]
impl<'a> FrontLengths<'a> {
    /// Split the combined stream [`FrontCoded::to_lengths`] wrote back into its two runs.
    #[cfg(feature = "decoding")]
    pub(crate) fn split(lengths: &'a [u32]) -> MltResult<Self> {
        if !lengths.len().is_multiple_of(2) {
            return Err(FrontCodedOddLengthCount(lengths.len()));
        }
        let (prefixes, suffixes) = lengths.split_at(lengths.len() / 2);
        Ok(Self { prefixes, suffixes })
    }

    /// How many entries the dictionary holds.
    #[cfg(feature = "decoding")]
    fn count(self) -> usize {
        self.prefixes.len()
    }

    /// Each entry's shared prefix length beside its suffix length.
    #[cfg(feature = "decoding")]
    fn pairs(self) -> impl Iterator<Item = (usize, usize)> + 'a {
        self.prefixes
            .iter()
            .zip(self.suffixes)
            .map(|(&prefix, &suffix)| (prefix.into_usize(), suffix.into_usize()))
    }
}

/// Rebuild a front-coded dictionary into its entries back to back, with each entry's byte length.
///
/// Each copied prefix is charged to `dec` before it is copied, since repeated long prefixes
/// can grow the entries far beyond the suffix blob.
#[cfg(feature = "decoding")]
pub(crate) fn front_decode(
    lengths: FrontLengths<'_>,
    suffixes: &[u8],
    dec: &mut Decoder,
) -> MltResult<(String, Vec<u32>)> {
    dec.consume_items::<u8>(suffixes.len())?;
    let mut entries = Vec::with_capacity(suffixes.len());
    let mut entry_lengths = dec.alloc(lengths.count())?;
    // Where the previous entry starts in `entries`, so its prefix can be copied forward.
    let mut previous_start = 0_usize;
    // Shrinking the remainder rather than tracking an offset keeps the suffix cursor in bounds.
    let mut remaining = suffixes;
    for (index, (shared, suffix_len)) in lengths.pairs().enumerate() {
        let available = entries.len() - previous_start;
        if shared > available {
            return Err(FrontCodedPrefixTooLong {
                index,
                shared,
                available,
            });
        }
        #[expect(
            clippy::unnecessary_lazy_evaluations,
            reason = "an eager error is dropped on every success"
        )]
        let (suffix, rest) =
            remaining
                .split_at_checked(suffix_len)
                .ok_or_else(|| FrontCodedSuffixOutOfBounds {
                    index,
                    needed: suffix_len,
                    available: remaining.len(),
                })?;
        remaining = rest;

        dec.consume_items::<u8>(shared)?;
        let start = entries.len();
        entries.extend_from_within(previous_start..previous_start + shared);
        entries.extend_from_slice(suffix);
        previous_start = start;
        entry_lengths.push(
            u32::try_from(shared + suffix_len)
                .expect("infallible: an entry is bounded by the suffix blob, which fits u32"),
        );
    }
    if !remaining.is_empty() {
        return Err(FrontCodedTrailingSuffixBytes(remaining.len()));
    }
    Ok((String::from_utf8(entries)?, entry_lengths))
}

/// How many leading bytes two entries share.
#[cfg(feature = "simple-encoding")]
fn common_prefix_len(a: &[u8], b: &[u8]) -> usize {
    a.iter().zip(b).take_while(|(x, y)| x == y).count()
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use rstest::rstest;

    use super::*;
    use crate::MltError;

    fn decode(lengths: &[u32], suffixes: &[u8]) -> MltResult<(String, Vec<u32>)> {
        front_decode(
            FrontLengths::split(lengths)?,
            suffixes,
            &mut Decoder::default(),
        )
    }

    fn roundtrip(entries: &[&str]) -> Vec<String> {
        let coded = front_code(entries);
        let (corpus, lengths) = decode(&coded.to_lengths(), &coded.suffixes).unwrap();
        let mut out = Vec::new();
        let mut at = 0_usize;
        for len in lengths {
            let len = len as usize;
            out.push(corpus[at..at + len].to_string());
            at += len;
        }
        out
    }

    #[rstest]
    #[case::empty(&[])]
    #[case::single(&["amsterdam"])]
    #[case::no_shared_prefix(&["alpha", "beta", "gamma"])]
    #[case::deep_shared_prefix(&["name", "name:de", "name:de:formal", "name:en"])]
    #[case::entry_is_a_prefix_of_the_next(&["san", "san jose", "san jose del cabo"])]
    #[case::empty_entry_first(&["", "a", "ab"])]
    #[case::repeated_neighbours(&["dup", "dup", "dup"])]
    #[case::multibyte_shared_prefix(&["Ünterföhring", "Ünterhaching", "Ünterschleißheim"])]
    #[case::shared_prefix_splits_a_character(&["日本橋", "日本語"])]
    #[case::suffixes_are_not_valid_utf8_alone(&["aé", "aê"])]
    #[case::unsorted_input(&["zebra", "apple", "zebu"])]
    fn front_coding_roundtrips(#[case] entries: &[&str]) {
        assert_eq!(roundtrip(entries), entries);
    }

    #[test]
    fn a_shared_prefix_is_stored_once() {
        let coded = front_code(&["name:de", "name:de:formal"]);
        assert_eq!(coded.prefix_lengths, [0, 7]);
        assert_eq!(coded.suffix_lengths, [7, 7]);
        assert_eq!(coded.suffixes, b"name:de:formal");
    }

    #[test]
    fn lengths_carry_the_prefixes_then_the_suffixes() {
        let coded = front_code(&["ab", "abc"]);
        assert_eq!(coded.to_lengths(), [0, 2, 2, 1]);
    }

    #[test]
    fn a_suffix_blob_need_not_be_valid_utf8() {
        let coded = front_code(&["aé", "aê"]);
        assert_eq!(coded.suffixes, [0x61, 0xC3, 0xA9, 0xAA]);
        assert!(str::from_utf8(&coded.suffixes).is_err());
    }

    #[test]
    fn splitting_rejects_an_odd_lengths_stream() {
        let err = FrontLengths::split(&[0, 1, 2]).unwrap_err();
        assert!(matches!(err, FrontCodedOddLengthCount(3)), "{err:?}");
    }

    #[test]
    fn decode_rejects_a_prefix_longer_than_its_predecessor() {
        let err = decode(&[0, 9, 2, 1], b"abc").unwrap_err();
        assert!(
            matches!(
                err,
                FrontCodedPrefixTooLong {
                    index: 1,
                    shared: 9,
                    available: 2
                }
            ),
            "{err:?}"
        );
    }

    #[test]
    fn decode_rejects_a_suffix_running_past_the_blob() {
        let err = decode(&[0, 0, 2, 9], b"ab").unwrap_err();
        assert!(
            matches!(
                err,
                FrontCodedSuffixOutOfBounds {
                    index: 1,
                    needed: 9,
                    available: 0
                }
            ),
            "{err:?}"
        );
    }

    #[test]
    fn decode_rejects_suffix_bytes_after_the_last_entry() {
        let err = decode(&[0, 0, 2, 1], b"abcd").unwrap_err();
        assert!(matches!(err, FrontCodedTrailingSuffixBytes(1)), "{err:?}");
    }

    #[test]
    fn decode_rejects_an_odd_lengths_stream() {
        let err = decode(&[0, 1, 2], b"").unwrap_err();
        assert!(matches!(err, FrontCodedOddLengthCount(3)), "{err:?}");
    }

    #[test]
    fn decode_charges_every_copied_prefix() {
        let entries = 1000_u32;
        let mut lengths = vec![0];
        lengths.extend(std::iter::repeat_n(64, entries as usize - 1));
        lengths.push(64);
        lengths.extend(std::iter::repeat_n(0, entries as usize - 1));
        let suffix = [b'a'; 64];
        let mut dec = Decoder::with_max_size(64 * entries - 1);
        let err =
            front_decode(FrontLengths::split(&lengths).unwrap(), &suffix, &mut dec).unwrap_err();
        assert!(
            matches!(err, MltError::MemoryLimitExceeded { .. }),
            "{err:?}"
        );
    }

    #[test]
    fn decode_rejects_a_corpus_that_is_not_utf8() {
        let err = decode(&[0, 1], &[0xFF]).unwrap_err();
        assert!(matches!(err, MltError::FromUtf8(_)), "{err:?}");
    }

    mod properties {
        use hegel::generators as gs;

        use super::*;

        #[hegel::composite]
        fn sorted_entries(tc: &hegel::TestCase) -> Vec<String> {
            let stems = tc.draw(gs::vecs(gs::text().max_size(6)).min_size(1).max_size(4));
            let count = tc.draw(gs::integers::<usize>().max_value(60));
            let mut entries: Vec<String> = (0..count)
                .map(|_| {
                    let at = tc.draw(gs::integers::<usize>().max_value(stems.len() - 1));
                    let tail = tc.draw(gs::text().max_size(6));
                    format!("{}{tail}", stems[at])
                })
                .collect();
            let repeats = tc.draw(gs::integers::<usize>().max_value(4));
            for _ in 0..repeats {
                if let Some(first) = entries.first().cloned() {
                    entries.push(first);
                }
            }
            entries.sort();
            entries
        }

        #[hegel::test]
        fn sorted_entries_with_duplicates_decode_back_to_themselves(tc: hegel::TestCase) {
            let entries = tc.draw(sorted_entries());
            let borrowed: Vec<&str> = entries.iter().map(String::as_str).collect();
            let coded = front_code(&borrowed);
            let (corpus, lengths) = front_decode(
                FrontLengths::split(&coded.to_lengths()).unwrap(),
                &coded.suffixes,
                &mut Decoder::default(),
            )
            .unwrap();
            let mut decoded = Vec::new();
            let mut at = 0_usize;
            for len in lengths {
                let len = len as usize;
                decoded.push(corpus[at..at + len].to_string());
                at += len;
            }
            assert_eq!(decoded, entries);
        }

        #[hegel::test]
        fn prefix_lengths_count_the_bytes_shared_with_the_previous_entry(tc: hegel::TestCase) {
            let entries = tc.draw(sorted_entries());
            let borrowed: Vec<&str> = entries.iter().map(String::as_str).collect();
            let coded = front_code(&borrowed);
            let mut expected_prefixes = Vec::new();
            let mut previous: &[u8] = b"";
            for entry in &borrowed {
                expected_prefixes
                    .push(u32::try_from(common_prefix_len(previous, entry.as_bytes())).unwrap());
                previous = entry.as_bytes();
            }
            assert_eq!(coded.prefix_lengths, expected_prefixes);
        }
    }
}
