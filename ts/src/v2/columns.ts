import type BitVector from "../vector/flat/bitVector.ts";
import type { Physical02 } from "./streamDecoder.ts";

/** The data type of a column, the low nibble of its type byte. */
export enum DataType02 {
    Id = 0x0,
    LongId = 0x1,
    Bool = 0x2,
    Int8 = 0x3,
    UInt8 = 0x4,
    Int32 = 0x5,
    UInt32 = 0x6,
    Int64 = 0x7,
    UInt64 = 0x8,
    Float = 0x9,
    Double = 0xa,
    String = 0xb,
    Struct = 0xc,
    List = 0xd,
    Map = 0xe,
    SharedDict = 0xf,
}

/** Which features of a column have a value, as the presence nibble of its type byte says. */
export type ColumnPresence02 =
    /** Nibble `0`: every feature has a value, and nothing is stored. */
    | { kind: "all" }
    /** Nibbles `1`-`2`: a presence field of the column's own, one bit per feature. */
    | { kind: "inline"; bits: BitVector }
    /** Nibbles `4`-`10`: the layer's shared presence field at `index`. */
    | { kind: "shared"; index: number };

/** The data types whose single data stream holds 32-bit integer words. */
export type IntDataType02 = DataType02.Id | DataType02.Int8 | DataType02.UInt8 | DataType02.Int32 | DataType02.UInt32;

/** The value array of each integer data type, the same arrays the column contract in `columns/columnTypes.ts` uses. */
interface IntValues02 {
    [DataType02.Id]: Uint32Array;
    [DataType02.Int8]: Int8Array;
    [DataType02.UInt8]: Uint8Array;
    [DataType02.Int32]: Int32Array;
    [DataType02.UInt32]: Uint32Array;
}

/**
 * An id column or an integer property column.
 *
 * `values` holds one entry per present value, in feature order, as the data stream stores them.
 * `name` is `""` for an id, which has no name field.
 */
export type IntColumn02 = {
    [T in IntDataType02]: {
        type: T;
        name: string;
        presence: ColumnPresence02;
        values: IntValues02[T];
    };
}[IntDataType02];

/** A decoded column. Only integer columns are supported so far. */
export type Column02 = IntColumn02;

/**
 * How a column's data stream is stored, beyond its values.
 * The encoder writes whatever else it chooses canonically: an inline presence field in its smaller coding,
 * and a value count only where it differs from the implied one.
 */
export interface ColumnEncoding02 {
    /** The physical encoding of the data stream, whose logical encoding is `None`. */
    physical: Physical02;
}
