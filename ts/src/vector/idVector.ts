import type { Int32FlatVector } from "./flat/int32FlatVector.ts";
import type { Int64FlatVector } from "./flat/int64FlatVector.ts";
import type { Int32ConstVector } from "./constant/int32ConstVector.ts";
import type { Int64ConstVector } from "./constant/int64ConstVector.ts";
import type { Int32SequenceVector } from "./sequence/int32SequenceVector.ts";
import type { Int64SequenceVector } from "./sequence/int64SequenceVector.ts";
import type { DoubleFlatVector } from "./flat/doubleFlatVector.ts";

export type IdVector =
    | Int32FlatVector
    | Int64FlatVector
    | DoubleFlatVector
    | Int32SequenceVector
    | Int64SequenceVector
    | Int32ConstVector
    | Int64ConstVector;
