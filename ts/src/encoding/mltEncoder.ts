import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { ScalarType } from "../metadata/tileset/tilesetMetadata.ts";
import { PhysicalStreamType } from "../metadata/tile/physicalStreamType.ts";
import { LengthType } from "../metadata/tile/lengthType.ts";
import { DictionaryType } from "../metadata/tile/dictionaryType.ts";
import { PhysicalLevelTechnique } from "../metadata/tile/physicalLevelTechnique.ts";
import { createStream } from "./streamEncoder.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "./encodingUtils.ts";
import { encodeChildCount, encodeFieldName, encodeTypeCode, scalarTypeCode } from "./embeddedTilesetMetadataEncoder.ts";
import { ColumnTypeCode } from "../metadata/tileset/typeMap.ts";
import { encodeDictionaryStrings, encodePlainStrings } from "./stringEncoder.ts";
import { encodeMapPropertyColumn, type MapEncodingOptions, type MapValue } from "./mapPropertyEncoder.ts";
import {
    encodeBooleanColumn,
    encodeBooleanNullableColumn,
    encodeDoubleColumn,
    encodeDoubleNullableColumn,
    encodeFloatColumn,
    encodeFloatNullableColumn,
    encodeInt32NoneColumn,
    encodeInt32NullableColumn,
    encodeInt64NoneColumn,
    encodeInt64NullableColumn,
    encodeUint32Column,
    encodeUint64Column,
    encodeUint64NullableColumn,
} from "./propertyEncoder.ts";
import { encodeVarintInt32, encodeVarintInt32Value, encodeZigZagVarintInt32 } from "../codecs/varint.ts";

/** A coordinate pair in tile-local units. A fractional coordinate is rounded to the nearest whole unit. */
export type Position = [number, number];

/**
 * The geometry of one feature, in the same nesting GeoJSON uses:
 * a point is a position, a line string a list of positions, a polygon a list of rings, and the
 * multi variants add one more level. Polygon rings are given without a repeated closing position.
 */
export type FeatureGeometry =
    | { type: "Point"; coordinates: Position }
    | { type: "MultiPoint"; coordinates: Position[] }
    | { type: "LineString"; coordinates: Position[] }
    | { type: "MultiLineString"; coordinates: Position[][] }
    | { type: "Polygon"; coordinates: Position[][] }
    | { type: "MultiPolygon"; coordinates: Position[][][] };

/**
 * A property value. Maps and lists of arbitrary depth are allowed and go out as a nested (MAP)
 * column; `null` means the property is absent for that feature.
 */
export type PropertyValue = MapValue | null;

export interface Feature {
    id?: number | bigint;
    geometry: FeatureGeometry;
    properties?: Record<string, PropertyValue>;
}

/** One feature table, the equivalent of a layer in the Java encoder's `LayerSource`. */
export interface Layer {
    name: string;
    features: Feature[];
    extent?: number;
}

/**
 * The physical type a property column is written as. Inferred per column when not given, which is
 * all the synthetic cases need; pass it explicitly to pin a width the values alone do not imply.
 *
 * `map` is the nested column, which holds maps, lists and scalars of any shape. It is inferred for
 * any column holding a map or a list, and can be pinned to keep a column nested even when the
 * values it happens to hold are all scalars. It is also inferred for a column whose scalars are of more than one
 * type, such as strings in some features and numbers in others.
 */
export type PropertyType = "boolean" | "int32" | "int64" | "uint64" | "float" | "double" | "string" | "map";

/**
 * How a string column is written: `plain` holds one value per feature, `dictionary` holds each distinct value once
 * and, per feature, the index of its value.
 */
export type StringEncoding = "plain" | "dictionary";

export interface EncodeOptions {
    /** Physical type per property name, for columns whose values do not imply one. */
    propertyTypes?: Record<string, PropertyType>;
    /** Dictionary widths for nested columns, which the values alone do not always imply. */
    mapOptions?: MapEncodingOptions;
    /**
     * How string columns are written: one encoding for all of them, or one per property name. Under names, a string
     * column that is not named is written `plain`, and a name that is not a string column is ignored.
     */
    stringEncodings?: StringEncoding | Record<string, StringEncoding>;
}

const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;
const UINT32_MAX = 2 ** 32 - 1;
const INT64_MAX = 2n ** 63n - 1n;
const DEFAULT_EXTENT = 4096;
const TAG = 1;

/**
 * Encodes layers into an MLT tile, the inverse of `decodeTile`.
 *
 * This is the plainest encoding the format allows: values go out as varints and plain strings, with
 * no RLE, no FastPFOR or FSST, no morton-coded or dictionary-encoded vertices and no
 * pre-tessellation. The result is larger than what the Java or Rust encoders produce but is
 * built only from the stream encoders already in this package, and decodes to the same features.
 *
 * There are two exceptions. A string column goes out as a dictionary where `stringEncodings` asks
 * for it. And nested (MAP) columns are always dictionaries of scalars and a stream of tokens, as
 * the format has no plainer form to write them in.
 */
