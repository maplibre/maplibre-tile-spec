import { unpackNullable, unpackNullableBoolean } from "../decoding/unpackNullableUtils.ts";
import { StringDictionaryVector } from "../vector/dictionary/stringDictionaryVector.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { BooleanFlatVector } from "../vector/flat/booleanFlatVector.ts";
import { DoubleFlatVector } from "../vector/flat/doubleFlatVector.ts";
import { FloatFlatVector } from "../vector/flat/floatFlatVector.ts";
import { Int32FlatVector } from "../vector/flat/int32FlatVector.ts";
import { Int64FlatVector } from "../vector/flat/int64FlatVector.ts";
import { ObjectFlatVector } from "../vector/flat/objectFlatVector.ts";
import { StringFlatVector } from "../vector/flat/stringFlatVector.ts";
import type { IdVector } from "../vector/idVector.ts";
import type Vector from "../vector/vector.ts";
import {
    type Column02,
    DataType02,
    type IdDataType02,
    type NodeType02,
    type SharedDict02,
    type Strings02,
} from "./columns.ts";
import { toFeatureValues02 } from "./nestedDecoder.ts";

/** 64-bit ids come as doubles where they are known to stay within the safe integer range, as v1 decodes them. */
export function createIdVector(
    column: Column02<IdDataType02>,
    present: BitVector | null,
    featureCount: number,
    idWithinMaxSafeInteger: boolean,
): IdVector {
    const { name } = column;
    const sizeOrPresence = present ?? featureCount;
    if (column.type === DataType02.Id) {
        return new Int32FlatVector(name, unpackNullable(column.values, present, 0), sizeOrPresence);
    }
    const { values } = column;
    if (idWithinMaxSafeInteger) {
        const numbers = new Float64Array(values.length);
        for (let i = 0; i < values.length; i++) {
            numbers[i] = Number(values[i]);
        }
        return new DoubleFlatVector(name, unpackNullable(numbers, present, 0), sizeOrPresence);
    }
    return new Int64FlatVector(name, unpackNullable(values, present, 0n), sizeOrPresence);
}

export function createPropertyVector(
    column: Column02<NodeType02>,
    present: BitVector | null,
    featureCount: number,
): Vector {
    const { name } = column;
    const sizeOrPresence = present ?? featureCount;
    switch (column.type) {
        case DataType02.Bool: {
            const bits = unpackNullableBoolean(column.values.getBuffer(), column.values.size(), present);
            return new BooleanFlatVector(name, new BitVector(bits, featureCount), sizeOrPresence);
        }
        case DataType02.Int8:
            return new Int32FlatVector(name, unpackNullable(new Int32Array(column.values), present, 0), sizeOrPresence);
        case DataType02.UInt8:
            return new Int32FlatVector(
                name,
                unpackNullable(new Uint32Array(column.values), present, 0),
                sizeOrPresence,
            );
        case DataType02.Int32:
        case DataType02.UInt32:
            return new Int32FlatVector(name, unpackNullable(column.values, present, 0), sizeOrPresence);
        case DataType02.Int64:
        case DataType02.UInt64:
            return new Int64FlatVector(name, unpackNullable(column.values, present, 0n), sizeOrPresence);
        case DataType02.Float:
            return new FloatFlatVector(name, unpackNullable(column.values, present, 0), sizeOrPresence);
        case DataType02.Double:
            return new DoubleFlatVector(name, unpackNullable(column.values, present, 0), sizeOrPresence);
        case DataType02.String:
            return createStringVector(name, column.values, present);
        case DataType02.Struct:
        case DataType02.List:
        case DataType02.Map:
            return new ObjectFlatVector(name, toFeatureValues02(column, present ?? undefined), present ?? undefined);
    }
}

/**
 * The children of a shared dictionary share its offsets and its decoded strings, so each entry is decoded once at most.
 * `presents` holds the presence of each child.
 */
export function createSharedDictVectors(
    { name, entries, children }: SharedDict02,
    presents: readonly (BitVector | null)[],
): StringDictionaryVector[] {
    const offsets = lengthsToOffsets(entries.lengths);
    const decodedEntries: string[] = new Array(entries.lengths.length);
    return children.map((child, i) => {
        const present = presents[i];
        const indices = unpackNullable(child.codes, present, 0);
        return new StringDictionaryVector(
            name + child.name,
            indices,
            offsets,
            entries.bytes,
            present ?? undefined,
            decodedEntries,
        );
    });
}

/** A feature without a value gets an empty string or code 0, hidden by its presence bit. */
function createStringVector(
    name: string,
    { codes, lengths, bytes }: Strings02,
    present: BitVector | null,
): StringFlatVector | StringDictionaryVector {
    if (codes === undefined) {
        const offsets = lengthsToOffsets(unpackNullable(lengths, present, 0));
        return new StringFlatVector(name, offsets, bytes, present ?? undefined);
    }
    const indices = unpackNullable(codes, present, 0);
    return new StringDictionaryVector(name, indices, lengthsToOffsets(lengths), bytes, present ?? undefined);
}

/** Where each run of the given lengths starts, and where the last one ends. */
function lengthsToOffsets(lengths: Uint32Array): Uint32Array {
    const offsets = new Uint32Array(lengths.length + 1);
    for (let i = 0; i < lengths.length; i++) {
        offsets[i + 1] = offsets[i] + lengths[i];
    }
    return offsets;
}
