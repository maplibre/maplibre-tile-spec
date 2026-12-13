use crate::codecs::varint::parse_varint;
#[cfg(feature = "unstable-v2")]
use crate::decoder::root02::parse_layer02;
use crate::decoder::{ColumnDecl, ColumnStorage, Layer01, LayerBytes, ParsedLayer01, Unknown};
#[cfg(feature = "unstable-v2")]
use crate::decoder::{Layer02, ParsedLayer02};
use crate::utils::{parse_u8, take};
use crate::{
    DecodeState, Decoder, Layer, Lazy, LazyParsed, MltError, MltRefResult, MltResult, ParsedLayer,
    ParsedProperty, Parser,
};

impl<'a, S: DecodeState> Layer<'a, S> {
    /// The layer's name whatever its tag, or `None` for a tag this build does not
    /// know. A value, unlike a layer, cannot silently lose a version's columns.
    #[must_use]
    pub fn name(&self) -> Option<&'a str> {
        match self {
            Self::Tag01(l) => Some(l.name()),
            #[cfg(feature = "unstable-v2")]
            Self::Tag02(l) => Some(l.layer().name()),
            Self::Unknown(_) => None,
        }
    }

    /// The bytes the layer spent on the wire, or `None` for a tag this build does not know.
    #[must_use]
    pub fn bytes(&self) -> Option<LayerBytes> {
        match self {
            Self::Tag01(l) => Some(l.bytes()),
            #[cfg(feature = "unstable-v2")]
            Self::Tag02(l) => Some(l.layer().bytes()),
            Self::Unknown(_) => None,
        }
    }
}

impl<'a> Layer<'a> {
    /// Parse a single tuple that consists of `size (varint)`, `tag (varint)`, and `value (bytes)`.
    /// Reserves memory for decoded data against the parser's budget.
    pub(crate) fn from_bytes(input: &'a [u8], parser: &mut Parser) -> MltRefResult<'a, Self> {
        let (input, size) = parse_varint::<u32>(input)?;

        // tag is a varint, but we know fewer than 127 tags for now,
        // so we can use a faster u8 and fail if it is bigger than 127.
        let (input, tag) = parse_u8(input)?;
        // 1 byte must be parsed for the tag, so if size is 0, it's invalid
        #[expect(
            clippy::unnecessary_lazy_evaluations,
            reason = "an eager error is dropped on every success"
        )]
        let size = size.checked_sub(1).ok_or_else(|| MltError::ZeroLayerSize)?;
        let (input, value) = take(input, size)?;

        let layer = match tag {
            1 => Layer::Tag01(Layer01::from_bytes(value, parser)?),
            #[cfg(feature = "unstable-v2")]
            2 => Layer::Tag02(parse_layer02(value, parser)?),
            tag => Layer::Unknown(Unknown { tag, value }),
        };

        Ok((input, layer))
    }

    /// Decode all columns and return a fully-decoded [`ParsedLayer`].
    ///
    /// Consumes `self`.  For partial / incremental decoding, destructure with
    /// `Layer::Tag01(lazy)` and call the individual methods on [`Layer01`].
    pub fn decode_all(self, dec: &mut Decoder) -> MltResult<ParsedLayer<'a>> {
        match self {
            Layer::Tag01(v) => Ok(Layer::Tag01(v.decode_all(dec)?)),
            #[cfg(feature = "unstable-v2")]
            Layer::Tag02(v) => Ok(Layer::Tag02(v.decode_all(dec)?)),
            Layer::Unknown(u) => Ok(Layer::Unknown(u)),
        }
    }
}

impl<'a> Layer01<'a, Lazy> {
    /// Call `cb` with the [`ColumnStorage`] of every column that has one to report.
    ///
    /// Decoding a string column reconstructs its values, leaving nothing to say whether
    /// they arrived plain, dictionary-coded, FSST-compressed or front-coded, so a caller
    /// reporting on how a tile is stored has to ask before [`Self::decode_all`] runs.
    pub fn for_each_column_storage(&self, cb: &mut dyn FnMut(ColumnStorage)) {
        for column in &self.properties {
            if let LazyParsed::Raw(raw) = column
                && let Some(storage) = raw.storage()
            {
                cb(storage);
            }
        }
    }

    /// Call `cb` with the [`ColumnDecl`] of every column the layer stores, id first.
    ///
    /// Decoding resolves these away, so a caller reporting on a tile has to ask before
    /// [`Self::decode_all`] runs.
    pub fn for_each_column_decl(&self, cb: &mut dyn FnMut(ColumnDecl)) {
        if let Some(LazyParsed::Raw(id)) = self.id.as_ref() {
            cb(id.decl());
        }
        for column in &self.properties {
            if let LazyParsed::Raw(raw) = column {
                raw.for_each_decl(cb);
            }
        }
    }

    /// Decode all columns and transition to [`Layer01<Parsed>`].
    ///
    /// Consumes `self` (a `Layer01<Lazy>`) and returns a `Layer01<Parsed>` where every
    /// column field holds its parsed value directly, enabling infallible readonly access.
    pub fn decode_all(self, dec: &mut Decoder) -> MltResult<ParsedLayer01<'a>> {
        let layer = Layer01 {
            name: self.name,
            extent: self.extent,
            id: self.id.map(|id| id.into_parsed(dec)).transpose()?,
            geometry: self.geometry.into_parsed(dec)?,
            properties: self
                .properties
                .into_iter()
                .map(|p| p.into_parsed(dec))
                .collect::<MltResult<Vec<_>>>()?,
            bytes: self.bytes,
            #[cfg(fuzzing)]
            layer_order: self.layer_order,
        };
        layer.check_column_lengths()?;
        Ok(layer)
    }
}

impl ParsedLayer01<'_> {
    /// Reject an id or property column that does not hold exactly one entry per feature.
    fn check_column_lengths(&self) -> MltResult<()> {
        let features = self.feature_count();
        let check = |name: String, count: usize| {
            if count == features {
                Ok(())
            } else {
                Err(MltError::ColumnLengthMismatch {
                    name,
                    count,
                    features,
                })
            }
        };
        if let Some(id) = &self.id {
            check("id".to_string(), id.feature_count())?;
        }
        for column in &self.properties {
            match column {
                ParsedProperty::Bool(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::I8(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::U8(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::I32(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::U32(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::I64(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::U64(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::F32(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::F64(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::Str(v) => check(v.name.to_string(), v.feature_count())?,
                ParsedProperty::SharedDict(dict) => {
                    for item in dict.items() {
                        check(
                            format!("{}{}", dict.prefix, item.suffix),
                            item.feature_count(),
                        )?;
                    }
                }
            }
        }
        Ok(())
    }
}

#[cfg(feature = "unstable-v2")]
impl<'a> Layer02<'a, Lazy> {
    /// Decode every column, shared and v2-only.
    pub fn decode_all(self, dec: &mut Decoder) -> MltResult<ParsedLayer02<'a>> {
        let layer = Layer02 {
            layer: self.layer.decode_all(dec)?,
            nested: self
                .nested
                .into_iter()
                .map(|n| n.into_parsed(dec))
                .collect::<MltResult<Vec<_>>>()?,
            m_values: self
                .m_values
                .into_iter()
                .map(|m| m.into_parsed(dec))
                .collect::<MltResult<Vec<_>>>()?,
            layout: self.layout,
        };
        // An m-value column's length is only checkable once the geometry is decoded
        // too, which it now is. Every later walk of a column relies on this check.
        for column in &layer.m_values {
            column.check_length(&layer.layer.geometry)?;
        }
        Ok(layer)
    }
}
