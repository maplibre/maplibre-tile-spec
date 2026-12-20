use bytemuck::{NoUninit, cast_slice};
#[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
use fastpfor::FastPForInterleaved32x128;
#[cfg(all(
    feature = "full-encoding",
    feature = "unstable-v2",
    not(feature = "pfor-proto")
))]
use fastpfor::FastPForInterleaved64x128;
#[cfg(feature = "full-encoding")]
use fastpfor::FastPForSequential32x256;

#[cfg(feature = "unstable-v2")]
use crate::codecs::bitpack;
use crate::codecs::bytes::encode_bools_to_bytes;
use crate::codecs::float::FloatValue;
use crate::codecs::rle::encode_byte_rle;
#[cfg(feature = "unstable-v2")]
use crate::codecs::rle::encode_byte_runs;
#[cfg(feature = "unstable-v2")]
use crate::codecs::zigzag::encode_zigzag_delta;
#[cfg(all(feature = "unstable-v2", feature = "full-encoding"))]
use crate::codecs::zigzag::encode_zigzag_delta2;
#[cfg(all(feature = "unstable-v2", feature = "full-encoding"))]
use crate::decoder::FloatLogical;
#[cfg(feature = "unstable-v2")]
use crate::decoder::OffsetType;
#[cfg(not(feature = "unstable-v2"))]
use crate::decoder::RleLayout;
use crate::decoder::{
    BoolLogical, IntLogical, LogicalEncoding, PhysicalEncoding, RleMeta, StreamMeta, StreamType,
    ValueKind,
};
use crate::encoder;
use crate::encoder::Encoder;
#[cfg(all(feature = "unstable-v2", feature = "full-encoding"))]
use crate::encoder::WireVersion;
#[cfg(all(feature = "unstable-v2", feature = "full-encoding"))]
use crate::encoder::model::FloatEncoding;
use crate::encoder::model::StreamCtx;
#[cfg(all(feature = "unstable-v2", feature = "full-encoding"))]
use crate::encoder::stream::float_alp::AlpStream;
use crate::encoder::stream::logical::LogicalEncoder;
use crate::encoder::stream::optimizer::DataProfile;
#[cfg(feature = "unstable-v2")]
use crate::encoder::stream::physical::PhysicalEncoder;
#[cfg(feature = "unstable-v2")]
use crate::encoder::write::ByteValue;
use crate::encoder::write::{LogicalIntCodec, LogicalIntStreamKind, PhysicalIntStreamKind};
#[cfg(all(feature = "unstable-v2", feature = "full-encoding"))]
use crate::errors::MltError;
use crate::errors::MltResult;

#[derive(Default)]
pub struct Codecs {
    pub(crate) logical: LogicalCodecs,
    pub(crate) physical: PhysicalCodecs,
}

impl Codecs {
    /// Bytes of scratch capacity held across the codecs' buffers.
    pub(crate) fn scratch_bytes(&self) -> usize {
        let (l, p) = (&self.logical, &self.physical);
        4 * (l.u32_tmp.capacity()
            + l.u32_tmp2.capacity()
            + l.hilbert_offsets.capacity()
            + l.hilbert_dict_xy.capacity()
            + p.u32_tmp.capacity())
            + 8 * (l.u64_tmp.capacity() + l.u64_tmp2.capacity() + l.hilbert_indexed.capacity())
            + l.u8_tmp.capacity()
            + l.u8_tmp2.capacity()
            + p.u8_tmp.capacity()
    }
}

#[derive(Default)]
pub struct PhysicalCodecs {
    pub(crate) u32_tmp: Vec<u32>,
    pub(crate) u8_tmp: Vec<u8>,
    #[cfg(feature = "full-encoding")]
    pub(crate) fastpfor256: FastPForSequential32x256,
    #[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
    pub(crate) fastpfor128: FastPForInterleaved32x128,
    #[cfg(all(
        feature = "full-encoding",
        feature = "unstable-v2",
        not(feature = "pfor-proto")
    ))]
    pub(crate) fastpfor128_u64: FastPForInterleaved64x128,
}

#[derive(Default)]
pub struct LogicalCodecs {
    pub(crate) u32_tmp: Vec<u32>,
    pub(crate) u32_tmp2: Vec<u32>,
    pub(crate) u64_tmp: Vec<u64>,
    pub(crate) u64_tmp2: Vec<u64>,
    u8_tmp: Vec<u8>,
    u8_tmp2: Vec<u8>,

    /// Reusable scratch for the Hilbert vertex-dictionary builder. The three
    /// slots are taken out via `mem::take` for the duration of a build so the
    /// caller can hold a `&[..]` view into one slot while passing `&mut Codecs`
    /// to a stream writer; capacity is preserved across geometry columns.
    pub(crate) hilbert_offsets: Vec<u32>,
    pub(crate) hilbert_indexed: Vec<u64>,
    pub(crate) hilbert_dict_xy: Vec<i32>,
}

