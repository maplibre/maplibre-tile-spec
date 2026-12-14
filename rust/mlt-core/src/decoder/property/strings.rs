#[cfg(feature = "decoding")]
use std::borrow::Cow;

#[cfg(feature = "decoding")]
use bitvec::order::Lsb0;
#[cfg(feature = "decoding")]
use bitvec::slice::BitSlice;
use usize_cast::IntoUsize as _;

use crate::RawSharedDict;
#[cfg(feature = "decoding")]
use crate::RawSharedDictItem;
#[cfg(all(feature = "decoding", feature = "unstable-v2"))]
use crate::codecs::front_coding::{FrontLengths, front_decode};
#[cfg(feature = "decoding")]
use crate::codecs::fsst::{decode_fsst, decode_fsst_bytes};
use crate::decoder::property::StringRows;
#[cfg(feature = "decoding")]
use crate::decoder::property::StringTable;
#[cfg(feature = "decoding")]
use crate::decoder::{
    ColumnStorage, DictLayout, DictionaryType, LengthType, OffsetType, RawPresence, RawStream,
    StreamType, StringLayout, sum_bytes,
};
#[cfg(feature = "decoding")]
use crate::decoder::{ParsedLayer01, ParsedProperty};
use crate::decoder::{
    ParsedSharedDict, ParsedSharedDictItem, ParsedStrings, RawFsstData, RawPlainData,
    RawSharedDictEncoding, RawStrings, RawStringsEncoding,
};
#[cfg(feature = "decoding")]
use crate::errors::AsMltError as _;
#[cfg(feature = "decoding")]
use crate::{Decoder, MltResult};

impl ParsedStrings<'_> {
    /// The code of a null value in [`Self::dictionary`].
    pub const NULL_CODE: u32 = u32::MAX;

    #[must_use]
    pub fn feature_count(&self) -> usize {
        match &self.rows {
            StringRows::Each(_) => self.table.len(),
            StringRows::Coded(codes) => codes.len(),
        }
    }

    #[must_use]
    pub fn presence_bools(&self) -> Vec<bool> {
        match &self.rows {
            StringRows::Each(Some(presence)) => presence.iter().by_vals().collect(),
            StringRows::Each(None) => vec![true; self.table.len()],
            StringRows::Coded(codes) => codes.iter().map(|&code| code != Self::NULL_CODE).collect(),
        }
    }

    #[must_use]
    pub fn get(&self, idx: u32) -> Option<&str> {
        let idx = idx.into_usize();
        match &self.rows {
            StringRows::Each(presence) => {
                if presence
                    .as_ref()
                    .is_some_and(|p| !p.get(idx).is_some_and(|b| *b))
                {
                    return None;
                }
                self.table.get(idx)
            }
            StringRows::Coded(codes) => {
                let code = *codes.get(idx)?;
                if code == Self::NULL_CODE {
                    return None;
                }
                self.table.get(code.into_usize())
            }
        }
    }

    /// A dictionary-coded column as its entries and the entry each value names, or
    /// [`Self::NULL_CODE`] for a null; [`None`] for a column that stores each value.
    #[must_use]
    pub fn dictionary(&self) -> Option<(impl ExactSizeIterator<Item = &str>, &[u32])> {
        match &self.rows {
            StringRows::Coded(codes) => Some((self.table.entries(), codes.as_slice())),
            StringRows::Each(_) => None,
        }
    }

    #[must_use]
    pub fn dense_values(&self) -> Vec<String> {
        self.values().flatten().map(str::to_string).collect()
    }

    #[must_use]
    pub fn materialize(&self) -> Vec<Option<String>> {
        self.values().map(|v| v.map(str::to_string)).collect()
    }

    /// Each value in turn, [`None`] for a null.
    pub(crate) fn values(&self) -> impl Iterator<Item = Option<&str>> {
        (0..u32::try_from(self.feature_count()).unwrap_or(u32::MAX)).map(|i| self.get(i))
    }

    /// The bytes a copy of every value takes, a dictionary entry counted once per feature naming it.
    #[cfg(feature = "decoding")]
    fn copy_bytes(&self) -> usize {
        sum_bytes(self.values().flatten().map(str::len))
    }
}

