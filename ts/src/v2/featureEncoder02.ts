import { encodeVarintInt32Value } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import type { ColumnGeometry, ColumnLayer } from "../encoding/mltEncoder.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { type Column02, type ColumnEncoding02, type ColumnPresence02, DataType02 } from "./columns.ts";
import type { Geometry02 } from "./geometryDecoder.ts";
import { GeoLayout02, LAYOUT_LEVELS, TopologyLevel02 } from "./geometryLayout.ts";
import type { GeometryType02, LayerHeader02 } from "./layerDecoder.ts";
import { encodeLayer02 } from "./layerEncoder.ts";
import { LineGuess02, type PredictedHeader02, StartGuess02 } from "./predictedDecoder.ts";
import { Logical02, Physical02 } from "./streamDecoder.ts";

/** The block tag of a v2 layer. */
const V2_LAYER_TAG = 2;
const UINT32_MAX = 2 ** 32 - 1;
const MAX_VARINT32_BYTES = 5;

const PREDICTED: PredictedHeader02 = {
    startGuess: StartGuess02.Previous,
    lineGuess: LineGuess02.Previous,
    copies: false,
    lineReferences: false,
    runAligned: false,
};

/**
 * Writes a layer as a v2 block: its length, the v2 tag, then the layer body.
 * A feature with no id leaves the id column without a value.
 */
export function encodeColumnLayer02(layer: ColumnLayer): Uint8Array {
    if (layer.properties.some((properties) => Object.keys(properties ?? {}).length > 0)) {
        throw new Error("Encoding the properties of a v2 layer is not supported yet");
    }
    const { header, geometry } = toGeometry02(layer);
    const columns: Column02[] = [];
    const encodings: ColumnEncoding02[] = [];

    const idColumn = toIdColumn(layer.ids);
    if (idColumn !== null) {
        columns.push(idColumn);
        encodings.push([{ logical: Logical02.Delta, physical: Physical02.VarInt }]);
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
