import { encodeVarintInt32 } from "../codecs/varint.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { DataType02, type List02, type Map02, type Node02, type StructField02, type Values02 } from "./columns.ts";
import {
    hasLengths02,
    MAX_NESTED_DEPTH,
    NODE_PRESENCE_STREAM,
    type NodePlace02,
    sumLengths02,
} from "./nestedDecoder.ts";
import { StreamFamily02 } from "./streamDecoder.ts";
import { encodeBoolStream02, encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";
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
    const { what, depth, countImplied } = place;
    if (body.type !== DataType02.Struct && body.type !== DataType02.List && body.type !== DataType02.Map) {
        return encodeValues02(body, nextPhysical, count, countImplied, what);
    }
    if (depth === MAX_NESTED_DEPTH) {
        throw new Error(`The node below ${what} is more than ${MAX_NESTED_DEPTH} levels deep`);
    }
    switch (body.type) {
        case DataType02.Struct:
            return encodeFields(body.values, nextPhysical, count, place);
        case DataType02.List:
            return encodeList(body.values, nextPhysical, count, place);
        case DataType02.Map:
            return encodeMap(body.values, nextPhysical, count, place);
    }
}

function encodeList(
    { lengths, element }: List02,
    nextPhysical: NextPhysical02,
    count: number,
    { what, depth }: NodePlace02,
): Uint8Array {
    return concatenateBuffers(
        encodeLengths(lengths, nextPhysical, count, what),
        encodeNodeTypeByte(element),
        encodeNode(element, nextPhysical, sumLengths02(lengths), {
            what: `the elements of ${what}`,
            depth: depth + 1,
            countImplied: false,
        }),
    );
}

function encodeMap(
    { lengths, keys, value }: Map02,
    nextPhysical: NextPhysical02,
    count: number,
    { what, depth }: NodePlace02,
): Uint8Array {
    const entryCount = sumLengths02(lengths);
    const typedKeys = { type: DataType02.String, values: keys } as const;
    return concatenateBuffers(
        encodeLengths(lengths, nextPhysical, count, what),
        encodeValues02(typedKeys, nextPhysical, entryCount, false, `the keys of ${what}`),
        encodeNodeTypeByte(value),
        encodeNode(value, nextPhysical, entryCount, {
            what: `the values of ${what}`,
            depth: depth + 1,
            countImplied: false,
        }),
    );
}

/** Writes the lengths stream of `count` lists or maps. The inverse of `decodeLengths02`. */
function encodeLengths(lengths: Uint32Array, nextPhysical: NextPhysical02, count: number, what: string): Uint8Array {
    if (lengths.length !== count) {
        throw new Error(`The lengths of ${what} number ${lengths.length}, but its presence implies ${count}`);
    }
    return encodeStream02(encodeU32Stream02(lengths, nextPhysical()), StreamFamily02.Int32, null);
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
                ...place,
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
    const nodePlace = hasLengths02(node.type) ? { ...place, countImplied: false } : place;
    if (presence === undefined) {
        return encodeBody02(node, nextPhysical, parentCount, nodePlace);
    }
    if (presence.size() !== parentCount) {
        throw new Error(
            `The presence of ${place.what} has ${presence.size()} bits, but its parent holds ${parentCount}`,
        );
    }
    return concatenateBuffers(
        encodeStream02(encodeBoolStream02(presence), StreamFamily02.Bool, nodePlace.countImplied ? parentCount : null),
        encodeBody02(node, nextPhysical, countPresent02(presence), nodePlace),
    );
}