#[cfg(feature = "decoding")]
impl<'a> ParsedStrings<'a> {
    /// A column storing each value, one length per present feature.
    fn plain(
        name: &'a str,
        corpus: Cow<'a, str>,
        lengths: &[u32],
        presence: Option<Cow<'a, BitSlice<u8, Lsb0>>>,
        dec: &mut Decoder,
    ) -> MltResult<Self> {
        let table = StringTable::decode(corpus, lengths, presence.as_deref(), dec)?;
        Ok(Self {
            name,
            table,
            rows: StringRows::Each(presence),
        })
    }

    /// A dictionary-coded column, so that a few entries repeated over many values are never copied out.
    fn coded(
        name: &'a str,
        dictionary: Cow<'a, str>,
        lengths: &[u32],
        codes: Vec<u32>,
        presence: Option<&BitSlice<u8, Lsb0>>,
        dec: &mut Decoder,
    ) -> MltResult<Self> {
        let table = StringTable::decode(dictionary, lengths, None, dec)?;
        let codes = table.row_codes(codes, presence, dec)?;
        Ok(Self {
            name,
            table,
            rows: StringRows::Coded(codes),
        })
    }
}

#[cfg(feature = "decoding")]
impl ParsedLayer01<'_> {
    /// Charge `dec` for a copy of every string property value, before copying them out.
    /// A dictionary code is a few bits naming a whole entry, so the copies can far outgrow the decoded layer.
    pub fn charge_string_copies(&self, dec: &mut Decoder) -> MltResult<()> {
        let bytes = sum_bytes(self.properties().iter().map(|property| match property {
            ParsedProperty::Str(strings) => strings.copy_bytes(),
            ParsedProperty::SharedDict(dict) => dict.copy_bytes(),
            ParsedProperty::Bool(_)
            | ParsedProperty::I8(_)
            | ParsedProperty::U8(_)
            | ParsedProperty::I32(_)
            | ParsedProperty::U32(_)
            | ParsedProperty::I64(_)
            | ParsedProperty::U64(_)
            | ParsedProperty::F32(_)
            | ParsedProperty::F64(_) => 0,
        }));
        dec.consume_copies(bytes)
    }
}

impl PartialEq for ParsedStrings<'_> {
    fn eq(&self, other: &Self) -> bool {
        self.name == other.name && self.values().eq(other.values())
    }
}

impl Eq for ParsedStrings<'_> {}

impl ParsedSharedDict<'_> {
    /// The child columns reading this dictionary, in wire order.
    #[must_use]
    pub fn items(&self) -> &[ParsedSharedDictItem<'_>] {
        &self.items
    }

    #[must_use]
    pub fn corpus(&self) -> &str {
        self.table.corpus()
    }

    /// The bytes a copy of every child's values takes, an entry counted once per feature naming it.
    #[cfg(feature = "decoding")]
    fn copy_bytes(&self) -> usize {
        sum_bytes(
            self.items
                .iter()
                .flat_map(|item| (0..item.feature_count()).filter_map(|i| item.get(self, i)))
                .map(str::len),
        )
    }
}

impl ParsedSharedDictItem<'_> {
    /// Number of features this child spans, present or not.
    #[must_use]
    pub fn feature_count(&self) -> usize {
        self.codes.len()
    }

    #[must_use]
    pub fn get<'a>(&self, shared_dict: &'a ParsedSharedDict<'_>, i: usize) -> Option<&'a str> {
        let code = *self.codes.get(i)?;
        if code == ParsedStrings::NULL_CODE {
            return None;
        }
        shared_dict.table.get(code.into_usize())
    }
}

