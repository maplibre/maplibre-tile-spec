import { encodeVarintInt32Value } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers, encodeUtf8Strings } from "../encoding/encodingUtils.ts";
import type {
    ColumnGeometry,
    ColumnLayer,
    EncodeOptions,
    PropertyValue,
    StringEncoding,
} from "../encoding/mltEncoder.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    type Node02,
    type Strings02,
    type StructField02,
    type Values02,
} from "./columns.ts";
import type { Geometry02 } from "./geometryDecoder.ts";
import { GeoLayout02, LAYOUT_LEVELS, TopologyLevel02 } from "./geometryLayout.ts";
import type { GeometryType02, LayerHeader02 } from "./layerDecoder.ts";
import { encodeLayer02 } from "./layerEncoder.ts";
import { LineGuess02, type PredictedHeader02, StartGuess02 } from "./predictedDecoder.ts";
import { Logical02, Physical02 } from "./streamDecoder.ts";

/** The block tag of a v2 layer. */
const V2_LAYER_TAG = 2;
const INT32_MIN = -(2 ** 31);
const INT32_MAX = 2 ** 31 - 1;
const UINT32_MAX = 2 ** 32 - 1;
const INT64_MAX = 2n ** 63n - 1n;
const MAX_VARINT32_BYTES = 5;

const PREDICTED: PredictedHeader02 = {
    startGuess: StartGuess02.Previous,
    lineGuess: LineGuess02.Previous,
    copies: false,
    lineReferences: false,
    runAligned: false,
};

/** The fewest values a stream needs before the encoder writes it with FastPFOR. */
const MIN_FAST_PFOR_COUNT = 256;

/**
 * The shape of a value a column or node is written as.
 *
 * v2 types every node, so the values a column holds across its features are merged into one shape, the way the Rust
 * encoder merges property types: integers widen, integers mixed with floats become doubles, lists and objects merge
 * their elements and fields, and any other mix becomes a string, which a non-string value is written into as text.
 */
type Shape =
    | { kind: "empty" }
    | { kind: "bool" | "int32" | "int64" | "uint64" | "double" | "string" }
    | { kind: "list"; element: Shape }
    | { kind: "struct"; fields: Map<string, Shape> };

/**
 * Writes a layer as a v2 block: its length, the v2 tag, then the layer body.
 * A feature with no id leaves the id column without a value, and a property a feature does not have is absent from
 * that feature, as are the null fields of an object; a null list element is kept.
 */
export function encodeColumnLayer02(layer: ColumnLayer, options: EncodeOptions): Uint8Array {
    const { header, geometry } = toGeometry02(layer);
    const columns: Column02[] = [];
    const encodings: ColumnEncoding02[] = [];

    const idColumn = toIdColumn(layer.ids);
    if (idColumn !== null) {
        columns.push(idColumn);
        const physical = idColumn.type === DataType02.Id ? physicalFor(idColumn.values.length) : Physical02.VarInt;
        encodings.push([{ logical: Logical02.Delta, physical }]);
    }
    for (const [name, values] of collectValues(layer.properties)) {
        const column = toPropertyColumn(name, values, stringEncodingOf(options, name));
        columns.push(column);
        encodings.push(leadingEncoding(column));
    }

    const body = encodeLayer02(
        header,
        geometry,
        { predicted: PREDICTED, copies: [], physicals: [] },
        [],
        columns,
        encodings,
    );
    const tag = encodeVarint(V2_LAYER_TAG);
    return concatenateBuffers(encodeVarint(tag.length + body.length), tag, body);
}

/** FastPFOR, which decodes a long stream of 32-bit words faster than varints, from {@link MIN_FAST_PFOR_COUNT} values. */
function physicalFor(count: number): Physical02 {
    return count >= MIN_FAST_PFOR_COUNT ? Physical02.FastPfor128 : Physical02.VarInt;
}

/**
 * The encoding of a column's leading 32-bit stream, the values of an `Int32` column or the codes or lengths of a string
 * column. Its other streams, and every stream of a nested column, stay varints.
 */
