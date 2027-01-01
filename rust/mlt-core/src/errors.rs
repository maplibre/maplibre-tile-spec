use std::num::TryFromIntError;

use num_enum::TryFromPrimitiveError;

use crate::decoder::{
    GeometryType, LogicalCombination, LogicalEncoding, LogicalTechnique, PhysicalEncoding,
    StreamType, ValueKind,
};

pub type MltResult<T> = Result<T, MltError>;
#[cfg(feature = "decoding")]
pub(crate) type MltRefResult<'a, T> = Result<(&'a [u8], T), MltError>;

#[derive(Debug, thiserror::Error)]
#[non_exhaustive]
pub enum MltError {
    #[error("cannot decode {0} as {1}")]
    DataWidthMismatch(&'static str, &'static str),
    #[error("dictionary index {0} out of bounds (len={1})")]
    DictIndexOutOfBounds(u32, usize),
    #[error("duplicate value found where unique required")]
    DuplicateValue,
    #[error("Integer overflow")]
    IntegerOverflow,
    #[error("missing geometry column in feature table")]
    MissingGeometry,
    #[error("a {0} feature {1}")]
    InvalidFeatureGeometry(GeometryType, &'static str),
    #[error("missing layer name")]
    MissingLayerName,
    #[error("invalid extent: {0}")]
    InvalidExtent(u32),
    #[error("missing property name")]
    MissingPropertyName,
    #[error("duplicate column name {name}: the {role} column repeats the {taken_by} column")]
    DuplicateColumnName {
        name: String,
        role: crate::tile::ColumnRole,
        taken_by: crate::tile::ColumnRole,
    },
    #[error("feature property count mismatch: expected {expected}, got {actual}")]
    PropertyLengthMismatch { expected: usize, actual: usize },
    #[error("property {index} does not exist: the layer has {count}")]
    UnknownProperty { index: usize, count: usize },
    #[error("property {index} kind mismatch: expected {expected:?}, got {actual:?}")]
    PropertyKindMismatch {
        index: usize,
        expected: crate::tile::PropKind,
        actual: crate::tile::PropKind,
    },
    #[error(
        "property {name:?} holds a nested array or object, which is not supported; flatten it or remove it"
    )]
    NestedPropertyValue { name: String },
    #[error("property {name:?} value {value} does not fit its {kind:?} column")]
    PropertyValueMismatch {
        name: String,
        value: String,
        kind: crate::tile::PropKind,
    },
    #[error("staged column {column} feature count mismatch: expected {expected}, got {actual}")]
    StagedFeatureCountMismatch {
        column: String,
        expected: usize,
        actual: usize,
    },
    #[error("missing string stream: {0}")]
    MissingStringStream(&'static str),
    #[error("multiple geometry columns found (only one allowed)")]
    MultipleGeometryColumns,
    #[error("multiple ID columns found (only one allowed)")]
    MultipleIdColumns,
    #[error("varint uses more bytes than necessary (non-canonical encoding)")]
    NonCanonicalVarInt,
    #[error("{0} is not decoded")]
    NotDecoded(&'static str),
    #[error("decoded data is not in encoded form")]
    NotEncoded,
    #[error("error parsing column type: code={0}")]
    ParsingColumnType(u8),
    #[error("column {name} holds {count} values, but the layer has {features} features")]
    ColumnLengthMismatch {
        name: String,
        count: usize,
        features: usize,
    },
    #[error("string {index} ends at byte {end}, past the {len}-byte corpus")]
    StringPastCorpus { index: usize, end: u32, len: usize },
    #[error("string {index} ends at byte {end}, inside a character")]
    StringSplitsChar { index: usize, end: u32 },
    #[error("a shared dictionary child of type {0:?} is not a string column")]
    SharedDictChildNotString(crate::decoder::ColumnType),
    #[error("error parsing v2 stream encoding byte: 0x{0:02X}")]
    ParsingEncodingByte(u8),
    #[cfg(feature = "unstable-v2")]
    #[error(
        "a v2 {0:?} stream carries no value count, and nothing in its context implies one: encoding byte 0x{1:02X}"
    )]
    StreamWithoutCount(StreamType, u8),
    #[cfg(feature = "unstable-v2")]
    #[error("predicted vertex stream is malformed: {0}")]
    MalformedPredictedVertices(&'static str),
    #[cfg(feature = "unstable-v2")]
    #[error("error parsing v2 geometry layout: code={0}")]
    ParsingGeoLayout(u8),
    #[cfg(feature = "unstable-v2")]
    #[error("error parsing v2 layer header byte: 0x{0:02X}")]
    ParsingLayerHeader02(u8),
    #[cfg(feature = "unstable-v2")]
    #[error("error parsing v2 layer layout byte: 0x{0:02X}")]
    ParsingLayerLayout02(u8),
    #[cfg(feature = "unstable-v2")]
    #[error("v2 extent {0} is not a power of two in 64..=2097152")]
    UnsupportedExtent02(u32),
    #[cfg(feature = "unstable-v2")]
    #[error(
        "v2 geometry layout {0} gives no per-feature vertex count, so it cannot carry m-values"
    )]
    MValuesNeedVertexCounts(&'static str),
    #[cfg(feature = "unstable-v2")]
    #[error("the v2 layer header byte claims an m-value section, but it holds no columns")]
    EmptyMValueSection,
    #[cfg(feature = "unstable-v2")]
    #[error(
        "m-value column {name} has no implied count, so its leading stream must write one: encoding byte 0x{byte:02X}"
    )]
    MValueImplicitCount { name: String, byte: u8 },
    #[cfg(feature = "unstable-v2")]
    #[error(
        "m-value column {name} holds {actual} values, but needs {expected}: one per vertex, or per triangle when triangle-scoped"
    )]
    MValueColumnLengthMismatch {
        name: String,
        expected: usize,
        actual: usize,
    },
    #[cfg(feature = "unstable-v2")]
    #[error(
        "m-value column {name} holds {actual} values, so a feature's run of {count} at offset {start} is out of range"
    )]
    MValueRunOutOfRange {
        name: String,
        start: usize,
        count: usize,
        actual: usize,
    },
    #[cfg(feature = "unstable-v2")]
    #[error("a feature carries {actual} m-value columns, but the layer has {expected}")]
    MValueColumnCountMismatch { expected: usize, actual: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("m-value key {index} belongs to another layer: this feature has {columns} columns")]
    UnknownMValueKey { index: usize, columns: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("m-value {index} kind mismatch: expected {expected:?}, got {actual:?}")]
    MValueKindMismatch {
        index: usize,
        expected: crate::tile::PropKind,
        actual: crate::tile::PropKind,
    },
    #[cfg(feature = "unstable-v2")]
    #[error("m-value {index} holds {actual} values, but the feature has {expected} vertices")]
    MValueVertexCountMismatch {
        index: usize,
        expected: usize,
        actual: usize,
    },
    #[cfg(feature = "unstable-v2")]
    #[error("m-value {index} holds {actual} values, but needs one per triangle: {expected}")]
    MValueTriangleCountMismatch {
        index: usize,
        expected: usize,
        actual: usize,
    },
    #[cfg(feature = "unstable-v2")]
    #[error("m-value column {0} holds a value per triangle, which only a mesh has")]
    TriangleMValueWithoutMesh(String),
    #[cfg(feature = "unstable-v2")]
    #[error("m-value scope byte {0} is reserved: only 0 (vertex) and 1 (triangle) are defined")]
    InvalidMValueScope(u8),
    #[error("8-bit integers are a v2 feature, so column {0} cannot be written as v1")]
    EightBitNeedsV2(String),
    #[cfg(feature = "unstable-v2")]
    #[error("m-values are a v2 feature, so layer {0} cannot be written as v1")]
    MValuesNeedV2(String),
    #[error("a vertex stream of {0} words does not hold whole vertices of {1} words")]
    PartialVertex(u32, u32),
    #[cfg(feature = "unstable-v2")]
    #[error("z coordinates are a v2 feature, so layer {0} cannot be written as v1")]
    ZNeedsV2(String),
    #[cfg(feature = "unstable-v2")]
    #[error("a z step of 10^{0} m is outside 10^-3..=10^4 m")]
    InvalidZStep(i8),
    #[cfg(feature = "unstable-v2")]
    #[error("z byte {0} sets a bit above bit 3")]
    InvalidZCode(u8),
    #[cfg(feature = "unstable-v2")]
    #[error(
        "layer {0} already holds features without z coordinates, so it cannot be given a z step"
    )]
    ZStepOnNonEmptyLayer(String),
    #[cfg(feature = "unstable-v2")]
    #[error("a feature carries {actual} z coordinates, but the layer expects {expected}")]
    ZVertexCountMismatch { expected: usize, actual: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("the vertices already carry z coordinates")]
    ZAlreadySet,
    #[cfg(feature = "unstable-v2")]
    #[error(
        "a types stream names geometry type Mesh for feature {0}, which only a Meshes layer's header byte may name"
    )]
    MeshInTypesStream(usize),
    #[cfg(feature = "unstable-v2")]
    #[error("meshes are a v2 feature, so layer {0} cannot be written as v1")]
    MeshNeedsV2(String),
    #[cfg(feature = "unstable-v2")]
    #[error("MVT has no meshes, so layer {0} cannot be written as MVT")]
    MeshNotMvt(String),
    #[cfg(feature = "unstable-v2")]
    #[error(
        "uniform geometry type {0:?} cannot go with geometry layout {1}: a Mesh needs the Meshes layout, which holds nothing else"
    )]
    MeshLayoutMismatch(Option<GeometryType>, &'static str),
    #[cfg(feature = "unstable-v2")]
    #[error("uniform geometry type {0} needs topology streams the {1} layout does not have")]
    UniformTypeOutsideLayout(GeometryType, &'static str),
    #[cfg(feature = "unstable-v2")]
    #[error("a layer cannot mix meshes with other geometries")]
    MixedMeshLayer,
    #[cfg(feature = "unstable-v2")]
    #[error("layer {0} is not a Meshes layer, so it cannot hold a mesh")]
    MeshOutsideMeshesLayer(String),
    #[cfg(feature = "unstable-v2")]
    #[error("layer {0} already holds features, so it cannot be made a Meshes layer")]
    MeshesOnNonEmptyLayer(String),
    #[cfg(feature = "unstable-v2")]
    #[error("a mesh needs (x, y, z) vertices, so its layer needs a z step")]
    MeshWithoutZ,
    #[cfg(feature = "unstable-v2")]
    #[error("feature count {0} is above the 2^31 - 1 features a layer can hold")]
    FeatureCountAboveI32Max(u32),
    #[cfg(feature = "unstable-v2")]
    #[error(
        "the geo lengths of a Meshes layer sum to {expected} vertices, but its vertex stream holds {actual}"
    )]
    MeshVertexCountMismatch { expected: usize, actual: usize },
    #[cfg(feature = "unstable-v2")]
    #[error(
        "a Meshes layer of {expected} features holds {actual} geo lengths, not one per feature"
    )]
    MeshGeoLengthCount { expected: usize, actual: usize },
    #[cfg(feature = "unstable-v2")]
    #[error(
        "a triangle of mesh feature {feature} names vertex {vertex}, outside the feature's run {start}..{end}"
    )]
    MeshTriangleOutsideRun {
        feature: usize,
        vertex: u32,
        start: usize,
        end: usize,
    },
    #[cfg(feature = "unstable-v2")]
    #[error("a mesh triangle names vertex {vertex}, but the mesh has {count} vertices")]
    MeshVertexOutOfRange { vertex: u32, count: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("a mesh holds its vertices as a MultiPoint")]
    MeshNotMultiPoint,
    #[cfg(feature = "unstable-v2")]
    #[error("nested properties are a v2 feature, so layer {0} cannot be written as v1")]
    NestedNeedsV2(String),
    #[cfg(feature = "unstable-v2")]
    #[error("duplicate field name in a struct node: {0}")]
    DuplicateFieldName(String),
    #[cfg(feature = "unstable-v2")]
    #[error("a struct node holds no fields")]
    EmptyStructNode,
    #[cfg(feature = "unstable-v2")]
    #[error("nested column {0} has a scalar root, which is an ordinary column")]
    NestedRootIsLeaf(String),
    #[cfg(feature = "unstable-v2")]
    #[error("a nested column is {0} levels deep, more than the 8 the format allows")]
    NestedTooDeep(usize),
    #[cfg(feature = "unstable-v2")]
    #[error("a nested lengths stream sums to {expected}, but the node below it holds {actual}")]
    NestedCountMismatch { expected: u32, actual: u32 },
    #[cfg(feature = "unstable-v2")]
    #[error(
        "nested node {name} has no implied count, so its leading stream must write one: encoding byte 0x{byte:02X}"
    )]
    NestedImplicitCount { name: String, byte: u8 },
    #[cfg(feature = "unstable-v2")]
    #[error("a feature carries {actual} nested columns, but the layer has {expected}")]
    NestedColumnCountMismatch { expected: usize, actual: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("nested key {index} belongs to another layer: this feature has {columns} columns")]
    UnknownNestedKey { index: usize, columns: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("nested column {index} ({name}) was given a value of another shape")]
    NestedValueMismatch { index: usize, name: String },
    #[cfg(feature = "unstable-v2")]
    #[error("nested column {index} was given a value of another shape")]
    NestedShapeMismatch { index: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("nested column {name} runs over {expected} values, but its root holds {actual}")]
    NestedRootCountMismatch {
        name: String,
        expected: u32,
        actual: u32,
    },
    #[cfg(feature = "unstable-v2")]
    #[error("a nested lengths stream holds {len} lengths, so it has no row {row}")]
    NestedRowOutOfRange { row: usize, len: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("a nested map holds {len} keys, so it has no key for entry {entry}")]
    NestedKeyOutOfRange { entry: usize, len: usize },
    #[cfg(feature = "unstable-v2")]
    #[error("a nested leaf holds {len} values, so it has no value at index {index}")]
    NestedValueOutOfRange { index: usize, len: usize },
    #[error("error parsing logical technique: code={0}")]
    ParsingLogicalTechnique(u8),
    #[error("error parsing physical encoding: code={0}")]
    ParsingPhysicalEncoding(u8),
    #[error("error parsing stream type: code={0}")]
    ParsingStreamType(u8),
    #[error("found {0} bytes after the expected end of layer")]
    TrailingLayerData(usize),
    #[error("two v2 layers are named {0}")]
    DuplicateLayerName(String),
    #[error("unexpected end of input (unable to take {0} bytes)")]
    UnableToTake(u32),
    #[error("unexpected stream type {0:?}")]
    UnexpectedStreamType(StreamType),
    #[error("unexpected stream type {0:?}, expected {1} for {2}")]
    UnexpectedStreamType2(StreamType, &'static str, &'static str),
    #[error("unsupported logical encoding {0:?} for {1}")]
    UnsupportedLogicalEncoding(LogicalEncoding, &'static str),
    #[error("invalid combination of logical encodings: {0:?} + {1:?}")]
    InvalidLogicalEncodings(LogicalTechnique, LogicalTechnique),
    #[error("logical encoding {0:?} is not one a {1:?} stream has")]
    LogicalEncodingNotInKind(LogicalCombination, ValueKind),
    #[error("layer has zero size")]
    ZeroLayerSize,
    #[error("bit-packed stream width {width} is outside 1..={max}")]
    #[cfg(feature = "unstable-v2")]
    ParsingBitWidth { width: u32, max: u32 },
    #[error("The encoder used to optimise data is incompatible")]
    BadEncoderDataCombination,
    #[error("StagedLayer::encode_explicit requires Encoder.explicit to be Some(_)")]
    MissingExplicitEncoder,

    // Wire/codec decoding (bytes -> primitives)
    #[error("buffer underflow: needed {0} bytes, but only {1} remain")]
    BufferUnderflow(u32, usize),
    #[error("varint does not fit in {0} bits")]
    VarIntOverflow(u32),
    #[error("FastPFor decode failed: expected={0} got={1}")]
    FastPforDecode(u32, usize),
    #[error("invalid RLE run length (cannot convert to usize): value={0}")]
    RleRunLenInvalid(i128),
    #[error("presence runs overflow the {0} features they cover")]
    PresenceRunOverflow(u32),
    #[error("unknown presence coding byte: 0x{0:02X}")]
    PresenceCodingByte(u8),

    // Structural constraints (lengths, counts, shapes)
    #[error("geometry requires at least 1 stream, got 0")]
    GeometryWithoutStreams,
    #[error("FastPFor data byte length expected multiple of 4, got {0}")]
    InvalidFastPforByteLength(usize),
    #[error("vec2 delta stream size expected to be non-empty and multiple of 2, got {0}")]
    InvalidPairStreamSize(usize),
    #[error("decodable stream size expected {1}, got {0}")]
    InvalidDecodingStreamSize(usize, usize),
    #[error("IDs missing for encoding (expected Some IDs, got None)")]
    IdsMissingForEncoding,
    #[error("missing struct encoder for struct")]
    MissingStructEncoderForStruct,
    #[error("previous decode/parsing attempt failed")]
    PriorParseFailure,
    #[error("FSST-compressed data is malformed: {0}")]
    MalformedFsst(&'static str),
    #[cfg(feature = "unstable-v2")]
    #[error("triangle trees are malformed: {0}")]
    MalformedTriangles(&'static str),
    #[cfg(feature = "unstable-v2")]
    #[error("triangle tree names vertex {0} of a layer with {1} vertices")]
    TreeVertexOutOfBounds(u32, usize),
    #[cfg(feature = "unstable-v2")]
    #[error(
        "front-coded lengths stream holds a prefix and a suffix length per entry, so its {0} values cannot be split in two"
    )]
    FrontCodedOddLengthCount(usize),
    #[cfg(feature = "unstable-v2")]
    #[error(
        "front-coded entry {index} shares {shared} bytes with a predecessor of only {available}"
    )]
    FrontCodedPrefixTooLong {
        index: usize,
        shared: usize,
        available: usize,
    },
    #[cfg(feature = "unstable-v2")]
    #[error(
        "front-coded entry {index} needs {needed} suffix bytes, but {available} remain in the blob"
    )]
    FrontCodedSuffixOutOfBounds {
        index: usize,
        needed: usize,
        available: usize,
    },
    #[cfg(feature = "unstable-v2")]
    #[error("front-coded dictionary leaves {0} suffix bytes after its last entry")]
    FrontCodedTrailingSuffixBytes(usize),
    #[cfg(feature = "unstable-v2")]
    #[error("no Framed, Exception-Free ALP parameters return this float column bit-for-bit")]
    NoAlpParameters,
    #[error("invalid Framed, Exception-Free ALP parameters: e={0}, f={1}")]
    InvalidAlpParams(u8, u8),
    #[error("invalid Framed, Exception-Free ALP scale byte {0}")]
    InvalidAlpScale(u8),
    #[error("presence stream has {0} bits set but {1} values provided")]
    PresenceValueCountMismatch(usize, usize),
    #[error("need to encode before being able to write")]
    NeedsEncodingBeforeWriting,
    #[error("memory limit exceeded: limit={limit}, used={used}, requested={requested}")]
    MemoryLimitExceeded {
        limit: u32,
        used: u32,
        requested: u32,
    },
    #[error("not implemented: {0}")]
    NotImplemented(&'static str),
    #[error("v2 has no Hilbert vertex dictionary, only a Morton one")]
    HilbertDictionaryInV2,
    #[error("a Morton vertex dictionary needs at least one vertex")]
    EmptyMortonDictionary,
    #[error("unsupported property value and encoder combination: {0:?} + {1:?}")]
    UnsupportedPropertyEncoderCombination(&'static str, &'static str),
    #[error("mixed property types are not allowed in column {0} ({1})")]
    MixedPropertyTypes(usize, String),
    #[error("shared dictionary requires at least 2 streams, got {0}")]
    SharedDictRequiresStreams(usize),
    #[error("unsupported string stream count (expected between 2 and 5): {0}")]
    UnsupportedStringStreamCount(usize),
    #[error("v1 FSST string column of 4 streams has no `Offset/String` stream")]
    FsstStringWithoutOffsets,
    #[error("Structs are not allowed to be optional")]
    TriedToEncodeOptionalStruct,
    #[error(
        "encoding instruction count mismatch: expected {input_len} instructions for {input_len} properties, got {config_len}"
    )]
    EncodingInstructionCountMismatch { input_len: usize, config_len: usize },
    #[error("struct child data streams expected exactly 1 value, got {0}")]
    UnexpectedStructChildCount(u32),
    // Note that {expected}+1 is allowed for the legacy Java encoder bug
    #[error("SharedDict stream count is {actual}, expected {expected}")]
    InvalidSharedDictStreamCount { actual: u32, expected: u32 },
    #[error("unsupported physical encoding: {0}")]
    UnsupportedPhysicalEncoding(&'static str),
    #[error("unsupported physical encoding: {0:?} for {1}")]
    UnsupportedPhysicalEncodingForType(PhysicalEncoding, &'static str),
    #[error(
        "Extent {extent} cannot be encoded to morton due to morton allowing max. 16 bits, but {required_bits} would be required"
    )]
    VertexMortonNotCompatibleWithExtent { extent: u32, required_bits: u32 },
    #[error("Morton stream uses {0} bits, but at most 16 bits are supported")]
    InvalidMortonBits(u32),
    #[error("Morton stream shifts by {0}, but the shift is at most 2^31 - 1")]
    InvalidMortonShift(u32),
    #[error(
        "a Data(Morton) stream holds {0:?} values, but a Morton dictionary holds MortonDelta codes"
    )]
    MortonStreamNotMortonDelta(LogicalEncoding),
    #[error("MortonDelta codes belong in a Data(Morton) stream, not {0:?}")]
    MortonDeltaOutsideMortonStream(StreamType),
    #[error("a Morton vertex dictionary needs an Offset(Vertex) stream to index it")]
    MortonDictionaryWithoutOffsets,

    // Geometry decode errors (field = variable name, geom_type for context)
    #[error("MVT error: {0}")]
    BadMvtGeometry(&'static str),
    #[error("geometry[{0}]: index out of bounds")]
    GeometryIndexOutOfBounds(usize),
    #[error("geometry[{index}]: {field}[{idx}] out of bounds (len={len})")]
    GeometryOutOfBounds {
        index: usize,
        field: &'static str,
        idx: usize,
        len: usize,
    },
    #[error("geometry[{index}]: vertex {vertex} out of bounds (count={count})")]
    GeometryVertexOutOfBounds {
        index: usize,
        vertex: usize,
        count: usize,
    },
    #[error("geometry[{0}]: {1} requires geometry_offsets")]
    NoGeometryOffsets(usize, GeometryType),
    #[error("geometry[{0}]: {1} requires part_offsets")]
    NoPartOffsets(usize, GeometryType),
    #[error("geometry[{0}]: {1} requires ring_offsets")]
    NoRingOffsets(usize, GeometryType),
    #[error("geometry[{0}]: polygon has no rings")]
    PolygonWithoutRings(usize),
    #[error("geometry[{0}]: unexpected offset combination for {1}")]
    UnexpectedOffsetCombination(usize, GeometryType),
    #[error("geometry: ring lengths without part lengths")]
    RingLengthsWithoutPartLengths,
    #[error(
        "{lengths} triangle lengths for {features} polygon or mesh features, which hold one each"
    )]
    TriangleLengthCount { lengths: usize, features: usize },
    #[error("geometry[{0}]: {1} requires outlines, which a triangles-only layer does not store")]
    NonPolygonWithoutOutlines(usize, GeometryType),
    #[error("triangle counts and a triangle index come as a pair")]
    UnpairedTriangleStreams,
    #[error("geometry[{feature}]: triangle index {index} is past the feature's {count} vertices")]
    TriangleIndexPastFeature {
        feature: usize,
        index: u32,
        count: usize,
    },
    #[error("the geometry offsets end at vertex {end}, but the layer holds {count} vertices")]
    OffsetsPastVertices { end: usize, count: usize },
    #[error(
        "{features} features without offsets or triangles need {features} vertices, but the layer holds {count}"
    )]
    PointVertexCount { features: usize, count: usize },
    #[error("a {bytes}-byte stream cannot hold {count} values")]
    CountPastPayload { count: u32, bytes: usize },
    #[error("{count} byte-RLE presence bits need more than the {bytes} bytes left")]
    PresencePastInput { count: u32, bytes: usize },
    #[error("a length stream holds {len} lengths, but the geometry reads {used} of them")]
    LengthsNotConsumed { used: usize, len: usize },
    #[error("{triangles} triangles need {} indices, but the index stream holds {indices}", u64::from(*.triangles) * 3)]
    TriangleIndexCount { triangles: u32, indices: usize },

    #[cfg(any(feature = "decoding", feature = "fastpfor"))]
    #[error("FastPFor error: {0}")]
    FastPfor(#[from] FastPforError),
    #[error(transparent)]
    Io(#[from] std::io::Error),
    #[error("Serde JSON error: {0}")]
    SerdeJsonError(#[from] serde_json::Error),
    #[error("integer conversion error: {0}")]
    TryFromIntError(#[from] TryFromIntError),
    #[error("num_enum conversion error: {0}")]
    TryFromPrimitive(#[from] TryFromPrimitiveError<GeometryType>),
    #[error("UTF-8 decode error: {0}")]
    Utf8(#[from] std::str::Utf8Error),
    #[error("UTF-8 decode error: {0}")]
    FromUtf8(#[from] std::string::FromUtf8Error),
    #[error("MVT error: {0}")]
    Mvt(#[from] fast_mvt::MvtError),
    #[error("MVT JSON value error: {0}")]
    MvtJsonValue(#[from] fast_mvt::MvtJsonValueError),
}

/// Errors reported by the `FastPFOR` codec.
#[cfg(any(feature = "decoding", feature = "fastpfor"))]
#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
#[non_exhaustive]
pub enum FastPforError {
    /// The compressed input ended before all expected words, metadata, or exceptions were read.
    #[error("Not enough data in the input buffer")]
    NotEnoughData,
    /// The output buffer could not hold the decoded values.
    #[error("Output buffer too small")]
    OutputBufferTooSmall,
    /// The input length could not be represented by the codec.
    #[error("Invalid input length {0}")]
    InvalidInputLength(usize),
    /// The declared value count exceeds the maximum that the input words can expand to.
    #[error("Expected element count {expected} exceeds maximum {max}")]
    ExpectedCountExceedsMax {
        /// The expected count provided by the caller.
        expected: usize,
        /// The maximum allowed based on input size.
        max: usize,
    },
    /// The stream decoded a different number of elements than declared.
    #[error("Decoded {actual} elements, expected {expected}")]
    DecodedCountMismatch {
        /// Number of elements actually decoded.
        actual: usize,
        /// Expected count provided by the caller.
        expected: usize,
    },
    /// Another error reported by the `fastpfor` crate.
    #[error("{0}")]
    Other(String),
}

#[cfg(feature = "fastpfor")]
impl From<fastpfor::FastPForError> for FastPforError {
    fn from(err: fastpfor::FastPForError) -> Self {
        #[expect(
            clippy::wildcard_enum_match_arm,
            reason = "fastpfor::FastPForError is #[non_exhaustive] and carries encoder-only variants"
        )]
        match err {
            fastpfor::FastPForError::NotEnoughData => Self::NotEnoughData,
            fastpfor::FastPForError::OutputBufferTooSmall => Self::OutputBufferTooSmall,
            fastpfor::FastPForError::InvalidInputLength(n) => Self::InvalidInputLength(n),
            fastpfor::FastPForError::ExpectedCountExceedsMax { expected, max } => {
                Self::ExpectedCountExceedsMax { expected, max }
            }
            fastpfor::FastPForError::DecodedCountMismatch { actual, expected } => {
                Self::DecodedCountMismatch { actual, expected }
            }
            other => Self::Other(other.to_string()),
        }
    }
}

#[cfg(feature = "fastpfor")]
impl From<fastpfor::FastPForError> for MltError {
    fn from(err: fastpfor::FastPForError) -> Self {
        Self::FastPfor(FastPforError::from(err))
    }
}

impl From<MltError> for std::io::Error {
    fn from(value: MltError) -> Self {
        if let MltError::Io(e) = value {
            e
        } else {
            Self::other(value)
        }
    }
}

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
pub(crate) trait AsMltError<T> {
    fn or_overflow(&self) -> MltResult<T>;
}

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
impl<T: Copy> AsMltError<T> for Option<T> {
    #[inline]
    fn or_overflow(&self) -> MltResult<T> {
        self.ok_or_else(|| MltError::IntegerOverflow)
    }
}

#[cfg(any(feature = "decoding", feature = "simple-encoding"))]
impl AsMltError<u32> for Result<u32, TryFromIntError> {
    #[inline]
    fn or_overflow(&self) -> MltResult<u32> {
        self.map_err(|_| MltError::IntegerOverflow)
    }
}

#[cfg(all(
    any(feature = "decoding", feature = "simple-encoding"),
    any(feature = "decoding", feature = "unstable-v2")
))]
#[inline]
pub(crate) fn fail_if_invalid_stream_size(actual: usize, expected: usize) -> MltResult<()> {
    if actual == expected {
        Ok(())
    } else {
        Err(MltError::InvalidDecodingStreamSize(actual, expected))
    }
}

#[cfg(all(test, feature = "decoding", feature = "full-encoding"))]
mod tests {
    use super::*;

    #[test]
    fn an_io_error_comes_back_out_as_itself() {
        let io = std::io::Error::new(std::io::ErrorKind::NotFound, "gone");
        let back = std::io::Error::from(MltError::Io(io));
        assert_eq!(back.kind(), std::io::ErrorKind::NotFound);
        assert_eq!(back.to_string(), "gone");
    }

    #[test]
    fn any_other_error_becomes_an_other_io_error() {
        let back = std::io::Error::from(MltError::IntegerOverflow);
        assert_eq!(back.kind(), std::io::ErrorKind::Other);
        assert_eq!(back.to_string(), MltError::IntegerOverflow.to_string());
    }
}
