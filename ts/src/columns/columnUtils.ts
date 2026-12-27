import type Vector from "../vector/vector.ts";
import { Int64FlatVector } from "../vector/flat/int64FlatVector.ts";
import { Int64ConstVector } from "../vector/constant/int64ConstVector.ts";
import { Int64SequenceVector } from "../vector/sequence/int64SequenceVector.ts";

/** The bits of the rows that have a value, `undefined` when every row has one. */
export function presentBits(vector: Vector): { present: Uint8Array } | undefined {
    const nullability = vector.nullability;
    return nullability ? { present: nullability.getBuffer() } : undefined;
}

export function isInt64Vector(vector: Vector): vector is Int64FlatVector | Int64ConstVector | Int64SequenceVector {
    return (
        vector instanceof Int64FlatVector || vector instanceof Int64ConstVector || vector instanceof Int64SequenceVector
    );
}

/** 64-bit values as numbers. Unsafe ones round like `Number(bigint)` (as MVT ids do), so values above 2^53 can collide. */
export function int64Numbers(vector: Int64FlatVector | Int64ConstVector | Int64SequenceVector): Float64Array {
    const numbers = new Float64Array(vector.size);
    if (vector instanceof Int64FlatVector) {
        const raw = vector.rawData;
        for (let i = 0; i < numbers.length; i++) numbers[i] = Number(raw[i]);
    } else {
        for (let i = 0; i < numbers.length; i++) numbers[i] = Number(vector.getValue(i) ?? 0n);
    }
    return numbers;
}
