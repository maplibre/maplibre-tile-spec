//! Column model and parsing specific to tag `0x01` (v1) layers.
//!
//! v2 replaces both types below with `model02::ColumnType02` and
//! `model02::GeoLayout`; the resulting [`super::Layer01`] is shared.

#[cfg(feature = "simple-encoding")]
use std::io;
#[cfg(feature = "simple-encoding")]
use std::io::Write;

use num_enum::TryFromPrimitive;

#[cfg(feature = "decoding")]
use crate::MltError::ParsingColumnType;
use crate::decoder::{
    Geometry, GeometryValues, Id, LayerBytes, ParsedId, ParsedProperty, Property,
};
use crate::tile::Extent;
#[cfg(feature = "simple-encoding")]
use crate::utils::BinarySerializer as _;
#[cfg(feature = "decoding")]
use crate::utils::{parse_string, parse_u8};
use crate::{DecodeState, Lazy, Parsed};
#[cfg(feature = "decoding")]
use crate::{MltRefResult, Parser};

/// Bit 0 of the column type byte: the column has a presence stream.
#[cfg(feature = "decoding")]
pub(crate) const OPTIONAL_FLAG: u8 = 0b0000_0001;

/// Mask of the column type byte holding the base [`ColumnType`], i.e. everything
/// [`OPTIONAL_FLAG`] does not claim.
#[cfg(feature = "decoding")]
pub(crate) const BASE_TYPE_MASK: u8 = 0b1111_1110;

/// Representation of an MLT feature table layer during decoding.
///
/// Holds what every layer version has. A v1 layer is exactly this; a v2 layer is
/// this plus the columns only v2 carries, which `Layer02` adds around it.
///
/// The type parameter `S` controls how columns are stored:
///
/// - `Layer01<'a>` / `Layer01<'a, Lazy>` (default) - columns are `LazyParsed` enums
///   that may be raw or decoded. Use [`Layer01::decode_all`] to transition to `Layer01<Parsed>`.
///
/// - `Layer01<'a, Parsed>` - all columns are fully decoded. The fields `id`, `geometry`, and
///   `properties` hold the parsed types directly, allowing infallible readonly access.
///   There is a `ParsedLayer01<'a>` type alias for this.
#[derive(Debug, Clone)]
pub struct Layer01<'a, S: DecodeState = Lazy> {
    pub(crate) name: &'a str,
    pub(crate) extent: Extent,
    pub(crate) id: Option<Id<'a, S>>,
    pub(crate) geometry: Geometry<'a, S>,
    pub(crate) properties: Vec<Property<'a, S>>,
    pub(crate) bytes: LayerBytes,
    #[cfg(fuzzing)]
    pub(crate) layer_order: Vec<crate::decoder::fuzzing::LayerOrdering>,
}

pub type ParsedLayer01<'a> = Layer01<'a, Parsed>;

impl<'a, S: DecodeState> Layer01<'a, S> {
    #[must_use]
    pub fn name(&self) -> &'a str {
        self.name
    }

    #[must_use]
    pub fn extent(&self) -> Extent {
        self.extent
    }

    /// The bytes the layer spent on the wire, by what they hold.
    #[must_use]
    pub fn bytes(&self) -> LayerBytes {
        self.bytes
    }
}