export function encodeTile(layers: Layer[], options: EncodeOptions = {}): Uint8Array {
    return concatenateBuffers(...layers.map((layer) => encodeLayer(layer, options)));
}

/** Each layer is a self-contained, length-prefixed block, so tiles are concatenations of layers. */
function encodeLayer(layer: Layer, options: EncodeOptions): Uint8Array {
    const extent = layer.extent ?? DEFAULT_EXTENT;
    const propertyNames = collectPropertyNames(layer.features);
    const hasIds = layer.features.some((feature) => feature.id !== undefined);

    const columns: Uint8Array[] = [];
    const metadata: Uint8Array[] = [];

    if (hasIds) {
        const ids = encodeIdColumn(layer.features);
        metadata.push(encodeTypeCode(ids.typeCode));
        columns.push(ids.data);
    }

    metadata.push(encodeTypeCode(ColumnTypeCode.GEOMETRY));
    columns.push(encodeGeometryColumn(layer.features));

    const { stringEncodings } = options;
    for (const name of propertyNames) {
        const values = layer.features.map((feature) => feature.properties?.[name] ?? null);
        const type = options.propertyTypes?.[name] ?? inferPropertyType(values);

        if (type === "map") {
            const { data, numStreams } = encodeMapPropertyColumn([values], options.mapOptions);
            metadata.push(encodeTypeCode(ColumnTypeCode.MAP), encodeFieldName(name), encodeChildCount(0));
            columns.push(concatenateBuffers(encodeVarintValue(numStreams), data));
            continue;
        }

        const nullable = values.some((value) => value === null);
        metadata.push(encodeTypeCode(scalarTypeCode(scalarTypeOf(type), nullable)), encodeFieldName(name));
        const stringEncoding = typeof stringEncodings === "string" ? stringEncodings : stringEncodings?.[name];
        columns.push(encodePropertyColumn(type, values, nullable, stringEncoding));
    }

    const body = concatenateBuffers(
        encodeVarintValue(TAG),
        encodeFieldName(layer.name),
        encodeVarintValue(extent),
        encodeVarintValue(columns.length),
        ...metadata,
        ...columns,
    );

    return concatenateBuffers(encodeVarintValue(body.length), body);
}

/** Property columns appear in every feature's order of first appearance, so the layout is stable. */
function collectPropertyNames(features: Feature[]): string[] {
    const names = new Set<string>();
    for (const feature of features) {
        for (const name of Object.keys(feature.properties ?? {})) names.add(name);
    }
    return [...names];
}

function inferPropertyType(values: PropertyValue[]): PropertyType {
    let kind: string | undefined;
    let aboveInt64 = false;
    let allSafeIntegers = true;
    let allInt32 = true;
    for (const value of values) {
        if (value === null) continue;
        const valueKind = typeof value;
        // One map or list anywhere in the column makes the whole column nested, and so do scalars of more than one
        // type. The nested encoding also takes plain scalars, so every feature's value still fits.
        if (valueKind === "object") return "map";
        kind ??= valueKind;
        if (valueKind !== kind) return "map";
        if (valueKind === "bigint" && (value as bigint) > INT64_MAX) aboveInt64 = true;
        if (valueKind !== "number") continue;
        if (!Number.isSafeInteger(value)) allSafeIntegers = false;
        else if ((value as number) < INT32_MIN || (value as number) > INT32_MAX) allInt32 = false;
    }
    if (kind === undefined || kind === "string") return "string";
    if (kind === "boolean") return "boolean";
    // Values past the signed maximum only fit in the unsigned column.
    if (kind === "bigint") return aboveInt64 ? "uint64" : "int64";
    if (!allSafeIntegers) return "double";
    return allInt32 ? "int32" : "int64";
}

function scalarTypeOf(type: Exclude<PropertyType, "map">): number {
    switch (type) {
        case "boolean":
            return ScalarType.BOOLEAN;
        case "int32":
            return ScalarType.INT_32;
        case "int64":
            return ScalarType.INT_64;
        case "uint64":
            return ScalarType.UINT_64;
        case "float":
            return ScalarType.FLOAT;
        case "double":
            return ScalarType.DOUBLE;
        case "string":
            return ScalarType.STRING;
    }
}

/**
 * Writes the id column and the type code describing it. Nullable ids always go out as 64-bit,
 * because only the 64-bit encoder has a nullable form.
 */
