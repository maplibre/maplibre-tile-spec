#[cfg(feature = "decoding")]
use usize_cast::IntoUsize as _;

#[cfg(feature = "decoding")]
use crate::decoder::RawFsstData;
#[cfg(feature = "decoding")]
use crate::{Decoder, MltError, MltResult};

/// The corpus byte announcing that the next byte is a literal.
#[cfg(feature = "decoding")]
const ESCAPE_MARKER: u8 = 0xFF;

/// Decode an FSST-compressed byte sequence into the original bytes and value lengths,
/// charging `dec` for the output.
///
/// Takes a `RawFsstData` which provides the 4 streams needed for FSST decoding:
/// - `symbol_lengths`: per-symbol byte lengths (decoded as u32 values)
/// - `symbol_table`: concatenated raw symbol bytes (read as raw bytes)
/// - `lengths`: original string byte lengths (decoded as u32 values)
/// - `corpus`: the FSST-encoded payload (read as raw bytes)
///
/// The encoding uses two special cases:
/// - Byte `0xFF` (255): the next byte is a literal - output it verbatim.
/// - Any other byte `idx < symbol_lengths.len()`: expand the symbol at that index.
///
/// Returns `(decompressed_utf8_string, value_lengths)`.
#[cfg(feature = "decoding")]
pub fn decode_fsst(raw: RawFsstData<'_>, dec: &mut Decoder) -> MltResult<(String, Vec<u32>)> {
    let (corpus, lengths) = decode_fsst_bytes(raw, dec)?;
    Ok((String::from_utf8(corpus)?, lengths))
}

/// As [`decode_fsst`], for a corpus that is only valid UTF-8 once its caller reassembles it.
#[cfg(feature = "decoding")]
pub fn decode_fsst_bytes(
    raw: RawFsstData<'_>,
    dec: &mut Decoder,
) -> MltResult<(Vec<u8>, Vec<u32>)> {
    let RawFsstData {
        symbol_lengths,
        symbol_table,
        lengths,
        corpus,
    } = raw;

    let sym_lens = symbol_lengths.decode_ints::<u32>(dec)?;
    let table = SymbolTable::new(&sym_lens, symbol_table.data)?;
    let output = table.expand(corpus.data)?;

    dec.consume_items::<u8>(output.len())?;
    Ok((output, lengths.decode_ints::<u32>(dec)?))
}

/// Symbols are at most this long, so each one expands with a single fixed-width copy.
#[cfg(feature = "decoding")]
const MAX_SYMBOL_LEN: usize = 8;

/// Each symbol padded to [`MAX_SYMBOL_LEN`] bytes beside its real length, indexed by its code.
#[cfg(feature = "decoding")]
struct SymbolTable {
    words: [[u8; MAX_SYMBOL_LEN]; 256],
    lens: [u8; 256],
    count: usize,
}

#[cfg(feature = "decoding")]
impl SymbolTable {
    fn new(sym_lens: &[u32], symbols: &[u8]) -> MltResult<Self> {
        if sym_lens.len() > usize::from(ESCAPE_MARKER) {
            return Err(MltError::MalformedFsst(
                "the symbol table holds more than 255 symbols",
            ));
        }
        let mut table = Self {
            words: [[0; MAX_SYMBOL_LEN]; 256],
            lens: [0; 256],
            count: sym_lens.len(),
        };
        let mut rest = symbols;
        for (index, &len) in sym_lens.iter().enumerate() {
            let len = len.into_usize();
            let Some((symbol, tail)) = rest.split_at_checked(len) else {
                return Err(MltError::MalformedFsst(
                    "symbol lengths overrun the symbol table",
                ));
            };
            if len > MAX_SYMBOL_LEN {
                return Err(MltError::MalformedFsst(
                    "a symbol is longer than eight bytes",
                ));
            }
            table.words[index][..len].copy_from_slice(symbol);
            table.lens[index] =
                u8::try_from(len).expect("infallible: checked against MAX_SYMBOL_LEN above");
            rest = tail;
        }
        Ok(table)
    }

