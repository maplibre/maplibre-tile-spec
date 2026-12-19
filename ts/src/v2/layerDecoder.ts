import { decodePresence, PresenceCoding } from "../codecs/presence.ts";
import { readVarint02 } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import type { Column02, ColumnEncoding02 } from "./columns.ts";
import { decodeGeometry02, type Geometry02 } from "./geometryDecoder.ts";
import { GeoLayout02, LAYOUT_LEVELS, TopologyLevel02 } from "./geometryLayout.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";

/** Geometry type `6`, which v1 lacks and only the {@link GeoLayout02.Meshes} layout holds. */
export const GEOMETRY_TYPE_MESH = 6;

export type GeometryType02 = GEOMETRY_TYPE | typeof GEOMETRY_TYPE_MESH;

/** The fields a v2 layer body starts with: its name, header byte, feature count and layout byte. */
export interface LayerHeader02 {
    name: string;
    /** A power of two in `64..=2097152`. */
    extent: number;
    /** The type every feature has, or `null` when the geometry section leads with a types stream. */
    uniformGeometryType: GeometryType02 | null;
    /** An m-value section ends the body. */
    hasMValues: boolean;
    featureCount: number;
    geometryLayout: GeoLayout02;
}

export const EXTENT_EXPONENT_OFFSET = 6;
export const M_VALUES_BIT = 0x80;
export const SHARED_ENCODED_BIT = 0x80;
/**
 * Bit position of the {@link PresenceCoding} in a shared presence field's encoding byte, bits 6-4 as in a `Bool` stream.
 * All other bits are `0`, so the only valid bytes are `0x00` and `0x10`.
 */
export const SHARED_CODING_SHIFT = 4;
/** The uniform geometry type nibble naming no type: the geometry section leads with a types stream. */
export const TYPES_STREAM = 0;

/** The start of a v2 layer body, up to its geometry section. */
export interface DecodedLayerHeader02 {
    header: LayerHeader02;
    /**
     * Presence fields that columns can share, at most 7, each with `featureCount` bits.
     * A Bitmap field is a view into the input, not a copy.
     */
    sharedPresence: BitVector[];
    /**
     * The bytes from the geometry section on.
     * A view into the input, not a copy.
     */
    rest: Uint8Array;
}

export interface Layer02 {
    header: LayerHeader02;
    sharedPresence: BitVector[];
    geometry: Geometry02;
    /** The attribute columns, the id column among them, in the order the layer stores them. */
    columns: Column02[];
    /** How the data stream of each of {@link columns} is stored, so an encoder can write it back the same way. */
    columnEncodings: ColumnEncoding02[];
}

/**
 * Reads a v2 layer body, the bytes after the `0x02` tag.
 * Only id and 8- and 32-bit integer columns without a shared presence field are supported so far,
 * and m-values are not.
 */
export function decodeLayer02(body: Uint8Array): Layer02 {
    const { header, sharedPresence, rest } = decodeLayerHeader02(body);
    const offset = new IntWrapper(0);
    const geometry = decodeGeometry02(rest, offset, header);
    if (header.hasMValues) {
        // The column counts are then a Morton code of two counts, which only an m-value decoder splits,
        // but a varint that does not end is rejected for that first.
        readVarint02(rest, offset, "column counts");
        throw new Error("v2 m-values are not supported yet");
    }
    const { columns, encodings } = decodeColumns02(rest, offset, header.featureCount);
    const trailing = rest.length - offset.get();
    if (trailing > 0) {
        throw new Error(`The v2 layer body has trailing bytes after its last section, ${trailing} in all`);
    }
    return { header, sharedPresence, geometry, columns, columnEncodings: encodings };
}