impl ParsedLayer01<'_> {
    /// Returns the decoded geometry buffer for this layer.
    ///
    /// Provides access to the columnar geometry arrays (vertex buffer, offset arrays, geometry
    /// types) for advanced use cases such as building typed arrays for WebAssembly or
    /// performing spatial indexing. For iterating feature geometries as `geo_types` values,
    /// prefer [`iter_features`](Self::iter_features) instead.
    #[must_use]
    pub fn geometry_values(&self) -> &GeometryValues {
        &self.geometry
    }

    /// Consumes this layer and returns its decoded geometry buffer without cloning.
    ///
    /// Unlike the other decoded columns, [`GeometryValues`] owns all of its columnar
    /// buffers and does not borrow the source tile bytes, so callers that retain the
    /// geometry after reading the remaining columns can move it out directly.
    #[must_use]
    pub fn into_geometry_values(self) -> GeometryValues {
        self.geometry
    }

    #[must_use]
    pub fn feature_count(&self) -> usize {
        self.geometry.vector_types.len()
    }

    /// The layer's property columns, in wire order.
    #[must_use]
    pub fn properties(&self) -> &[ParsedProperty<'_>] {
        &self.properties
    }

    /// The layer's feature id column, or [`None`] when the layer has none.
    ///
    /// Columnar: one entry per feature, with absent ids marked by its presence.
    #[must_use]
    pub fn id(&self) -> Option<&ParsedId<'_>> {
        self.id.as_ref()
    }
}

/// Column definition
#[cfg(feature = "decoding")]
#[derive(Debug, PartialEq)]
pub struct Column<'a> {
    pub(crate) typ: ColumnType,
    pub(crate) name: Option<&'a str>,
    pub(crate) children: Vec<Self>,
}

/// Column data type, as stored in the tile.
#[derive(Debug, Clone, Copy, PartialEq, TryFromPrimitive)]
#[repr(u8)]
pub enum ColumnType {
    Id = 0b0000_0000,
    OptId = 0b0000_0001,
    LongId = 0b0000_0010,
    OptLongId = 0b0000_0011,
    Geometry = 0b0000_0100,
    Bool = 0b0000_1010,
    OptBool = 0b0000_1011,
    I32 = 0b0001_0000,
    OptI32 = 0b0001_0001,
    U32 = 0b0001_0010,
    OptU32 = 0b0001_0011,
    I64 = 0b0001_0100,
    OptI64 = 0b0001_0101,
    U64 = 0b0001_0110,
    OptU64 = 0b0001_0111,
    F32 = 0b0001_1000,
    OptF32 = 0b0001_1001,
    F64 = 0b0001_1010,
    OptF64 = 0b0001_1011,
    Str = 0b0001_1100,
    OptStr = 0b0001_1101,
    SharedDict = 0b0001_1110,
}

#[cfg(feature = "decoding")]
impl Column<'_> {
    /// Parse a single column definition
    pub(crate) fn from_bytes<'a>(
        input: &'a [u8],
        _parser: &mut Parser,
    ) -> MltRefResult<'a, Column<'a>> {
        let (mut input, typ) = ColumnType::from_bytes(input)?;
        let name = if typ.has_name() {
            let pair = parse_string(input)?;
            input = pair.0;
            Some(pair.1)
        } else {
            None
        };

        Ok((
            input,
            Column {
                typ,
                name,
                children: Vec::new(),
            },
        ))
    }
}

