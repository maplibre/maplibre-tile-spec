import type FeatureTable from "../vector/featureTable.ts";
import type Vector from "../vector/vector.ts";
import { BooleanFlatVector } from "../vector/flat/booleanFlatVector.ts";
import { DoubleFlatVector } from "../vector/flat/doubleFlatVector.ts";
import { FloatFlatVector } from "../vector/flat/floatFlatVector.ts";
import { Int32FlatVector } from "../vector/flat/int32FlatVector.ts";
import { StringFlatVector } from "../vector/flat/stringFlatVector.ts";
import { Int32ConstVector } from "../vector/constant/int32ConstVector.ts";
import { Int32SequenceVector } from "../vector/sequence/int32SequenceVector.ts";
import { StringDictionaryVector } from "../vector/dictionary/stringDictionaryVector.ts";
import { StringFsstDictionaryVector } from "../vector/fsst-dictionary/stringFsstDictionaryVector.ts";
import type { DecodeTileColumnsOptions, MltNamedColumn } from "./columnTypes.ts";
import { int64Numbers, isInt64Vector, presentBits } from "./columnUtils.ts";

function stringValues(vector: Vector<Uint8Array, string>): string[] {
    const values = new Array<string>(vector.size);
    for (let i = 0; i < values.length; i++) values[i] = vector.getValue(i) ?? "";
    return values;
}

function expandInt32(vector: Int32ConstVector | Int32SequenceVector, isSigned: boolean): Int32Array | Uint32Array {
    const values = isSigned ? new Int32Array(vector.size) : new Uint32Array(vector.size);
    for (let i = 0; i < values.length; i++) values[i] = vector.getValue(i) ?? 0;
    return values;
}

/** A column of any other kind than the ones below (a MAP column) is not passed on. */
function propertyColumn(vector: Vector): MltNamedColumn | undefined {
    const name = vector.name;
    const present = presentBits(vector);

    if (
        vector instanceof StringDictionaryVector ||
        vector instanceof StringFsstDictionaryVector ||
        vector instanceof StringFlatVector
    ) {
        return { name, type: "string", values: stringValues(vector), ...present };
    }
    if (vector instanceof BooleanFlatVector) {
        const values = new Uint8Array(vector.size);
        for (let i = 0; i < values.length; i++) values[i] = vector.getValue(i) ? 1 : 0;
        return { name, type: "bool", values, ...present };
    }
    if (vector instanceof FloatFlatVector) {
        return { name, type: "f32", values: vector.rawData, ...present };
    }
    if (vector instanceof DoubleFlatVector) {
        return { name, type: "f64", values: vector.rawData, ...present };
    }
    if (
        vector instanceof Int32FlatVector ||
        vector instanceof Int32ConstVector ||
        vector instanceof Int32SequenceVector
    ) {
        const isSigned = vector.rawData instanceof Int32Array;
        const values = vector instanceof Int32FlatVector ? vector.rawData : expandInt32(vector, isSigned);
        return isSigned
            ? { name, type: "i32", values: values as Int32Array, ...present }
            : { name, type: "u32", values: values as Uint32Array, ...present };
    }
    if (isInt64Vector(vector)) {
        const type = vector.rawData instanceof BigInt64Array ? "i64" : "u64";
        return { name, type, values: int64Numbers(vector), ...present };
    }
    return undefined;
}

export function propertyColumns(table: FeatureTable, options: DecodeTileColumnsOptions): MltNamedColumn[] {
    const propertyNames = options.properties?.get(table.name);
    let vectors: Vector[];
    if (propertyNames === undefined) {
        vectors = table.propertyVectors;
    } else {
        vectors = [];
        for (const name of new Set(propertyNames)) {
            const vector = table.getPropertyVector(name);
            if (vector) vectors.push(vector);
        }
    }

    const columns: MltNamedColumn[] = [];
    for (const vector of vectors) {
        const column = propertyColumn(vector);
        if (column) columns.push(column);
    }
    return columns;
}
