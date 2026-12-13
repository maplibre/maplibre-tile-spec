import { encodeSmallestPresence, PresenceCoding } from "../codecs/presence.ts";
import { encodeVarintInt32Value } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { assertUint, concatenateBuffers } from "../encoding/encodingUtils.ts";
import { GeoLayout02, type Geometry02 } from "./geometryDecoder.ts";
import { encodeGeometry02 } from "./geometryEncoder.ts";
import {
    EXTENT_EXPONENT_OFFSET,
    GEOMETRY_TYPE_MESH,
    type LayerHeader02,
    M_VALUES_BIT,
    SHARED_CODING_SHIFT,
    SHARED_ENCODED_BIT,
    TYPES_STREAM,
} from "./layerDecoder.ts";
import type { PredictedHeader02 } from "./predictedDecoder.ts";

const MAX_EXTENT_CODE = 0xf;
const MAX_SHARED_PRESENCE_COUNT = 7;
const MAX_VARINT32_BYTES = 5;

const textEncoder = new TextEncoder();

/**
 * Writes a v2 layer body up to the geometry section: the header fields, the layout byte and the shared presence fields.
 *
 * Each shared field uses whichever encoding is smaller.
 * The encoding flag is set only if some field uses Boolean RLE, as the spec requires.
 *
 * It rejects only values its bytes cannot hold.
 * It does not check that the header and layout agree, which the decoder does.
 */
export function encodeLayerHeader02(
    header: LayerHeader02,
    sharedPresence: readonly (readonly boolean[])[] = [],
): Uint8Array {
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
    assertUint("Shared presence count", sharedPresence.length, MAX_SHARED_PRESENCE_COUNT);
    assertUint("Geometry layout", header.geometryLayout, GeoLayout02.Meshes);
    for (const field of sharedPresence) {
        if (field.length !== header.featureCount) {
            throw new Error(
                `A shared presence field holds one bit per feature, ${header.featureCount}, not ${field.length}`,
            );
        }
    }
    const fields = sharedPresence.map(encodeSmallestPresence);
    const encoded = fields.some(({ coding }) => coding !== PresenceCoding.Bitmap);

    const buffer = new Uint8Array(MAX_VARINT32_BYTES + name.length + 1 + MAX_VARINT32_BYTES + 1);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(name.length, buffer, offset);
    buffer.set(name, offset.get());
    offset.add(name.length);

    const typeNibble = type === null ? TYPES_STREAM : type + 1;
    buffer[offset.increment()] = (header.hasMValues ? M_VALUES_BIT : 0) | (typeNibble << 4) | extentCode;
    encodeVarintInt32Value(header.featureCount, buffer, offset);
    buffer[offset.increment()] =
        (encoded ? SHARED_ENCODED_BIT : 0) | (sharedPresence.length << 4) | header.geometryLayout;

    return concatenateBuffers(
        buffer.subarray(0, offset.get()),
        ...fields.flatMap(({ coding, bytes }) =>
            encoded ? [Uint8Array.of(coding << SHARED_CODING_SHIFT), bytes] : [bytes],
        ),
    );
}

/**
 * Writes a whole v2 layer body without columns, its vertices as Predicted with the guesses and run alignment of `predicted`.
 */
export function encodeLayer02(
    header: LayerHeader02,
    geometry: Geometry02,
    predicted: PredictedHeader02,
    sharedPresence: readonly (readonly boolean[])[] = [],
): Uint8Array {
    const columnCountZero = Uint8Array.of(0);
    return concatenateBuffers(
        encodeLayerHeader02(header, sharedPresence),
        encodeGeometry02(geometry, header, predicted),
        columnCountZero,
    );
}