function leadingEncoding(column: Column02): ColumnEncoding02 {
    if (column.type === DataType02.Int32 || column.type === DataType02.UInt32) {
        return [physicalFor(column.values.length)];
    }
    if (column.type === DataType02.String) {
        return [physicalFor((column.values.codes ?? column.values.lengths).length)];
    }
    return [];
}

function stringEncodingOf(options: EncodeOptions, name: string): StringEncoding {
    const { stringEncodings } = options;
    return (typeof stringEncodings === "string" ? stringEncodings : stringEncodings?.[name]) ?? "plain";
}

/**
 * The values of `objects` under each key, `null` for an object without it, in order of first appearance so the layout
 * is stable. Only an object's own keys are read, not built-ins such as `constructor`.
 */
function collectValues(objects: readonly (Record<string, PropertyValue> | undefined)[]): Map<string, PropertyValue[]> {
    const valuesOf = new Map<string, PropertyValue[]>();
    for (let i = 0; i < objects.length; i++) {
        const object = objects[i];
        if (object === undefined) continue;
        for (const key of Object.keys(object)) {
            let values = valuesOf.get(key);
            if (values === undefined) {
                values = new Array<PropertyValue>(objects.length).fill(null);
                valuesOf.set(key, values);
            }
            values[i] = object[key] ?? null;
        }
    }
    return valuesOf;
}

/**
 * The header and geometry section of `layer`. The layout is the plainest that holds every geometry type in the layer:
 * one with ring lengths if there is a polygon, part lengths if there is a line, and geometry lengths if there is a
 * multi-geometry.
 */
function toGeometry02(layer: ColumnLayer): { header: LayerHeader02; geometry: Geometry02 } {
    const featureCount = layer.geometries.length;
    const types = mapInto(new Uint8Array(layer.geometries.length), layer.geometries, (geometry) => geometry.type);
    const layout = chooseLayout(types);
    const stored: readonly TopologyLevel02[] = LAYOUT_LEVELS[layout];
    const hasGeometries = stored.includes(TopologyLevel02.Geometries);
    const hasParts = stored.includes(TopologyLevel02.Parts);
    const hasRings = stored.includes(TopologyLevel02.Rings);

    const geometryLengths: number[] = [];
    const partLengths: number[] = [];
    const ringLengths: number[] = [];
    const vertices = new Int32Array(2 * countVertices(layer.geometries));
    let next = 0;
    for (const geometry of layer.geometries) {
        const { type, point } = geometry;
        if (point) {
            if (hasGeometries) geometryLengths.push(1);
            if (hasParts) partLengths.push(1);
            if (hasRings) ringLengths.push(1);
            vertices[next++] = Math.round(vertexX(point));
            vertices[next++] = Math.round(vertexY(point));
            continue;
        }
        const members = geometry.polygons;
        if (hasGeometries) geometryLengths.push(type >= GEOMETRY_TYPE.MULTIPOINT ? members.length : 1);
        const polygonal = type === GEOMETRY_TYPE.POLYGON || type === GEOMETRY_TYPE.MULTIPOLYGON;
        const linear = type === GEOMETRY_TYPE.LINESTRING || type === GEOMETRY_TYPE.MULTILINESTRING;
        for (const rings of members) {
            if (hasParts) partLengths.push(partLength(rings, polygonal, linear, hasRings));
            if (hasRings) {
                if (polygonal) for (const ring of rings) ringLengths.push(ring.length);
                else ringLengths.push(linear ? rings[0].length : 1);
            }
            for (const ring of rings) {
                for (const vertex of ring) {
                    vertices[next++] = Math.round(vertexX(vertex));
                    vertices[next++] = Math.round(vertexY(vertex));
                }
            }
        }
    }

    const geometry: Geometry02 = {
        types,
        vertices,
        geometryOffsets: hasGeometries ? toOffsets(geometryLengths) : undefined,
        partOffsets: hasParts ? toOffsets(partLengths) : undefined,
        ringOffsets: hasRings ? toOffsets(ringLengths) : undefined,
    };
    const header: LayerHeader02 = {
        name: layer.name,
        extent: layer.extent,
        uniformGeometryType: uniformType(types),
        hasMValues: false,
        featureCount,
        geometryLayout: layout,
    };
    return { header, geometry };
}