impl LogicalCodecs {
    #[hotpath::measure]
    pub(crate) fn encode_bools(
        &mut self,
        values: impl ExactSizeIterator<Item = bool>,
    ) -> MltResult<(LogicalEncoding, &[u8])> {
        let num_values = u32::try_from(values.len())?;
        let data = encode_bools_to_bytes(values, &mut self.u8_tmp);
        let encoded = encode_byte_rle(data, &mut self.u8_tmp2);
        let meta = LogicalEncoding::Bool(BoolLogical::ByteRle(RleMeta::Split {
            runs: num_values.div_ceil(8),
            num_rle_values: u32::try_from(encoded.len())?,
        }));
        Ok((meta, encoded))
    }
}

impl Codecs {
    pub(crate) fn write_bool_stream(
        &mut self,
        values: impl ExactSizeIterator<Item = bool>,
        stream_type: StreamType,
        enc: &mut Encoder,
    ) -> MltResult<()> {
        let num_values = values.len();
        let (logical, vals) = self.logical.encode_bools(values)?;
        let meta = StreamMeta::new2(stream_type, logical, PhysicalEncoding::None, num_values)?;
        encoder::write_stream_payload(enc, meta, true, vals)
    }

    pub(crate) fn write_presence_stream(
        &mut self,
        values: impl ExactSizeIterator<Item = bool>,
        enc: &mut Encoder,
    ) -> MltResult<()> {
        self.write_bool_stream(values, StreamType::Present, enc)
    }