impl<'a> RawPlainData<'a> {
    #[cfg(feature = "decoding")]
    pub fn new(lengths: RawStream<'a>, data: RawStream<'a>) -> MltResult<Self> {
        validate_stream!(
            lengths,
            StreamType::Length(LengthType::VarBinary | LengthType::Dictionary)
        );
        validate_stream!(
            data,
            StreamType::Data(
                DictionaryType::None | DictionaryType::Single | DictionaryType::Shared
            )
        );
        Ok(Self { lengths, data })
    }

    #[cfg(feature = "decoding")]
    pub fn decode(self, dec: &mut Decoder) -> MltResult<(&'a str, Vec<u32>)> {
        let (data, lengths) = self.decode_bytes(dec)?;
        Ok((str::from_utf8(data)?, lengths))
    }

    /// As [`Self::decode`], for a blob that is only valid UTF-8 once its caller reassembles it.
    #[cfg(feature = "decoding")]
    pub fn decode_bytes(self, dec: &mut Decoder) -> MltResult<(&'a [u8], Vec<u32>)> {
        Ok((self.data.data, self.lengths.decode_ints(dec)?))
    }
}

impl<'a> RawFsstData<'a> {
    #[cfg(feature = "decoding")]
    pub fn new(
        symbol_lengths: RawStream<'a>,
        symbol_table: RawStream<'a>,
        lengths: RawStream<'a>,
        corpus: RawStream<'a>,
    ) -> MltResult<Self> {
        validate_stream!(symbol_lengths, StreamType::Length(LengthType::Symbol));
        validate_stream!(symbol_table, StreamType::Data(DictionaryType::Fsst));
        validate_stream!(lengths, StreamType::Length(LengthType::Dictionary));
        validate_stream!(
            corpus,
            StreamType::Data(DictionaryType::Single | DictionaryType::Shared)
        );
        Ok(Self {
            symbol_lengths,
            symbol_table,
            lengths,
            corpus,
        })
    }

    #[cfg(feature = "decoding")]
    pub fn decode(self, dec: &mut Decoder) -> MltResult<(String, Vec<u32>)> {
        decode_fsst(self, dec)
    }

    /// As [`Self::decode`], for a corpus that is only valid UTF-8 once its caller reassembles it.
    #[cfg(feature = "decoding")]
    pub fn decode_bytes(self, dec: &mut Decoder) -> MltResult<(Vec<u8>, Vec<u32>)> {
        decode_fsst_bytes(self, dec)
    }
}

impl<'a> RawStringsEncoding<'a> {
    #[cfg(feature = "decoding")]
    #[must_use]
    pub fn plain(plain_data: RawPlainData<'a>, blob: DictLayout) -> Self {
        Self::Plain(plain_data, blob)
    }

    #[cfg(feature = "decoding")]
    pub fn dictionary(
        plain_data: RawPlainData<'a>,
        offsets: RawStream<'a>,
        dict: DictLayout,
    ) -> MltResult<Self> {
        validate_stream!(offsets, StreamType::Offset(OffsetType::String));
        Ok(Self::Dictionary {
            plain_data,
            offsets,
            dict,
        })
    }

    #[cfg(feature = "decoding")]
    #[must_use]
    pub fn fsst_plain(fsst_data: RawFsstData<'a>) -> Self {
        Self::FsstPlain(fsst_data)
    }

    #[cfg(feature = "decoding")]
    pub fn fsst_dictionary(
        fsst_data: RawFsstData<'a>,
        offsets: RawStream<'a>,
        dict: DictLayout,
    ) -> MltResult<Self> {
        validate_stream!(offsets, StreamType::Offset(OffsetType::String));
        Ok(Self::FsstDictionary {
            fsst_data,
            offsets,
            dict,
        })
    }
}

impl<'a> RawSharedDictEncoding<'a> {
    /// Plain shared dict (2 streams): lengths + data.
    #[cfg(feature = "decoding")]
    #[must_use]
    pub fn plain(plain_data: RawPlainData<'a>) -> Self {
        Self::Plain(plain_data)
    }