function chooseLayout(types: Uint8Array): GeoLayout02 {
    let multi = false;
    let line = false;
    let polygon = false;
    for (const type of types) {
        if (type >= GEOMETRY_TYPE.MULTIPOINT) multi = true;
        if (type === GEOMETRY_TYPE.POLYGON || type === GEOMETRY_TYPE.MULTIPOLYGON) polygon = true;
        if (type === GEOMETRY_TYPE.LINESTRING || type === GEOMETRY_TYPE.MULTILINESTRING) line = true;
    }
    if (polygon) return multi ? GeoLayout02.MultiPolygons : GeoLayout02.Polygons;
    if (line) return multi ? GeoLayout02.MultiLines : GeoLayout02.Lines;
    return multi ? GeoLayout02.MultiPoints : GeoLayout02.Points;
}

function countVertices(geometries: ColumnGeometry[]): number {
    let count = 0;
    for (const { point, polygons } of geometries) {
        if (point) {
            count++;
            continue;
        }
        for (const rings of polygons) for (const ring of rings) count += ring.length;
    }
    return count;
}

/**
 * The part length of one member: a polygon's ring count, and a line's vertex count where there are no ring lengths to
 * carry it. Every other member is one item at the part level.
 */
function partLength(rings: ColumnGeometry["polygons"][number], polygonal: boolean, linear: boolean, hasRings: boolean) {
    if (polygonal) return rings.length;
    if (linear && !hasRings) return rings[0].length;
    return 1;
}

function uniformType(types: Uint8Array): GeometryType02 | null {
    if (types.length === 0) return GEOMETRY_TYPE.POINT;
    const first = types[0];
    return types.every((type) => type === first) ? first : null;
}

function toOffsets(lengths: number[]): Uint32Array {
    const offsets = new Uint32Array(lengths.length + 1);
    for (let i = 0; i < lengths.length; i++) offsets[i + 1] = offsets[i] + lengths[i];
    return offsets;
}

function vertexX(vertex: ColumnGeometry["polygons"][number][number][number]): number {
    return Array.isArray(vertex) ? vertex[0] : vertex.x;
}

function vertexY(vertex: ColumnGeometry["polygons"][number][number][number]): number {
    return Array.isArray(vertex) ? vertex[1] : vertex.y;
}

/** The id column, `Id` where every id fits in 32 bits and `LongId` otherwise, or `null` when no feature has an id. */
function toIdColumn(ids: ColumnLayer["ids"]): Column02 | null {
    const present: boolean[] = new Array(ids.length);
    const values: (number | bigint)[] = [];
    let narrow = true;
    for (let i = 0; i < ids.length; i++) {
        const id = ids[i];
        present[i] = id !== undefined;
        if (id === undefined) continue;
        values.push(id);
        if (!(id >= 0 && id <= UINT32_MAX)) narrow = false;
    }
    if (values.length === 0) return null;
    const presence = toColumnPresence(present, values.length);
    if (narrow) {
        return {
            type: DataType02.Id,
            values: mapInto(new Uint32Array(values.length), values, Number),
            name: "",
            presence,
        };
    }
    return {
        type: DataType02.LongId,
        values: mapInto(new BigUint64Array(values.length), values, BigInt),
        name: "",
        presence,
    };
}

function toColumnPresence(present: boolean[], presentCount: number): ColumnPresence02 {
    return presentCount === present.length ? { kind: "all" } : { kind: "inline", bits: toBitVector(present) };
}

function toBitVector(bits: boolean[]): BitVector {
    const bytes = new Uint8Array(Math.ceil(bits.length / 8));
    for (let i = 0; i < bits.length; i++) {
        if (bits[i]) bytes[i >> 3] |= 1 << (i & 7);
    }
    return new BitVector(bytes, bits.length);
}