function encodeIdColumn(features: Feature[]): { typeCode: number; data: Uint8Array } {
    const ids = features.map((feature) => feature.id);
    let nullable = false;
    let wide = false;
    for (const id of ids) {
        if (id === undefined) nullable = true;
        else if (id > UINT32_MAX) wide = true;
    }

    if (nullable) {
        return {
            typeCode: ColumnTypeCode.ID | ColumnTypeCode.ID_LONG | ColumnTypeCode.ID_NULLABLE,
            data: encodeUint64NullableColumn(ids.map((id) => (id === undefined ? null : BigInt(id)))),
        };
    }
    if (wide) {
        return {
            typeCode: ColumnTypeCode.ID | ColumnTypeCode.ID_LONG,
            data: encodeUint64Column(BigUint64Array.from(ids, (id) => BigInt(id ?? 0))),
        };
    }
    const narrowIds = new Uint32Array(ids.length);
    for (let i = 0; i < ids.length; i++) narrowIds[i] = Number(ids[i]);
    return { typeCode: ColumnTypeCode.ID, data: encodeUint32Column(narrowIds) };
}

/** Writes one non-nested column. Nested columns go through {@link encodeMapPropertyColumn}. */
function encodePropertyColumn(
    type: Exclude<PropertyType, "map">,
    values: PropertyValue[],
    nullable: boolean,
    stringEncoding: StringEncoding = "plain",
): Uint8Array {
    if (type === "string") {
        const strings = values.map((value) => (value === null ? null : String(value)));
        // The decoder is told how many streams the column holds: two for plain strings, three for a
        // dictionary, and one more for the presence stream of a nullable column.
        if (stringEncoding === "dictionary") {
            return concatenateBuffers(encodeVarintValue(nullable ? 4 : 3), encodeDictionaryStrings(strings));
        }
        return concatenateBuffers(encodeVarintValue(nullable ? 3 : 2), encodePlainStrings(strings));
    }

    if (type === "boolean") {
        const booleans = values.map((value) => (value === null ? null : Boolean(value)));
        return nullable ? encodeBooleanNullableColumn(booleans) : encodeBooleanColumn(booleans);
    }

    if (type === "int64" || type === "uint64") {
        const bigints = values.map((value) => (value === null ? null : BigInt(value as number | bigint)));
        if (type === "uint64") {
            return nullable ? encodeUint64NullableColumn(bigints) : encodeUint64Column(BigUint64Array.from(bigints));
        }
        return nullable ? encodeInt64NullableColumn(bigints) : encodeInt64NoneColumn(BigInt64Array.from(bigints));
    }

    const numbers = values.map((value) => (value === null ? null : Number(value)));
    if (type === "int32") {
        return nullable ? encodeInt32NullableColumn(numbers) : encodeInt32NoneColumn(Int32Array.from(numbers));
    }
    if (type === "float") {
        return nullable ? encodeFloatNullableColumn(numbers) : encodeFloatColumn(Float32Array.from(numbers));
    }
    return nullable ? encodeDoubleNullableColumn(numbers) : encodeDoubleColumn(Float64Array.from(numbers));
}

/**
 * Writes the geometry column: a stream of geometry types, the nested length streams, then the
 * vertex buffer.
 *
 * Which length streams are written depends on the geometry types in the layer, because the decoder
 * reads each combination differently. With a GEOMETRIES stream present it takes the part count of a
 * line string to be implicit, so writing the full set unconditionally would lose their vertex
 * counts. The four combinations below are the ones the decoder recognises:
 *
 * - multi + polygon: GEOMETRIES, PARTS (rings per polygon), RINGS (vertices per ring)
 * - multi, no polygon: GEOMETRIES, PARTS (vertices per line string)
 * - polygon, no multi: PARTS (rings per polygon), RINGS (vertices per ring)
 * - line strings only: PARTS (vertices per line string)
 * - points only: no length streams at all
 */