    /// FSST plain shared dict (4 streams): symbol lengths, symbol table, lengths, corpus.
    #[cfg(feature = "decoding")]
    #[must_use]
    pub fn fsst_plain(fsst_data: RawFsstData<'a>) -> Self {
        Self::FsstPlain(fsst_data)
    }
}

impl<'a> RawStrings<'a> {
    #[cfg(feature = "decoding")]
    #[must_use]
    pub fn new(name: &'a str, presence: RawPresence<'a>, encoding: RawStringsEncoding<'a>) -> Self {
        Self {
            name,
            presence,
            encoding,
        }
    }

    /// How this column stores its strings.
    #[cfg(feature = "decoding")]
    #[must_use]
    pub(crate) fn storage(&self) -> ColumnStorage {
        let (string, dictionary) = match &self.encoding {
            RawStringsEncoding::Plain(_, blob) => (
                StringLayout::Plain,
                Some(*blob).filter(|&b| b != DictLayout::Plain),
            ),
            RawStringsEncoding::Dictionary { dict, .. } => (StringLayout::Dict, Some(*dict)),
            RawStringsEncoding::FsstPlain(_) => (StringLayout::Fsst, None),
            RawStringsEncoding::FsstDictionary { dict, .. } => {
                (StringLayout::FsstDict, Some(*dict))
            }
        };
        ColumnStorage {
            string: Some(string),
            dictionary,
        }
    }

    /// Decode string property from its encoded column.
    #[cfg(feature = "decoding")]
    pub fn decode(self, dec: &mut Decoder) -> MltResult<ParsedStrings<'a>> {
        let name = self.name;
        let presence = self.presence.decode_bits(dec)?;

        let parsed = match self.encoding {
            RawStringsEncoding::Plain(plain_data, blob) => {
                let (data, lengths) = plain_data.decode_bytes(dec)?;
                let (data, lengths) = rebuild_dictionary(blob, &lengths, data, dec)?;
                ParsedStrings::plain(name, data, &lengths, presence, dec)?
            }
            RawStringsEncoding::Dictionary {
                plain_data,
                offsets,
                dict,
            } => {
                let (data, lengths) = plain_data.decode_bytes(dec)?;
                let offsets: Vec<u32> = offsets.decode_ints(dec)?;
                let (dictionary, lengths) = rebuild_dictionary(dict, &lengths, data, dec)?;
                ParsedStrings::coded(
                    name,
                    dictionary,
                    &lengths,
                    offsets,
                    presence.as_deref(),
                    dec,
                )?
            }
            RawStringsEncoding::FsstPlain(fsst_data) => {
                let (data, lengths) = fsst_data.decode(dec)?;
                ParsedStrings::plain(name, data.into(), &lengths, presence, dec)?
            }
            RawStringsEncoding::FsstDictionary {
                fsst_data,
                offsets,
                dict,
            } => {
                let (data, lengths) = fsst_data.decode_bytes(dec)?;
                let offsets: Vec<u32> = offsets.decode_ints(dec)?;
                // A plain dictionary is the decompressed corpus itself, so it is kept, not copied.
                let (dictionary, lengths) = if dict == DictLayout::Plain {
                    (String::from_utf8(data)?, Cow::Borrowed(&*lengths))
                } else {
                    let (dictionary, lengths) = rebuild_dictionary(dict, &lengths, &data, dec)?;
                    (dictionary.into_owned(), lengths)
                };
                ParsedStrings::coded(
                    name,
                    dictionary.into(),
                    &lengths,
                    offsets,
                    presence.as_deref(),
                    dec,
                )?
            }
        };
        Ok(parsed)
    }
}