function toPropertyColumn(name: string, values: PropertyValue[], stringEncoding: StringEncoding): Column02 {
    const present: boolean[] = new Array(values.length);
    const presentValues: Exclude<PropertyValue, null>[] = [];
    let shape: Shape = EMPTY;
    for (let i = 0; i < values.length; i++) {
        const value = values[i];
        present[i] = value !== null;
        if (value === null) continue;
        presentValues.push(value);
        shape = mergeShapes(shape, shapeOf(value));
    }
    const body = toValues(shape === EMPTY ? STRING : shape, presentValues, stringEncoding);
    return { ...body, name, presence: toColumnPresence(present, presentValues.length) };
}

const EMPTY: Shape = { kind: "empty" };
const BOOL: Shape = { kind: "bool" };
const INT32: Shape = { kind: "int32" };
const INT64: Shape = { kind: "int64" };
const UINT64: Shape = { kind: "uint64" };
const DOUBLE: Shape = { kind: "double" };
const STRING: Shape = { kind: "string" };

/**
 * How wide a numeric shape is, for merging: two integers merge to the wider, an integer and a double to a double.
 * A `UInt64` column that also holds a negative integer fits no integer type, and is written as strings instead.
 */
const NUMERIC_RANK: Partial<Record<Shape["kind"], number>> = { int32: 1, int64: 2, uint64: 3, double: 4 };

function shapeOf(value: Exclude<PropertyValue, null>): Shape {
    switch (typeof value) {
        case "boolean":
            return BOOL;
        case "string":
            return STRING;
        case "bigint":
            return value > INT64_MAX ? UINT64 : INT64;
        case "number":
            if (!Number.isSafeInteger(value)) return DOUBLE;
            return value >= INT32_MIN && value <= INT32_MAX ? INT32 : INT64;
    }
    if (Array.isArray(value)) {
        let element = EMPTY;
        for (const entry of value) if (entry !== null) element = mergeShapes(element, shapeOf(entry));
        return { kind: "list", element };
    }
    const fields = new Map<string, Shape>();
    for (const key of Object.keys(value)) {
        const entry = value[key];
        if (entry === null) continue;
        fields.set(key, mergeShapes(fields.get(key) ?? EMPTY, shapeOf(entry)));
    }
    return { kind: "struct", fields };
}

function mergeShapes(a: Shape, b: Shape): Shape {
    if (a === b || b.kind === "empty") return a;
    if (a.kind === "empty") return b;
    if (a.kind === "list" && b.kind === "list") return { kind: "list", element: mergeShapes(a.element, b.element) };
    if (a.kind === "struct" && b.kind === "struct") {
        const fields = new Map(a.fields);
        for (const [key, shape] of b.fields) fields.set(key, mergeShapes(fields.get(key) ?? EMPTY, shape));
        return { kind: "struct", fields };
    }
    if (a.kind === b.kind) return a;
    const rankA = NUMERIC_RANK[a.kind];
    const rankB = NUMERIC_RANK[b.kind];
    if (rankA === undefined || rankB === undefined) return STRING;
    if (rankA === 4 || rankB === 4) return DOUBLE;
    return rankA > rankB ? a : b;
}

/** The values of a column or node of `shape`, from the values present in it. */
function toValues(shape: Shape, values: Exclude<PropertyValue, null>[], stringEncoding: StringEncoding): Values02 {
    switch (shape.kind) {
        case "bool":
            return { type: DataType02.Bool, values: toBitVector(values.map(Boolean)) };
        case "int32":
            return { type: DataType02.Int32, values: mapInto(new Int32Array(values.length), values, Number) };
        case "int64":
            return {
                type: DataType02.Int64,
                values: mapInto(new BigInt64Array(values.length), values, (value) => BigInt(value as number)),
            };
        case "uint64":
            if (values.some((value) => (value as number | bigint) < 0)) return toValues(STRING, values, stringEncoding);
            return {
                type: DataType02.UInt64,
                values: mapInto(new BigUint64Array(values.length), values, (value) => BigInt(value as number)),
            };
        case "double":
            return { type: DataType02.Double, values: mapInto(new Float64Array(values.length), values, Number) };
        case "string":
        case "empty":
            return { type: DataType02.String, values: toStrings(values.map(toText), stringEncoding) };
        case "list":
            return toList(shape.element, values as PropertyValue[][], stringEncoding);
        case "struct":
            return toStruct(shape.fields, values as Record<string, PropertyValue>[], stringEncoding);
    }
}