    #[cfg_attr(
        not(all(feature = "full-encoding", feature = "unstable-v2")),
        expect(
            clippy::unused_self,
            reason = "kept as a Codecs method to match the other stream writers"
        )
    )]
    pub(crate) fn write_float_stream<T: NoUninit + FloatValue>(
        &mut self,
        values: &[T],
        ctx: &StreamCtx<'_>,
        enc: &mut Encoder,
    ) -> MltResult<()> {
        #[cfg(not(target_endian = "little"))]
        compile_error!("not implemented for non-little-endian targets");

        // v1 has no way to write ALP, and one `Layer` is encoded as both versions.
        #[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
        if enc.config().wire_version() != WireVersion::V01 {
            match enc.override_float_enc(&ctx.qualified()) {
                // A pinned encoding is written as asked, with nothing costed against it.
                Some(FloatEncoding::Alp) => {
                    #[expect(
                        clippy::unnecessary_lazy_evaluations,
                        reason = "an eager error is dropped on every success"
                    )]
                    let mut alp =
                        AlpStream::smallest(values).ok_or_else(|| MltError::NoAlpParameters)?;
                    // The pin names the logical encoding; the physical one still races.
                    alp.race_fastpfor(&mut self.physical, enc.config())?;
                    return self.write_alp_stream(&alp, ctx.stream_type, enc);
                }
                Some(FloatEncoding::None) => {}
                None => {
                    if enc.config().allow_float_alp()
                        && let Some(alp) =
                            AlpStream::worth_building(values, &mut self.physical, enc.config())?
                    {
                        return self.write_alp_stream(&alp, ctx.stream_type, enc);
                    }
                }
            }
        }

        let meta = StreamMeta::new_none(ctx.stream_type, ValueKind::Float, values.len())?;
        encoder::write_stream_payload(enc, meta, false, cast_slice(values))
    }

    /// Write a float column as Framed, Exception-Free ALP integers, its parameters in the header.
    #[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
    fn write_alp_stream(
        &mut self,
        alp: &AlpStream,
        stream_type: StreamType,
        enc: &mut Encoder,
    ) -> MltResult<()> {
        let count = alp.offsets.len();
        let (physical, payload) = alp.payload(&mut self.physical);
        let meta = StreamMeta::new2(
            stream_type,
            LogicalEncoding::Float(FloatLogical::Alp(alp.params)),
            physical,
            count,
        )?;
        encoder::write_stream_payload(enc, meta, false, payload)
    }

    /// Write the data stream of a v2 `Int8` or `UInt8` column, one byte per word.
    ///
    /// Tries raw, bit-packed, delta, delta2 (when allowed), RLE and delta-RLE, and keeps the shortest.
    /// `VarInt` and `FastPFOR` are not allowed on 8-bit streams.
    /// A pinned encoding keeps its logical part. A pinned `BitPacked` applies only with logical `None`,
    /// and every other pinned physical encoding falls back to raw bytes.
    #[cfg(feature = "unstable-v2")]
    #[expect(
        clippy::unused_self,
        reason = "kept as a Codecs method to match the other stream writers"
    )]
    pub(crate) fn write_byte_stream<T: ByteValue>(
        &mut self,
        values: &[T],
        ctx: &StreamCtx<'_>,
        enc: &mut Encoder,
    ) -> MltResult<()> {
        use IntLogical as IL;
        use PhysicalEncoding as PE;

        let words: Vec<u8> = values.iter().map(|&v| v.word()).collect();
        // The differences are built only for the encodings that use them.
        let bits = || values.iter().map(|&v| v.bits()).collect::<Vec<i8>>();
        let zigzag_deltas = || {
            let mut deltas = Vec::new();
            encode_zigzag_delta(&bits(), &mut deltas);
            deltas
        };
        let rle = RleMeta::Interleaved {
            num_rle_values: u32::try_from(values.len())?,
        };
        let write = |enc: &mut Encoder, logical: IL, physical: PE, payload: &[u8]| {
            let meta = StreamMeta::new2(
                ctx.stream_type,
                LogicalEncoding::Int(logical),
                physical,
                values.len(),
            )?;
            encoder::write_stream_payload(enc, meta, false, payload)
        };
        let packed = |words: &[u8]| {
            let mut packed = Vec::new();
            let width = bitpack::bit_width(words).expect("a u8 is at most 8 bits wide");
            bitpack::pack(words, width, &mut packed);
            packed
        };
        let runs = |words: &[u8]| {
            let mut runs = Vec::new();
            encode_byte_runs(words, &mut runs);
            runs
        };
        #[cfg(feature = "full-encoding")]
        let second_order = || {
            let mut steps = Vec::new();
            encode_zigzag_delta2(&bits(), &mut steps);
            steps
        };

        if let Some(int_enc) = enc.override_int_enc(ctx) {
            return match int_enc.logical {
                LogicalEncoder::None if int_enc.physical == PhysicalEncoder::BitPacked => {
                    write(enc, IL::None, PE::BitPacked, &packed(&words))
                }
                LogicalEncoder::None => write(enc, IL::None, PE::None, &words),
                LogicalEncoder::Delta => write(enc, IL::Delta, PE::None, &zigzag_deltas()),
                #[cfg(feature = "full-encoding")]
                LogicalEncoder::Delta2 => write(enc, IL::Delta2, PE::None, &second_order()),
                LogicalEncoder::Rle => write(enc, IL::Rle(rle), PE::VarInt, &runs(&words)),
                LogicalEncoder::DeltaRle => {
                    write(enc, IL::DeltaRle(rle), PE::VarInt, &runs(&zigzag_deltas()))
                }
            };
        }

        if values.is_empty() {
            return write(enc, IL::None, PE::None, &words);
        }

        #[cfg(feature = "full-encoding")]
        let allow_delta2 = enc.config().allow_delta2();
        // Candidates go from simplest to most complex, and a tie keeps the earlier one.
        let deltas = zigzag_deltas();
        let mut alt = enc.try_alternatives();
        alt.with(|enc| write(enc, IL::None, PE::None, &words))?;
        alt.with(|enc| write(enc, IL::None, PE::BitPacked, &packed(&words)))?;
        alt.with(|enc| write(enc, IL::Delta, PE::None, &deltas))?;
        #[cfg(feature = "full-encoding")]
        if allow_delta2 {
            alt.with(|enc| write(enc, IL::Delta2, PE::None, &second_order()))?;
        }
        alt.with(|enc| write(enc, IL::Rle(rle), PE::VarInt, &runs(&words)))?;
        alt.with(|enc| write(enc, IL::DeltaRle(rle), PE::VarInt, &runs(&deltas)))
    }

    pub(crate) fn write_int_stream<T>(
        &mut self,
        values: &[T],
        ctx: &StreamCtx<'_>,
        enc: &mut Encoder,
    ) -> MltResult<()>
    where
        [T]: LogicalIntStreamKind<Input = T>,
        LogicalCodecs: LogicalIntCodec<[T]>,
    {
        type Output<T> = <[T] as LogicalIntStreamKind>::Output;

        use LogicalEncoding as LE;
        use PhysicalEncoding as PE;

        #[cfg(feature = "unstable-v2")]
        let rle_layout = enc.config().wire_version().rle_layout();
        #[cfg(not(feature = "unstable-v2"))]
        let rle_layout = RleLayout::Split;

        // FIXME: does StreamMeta encode values.len() or vals1.len()?
        if let Some(int_enc) = enc.override_int_enc(ctx) {
            let (le, vals) = match int_enc.logical {
                LogicalEncoder::None => (LE::Int(IntLogical::None), self.logical.none(values)),
                LogicalEncoder::Delta => (LE::Int(IntLogical::Delta), self.logical.delta(values)),
                LogicalEncoder::Rle => self.logical.rle(values, rle_layout)?,
                LogicalEncoder::DeltaRle => self.logical.delta_rle(values, rle_layout)?,
                // v1 has no Delta2, so a layer encoded as both versions uses Delta in v1.
                #[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
                LogicalEncoder::Delta2 if enc.config().wire_version() == WireVersion::V01 => {
                    (LE::Int(IntLogical::Delta), self.logical.delta(values))
                }
                #[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
                LogicalEncoder::Delta2 => {
                    (LE::Int(IntLogical::Delta2), self.logical.delta2(values))
                }
            };
            let phys = int_enc.physical;
            return self
                .physical
                .write_encoded_as::<Output<T>>(ctx, enc, le, vals, phys);
        }

        if values.is_empty() {
            let vals1 = self.logical.none(values);
            let vals2 = Output::<T>::none(&mut self.physical, vals1);
            let meta = StreamMeta::new2(
                ctx.stream_type,
                LE::Int(IntLogical::None),
                PE::None,
                vals1.len(),
            )?;
            return encoder::write_stream_payload(enc, meta, false, vals2);
        }

        // A single value has no deltas or runs, so Delta/FastPFOR never help - skip the competition.
        // VarInt is shorter until the value needs all its bytes; fixed-width plain wins after that.
        let Self { logical, physical } = self;
        if values.len() == 1
            && let [value] = logical.none(values)
        {
            let n: u64 = (*value).into();
            let varint_len = n.bit_width().max(1).div_ceil(7) as usize;
            // A raw word's header can be shorter, which the varint has to beat as well.
            #[cfg(feature = "unstable-v2")]
            let varint_len = varint_len + enc.config().wire_version().raw_header_saving();
            let encoded = std::slice::from_ref(value);
            let (pe, payload) = if varint_len <= size_of_val(encoded) {
                (PE::VarInt, physical.varint(encoded))
            } else {
                (PE::None, cast_slice(encoded))
            };
            let meta = StreamMeta::new2(ctx.stream_type, LE::Int(IntLogical::None), pe, 1)?;
            return encoder::write_stream_payload(enc, meta, false, payload);
        }

        #[cfg(feature = "full-encoding")]
        let fastpfor = enc.config().fastpfor();
        // Bit packing earns its width byte on a dictionary's codes, whose alphabet is small
        // and known; every other stream would only pay for the measurement.
        #[cfg(feature = "unstable-v2")]
        let bitpacked = enc.config().allow_packed_dict_codes()
            && matches!(ctx.stream_type, StreamType::Offset(OffsetType::String));
        #[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
        let delta2 = enc.config().allow_delta2();
        let mut alt = enc.try_alternatives();

        let sample = logical.none(DataProfile::take_sample(values));
        let profile = DataProfile::profile::<<[T] as LogicalIntStreamKind>::Profile>(sample);

        if profile.delta_is_beneficial()
            && (profile.rle_is_viable() || profile.delta_rle_is_viable())
        {
            let (logical_enc, values) = logical.delta_rle(values, rle_layout)?;
            physical.write_alternatives::<Output<T>>(
                &mut alt,
                values,
                logical_enc,
                ctx.stream_type,
                #[cfg(feature = "full-encoding")]
                fastpfor,
                #[cfg(feature = "unstable-v2")]
                bitpacked,
            )?;
        }
        if profile.delta_is_beneficial() {
            let values = logical.delta(values);
            physical.write_alternatives::<Output<T>>(
                &mut alt,
                values,
                LE::Int(IntLogical::Delta),
                ctx.stream_type,
                #[cfg(feature = "full-encoding")]
                fastpfor,
                #[cfg(feature = "unstable-v2")]
                bitpacked,
            )?;
        }
        #[cfg(all(feature = "full-encoding", feature = "unstable-v2"))]
        if delta2 && profile.delta_is_beneficial() {
            let values = logical.delta2(values);
            physical.write_alternatives::<Output<T>>(
                &mut alt,
                values,
                LE::Int(IntLogical::Delta2),
                ctx.stream_type,
                #[cfg(feature = "full-encoding")]
                fastpfor,
                bitpacked,
            )?;
        }
        if profile.rle_is_viable() {
            let (logical_enc, values) = logical.rle(values, rle_layout)?;
            physical.write_alternatives::<Output<T>>(
                &mut alt,
                values,
                logical_enc,
                ctx.stream_type,
                #[cfg(feature = "full-encoding")]
                fastpfor,
                #[cfg(feature = "unstable-v2")]
                bitpacked,
            )?;
        }
        let values = logical.none(values);
        physical.write_alternatives::<Output<T>>(
            &mut alt,
            values,
            LE::Int(IntLogical::None),
            ctx.stream_type,
            #[cfg(feature = "full-encoding")]
            fastpfor,
            #[cfg(feature = "unstable-v2")]
            bitpacked,
        )
    }
}
