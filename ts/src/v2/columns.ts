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

/** The data types whose values are streams of the column or node itself, not nodes below it. */
export type LeafDataType02 =
    | DataType02.Id
    | DataType02.LongId
    | DataType02.Bool
    | DataType02.Int8
    | DataType02.UInt8
    | DataType02.Int32
    | DataType02.UInt32
    | DataType02.Int64
    | DataType02.UInt64
    | DataType02.Float
    | DataType02.Double
    | DataType02.String;

/** The data types stored as one data stream. */
export type ScalarDataType02 = Exclude<LeafDataType02, DataType02.String>;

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
        case DataType02.LongId:
        case DataType02.Int64:
        case DataType02.UInt64:
            return StreamFamily02.Int64;
        case DataType02.Float:
            return StreamFamily02.Float32;
        case DataType02.Double:
            return StreamFamily02.Float64;
    }
}

/** FSST symbols back to back. */
export type SymbolTable02 = {
    /** The byte length of each symbol. */
    lengths: Uint32Array;
    bytes: Uint8Array;
};

/**
 * UTF-8 strings back to back, as the Plain and Dict layouts store them.
 * Kept as bytes so that each string is decoded when it is read, not all of them up front.
 */
export type Strings02 = {
    /** The dictionary entry of each value, or `undefined` when string `i` is value `i`. */
    codes: Uint32Array | undefined;
    /** The byte length of each string. */
    lengths: Uint32Array;
    /** Valid UTF-8 that `lengths` split on character boundaries and cover exactly. A view into the input unless it was compressed. */
    bytes: Uint8Array;
    /** The table that `bytes` are stored compressed with, if they are. */
    symbolTable?: SymbolTable02;
};

/** How the values of each data type are kept, one per present feature and in feature order. */
type ValuesByType02 = {
    [DataType02.Id]: Uint32Array;
    [DataType02.LongId]: BigUint64Array;
    /** One bit per value. */
    [DataType02.Bool]: BitVector;
    [DataType02.Int8]: Int8Array;
    [DataType02.UInt8]: Uint8Array;
    [DataType02.Int32]: Int32Array;
    [DataType02.UInt32]: Uint32Array;
    [DataType02.Int64]: BigInt64Array;
    [DataType02.UInt64]: BigUint64Array;
    [DataType02.Float]: Float32Array;
    [DataType02.Double]: Float64Array;
    [DataType02.String]: Strings02;
    /** At least one field, each name once. */
    [DataType02.Struct]: StructField02[];
    [DataType02.List]: List02;
    [DataType02.Map]: Map02;
};

export type ColumnType02 = keyof ValuesByType02;

export type IdDataType02 = DataType02.Id | DataType02.LongId;

export function isIdType02(type: ColumnType02): type is IdDataType02 {
    return type === DataType02.Id || type === DataType02.LongId;
}

/** The data types of the nodes below the root of a nested column. */
export type NodeType02 = Exclude<ColumnType02, IdDataType02>;

/** Values with their data type, which says how they are kept. */
export type Values02<T extends ColumnType02 = ColumnType02> = {
    [K in T]: { type: K; values: ValuesByType02[K] };
}[T];

/** A node below the root of a nested column. */
export type Node02 = Values02<NodeType02> & {
    /** One bit per value the parent holds, or `undefined` when all of them are present. */
    presence: BitVector | undefined;
};

export type StructField02 = Node02 & { name: string };

export type List02 = {
    /** The number of elements of each list, `0` for an empty one. A null list has none. */
    lengths: Uint32Array;
    /** Holds the elements of all lists back to back. */
    element: Node02;
};

export type Map02 = {
    /** The number of entries of each map, `0` for an empty one. A null map has none. */
    lengths: Uint32Array;
    /** One key per entry, the entries of all maps back to back. */
    keys: Strings02;
    /** Holds one value per entry. */
    value: Node02;
};

/** An id or property column. `name` is `""` for an id column, which has no name field. */
export type Column02<T extends ColumnType02 = ColumnType02> = Values02<T> & {
    name: string;
    presence: ColumnPresence02;
};

/** A dictionary that several string columns index into. It is one entry of `column_count`, however many it holds. */
export type SharedDict02 = {
    type: DataType02.SharedDict;
    /** The prefix of its children's names. It names no column itself, so a column may have the same name. */
    name: string;
    /** The dictionary entries. */
    entries: Omit<Strings02, "codes">;
    children: SharedDictChild02[];
};

/** A string column of a shared dictionary. */
export type SharedDictChild02 = {
    /** The column's name without the dictionary's prefix. */
    name: string;
    presence: ColumnPresence02;
    /** The dictionary entry of each value, one per present feature and in feature order. */
    codes: Uint32Array;
};

/**
 * The part of a column's encoding that the encoder cannot derive from its values:
 * the physical encoding of each of its `Int32` and `Int64` streams, in stored order, depth first for a nested column.
 * Such a stream holds the values of a 32-bit or 64-bit integer type, the lengths of strings, lists or maps, or codes.
 * A symbol table has the lengths of its symbols, after those of the strings.
 * A shared dictionary has its lengths, then the codes of each child.
 */
export type ColumnEncoding02 = Physical02[];