    /// Expand a corpus of codes back into the bytes they stand for.
    fn expand(&self, corpus: &[u8]) -> MltResult<Vec<u8>> {
        // Every symbol is written as a full word, so the buffer keeps a word of slack past the output.
        let mut output = vec![0; corpus.len() * 2 + MAX_SYMBOL_LEN];
        let mut len = 0;
        let mut codes = corpus.iter();
        while let Some(&code) = codes.next() {
            if output.len() - len < MAX_SYMBOL_LEN {
                output.resize(output.len() * 2, 0);
            }
            if code == ESCAPE_MARKER {
                #[expect(
                    clippy::unnecessary_lazy_evaluations,
                    reason = "an eager error is dropped on every success"
                )]
                let escaped = *codes
                    .next()
                    .ok_or_else(|| MltError::MalformedFsst("corpus ends on an escape marker"))?;
                output[len] = escaped;
                len += 1;
            } else {
                let code = usize::from(code);
                if code >= self.count {
                    return Err(MltError::MalformedFsst(
                        "corpus references a symbol the symbol table does not have",
                    ));
                }
                output[len..len + MAX_SYMBOL_LEN].copy_from_slice(&self.words[code]);
                len += usize::from(self.lens[code]);
            }
        }
        output.truncate(len);
        Ok(output)
    }
}

/// An FSST symbol table and the corpus it compresses.
#[cfg(feature = "full-encoding")]
pub struct FsstBlob {
    /// Per-symbol byte lengths (`Length(Symbol)` stream).
    pub symbol_lengths: Vec<u32>,
    /// Concatenated raw symbol bytes (`Data(Fsst)` stream).
    pub symbol_bytes: Vec<u8>,
    /// FSST-compressed corpus bytes (`Data(dict_type)` stream).
    pub corpus: Vec<u8>,
}

/// Raw output from FSST compression (unencoded byte buffers).
///
/// Pass to the string encoder's `write_fsst_data` helper to write these
/// streams directly to an [`Encoder`](crate::encoder::Encoder).
#[cfg(feature = "full-encoding")]
pub struct FsstRawData {
    /// symbol table and the compressed corpus.
    pub blob: FsstBlob,
    /// Per-value byte lengths of the compressed corpus (to be written as `Length(Dictionary)` stream).
    pub value_lengths: Vec<u32>,
}

/// A compressor's symbol table as the two streams that carry it: per-symbol lengths and their bytes.
#[cfg(feature = "full-encoding")]
fn symbol_table_parts(compressor: &fsst::Compressor) -> (Vec<u32>, Vec<u8>) {
    let symbols = compressor.symbol_table();
    let mut symbol_bytes = Vec::new();
    for sym in symbols {
        let bytes = sym.to_u64().to_le_bytes();
        symbol_bytes.extend_from_slice(&bytes[..sym.len()]);
    }
    let symbol_lengths = compressor
        .symbol_lengths()
        .iter()
        .take(symbols.len())
        .map(|&l| u32::from(l))
        .collect();
    (symbol_lengths, symbol_bytes)
}

/// FSST over a corpus whose pieces are not individually valid UTF-8, such as front-coded suffixes.
///
/// `parts` are trained on separately, then compressed as one buffer.
#[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
#[must_use]
pub(crate) fn compress_fsst_bytes(parts: &Vec<&[u8]>, corpus: &[u8]) -> FsstBlob {
    let compressor = fsst::Compressor::train(parts);
    let (symbol_lengths, symbol_bytes) = symbol_table_parts(&compressor);
    FsstBlob {
        symbol_lengths,
        symbol_bytes,
        corpus: compressor.compress(corpus),
    }
}

/// Shared FSST compression kernel: train a compressor on `values` and compress the corpus.
///
/// Returns [`FsstRawData`] with the four raw byte/int buffers ready to be written to
/// an encoder via the caller's chosen integer encoders.
///
/// Stream order when written:
/// 1. Symbol lengths (`Length(Symbol)`)
/// 2. Symbol table data (`Data(Fsst)`)
/// 3. Value lengths (`Length(Dictionary)`)
/// 4. Compressed corpus (`Data(dict_type)` - supplied by the caller at write time)
///
/// Note: The FSST algorithm implementation may differ from Java's, so the
/// compressed output may not be byte-for-byte identical. Both implementations
/// are semantically compatible and can decode each other's output.
#[cfg(feature = "full-encoding")]
pub fn compress_fsst<S: AsRef<str>>(values: &[S]) -> FsstRawData {
    let byte_slices: Vec<&[u8]> = values.iter().map(|s| s.as_ref().as_bytes()).collect();
    let compressor = fsst::Compressor::train(&byte_slices);
    compress_fsst_with(values, &compressor)
}

