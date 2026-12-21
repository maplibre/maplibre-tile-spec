import type BitVector from "../vector/flat/bitVector.ts";
import { type Physical02, StreamFamily02 } from "./streamDecoder.ts";

/** The low nibble of a column's type byte. */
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

/** Which features have a value, as the presence nibble says. */
export type ColumnPresence02 =
    /** Nibble 0: every feature has a value. */
    | { kind: "all" }
    /** Nibbles 1 and 2: the column's own presence field. */
    | { kind: "inline"; bits: BitVector }
    /** Nibbles 4 to 10: the layer's shared presence field at `index`. */
    | { kind: "shared"; index: number };

/** The data types stored as one integer stream: one byte per value for 8-bit types, 32-bit words for the others. */
export type IntDataType02 = DataType02.Id | DataType02.Int8 | DataType02.UInt8 | DataType02.Int32 | DataType02.UInt32;

/** The data types stored as one data stream. */
export type ScalarDataType02 = IntDataType02 | DataType02.Bool;

export function dataStreamFamily02(type: ScalarDataType02): StreamFamily02 {
    switch (type) {
        case DataType02.Bool:
            return StreamFamily02.Bool;
        case DataType02.Int8:
        case DataType02.UInt8:
            return StreamFamily02.Int8;
        case DataType02.Id:
        case DataType02.Int32:
        case DataType02.UInt32:
            return StreamFamily02.Int32;
    }
}

/** The value array of each data type, as in `columns/columnTypes.ts`. */
type IntValues02 = {
    [DataType02.Id]: Uint32Array;
    [DataType02.Int8]: Int8Array;
    [DataType02.UInt8]: Uint8Array;
    [DataType02.Int32]: Int32Array;
    [DataType02.UInt32]: Uint32Array;
};

/**
 * An id column or an integer property column.
 * `values` has one entry per feature with a value, in feature order.
 * `name` is `""` for an id column, which has no name field.
 */
export type IntColumn02 = {
    [T in IntDataType02]: {
        type: T;
        name: string;
        presence: ColumnPresence02;
        values: IntValues02[T];
    };
}[IntDataType02];

/** A bool property column, whose `values` hold one bit per feature with a value, in feature order. */
export type BoolColumn02 = {
    type: DataType02.Bool;
    name: string;
    presence: ColumnPresence02;
    values: BitVector;
};

/**
 * UTF-8 strings back to back, as the Plain layout stores them.
 * Kept as bytes so that each string is decoded when it is read, not all of them up front.
 */
export type Strings02 = {
    /** The byte length of each string. */
    lengths: Uint32Array;
    /** Valid UTF-8 that `lengths` split on character boundaries and cover exactly. A view into the input, not a copy. */
    bytes: Uint8Array;
};

/** A string column in the Plain layout. `values` has one string per feature with a value, in feature order. */
export type StringColumn02 = {
    type: DataType02.String;
    name: string;
    presence: ColumnPresence02;
    values: Strings02;
};

export type Column02 = IntColumn02 | BoolColumn02 | StringColumn02;

/** The part of a column's encoding that the encoder cannot derive from its values. */
export interface ColumnEncoding02 {
    /** The physical encoding of the logical `None` data stream, or of a string column's lengths. */
    physical: Physical02;
}
