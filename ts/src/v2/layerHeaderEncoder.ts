import { encodeVarintInt32Value } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import {
    EXTENT_EXPONENT_OFFSET,
    GeoLayout02,
    GEOMETRY_TYPE_MESH,
    type LayerHeader02,
    M_VALUES_BIT,
    SHARED_ENCODED_BIT,
    TYPES_STREAM,
} from "./layerHeader.ts";

const MAX_EXTENT_CODE = 0xf;
const MAX_SHARED_PRESENCE_COUNT = 7;
const MAX_VARINT32_BYTES = 5;

const textEncoder = new TextEncoder();

/**
 * Writes the start of a v2 layer body, up to and including the layout byte.
 *
 * It rejects only values its bytes cannot hold. It does not check that the header and layout agree,
 * which the decoder does.
 */
export function encodeLayerHeader02(header: LayerHeader02): Uint8Array {
    const name = textEncoder.encode(header.name);
    if (name.length === 0) {
        throw new Error("A v2 layer name must not be empty");
    }

    const extentCode = Math.round(Math.log2(header.extent)) - EXTENT_EXPONENT_OFFSET;
    if (
        !(
            extentCode >= 0 &&
            extentCode <= MAX_EXTENT_CODE &&
            2 ** (extentCode + EXTENT_EXPONENT_OFFSET) === header.extent
        )
    ) {
        throw new Error(`v2 cannot encode extent ${header.extent}: it stores powers of two from 64 to 2097152`);
    }
    const type = header.uniformGeometryType;
    if (type !== null) {
        assertUint("Uniform geometry type", type, GEOMETRY_TYPE_MESH);
    }
    assertUint("Feature count", header.featureCount, 0xffffffff);
    assertUint("Shared presence count", header.sharedPresenceCount, MAX_SHARED_PRESENCE_COUNT);
    assertUint("Geometry layout", header.geometryLayout, GeoLayout02.Meshes);

    const buffer = new Uint8Array(MAX_VARINT32_BYTES + name.length + 1 + MAX_VARINT32_BYTES + 1);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(name.length, buffer, offset);
    buffer.set(name, offset.get());
    offset.add(name.length);

    const typeNibble = type === null ? TYPES_STREAM : type + 1;
    buffer[offset.increment()] = (header.hasMValues ? M_VALUES_BIT : 0) | (typeNibble << 4) | extentCode;
    encodeVarintInt32Value(header.featureCount, buffer, offset);
    buffer[offset.increment()] =
        (header.sharedPresenceEncoded ? SHARED_ENCODED_BIT : 0) |
        (header.sharedPresenceCount << 4) |
        header.geometryLayout;

    return buffer.slice(0, offset.get());
}

function assertUint(what: string, value: number, max: number): void {
    if (!Number.isInteger(value) || value < 0 || value > max) {
        throw new Error(`${what} ${value} is not an integer in 0..${max}`);
    }
}
