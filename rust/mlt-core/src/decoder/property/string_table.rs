use std::borrow::Cow;

#[cfg(feature = "decoding")]
use bitvec::order::Lsb0;
#[cfg(feature = "decoding")]
use bitvec::slice::BitSlice;
use usize_cast::IntoUsize as _;

#[cfg(feature = "decoding")]
use crate::decoder::ParsedStrings;
#[cfg(feature = "decoding")]
use crate::errors::AsMltError as _;
#[cfg(feature = "decoding")]
use crate::{Decoder, MltError, MltResult};

/// A corpus and where each of its strings ends, every end checked to fall on a character boundary.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) struct StringTable<'a> {
    corpus: Cow<'a, str>,
    ends: Vec<u32>,
}

impl StringTable<'_> {
    #[must_use]
    pub(crate) fn len(&self) -> usize {
        self.ends.len()
    }

    #[must_use]
    pub(crate) fn corpus(&self) -> &str {
        &self.corpus
    }

    /// The string of `entry`, or [`None`] past the last entry.
    #[must_use]
    pub(crate) fn get(&self, entry: usize) -> Option<&str> {
        let end = *self.ends.get(entry)?;
        let start = entry
            .checked_sub(1)
            .and_then(|prev| self.ends.get(prev).copied())
            .unwrap_or(0);
        self.corpus.get(start.into_usize()..end.into_usize())
    }

    /// Every entry in order.
    pub(crate) fn entries(&self) -> impl ExactSizeIterator<Item = &str> {
        (0..self.len()).map(|entry| self.get(entry).unwrap_or_default())
    }
}

#[cfg(feature = "decoding")]
impl<'a> StringTable<'a> {
    /// One entry per length in `lengths`, each end checked against `corpus`.
    ///
    /// With `presence`, a row whose bit is unset takes no length and gets an empty entry.
    pub(crate) fn decode(
        corpus: Cow<'a, str>,
        lengths: &[u32],
        presence: Option<&BitSlice<u8, Lsb0>>,
        dec: &mut Decoder,
    ) -> MltResult<Self> {
        let mut ends = dec.alloc(presence.map_or(lengths.len(), BitSlice::len))?;
        let mut end = 0;
        let mut next = lengths.iter().copied();
        if let Some(presence) = presence {
            let mismatch =
                || MltError::PresenceValueCountMismatch(presence.count_ones(), lengths.len());
            for present in presence.iter().by_vals() {
                if present {
                    let len = next.next().ok_or_else(mismatch)?;
                    end = Self::next_end(&corpus, ends.len(), end, len)?;
                }
                ends.push(end);
            }
            if next.next().is_some() {
                return Err(mismatch());
            }
        } else {
            for len in next {
                end = Self::next_end(&corpus, ends.len(), end, len)?;
                ends.push(end);
            }
        }
        Ok(Self { corpus, ends })
    }

    /// The end of entry `index`, `len` bytes after `end`, rejected past `corpus` or inside one of its characters.
    fn next_end(corpus: &str, index: usize, end: u32, len: u32) -> MltResult<u32> {
        let end = end.checked_add(len).or_overflow()?;
        if corpus.is_char_boundary(end.into_usize()) {
            Ok(end)
        } else if end.into_usize() > corpus.len() {
            Err(MltError::StringPastCorpus {
                index,
                end,
                len: corpus.len(),
            })
        } else {
            Err(MltError::StringSplitsChar { index, end })
        }
    }

    /// One code per row, each checked against this table, and [`ParsedStrings::NULL_CODE`] where `presence` is unset.
    pub(crate) fn row_codes(
        &self,
        codes: Vec<u32>,
        presence: Option<&BitSlice<u8, Lsb0>>,
        dec: &mut Decoder,
    ) -> MltResult<Vec<u32>> {
        let entries = self.len();
        let Some(presence) = presence else {
            for &code in &codes {
                if code.into_usize() >= entries {
                    return Err(MltError::DictIndexOutOfBounds(code, entries));
                }
            }
            return Ok(codes);
        };
        let mismatch = || MltError::PresenceValueCountMismatch(presence.count_ones(), codes.len());
        let mut rows = dec.alloc(presence.len())?;
        let mut next = codes.iter().copied();
        for present in presence.iter().by_vals() {
            rows.push(if present {
                let code = next.next().ok_or_else(mismatch)?;
                if code.into_usize() >= entries {
                    return Err(MltError::DictIndexOutOfBounds(code, entries));
                }
                code
            } else {
                ParsedStrings::NULL_CODE
            });
        }
        if next.next().is_some() {
            return Err(mismatch());
        }
        Ok(rows)
    }
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use bitvec::bitvec;