/// Turn a dictionary blob into its entries back to back with one length each, whatever its layout.
///
/// A front-coded blob holds only suffixes, which are not valid UTF-8 on their own, so the
/// conversion happens here rather than when the blob is read.
#[cfg_attr(
    not(feature = "unstable-v2"),
    expect(unused_variables, reason = "only front coding allocates")
)]
#[cfg(feature = "decoding")]
pub(crate) fn rebuild_dictionary<'d, 'l>(
    dict: DictLayout,
    lengths: &'l [u32],
    data: &'d [u8],
    dec: &mut Decoder,
) -> MltResult<(Cow<'d, str>, Cow<'l, [u32]>)> {
    match dict {
        DictLayout::Plain => Ok((Cow::Borrowed(str::from_utf8(data)?), Cow::Borrowed(lengths))),
        #[cfg(feature = "unstable-v2")]
        DictLayout::FrontCoded => {
            let (entries, entry_lengths) = front_decode(FrontLengths::split(lengths)?, data, dec)?;
            Ok((Cow::Owned(entries), Cow::Owned(entry_lengths)))
        }
    }
}

impl<'a> RawSharedDict<'a> {
    #[cfg(feature = "decoding")]
    #[must_use]
    pub fn new(
        name: &'a str,
        encoding: RawSharedDictEncoding<'a>,
        dict: DictLayout,
        children: Vec<RawSharedDictItem<'a>>,
    ) -> Self {
        Self {
            name,
            encoding,
            dict,
            children,
        }
    }

    /// Decode a shared-dictionary column into its decoded form.
    #[cfg(feature = "decoding")]
    pub fn decode(self, dec: &mut Decoder) -> MltResult<ParsedSharedDict<'a>> {
        let prefix = self.name;
        let table = match self.encoding {
            RawSharedDictEncoding::Plain(plain_data) => {
                let (blob, lengths) = plain_data.decode_bytes(dec)?;
                let (entries, lengths) = rebuild_dictionary(self.dict, &lengths, blob, dec)?;
                StringTable::decode(entries, &lengths, None, dec)?
            }
            RawSharedDictEncoding::FsstPlain(fsst_data) => {
                let (blob, lengths) = fsst_data.decode_bytes(dec)?;
                // `entries` borrows the decompressed corpus, which is local, so it is taken owned.
                let (entries, lengths) = rebuild_dictionary(self.dict, &lengths, &blob, dec)?;
                StringTable::decode(Cow::Owned(entries.into_owned()), &lengths, None, dec)?
            }
        };
        let mut items = Vec::with_capacity(self.children.len());
        for child in self.children {
            let offsets: Vec<u32> = child.data.decode_ints(dec)?;
            let presence = child.presence.decode_bits(dec)?;
            let codes = table.row_codes(offsets, presence.as_deref(), dec)?;
            items.push(ParsedSharedDictItem {
                suffix: child.name,
                codes,
            });
        }

