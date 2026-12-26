import type GeometryScaling from "../decoding/geometryScaling.ts";
import { unpackNullable, unpackNullableBoolean } from "../decoding/unpackNullableUtils.ts";
import FeatureTable from "../vector/featureTable.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { StringDictionaryVector } from "../vector/dictionary/stringDictionaryVector.ts";
import { BooleanFlatVector } from "../vector/flat/booleanFlatVector.ts";
import { DoubleFlatVector } from "../vector/flat/doubleFlatVector.ts";
import { FloatFlatVector } from "../vector/flat/floatFlatVector.ts";
import { Int32FlatVector } from "../vector/flat/int32FlatVector.ts";
import { Int64FlatVector } from "../vector/flat/int64FlatVector.ts";
import { ObjectFlatVector } from "../vector/flat/objectFlatVector.ts";
import { StringFlatVector } from "../vector/flat/stringFlatVector.ts";
import { createConstGeometryVector, createFlatGeometryVector } from "../vector/geometry/geometryVector.ts";
import type { IdVector } from "../vector/idVector.ts";
import type Vector from "../vector/vector.ts";
import { type Column02, type ColumnPresence02, type ColumnType02, DataType02, type Strings02 } from "./columns.ts";
import type { Layer02 } from "./layerDecoder.ts";
import { toFeatureValues02 } from "./nestedDecoder.ts";

/**
 * Turns a decoded v2 layer into the table that v1 layers decode to.
 * A column holds only the values present, and a vector has a slot for every feature, so nullable columns are expanded.
 */
export function toFeatureTable02(
    { header, sharedPresence, geometry, columns }: Layer02,
    geometryScaling?: GeometryScaling,
    idWithinMaxSafeInteger = true,
    integersAsNumbers = false,
): FeatureTable {
    const { uniformGeometryType, featureCount } = header;
    if (geometryScaling) {
        geometryScaling.scale = geometryScaling.extent / header.extent;
        scaleVertices(geometry.vertices, geometryScaling);
    }
    const geometryVector =
        uniformGeometryType === null
            ? createFlatGeometryVector(new Uint32Array(geometry.types), geometry, undefined, geometry.vertices)
            : createConstGeometryVector(featureCount, uniformGeometryType, geometry, undefined, geometry.vertices);
    let ids: IdVector | undefined;
    const properties: Vector[] = [];
    for (const column of columns) {
        const present = findPresence(column.presence, sharedPresence);
        if (column.type === DataType02.Id) {
            const values = unpackNullable(column.values, present, 0);
            ids = new Int32FlatVector(column.name, values, present ?? header.featureCount);
        } else if (column.type === DataType02.LongId) {
            ids = toLongIdVector(column.name, column.values, present, header.featureCount, idWithinMaxSafeInteger);
        } else {
            properties.push(toPropertyVector(column, present, header.featureCount));
        }
    }
    return new FeatureTable(header.name, geometryVector, ids, properties, header.extent, integersAsNumbers);
}

/** Scales `vertices` in place to the extent `scaling` asks for, rounding and clamping each coordinate as v1 does. */
function scaleVertices(vertices: Int32Array, { scale = 1, min, max }: GeometryScaling): void {
    for (let i = 0; i < vertices.length; i++) {
        vertices[i] = Math.min(max, Math.max(min, Math.round(vertices[i] * scale)));
    }
}

/** 64-bit ids, as doubles where they are known to stay within the safe integer range, as v1 decodes them. */
function toLongIdVector(
    name: string,
    values: BigUint64Array,
    present: BitVector | null,
    featureCount: number,
    idWithinMaxSafeInteger: boolean,
): IdVector {
    const sizeOrPresence = present ?? featureCount;
    if (idWithinMaxSafeInteger) {
        const numbers = new Float64Array(values.length);
        for (let i = 0; i < values.length; i++) {
            numbers[i] = Number(values[i]);
        }
        return new DoubleFlatVector(name, unpackNullable(numbers, present, 0), sizeOrPresence);
    }
    return new Int64FlatVector(name, unpackNullable(values, present, 0n), sizeOrPresence);
}

/** Which features have a value, or `null` when every feature has one. */
function findPresence(presence: ColumnPresence02, sharedPresence: readonly BitVector[]): BitVector | null {
    switch (presence.kind) {
        case "all":
            return null;
        case "inline":
            return presence.bits;
        case "shared":
            return sharedPresence[presence.index];
    }
}

function toPropertyVector(
    column: Column02<Exclude<ColumnType02, DataType02.Id | DataType02.LongId>>,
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
            return toStringVector(name, column.values, present);
        case DataType02.Struct:
        case DataType02.List:
        case DataType02.Map:
            return new ObjectFlatVector(name, toFeatureValues02(column, present ?? undefined), present ?? undefined);
    }
}

/** A feature without a value gets an empty string or code 0, hidden by its presence bit. */
function toStringVector(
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
