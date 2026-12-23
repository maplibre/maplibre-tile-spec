import { encodeVarintInt32 } from "../codecs/varint.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { DataType02, type Node02, type StructField02, type Values02 } from "./columns.ts";
import { MAX_NESTED_DEPTH, NODE_PRESENCE_STREAM, type NodePlace02 } from "./nestedDecoder.ts";
import { StreamFamily02 } from "./streamDecoder.ts";
import { encodeBoolStream02, encodeStream02 } from "./streamEncoder.ts";
import { countPresent02 } from "./valuesDecoder.ts";
import { encodeName02, encodeValues02, type NextPhysical02 } from "./valuesEncoder.ts";

/**
 * Writes the body of a column or node that holds `count` values. The inverse of `decodeBody02`.
 * A node's presence stream takes the smaller coding, as an inline presence field does.
 */
export function encodeBody02(
    body: Values02,
    nextPhysical: NextPhysical02,
    count: number,
    place: NodePlace02,
): Uint8Array {
    const { what, depth } = place;
    if (body.type !== DataType02.Struct) {
        return encodeValues02(body, nextPhysical, count, what);
    }
    if (depth === MAX_NESTED_DEPTH) {
        throw new Error(`The node below ${what} is more than ${MAX_NESTED_DEPTH} levels deep`);
    }
    return encodeFields(body.values, nextPhysical, count, place);
}

function encodeFields(
    fields: readonly StructField02[],
    nextPhysical: NextPhysical02,
    count: number,
    place: NodePlace02,
): Uint8Array {
    const { what } = place;
    if (fields.length === 0) {
        throw new Error(`The struct of ${what} has no fields`);
    }
    const names = new Set<string>();
    const parts = [encodeVarintInt32(Uint32Array.of(fields.length))];
    for (const field of fields) {
        if (names.has(field.name)) {
            throw new Error(`The struct of ${what} has two fields named "${field.name}"`);
        }
        names.add(field.name);
        parts.push(
            encodeNodeTypeByte(field),
            encodeName02(field.name),
            encodeNode(field, nextPhysical, count, {
                what: `field "${field.name}" of ${what}`,
                depth: place.depth + 1,
            }),
        );
    }
    return concatenateBuffers(...parts);
}

function encodeNodeTypeByte({ type, presence }: Node02): Uint8Array {
    return Uint8Array.of((presence === undefined ? 0 : NODE_PRESENCE_STREAM) | type);
}

/** Writes what follows a node's type byte and name: its presence stream, if it has one, and its body. */
function encodeNode(node: Node02, nextPhysical: NextPhysical02, parentCount: number, place: NodePlace02): Uint8Array {
    const { presence } = node;
    if (presence === undefined) {
        return encodeBody02(node, nextPhysical, parentCount, place);
    }
    if (presence.size() !== parentCount) {
        throw new Error(
            `The presence of ${place.what} has ${presence.size()} bits, but its parent holds ${parentCount}`,
        );
    }
    return concatenateBuffers(
        encodeStream02(encodeBoolStream02(presence), StreamFamily02.Bool, parentCount),
        encodeBody02(node, nextPhysical, countPresent02(presence), place),
    );
}