        let parsed = ParsedSharedDict {
            prefix,
            table,
            items,
        };
        // Corpus size is only known after decompression; charge after.
        let bytes = parsed.items.iter().try_fold(
            u32::try_from(parsed.table.corpus().len()).or_overflow()?,
            |acc, item| {
                let n = u32::try_from(item.codes.len() * size_of::<u32>()).or_overflow()?;
                acc.checked_add(n).or_overflow()
            },
        )?;
        dec.consume(bytes)?;
        Ok(parsed)
    }
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use bitvec::vec::BitVec;
    use rstest::rstest;

    use super::*;
    use crate::MltError;
    use crate::test_helpers::dec;

    fn bits(presence: &[bool]) -> BitVec<u8, Lsb0> {
        presence.iter().copied().collect()
    }

    #[rstest]
    #[case::empty(None, &[], "", &[])]
    #[case::all_present(None, &[1, 2, 3], "abbccc", &[Some("a"), Some("bb"), Some("ccc")])]
    #[case::leading_null(Some(&[false, true][..]), &[1], "a", &[None, Some("a")])]
    #[case::trailing_null(Some(&[true, false][..]), &[1], "a", &[Some("a"), None])]
    #[case::consecutive_nulls(Some(&[true, false, false, true][..]), &[1, 1], "ab", &[Some("a"), None, None, Some("b")])]
    #[case::only_nulls(Some(&[false, false][..]), &[], "", &[None, None])]
    #[case::empty_string_after_a_value(Some(&[true, true, false][..]), &[1, 0], "a", &[Some("a"), Some(""), None])]
    #[case::empty_string_after_a_null(Some(&[true, false, true][..]), &[1, 0], "a", &[Some("a"), None, Some("")])]
    #[case::multibyte(None, &[2, 5], "µ€µ", &[Some("µ"), Some("€µ")])]
    fn plain_rows_read_back(
        #[case] presence: Option<&[bool]>,
        #[case] lengths: &[u32],
        #[case] corpus: &str,
        #[case] expected: &[Option<&str>],
    ) {
        let presence = presence.map(|p| Cow::Owned(bits(p)));
        let strings = ParsedStrings::plain("col", corpus.into(), lengths, presence, &mut dec())
            .expect("valid column");

        assert_eq!(strings.feature_count(), expected.len());
        assert_eq!(
            strings.materialize(),
            expected
                .iter()
                .map(|v| v.map(str::to_string))
                .collect::<Vec<_>>()
        );
        assert_eq!(
            strings.dense_values(),
            expected
                .iter()
                .flatten()
                .map(|v| (*v).to_string())
                .collect::<Vec<_>>()
        );
        assert_eq!(
            strings.presence_bools(),
            expected.iter().map(Option::is_some).collect::<Vec<_>>()
        );
        for (idx, want) in expected.iter().enumerate() {
            assert_eq!(strings.get(u32::try_from(idx).expect("small")), *want);
        }
        assert_eq!(
            strings.get(u32::try_from(expected.len()).expect("small")),
            None
        );
        assert!(strings.dictionary().is_none());
    }

    fn dictionary_rows(
        dict_lengths: &[u32],
        dict: &str,
        offsets: &[u32],
    ) -> MltResult<Vec<Option<String>>> {
        ParsedStrings::coded(
            "col",
            dict.into(),
            dict_lengths,
            offsets.to_vec(),
            None,
            &mut dec(),
        )
        .map(|strings| strings.materialize())
    }

    #[test]
    fn dictionary_rows_keep_their_codes_and_nulls() {
        let presence = bits(&[true, false, true]);
        let strings = ParsedStrings::coded(
            "col",
            "abc".into(),
            &[1, 2],
            vec![1, 0],
            Some(&presence),
            &mut dec(),
        )
        .expect("valid dictionary");
        let (entries, codes) = strings.dictionary().expect("coded");
        assert_eq!(entries.collect::<Vec<_>>(), ["a", "bc"]);
        assert_eq!(codes, [1, ParsedStrings::NULL_CODE, 0]);
        assert_eq!(
            strings,
            ParsedStrings::plain(
                "col",
                "bca".into(),
                &[2, 1],
                Some(Cow::Owned(presence)),
                &mut dec()
            )
            .expect("valid column")
        );
    }

    #[test]
    fn dictionary_code_past_the_dictionary() {
        let err = dictionary_rows(&[1], "a", &[0, 1]).expect_err("code past the dictionary");
        assert!(
            matches!(err, MltError::DictIndexOutOfBounds(1, 1)),
            "{err:?}"
        );
    }

    #[test]
    fn dictionary_rows_repeat_multibyte_entries() {
        let rows = dictionary_rows(&[2, 3], "µ€", &[1, 0, 1]).expect("valid dictionary");
        assert_eq!(
            rows,
            [
                Some("€".to_string()),
                Some("µ".to_string()),
                Some("€".to_string())
            ]
        );
    }

    #[test]
    fn dictionary_rows_are_not_copied_out_of_the_dictionary() {
        let consumed = |dict: &str| {
            let mut dec = dec();
            let len = u32::try_from(dict.len()).expect("small");
            ParsedStrings::coded("col", dict.into(), &[len], vec![0; 100], None, &mut dec)
                .expect("valid dictionary");
            dec.consumed()
        };
        assert_eq!(consumed("abc"), consumed("a"));
    }
}