impl ColumnType {
    /// Parse a column type from u8
    #[cfg(feature = "decoding")]
    pub(crate) fn from_bytes(input: &[u8]) -> MltRefResult<'_, Self> {
        let (input, value) = parse_u8(input)?;
        let value = Self::try_from(value).or(Err(ParsingColumnType(value)))?;
        Ok((input, value))
    }

    #[cfg(feature = "simple-encoding")]
    pub(crate) fn write_to<W: Write>(self, writer: &mut W) -> io::Result<()> {
        writer.write_u8(self as u8)?;
        Ok(())
    }

    /// Returns true if the column definition includes a name field in the serialized format.
    /// Note: ID and Geometry columns use implicit naming and do not include a name field.
    #[cfg(feature = "decoding")]
    #[must_use]
    pub(crate) fn has_name(self) -> bool {
        !matches!(
            self,
            Self::Id | Self::OptId | Self::LongId | Self::OptLongId | Self::Geometry
        )
    }

    /// Check if the column holds the feature ids.
    #[cfg(feature = "decoding")]
    #[must_use]
    pub(crate) fn is_id(self) -> bool {
        matches!(
            self,
            Self::Id | Self::OptId | Self::LongId | Self::OptLongId
        )
    }

    /// Check if the column type has a presence stream
    #[cfg(feature = "decoding")]
    #[must_use]
    pub(crate) fn is_optional(self) -> bool {
        (self as u8) & OPTIONAL_FLAG != 0
    }
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use geo_types::{Geometry, Point};
    use rstest::rstest;

    use super::ColumnType;
    use crate::encoder::{EncoderConfig, Profile};
    use crate::{Decoder, GeometryValues, Layer, MltError, Parser, TileLayer};

    #[rstest]
    fn column_type_rejects_unassigned(#[values(5, 6, 7, 8, 9, 12, 13, 14, 15, 31)] byte: u8) {
        let err = ColumnType::from_bytes(&[byte]).unwrap_err();
        assert!(matches!(err, MltError::ParsingColumnType(b) if b == byte));
    }

    #[test]
    fn into_geometry_values_moves_owned_buffers_out_of_borrowed_tile() {
        let mut builder = TileLayer::builder("points", 4096).unwrap();
        builder
            .feature(Geometry::Point(Point::new(1, 2)))
            .finish()
            .unwrap();
        builder
            .feature(Geometry::Point(Point::new(3, 4)))
            .finish()
            .unwrap();
        let tile = builder
            .finish()
            .encode(EncoderConfig::from_profile(Profile::FastEncoding))
            .unwrap();

        let owned: GeometryValues = {
            let mut layers = Parser::default().parse_layers(&tile).unwrap();
            let Layer::Tag01(lazy) = layers.remove(0) else {
                panic!("expected Tag01 layer");
            };
            let parsed = lazy.decode_all(&mut Decoder::default()).unwrap();
            let expected = parsed.geometry_values().clone();
            let types_ptr = parsed.geometry_values().vector_types().as_ptr();
            let vertices_ptr = parsed.geometry_values().vertices().map(<[_]>::as_ptr);

            let owned = parsed.into_geometry_values();
            assert_eq!(owned, expected);
            assert_eq!(owned.vector_types().as_ptr(), types_ptr);
            assert_eq!(owned.vertices().map(<[_]>::as_ptr), vertices_ptr);
            owned
        };
        drop(tile);
        assert_eq!(owned.feature_count(), 2);
        assert_eq!(owned.vertices(), Some([1, 2, 3, 4].as_slice()));
    }

    #[cfg(feature = "unstable-v2")]
    #[test]
    fn into_geometry_values_moves_owned_buffers_out_of_v2_layer() {
        use crate::encoder::WireVersion;

        let mut builder = TileLayer::builder("points", 4096).unwrap();
        builder
            .feature(Geometry::Point(Point::new(1, 2)))
            .finish()
            .unwrap();
        builder
            .feature(Geometry::Point(Point::new(3, 4)))
            .finish()
            .unwrap();
        let tile = builder
            .finish()
            .encode(
                EncoderConfig::from_profile(Profile::FastEncoding)
                    .with_wire_version(WireVersion::V02),
            )
            .unwrap();

        let owned: GeometryValues = {
            let mut layers = Parser::default().parse_layers(&tile).unwrap();
            let Layer::Tag02(lazy) = layers.remove(0) else {
                panic!("expected Tag02 layer");
            };
            let parsed = lazy.decode_all(&mut Decoder::default()).unwrap();
            let expected = parsed.layer().geometry_values().clone();
            let types_ptr = parsed.layer().geometry_values().vector_types().as_ptr();
            let vertices_ptr = parsed
                .layer()
                .geometry_values()
                .vertices()
                .map(<[_]>::as_ptr);

            let owned = parsed.into_layer().into_geometry_values();
            assert_eq!(owned, expected);
            assert_eq!(owned.vector_types().as_ptr(), types_ptr);
            assert_eq!(owned.vertices().map(<[_]>::as_ptr), vertices_ptr);
            owned
        };
        drop(tile);
        assert_eq!(owned.feature_count(), 2);
        assert_eq!(owned.vertices(), Some([1, 2, 3, 4].as_slice()));
    }
}