function encodeGeometryColumn(features: Feature[]): Uint8Array {
    const types = features.map((feature) => geometryTypeOf(feature.geometry));
    const hasMulti = types.some((type) => type > GEOMETRY_TYPE.POLYGON);
    const hasPolygon = types.some((type) => type === GEOMETRY_TYPE.POLYGON || type === GEOMETRY_TYPE.MULTIPOLYGON);
    const hasLine = types.some((type) => type === GEOMETRY_TYPE.LINESTRING || type === GEOMETRY_TYPE.MULTILINESTRING);

    const geometryLengths: number[] = [];
    const partLengths: number[] = [];
    const ringLengths: number[] = [];
    const vertices: number[] = [];

    for (let index = 0; index < features.length; index++) {
        const feature = features[index];
        const type = types[index];
        // A point writes its position and nothing else, whichever length streams the column holds.
        if (feature.geometry.type === "Point") {
            const [x, y] = feature.geometry.coordinates;
            vertices.push(Math.round(x), Math.round(y));
            continue;
        }
        // Every geometry is normalised to polygon -> ring -> position, so one walk covers them all.
        const polygons = toPolygons(feature.geometry);
        const polygonal = type === GEOMETRY_TYPE.POLYGON || type === GEOMETRY_TYPE.MULTIPOLYGON;
        const linear = type === GEOMETRY_TYPE.LINESTRING || type === GEOMETRY_TYPE.MULTILINESTRING;

        if (hasMulti && type > GEOMETRY_TYPE.POLYGON) {
            geometryLengths.push(polygons.length);
        }

        for (const rings of polygons) {
            if (hasMulti && hasPolygon) {
                // PARTS is read only for polygons; RINGS covers everything except point types.
                if (polygonal) partLengths.push(rings.length);
                if (polygonal || linear) for (const ring of rings) ringLengths.push(ring.length);
            } else if (hasMulti) {
                if (linear) partLengths.push(rings[0].length);
            } else if (hasPolygon) {
                // PARTS is read for anything above a line string, RINGS for polygons and lines.
                if (polygonal) partLengths.push(rings.length);
                if (polygonal || linear) for (const ring of rings) ringLengths.push(ring.length);
            } else if (hasLine && linear) {
                partLengths.push(rings[0].length);
            }

            for (const ring of rings) {
                for (let i = 0; i < ring.length; i++) vertices.push(Math.round(ring[i][0]), Math.round(ring[i][1]));
            }
        }
    }

    const streams = [
        createStream(PhysicalStreamType.LENGTH, encodeVarints(types), {
            technique: PhysicalLevelTechnique.VARINT,
            count: types.length,
        }),
    ];

    if (hasMulti) streams.push(lengthStream(LengthType.GEOMETRIES, geometryLengths));
    if (hasMulti || hasPolygon || hasLine) streams.push(lengthStream(LengthType.PARTS, partLengths));
    if (hasPolygon) streams.push(lengthStream(LengthType.RINGS, ringLengths));

    streams.push(
        createStream(PhysicalStreamType.DATA, encodeZigZagVarintInt32(vertices), {
            logical: { dictionaryType: DictionaryType.VERTEX },
            technique: PhysicalLevelTechnique.VARINT,
            count: vertices.length,
        }),
    );

    return concatenateBuffers(encodeVarintValue(streams.length), ...streams);
}

function lengthStream(lengthType: LengthType, values: number[]): Uint8Array {
    return createStream(PhysicalStreamType.LENGTH, encodeVarints(values), {
        logical: { lengthType },
        technique: PhysicalLevelTechnique.VARINT,
        count: values.length,
    });
}

function geometryTypeOf(geometry: FeatureGeometry): number {
    switch (geometry.type) {
        case "Point":
            return GEOMETRY_TYPE.POINT;
        case "LineString":
            return GEOMETRY_TYPE.LINESTRING;
        case "Polygon":
            return GEOMETRY_TYPE.POLYGON;
        case "MultiPoint":
            return GEOMETRY_TYPE.MULTIPOINT;
        case "MultiLineString":
            return GEOMETRY_TYPE.MULTILINESTRING;
        case "MultiPolygon":
            return GEOMETRY_TYPE.MULTIPOLYGON;
    }
}

/** Normalises any geometry to polygon -> ring -> position, so one walk covers every type. */
function toPolygons(geometry: FeatureGeometry): Position[][][] {
    switch (geometry.type) {
        case "Point":
            return [[[geometry.coordinates]]];
        case "MultiPoint":
            return geometry.coordinates.map((position) => [[position]]);
        case "LineString":
            return [[geometry.coordinates]];
        case "MultiLineString":
            return geometry.coordinates.map((line) => [line]);
        case "Polygon":
            return [geometry.coordinates.map(openRing)];
        case "MultiPolygon":
            return geometry.coordinates.map((polygon) => polygon.map(openRing));
    }
}

/** Rings are stored without the repeated closing position; the decoder puts it back. */
function openRing(ring: Position[]): Position[] {
    if (ring.length < 2) return ring;
    const [firstX, firstY] = ring[0];
    const [lastX, lastY] = ring[ring.length - 1];
    return firstX === lastX && firstY === lastY ? ring.slice(0, -1) : ring;
}

function encodeVarints(values: number[] | Uint32Array): Uint8Array {
    return encodeVarintInt32(values instanceof Uint32Array ? values : Uint32Array.from(values));
}

function encodeVarintValue(value: number): Uint8Array {
    const buffer = new Uint8Array(5);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(value, buffer, offset);
    return buffer.slice(0, offset.get());
}
