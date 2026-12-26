import type { IdVector } from "../vector/idVector.ts";
import { DoubleFlatVector } from "../vector/flat/doubleFlatVector.ts";
import type { MltColumn } from "./columnTypes.ts";
import { int64Numbers, isInt64Vector, presentBits } from "./columnUtils.ts";

export function idColumn(vector: IdVector): MltColumn<Float64Array> {
    const present = presentBits(vector);

    if (vector instanceof DoubleFlatVector) return { values: vector.rawData, ...present };
    if (isInt64Vector(vector)) {
        return { values: int64Numbers(vector), ...present };
    }

    const values = new Float64Array(vector.size);
    for (let i = 0; i < values.length; i++) values[i] = vector.getValue(i) ?? 0;
    return { values, ...present };
}