function toText(value: Exclude<PropertyValue, null>): string {
    if (typeof value === "string") return value;
    return typeof value === "object" ? JSON.stringify(value, bigintReplacer) : String(value);
}

function bigintReplacer(_key: string, value: unknown): unknown {
    return typeof value === "bigint" ? value.toString() : value;
}

function toList(element: Shape, lists: PropertyValue[][], stringEncoding: StringEncoding): Values02 {
    const lengths = mapInto(new Uint32Array(lists.length), lists, (list) => list.length);
    const entries = lists.flat();
    return { type: DataType02.List, values: { lengths, element: toNode(element, entries, stringEncoding) } };
}

/**
 * A struct with a field for every key any of `objects` has. Objects without a single key anywhere have no field to
 * write, so they go out as a map without entries.
 */
function toStruct(
    fields: Map<string, Shape>,
    objects: Record<string, PropertyValue>[],
    stringEncoding: StringEncoding,
): Values02 {
    if (fields.size === 0) {
        const keys = toStrings([], "plain");
        const value = { ...toValues({ kind: "string" }, [], stringEncoding), presence: undefined } as Node02;
        return { type: DataType02.Map, values: { lengths: new Uint32Array(objects.length), keys, value } };
    }
    const structFields: StructField02[] = [];
    for (const [key, values] of collectValues(objects)) {
        const shape = fields.get(key);
        // A key that is null in every object has no shape, and no field.
        if (shape !== undefined) structFields.push({ ...toNode(shape, values, stringEncoding), name: key });
    }
    return { type: DataType02.Struct, values: structFields };
}

/** A node holding one value per entry of `values`, a `null` one absent. */
function toNode(shape: Shape, values: PropertyValue[], stringEncoding: StringEncoding): Node02 {
    const present = values.map((value) => value !== null);
    const body = toValues(
        shape.kind === "empty" ? { kind: "string" } : shape,
        values.filter((value) => value !== null),
        stringEncoding,
    );
    return { ...body, presence: present.every(Boolean) ? undefined : toBitVector(present) } as Node02;
}

/** The strings as one blob, in the Dict layout where asked for and smaller, otherwise Plain. */
function toStrings(strings: string[], stringEncoding: StringEncoding): Strings02 {
    if (stringEncoding === "dictionary") {
        const dictionary = toDictionary(strings);
        if (dictionary !== null) return dictionary;
    }
    return toPlainStrings(strings);
}

function toPlainStrings(strings: string[]): Strings02 {
    const { bytes, lengths } = encodeUtf8Strings(strings);
    return { codes: undefined, lengths, bytes };
}

/** The strings as a dictionary and a code per string, or `null` where that is not smaller than writing them out. */
function toDictionary(strings: string[]): Strings02 | null {
    const codeOf = new Map<string, number>();
    const distinct: string[] = [];
    const codes = new Uint32Array(strings.length);
    for (let i = 0; i < strings.length; i++) {
        let code = codeOf.get(strings[i]);
        if (code === undefined) {
            code = distinct.length;
            codeOf.set(strings[i], code);
            distinct.push(strings[i]);
        }
        codes[i] = code;
    }
    if (distinct.length === strings.length) return null;
    return { ...toPlainStrings(distinct), codes };
}

/**
 * Fills `target` with `map` of each of `source`, which a plain loop does far faster than `TypedArray.from` with a
 * mapping function.
 */
function mapInto<T extends { [index: number]: V; length: number }, S, V>(
    target: T,
    source: readonly S[],
    map: (value: S) => V,
): T {
    for (let i = 0; i < source.length; i++) target[i] = map(source[i]);
    return target;
}

function encodeVarint(value: number): Uint8Array {
    const buffer = new Uint8Array(MAX_VARINT32_BYTES);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(value, buffer, offset);
    return buffer.subarray(0, offset.get());
}
