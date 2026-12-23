import { readVarint02 } from "../codecs/varint.ts";
import { decodeString } from "../decoding/decodingUtils.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import {
    type ColumnEncoding02,
    type ColumnType02,
    DataType02,
    type List02,
    type Map02,
    type Node02,
    type NodeType02,
    type Strings02,
    type StructField02,
    type Values02,
} from "./columns.ts";
import { decodeBoolValues02, StreamFamily02 } from "./streamDecoder.ts";
import {
    countPresent02,
    decodeCountedHeader02,
    decodeLengths02,
    decodeStrings02,
    decodeValues02,
    readName02,
} from "./valuesDecoder.ts";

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
    /** Whether its streams may leave their counts implied, which nothing does at or below a list or map. */
    countImplied: boolean;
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
    const { what, depth, countImplied } = place;
    if (type !== DataType02.Struct && type !== DataType02.List && type !== DataType02.Map) {
        return decodeValues02(data, offset, type, count, countImplied, what, encoding);
    }
    if (depth === MAX_NESTED_DEPTH) {
        throw new Error(`The v2 node below ${what} is more than ${MAX_NESTED_DEPTH} levels deep`);
    }
    switch (type) {
        case DataType02.Struct:
            return { type, values: decodeFields(data, offset, count, place, encoding) };
        case DataType02.List:
            return { type, values: decodeList(data, offset, count, place, encoding) };
        case DataType02.Map:
            return { type, values: decodeMap(data, offset, count, place, encoding) };
    }
}

/** Whether `type` is stored as lengths, below which nothing implies a count, its own streams included. */
export function hasLengths02(type: ColumnType02): boolean {
    return type === DataType02.List || type === DataType02.Map;
}

function decodeList(
    data: Uint8Array,
    offset: IntWrapper,
    count: number,
    { what, depth }: NodePlace02,
    encoding: ColumnEncoding02,
): List02 {
    const lengths = decodeLengths02(data, offset, count, what, encoding);
    const elementPlace = { what: `the elements of ${what}`, depth: depth + 1, countImplied: false };
    const nodeType = readNodeTypeByte(data, offset, elementPlace.what);
    return { lengths, element: decodeNode(data, offset, nodeType, sumLengths02(lengths), elementPlace, encoding) };
}

function decodeMap(
    data: Uint8Array,
    offset: IntWrapper,
    count: number,
    { what, depth }: NodePlace02,
    encoding: ColumnEncoding02,
): Map02 {
    const lengths = decodeLengths02(data, offset, count, what, encoding);
    const entryCount = sumLengths02(lengths);
    const keys = decodeStrings02(data, offset, entryCount, false, `the keys of ${what}`, encoding);
    const valuePlace = { what: `the values of ${what}`, depth: depth + 1, countImplied: false };
    const nodeType = readNodeTypeByte(data, offset, valuePlace.what);
    return { lengths, keys, value: decodeNode(data, offset, nodeType, entryCount, valuePlace, encoding) };
}

/** A sum past 32 bits stays exact, so it cannot wrap to the count of the values below. */
export function sumLengths02(lengths: Uint32Array): number {
    let sum = 0;
    for (const length of lengths) {
        sum += length;
    }
    return sum;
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
        const fieldPlace = { ...place, what: `field "${name}" of ${what}`, depth: place.depth + 1 };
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
    const nodePlace = hasLengths02(type) ? { ...place, countImplied: false } : place;
    const presence = hasPresence ? decodeNodePresence(data, offset, parentCount, nodePlace) : undefined;
    const count = presence === undefined ? parentCount : countPresent02(presence);
    // The body has the type it was read for, which `Values02` alone does not say.
    const body = decodeBody02(data, offset, type, count, nodePlace, encoding) as Values02<NodeType02>;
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
        case DataType02.Float:
        case DataType02.Double:
        case DataType02.String:
        case DataType02.Struct:
        case DataType02.List:
        case DataType02.Map:
            return { type, hasPresence: presenceBits === NODE_PRESENCE_STREAM };
        default:
            throw new Error(`The v2 ${DataType02[type]} node type is not supported yet`);
    }
}

function decodeNodePresence(
    data: Uint8Array,
    offset: IntWrapper,
    parentCount: number,
    { what, countImplied }: NodePlace02,
): BitVector {
    const pending = decodeCountedHeader02(
        data,
        offset,
        StreamFamily02.Bool,
        parentCount,
        countImplied,
        `presence stream of ${what}`,
        "its parent holds",
    );
    return decodeBoolValues02(data, offset, pending);
}

/**
 * Builds the JavaScript value each feature has in a nested column.
 * A struct or map gives an object without its absent fields or entries, a list an array with `null` for absent elements.
 * `present` says which features have one, and the others get `undefined`.
 */
export function toFeatureValues02(
    column: Values02<DataType02.Struct | DataType02.List | DataType02.Map>,
    present: BitVector | undefined,
): unknown[] {
    return expandByPresence(toJsValues(column), present, undefined);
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
        case DataType02.List:
            return toArrays(body.values);
        case DataType02.Map:
            return toMapObjects(body.values);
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
        values: expandByPresence(toJsValues(field), field.presence, undefined),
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

function toArrays({ lengths, element }: List02): unknown[][] {
    const elements = expandByPresence(toJsValues(element), element.presence, null);
    let end = 0;
    return Array.from(lengths, (length) => {
        const start = end;
        end += length;
        return elements.slice(start, end);
    });
}

function toMapObjects({ lengths, keys, value }: Map02): Record<string, unknown>[] {
    const names = toStringArray(keys);
    const values = expandByPresence(toJsValues(value), value.presence, undefined);
    let entry = 0;
    return Array.from(lengths, (length) => {
        // Without a prototype, for the same reason as in `toObjects`.
        const object: Record<string, unknown> = Object.create(null);
        for (const end = entry + length; entry < end; entry++) {
            if (values[entry] !== undefined) {
                object[names[entry]] = values[entry];
            }
        }
        return object;
    });
}

/** Moves each value to the position of its presence bit, leaving `absent` where a bit is not set. */
function expandByPresence(values: unknown[], presence: BitVector | undefined, absent: null | undefined): unknown[] {
    if (presence === undefined) {
        return values;
    }
    let next = 0;
    return Array.from({ length: presence.size() }, (_, i) => (presence.get(i) ? values[next++] : absent));
}