/** Reads a v2 layer body up to its geometry section. */
export function decodeLayerHeader02(body: Uint8Array): DecodedLayerHeader02 {
    let pos = 0;
    const readU8 = (what: string): number => {
        if (pos >= body.length) {
            throw new Error(`The v2 layer body ends before its ${what}`);
        }
        return body[pos++];
    };
    /** Reads a varint the way `decodeVarintInt32` does, but stops at the end of the body. */
    const readVarint = (what: string): number => {
        let value = 0;
        for (let shift = 0; ; shift += 7) {
            if (pos >= body.length) {
                throw new Error(`The v2 layer body ends inside its ${what}`);
            }
            const byte = body[pos++];
            if (shift === 28) {
                return (value | ((byte & 0x0f) << 28)) >>> 0;
            }
            value |= (byte & 0x7f) << shift;
            if (byte < 0x80) {
                return value >>> 0;
            }
        }
    };

    const readSharedCoding = (field: number): PresenceCoding => {
        const byte = readU8(`shared presence field ${field} encoding byte`);
        if (byte === 0x00) {
            return PresenceCoding.Bitmap;
        }
        if (byte === 0x10) {
            return PresenceCoding.ByteRle;
        }
        throw new Error(
            `Shared presence field ${field} has encoding byte 0x${byte.toString(16)}, not 0x00 (Bitmap) or 0x10 (Boolean RLE)`,
        );
    };

    const nameLength = readVarint("layer name length");
    if (nameLength === 0) {
        throw new Error("A v2 layer name must not be empty");
    }
    const nameEnd = pos + nameLength;
    if (nameEnd > body.length) {
        throw new Error(`The v2 layer name overruns the layer body: ${nameEnd} > ${body.length}`);
    }
    const name = decodeLayerName(body.subarray(pos, nameEnd));
    pos = nameEnd;

    const headerByte = readU8("layer header byte");
    const typeNibble = (headerByte >> 4) & 0x7;
    const hasMValues = (headerByte & M_VALUES_BIT) !== 0;
    const uniformGeometryType = typeNibble === TYPES_STREAM ? null : ((typeNibble - 1) as GeometryType02);
    const extent = 2 ** ((headerByte & 0xf) + EXTENT_EXPONENT_OFFSET);

    const featureCount = readVarint("feature count");

    const layoutByte = readU8("layer layout byte");
    const sharedPresenceEncoded = (layoutByte & SHARED_ENCODED_BIT) !== 0;
    const sharedPresenceCount = (layoutByte >> 4) & 0x7;
    const geometryLayout = (layoutByte & 0xf) as GeoLayout02;
    if (sharedPresenceEncoded && sharedPresenceCount === 0) {
        throw new Error(
            `Layer layout byte 0x${layoutByte.toString(16)} flags shared presence encodings but declares no shared presence field`,
        );
    }
    if (geometryLayout > GeoLayout02.Meshes) {
        throw new Error(`Geometry layout 0x${geometryLayout.toString(16)} is unassigned`);
    }

    if (hasMValues && !allowsMValues(geometryLayout)) {
        throw new Error(`M-values need a geometry layout with vertex counts, not ${GeoLayout02[geometryLayout]}`);
    }
    if ((uniformGeometryType === GEOMETRY_TYPE_MESH) !== (geometryLayout === GeoLayout02.Meshes)) {
        throw new Error(
            `Uniform geometry type nibble ${typeNibble} and geometry layout ${GeoLayout02[geometryLayout]} disagree: ` +
                "a uniform Mesh goes with the Meshes layout and nothing else",
        );
    }

    if (
        uniformGeometryType !== null &&
        uniformGeometryType !== GEOMETRY_TYPE_MESH &&
        geometryLayout !== GeoLayout02.TessPolygons
    ) {
        rejectUniformTypeOutsideLayout(uniformGeometryType, geometryLayout);
    }

    const sharedPresence: BitVector[] = [];
    for (let i = 0; i < sharedPresenceCount; i++) {
        const coding = sharedPresenceEncoded ? readSharedCoding(i) : PresenceCoding.Bitmap;
        const offset = new IntWrapper(pos);
        sharedPresence.push(decodePresence(body, offset, featureCount, coding));
        pos = offset.get();
    }

    return {
        header: {
            name,
            extent,
            uniformGeometryType,
            hasMValues,
            featureCount,
            geometryLayout,
        },
        sharedPresence,
        rest: body.subarray(pos),
    };
}

/**
 * Rejects a uniform type that reaches a length stream the layout does not store.
 * {@link GeoLayout02.TessPolygons} and meshes hold no topology of their own, so they are not checked.
 */
function rejectUniformTypeOutsideLayout(type: GEOMETRY_TYPE, layout: GeoLayout02): void {
    const stored: readonly TopologyLevel02[] = LAYOUT_LEVELS[layout];
    if (levelsReached(type).some((level) => !stored.includes(level))) {
        throw new Error(
            `Uniform geometry type ${GEOMETRY_TYPE[type]} needs length streams the ${GeoLayout02[layout]} layout does not store`,
        );
    }
}

/**
 * The topology levels a feature of `type` needs.
 * A multi needs only its geometry lengths, since an empty one reaches no level below them.
 */
function levelsReached(type: GEOMETRY_TYPE): TopologyLevel02[] {
    switch (type) {
        case GEOMETRY_TYPE.POINT:
            return [];
        case GEOMETRY_TYPE.LINESTRING:
            return [TopologyLevel02.Parts];
        case GEOMETRY_TYPE.POLYGON:
            return [TopologyLevel02.Parts, TopologyLevel02.Rings];
        default:
            return [TopologyLevel02.Geometries];
    }
}

/** Whether a layout stores the per-feature vertex counts an m-value section needs. */
function allowsMValues(layout: GeoLayout02): boolean {
    return layout !== GeoLayout02.Points && layout !== GeoLayout02.PointsDict && layout !== GeoLayout02.TessPolygons;
}

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

function decodeLayerName(bytes: Uint8Array): string {
    try {
        return strictUtf8.decode(bytes);
    } catch {
        throw new Error("The v2 layer name is not valid UTF-8");
    }
}