    use super::*;
    use crate::test_helpers::dec;

    fn table<'a>(
        corpus: &'a str,
        lengths: &[u32],
        presence: Option<&BitSlice<u8, Lsb0>>,
    ) -> MltResult<StringTable<'a>> {
        StringTable::decode(Cow::Borrowed(corpus), lengths, presence, &mut dec())
    }

    #[test]
    fn entries_follow_the_lengths() {
        let table = table("abbccc", &[1, 2, 0, 3], None).expect("valid");
        assert_eq!(table.entries().collect::<Vec<_>>(), ["a", "bb", "", "ccc"]);
        assert_eq!(table.get(4), None);
    }

    #[test]
    fn multibyte_entries_read_back_whole() {
        let table = table("\u{b5}\u{20ac}\u{b5}", &[2, 5], None).expect("valid");
        assert_eq!(
            table.entries().collect::<Vec<_>>(),
            ["\u{b5}", "\u{20ac}\u{b5}"]
        );
    }

    #[test]
    fn an_unset_presence_bit_adds_an_empty_entry() {
        let presence = bitvec![u8, Lsb0; 0, 1, 0, 0, 1];
        let table = table("ab", &[1, 1], Some(&presence)).expect("valid");
        assert_eq!(table.entries().collect::<Vec<_>>(), ["", "a", "", "", "b"]);
    }

    #[test]
    fn an_end_past_the_corpus_is_rejected() {
        let err = table("ab", &[1, 5], None).expect_err("past the corpus");
        assert!(
            matches!(
                err,
                MltError::StringPastCorpus {
                    index: 1,
                    end: 6,
                    len: 2
                }
            ),
            "{err:?}"
        );
    }

    #[test]
    fn an_end_inside_a_character_is_rejected() {
        let err = table("\u{b5}", &[1, 1], None).expect_err("splits a character");
        assert!(
            matches!(err, MltError::StringSplitsChar { index: 0, end: 1 }),
            "{err:?}"
        );
    }

    #[test]
    fn an_end_past_u32_is_rejected() {
        let err = table("a", &[1, u32::MAX], None).expect_err("overflows");
        assert!(matches!(err, MltError::IntegerOverflow), "{err:?}");
    }

    #[test]
    fn presence_with_too_few_lengths_reports_the_set_bits() {
        let presence = bitvec![u8, Lsb0; 1, 0, 1, 1];
        let err = table("ab", &[1, 1], Some(&presence)).expect_err("too few lengths");
        assert!(
            matches!(err, MltError::PresenceValueCountMismatch(3, 2)),
            "{err:?}"
        );
    }

    #[test]
    fn presence_with_too_many_lengths_reports_the_set_bits() {
        let presence = bitvec![u8, Lsb0; 1, 0];
        let err = table("ab", &[1, 1], Some(&presence)).expect_err("too many lengths");
        assert!(
            matches!(err, MltError::PresenceValueCountMismatch(1, 2)),
            "{err:?}"
        );
    }

    #[test]
    fn row_codes_fill_unset_rows_with_the_null_code() {
        let table = table("ab", &[1, 1], None).expect("valid");
        let presence = bitvec![u8, Lsb0; 1, 0, 1];
        let rows = table
            .row_codes(vec![1, 0], Some(&presence), &mut dec())
            .expect("valid codes");
        assert_eq!(rows, [1, ParsedStrings::NULL_CODE, 0]);
    }

    #[test]
    fn a_code_past_the_table_is_rejected() {
        let table = table("a", &[1], None).expect("valid");
        let err = table
            .row_codes(vec![0, 1], None, &mut dec())
            .expect_err("code past the table");
        assert!(
            matches!(err, MltError::DictIndexOutOfBounds(1, 1)),
            "{err:?}"
        );
    }

    #[test]
    fn row_codes_with_too_few_codes_report_the_set_bits() {
        let table = table("a", &[1], None).expect("valid");
        let presence = bitvec![u8, Lsb0; 1, 1];
        let err = table
            .row_codes(vec![0], Some(&presence), &mut dec())
            .expect_err("too few codes");
        assert!(
            matches!(err, MltError::PresenceValueCountMismatch(2, 1)),
            "{err:?}"
        );
    }
}
