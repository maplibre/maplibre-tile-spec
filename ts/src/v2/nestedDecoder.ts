import { readVarint02 } from "../codecs/varint.ts";
import { decodeString } from "../decoding/decodingUtils.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import {
    type ColumnEncoding02,
    type ColumnType02,
    DataType02,
    type Node02,
    type NodeType02,
    type Strings02,
    type StructField02,
    type Values02,
} from "./columns.ts";
import { decodeBoolValues02, decodeStreamHeader02, StreamFamily02 } from "./streamDecoder.ts";
import { countPresent02, decodeValues02, readName02 } from "./valuesDecoder.ts";

/** The most levels a nested column has, its root being the first. */
export const MAX_NESTED_DEPTH = 8;
/** The high nibble, in place, of a node type byte that a presence stream follows. */
export const NODE_PRESENCE_STREAM = 0x10;

/** Where a column or node sits in its tree. */
export type NodePlace02 = {
    /** Names it in errors. */
    what: string;
    /** Its level, `1` for a column. */
    depth: number;
};

/**
 * Reads the body of a column or node of `type`: the streams of its `count` values, or the nodes below it.
 * `encoding` is as in `decodeValues02`.
 */
export function decodeBody02(
    data: Uint8Array,
    offset: IntWrapper,
    type: ColumnType02,
    count: number,
    place: NodePlace02,
    encoding: ColumnEncoding02,
): Values02 {
    const { what, depth } = place;
    if (type !== DataType02.Struct) {
        return decodeValues02(data, offset, type, count, what, encoding);
    }
    if (depth === MAX_NESTED_DEPTH) {
        throw new Error(`The v2 node below ${what} is more than ${MAX_NESTED_DEPTH} levels deep`);
    }
    return { type, values: decodeFields(data, offset, count, place, encoding) };
}

function decodeFields(
    data: Uint8Array,
    offset: IntWrapper,
    count: number,
    place: NodePlace02,
    encoding: ColumnEncoding02,
): StructField02[] {
    const { what } = place;
    const fieldCount = readVarint02(data, offset, "field count");
    if (fieldCount === 0) {
        throw new Error(`The v2 struct of ${what} has no fields`);
    }
    const bytesLeft = data.length - offset.get();
    if (fieldCount > bytesLeft) {
        throw new Error(
            `The v2 field count ${fieldCount} of ${what} is more than the ${bytesLeft} bytes left, though each field takes at least its type byte`,
        );
    }
    const fields: StructField02[] = [];
    const names = new Set<string>();
    for (let i = 0; i < fieldCount; i++) {
        const nodeType = readNodeTypeByte(data, offset, `field ${i} of ${what}`);
        const name = readName02(data, offset, `field ${i} of ${what}`);
        if (names.has(name)) {
            throw new Error(`The v2 struct of ${what} has two fields named "${name}"`);
        }
        names.add(name);
        const fieldPlace = { what: `field "${name}" of ${what}`, depth: place.depth + 1 };
        fields.push({ name, ...decodeNode(data, offset, nodeType, count, fieldPlace, encoding) });
    }
    return fields;
}

type NodeTypeByte = { type: NodeType02; hasPresence: boolean };

/** Reads what follows a node's type byte and name: its presence stream, if it has one, and its body. */
function decodeNode(
    data: Uint8Array,
    offset: IntWrapper,
    { type, hasPresence }: NodeTypeByte,
    parentCount: number,
    place: NodePlace02,
    encoding: ColumnEncoding02,
): Node02 {
    const presence = hasPresence ? decodeNodePresence(data, offset, parentCount, place.what) : undefined;
    const count = presence === undefined ? parentCount : countPresent02(presence);
    // The body has the type it was read for, which `Values02` alone does not say.
    const body = decodeBody02(data, offset, type, count, place, encoding) as Values02<NodeType02>;
    return { ...body, presence };
}

function readNodeTypeByte(data: Uint8Array, offset: IntWrapper, what: string): NodeTypeByte {
    const pos = offset.get();
    if (pos >= data.length) {
        throw new Error(`The v2 column section ends before the type byte of ${what}`);
    }
    offset.set(pos + 1);
    const typeByte = data[pos];
    const presenceBits = typeByte & 0xf0;
    if (presenceBits > NODE_PRESENCE_STREAM) {
        throw new Error(
            `The v2 type byte 0x${typeByte.toString(16)} of ${what} has reserved node presence nibble ${typeByte >> 4}`,
        );
    }
    const type: DataType02 = typeByte & 0x0f;
    switch (type) {
        case DataType02.Id:
        case DataType02.LongId:
        case DataType02.SharedDict:
            throw new Error(`The v2 ${DataType02[type]} type of ${what} is only for columns`);
        case DataType02.Bool:
        case DataType02.Int8:
        case DataType02.UInt8:
        case DataType02.Int32:
        case DataType02.UInt32:
        case DataType02.String:
        case DataType02.Struct:
            return { type, hasPresence: presenceBits === NODE_PRESENCE_STREAM };
        default:
            throw new Error(`The v2 ${DataType02[type]} node type is not supported yet`);
    }
}

function decodeNodePresence(data: Uint8Array, offset: IntWrapper, parentCount: number, what: string): BitVector {
    const pending = decodeStreamHeader02(data, offset, StreamFamily02.Bool, parentCount);
    const { numValues } = pending.header;
    if (numValues !== parentCount) {
        throw new Error(
            `The v2 presence stream of ${what} has an explicit count of ${numValues}, but its parent holds ${parentCount}`,
        );
    }
    return decodeBoolValues02(data, offset, pending);
}

/**
 * Builds the JavaScript value each feature has in a nested column: an object for a struct, without its absent fields.
 * `present` says which features have one, and the others get `undefined`.
 */
export function toFeatureValues02(column: Values02<DataType02.Struct>, present: BitVector | undefined): unknown[] {
    return expandByPresence(toJsValues(column), present);
}

function toJsValues(body: Values02): unknown[] {
    switch (body.type) {
        case DataType02.Bool: {
            const bits = body.values;
            return Array.from({ length: bits.size() }, (_, i) => bits.get(i));
        }
        case DataType02.String:
            return toStringArray(body.values);
        case DataType02.Struct:
            return toObjects(body.values);
        default:
            return Array.from<unknown>(body.values);
    }
}

function toStringArray({ lengths, bytes }: Strings02): string[] {
    let end = 0;
    return Array.from(lengths, (length) => {
        const start = end;
        end += length;
        return decodeString(bytes, start, end);
    });
}

function toObjects(fields: StructField02[]): Record<string, unknown>[] {
    const columns = fields.map((field) => ({
        name: field.name,
        values: expandByPresence(toJsValues(field), field.presence),
    }));
    return columns[0].values.map((_, i) => {
        // Names come from the tile, and on an object with a prototype a field named `__proto__` would replace it.
        const object: Record<string, unknown> = Object.create(null);
        for (const { name, values } of columns) {
            if (values[i] !== undefined) {
                object[name] = values[i];
            }
        }
        return object;
    });
}

/** Moves each value to the position of its presence bit, leaving `undefined` where a bit is not set. */
function expandByPresence(values: unknown[], presence: BitVector | undefined): unknown[] {
    if (presence === undefined) {
        return values;
    }
    let next = 0;
    return Array.from({ length: presence.size() }, (_, i) => (presence.get(i) ? values[next++] : undefined));
}