/// Like [`compress_fsst`] but reuses an already-trained [`fsst::Compressor`].
#[cfg(feature = "full-encoding")]
pub fn compress_fsst_with<S: AsRef<str>>(
    values: &[S],
    compressor: &fsst::Compressor,
) -> FsstRawData {
    let (symbol_lengths, symbol_bytes) = symbol_table_parts(compressor);

    let value_lengths: Vec<u32> = values
        .iter()
        .map(|s| u32::try_from(s.as_ref().len()).unwrap_or(u32::MAX))
        .collect();

    // Compress all strings as one concatenated buffer.
    // This allows FSST symbol matches across string boundaries.
    // For example: `"sdfAAAA" + "AAAAyxc"` may now compress more `A`s.
    // The decoder decompresses the full corpus and splits by original (uncompressed) value lengths.
    let concatenated: Vec<u8> = values
        .iter()
        .flat_map(|s| s.as_ref().as_bytes())
        .copied()
        .collect();
    let corpus = compressor.compress(&concatenated);

    FsstRawData {
        blob: FsstBlob {
            symbol_lengths,
            symbol_bytes,
            corpus,
        },
        value_lengths,
    }
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {

    use rstest::rstest;

    use super::*;
    use crate::MltError;
    use crate::decoder::stream::header01;
    use crate::decoder::{DictionaryType, LengthType, RawFsstData, StreamType, ValueKind};
    use crate::encoder::model::StreamCtx;
    use crate::encoder::{Codecs, EncodedStream, Encoder, ExplicitEncoder, IntEncoder};
    use crate::test_helpers::{assert_empty, dec, parser};
    use crate::utils::BinarySerializer as _;

    /// The 4 FSST streams as wire bytes, ready to be parsed back.
    fn wire_streams(
        FsstBlob {
            symbol_lengths,
            symbol_bytes,
            corpus,
        }: &FsstBlob,
        value_lengths: &[u32],
    ) -> [Vec<u8>; 4] {
        use crate::decoder::StreamMeta;

        let int_stream = |values: &[u32], ty: StreamType, name: &'static str| {
            let mut enc = Encoder::explicit(ExplicitEncoder::all(IntEncoder::varint()));
            let mut codecs = Codecs::default();
            let ctx = StreamCtx::prop(ty, name);
            codecs.write_int_stream(values, &ctx, &mut enc).unwrap();
            enc.data().to_vec()
        };
        let byte_stream = |data: &[u8], ty: StreamType, num_values: usize| {
            let stream = EncodedStream {
                meta: StreamMeta::new_none(ty, ValueKind::Int, num_values).unwrap(),
                data: data.to_vec(),
            };
            let mut buf = Vec::new();
            buf.write_stream(&stream).expect("write_stream failed");
            buf
        };

        [
            int_stream(
                symbol_lengths,
                StreamType::Length(LengthType::Symbol),
                "symbol",
            ),
            byte_stream(
                symbol_bytes,
                StreamType::Data(DictionaryType::Fsst),
                symbol_lengths.len(),
            ),
            int_stream(
                value_lengths,
                StreamType::Length(LengthType::Dictionary),
                "dictionary",
            ),
            byte_stream(
                corpus,
                StreamType::Data(DictionaryType::Single),
                value_lengths.len(),
            ),
        ]
    }

    /// Parse the wire buffers from [`wire_streams`] back into decodable streams.
    fn parse_streams(buffers: &[Vec<u8>; 4]) -> RawFsstData<'_> {
        let mut raw_streams = Vec::new();
        for buf in buffers {
            raw_streams.push(assert_empty(header01::parse_stream(
                buf,
                ValueKind::Int,
                &mut parser(),
            )));
        }
        let [s0, s1, s2, s3] = raw_streams.try_into().expect("expected 4 streams");
        RawFsstData::new(s0, s1, s2, s3).expect("RawFsstData::new failed")
    }

    /// Compress `values`, write them to the wire and decode them back.
    fn roundtrip(values: &[&str]) -> (String, Vec<u32>) {
        let raw = compress_fsst(values);
        let buffers = wire_streams(&raw.blob, &raw.value_lengths);
        decode_fsst(parse_streams(&buffers), &mut dec()).expect("decode_fsst failed")
    }

    /// A symbol table and corpus as a blob, without going through the compressor.
    fn hand_built_blob(symbol_lengths: &[u32], symbol_bytes: &[u8], corpus: &[u8]) -> FsstBlob {
        FsstBlob {
            symbol_lengths: symbol_lengths.to_vec(),
            symbol_bytes: symbol_bytes.to_vec(),
            corpus: corpus.to_vec(),
        }
    }

    /// Decode hand-built streams that no encoder would produce.
    fn decode_malformed(
        symbol_lengths: &[u32],
        symbol_bytes: &[u8],
        value_lengths: &[u32],
        corpus: &[u8],
    ) -> MltError {
        let blob = hand_built_blob(symbol_lengths, symbol_bytes, corpus);
        let buffers = wire_streams(&blob, value_lengths);
        decode_fsst(parse_streams(&buffers), &mut dec())
            .expect_err("expected malformed FSST data to be rejected")
    }

    #[test]
    fn test_fsst_roundtrip_empty() {
        let (corpus, lengths) = roundtrip(&[]);
        assert_eq!(corpus, "");
        assert_eq!(lengths, [] as [u32; 0]);
    }

    #[rstest]
    #[case::longer(&["hello world", "hello rust", "hello fsst", "world"])]
    #[case::short(&["hello"])]
    fn automatic_optimization_roundtrip(#[case] values: &[&str]) {
        let (corpus, lengths) = roundtrip(values);
        let mut offset = 0;
        for (s, &len) in values.iter().zip(&lengths) {
            let len = len.into_usize();
            assert_eq!(&corpus[offset..offset + len], *s);
            offset += len;
        }
    }

    #[rstest]
    #[case::only_byte(&[0xFF])]
    #[case::after_a_symbol(&[0x00, 0xFF])]
    fn corpus_ending_on_an_escape_marker(#[case] corpus: &[u8]) {
        let err = decode_malformed(&[2], b"ab", &[1], corpus);
        assert!(matches!(err, MltError::MalformedFsst(_)), "{err:?}");
    }

    #[test]
    fn symbol_longer_than_the_symbol_table() {
        let err = decode_malformed(&[9], b"ab", &[1], &[0x00]);
        assert!(matches!(err, MltError::MalformedFsst(_)), "{err:?}");
    }

    #[test]
    fn later_symbol_reaching_past_the_symbol_table() {
        let err = decode_malformed(&[2, 2], b"abc", &[1], &[0x01]);
        assert!(matches!(err, MltError::MalformedFsst(_)), "{err:?}");
    }

    #[test]
    fn symbol_lengths_too_large_to_sum() {
        let err = decode_malformed(&[u32::MAX, u32::MAX, 1], b"ab", &[1], &[0x00]);
        assert!(matches!(err, MltError::MalformedFsst(_)), "{err:?}");
    }

    #[test]
    fn symbol_index_with_no_symbol_behind_it() {
        let err = decode_malformed(&[2], b"ab", &[1], &[0x07]);
        assert!(matches!(err, MltError::MalformedFsst(_)), "{err:?}");
    }

    #[test]
    fn escaped_byte_survives_a_valid_corpus() {
        let blob = hand_built_blob(&[2], b"ab", &[0x00, 0xFF, 0x7A]);
        let buffers = wire_streams(&blob, &[3]);
        let (corpus, lengths) = decode_fsst(parse_streams(&buffers), &mut dec())
            .expect("valid FSST data should decode");
        assert_eq!(corpus, "abz");
        assert_eq!(lengths, [3]);
    }

    #[test]
    fn symbol_longer_than_eight_bytes() {
        let err = decode_malformed(&[9], b"abcdefghi", &[9], &[0x00]);
        assert!(matches!(err, MltError::MalformedFsst(_)), "{err:?}");
    }

    #[test]
    fn eight_byte_symbol_ends_the_output() {
        let blob = hand_built_blob(&[1, 8], b"abcdefghi", &[0x00, 0x01]);
        let buffers = wire_streams(&blob, &[9]);
        let (corpus, lengths) = decode_fsst(parse_streams(&buffers), &mut dec())
            .expect("valid FSST data should decode");
        assert_eq!(corpus, "abcdefghi");
        assert_eq!(lengths, [9]);
    }

    #[test]
    fn output_eight_times_the_corpus() {
        let blob = hand_built_blob(&[8], b"abcdefgh", &[0x00; 100]);
        let buffers = wire_streams(&blob, &[800]);
        let (corpus, lengths) = decode_fsst(parse_streams(&buffers), &mut dec())
            .expect("valid FSST data should decode");
        assert_eq!(corpus, "abcdefgh".repeat(100));
        assert_eq!(lengths, [800]);
    }

    #[test]
    fn a_corpus_expanding_to_invalid_utf8_is_rejected() {
        let err = decode_malformed(&[1], &[0xFF], &[1], &[0x00]);
        assert!(matches!(err, MltError::FromUtf8(_)), "{err:?}");
    }

    #[test]
    fn every_charge_point_rejects_an_exhausted_budget() {
        let blob = hand_built_blob(&[2], b"ab", &[0x00]);
        let buffers = wire_streams(&blob, &[2]);
        let threshold = (0..=64)
            .find(|&b| decode_fsst(parse_streams(&buffers), &mut Decoder::with_max_size(b)).is_ok())
            .expect("some budget must suffice for two bytes of output");
        assert!(threshold > 0, "a zero budget must not suffice");
        for budget in 0..threshold {
            let err = decode_fsst(parse_streams(&buffers), &mut Decoder::with_max_size(budget))
                .expect_err("a budget below the threshold must be rejected");
            assert!(
                matches!(err, MltError::MemoryLimitExceeded { .. }),
                "budget {budget}: {err:?}"
            );
        }
    }

    mod properties {
        use hegel::generators as gs;

        use super::*;
        use crate::decoder::StreamMeta;

        #[hegel::composite]
        fn string_pool(tc: &hegel::TestCase) -> Vec<String> {
            let stems = tc.draw(gs::vecs(gs::text().max_size(12)).min_size(1).max_size(4));
            let count = tc.draw(gs::integers::<usize>().max_value(80));
            (0..count)
                .map(|_| {
                    let at = tc.draw(gs::integers::<usize>().max_value(stems.len() - 1));
                    let tail = tc.draw(gs::text().max_size(8));
                    format!("{}{tail}", stems[at])
                })
                .collect()
        }

        #[hegel::test]
        fn compressed_strings_decode_back_to_the_same_strings(tc: hegel::TestCase) {
            let pool = tc.draw(string_pool());
            let raw = compress_fsst(&pool);
            let int_stream = |values: &[u32], ty: StreamType, name: &'static str| {
                let mut enc = Encoder::explicit(ExplicitEncoder::all(IntEncoder::varint()));
                let mut codecs = Codecs::default();
                let ctx = StreamCtx::prop(ty, name);
                codecs.write_int_stream(values, &ctx, &mut enc).unwrap();
                enc.data().to_vec()
            };
            let byte_stream = |data: &[u8], ty: StreamType, num_values: usize| {
                let stream = EncodedStream {
                    meta: StreamMeta::new_none(ty, ValueKind::Int, num_values).unwrap(),
                    data: data.to_vec(),
                };
                let mut buf = Vec::new();
                buf.write_stream(&stream).expect("write_stream failed");
                buf
            };
            let buffers = [
                int_stream(
                    &raw.blob.symbol_lengths,
                    StreamType::Length(LengthType::Symbol),
                    "symbol",
                ),
                byte_stream(
                    &raw.blob.symbol_bytes,
                    StreamType::Data(DictionaryType::Fsst),
                    raw.blob.symbol_lengths.len(),
                ),
                int_stream(
                    &raw.value_lengths,
                    StreamType::Length(LengthType::Dictionary),
                    "dictionary",
                ),
                byte_stream(
                    &raw.blob.corpus,
                    StreamType::Data(DictionaryType::Single),
                    raw.value_lengths.len(),
                ),
            ];
            let mut raw_streams = Vec::new();
            for buf in &buffers {
                raw_streams.push(assert_empty(header01::parse_stream(
                    buf,
                    ValueKind::Int,
                    &mut parser(),
                )));
            }
            let [s0, s1, s2, s3] = raw_streams.try_into().expect("expected 4 streams");
            let parsed = RawFsstData::new(s0, s1, s2, s3).expect("RawFsstData::new failed");
            let (corpus, lengths) =
                decode_fsst(parsed, &mut Decoder::default()).expect("decode_fsst failed");
            let mut decoded = Vec::new();
            let mut offset = 0;
            for len in lengths {
                let len = len.into_usize();
                decoded.push(corpus[offset..offset + len].to_string());
                offset += len;
            }
            assert_eq!(decoded, pool);
        }

        #[hegel::test]
        fn symbols_are_at_most_eight_bytes_and_fewer_than_255(tc: hegel::TestCase) {
            let pool = tc.draw(string_pool());
            let raw = compress_fsst(&pool);
            let longest = raw.blob.symbol_lengths.iter().copied().max().unwrap_or(0);
            assert_eq!(longest.min(8), longest);
            assert_eq!(
                raw.blob.symbol_lengths.len().min(254),
                raw.blob.symbol_lengths.len()
            );
        }
    }
}
