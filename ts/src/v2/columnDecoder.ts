import { decodePresence, type PresenceCoding } from "../codecs/presence.ts";
import { readVarint02 } from "../codecs/varint.ts";
import { decodeZigZagInt32, decodeZigZagInt32Value } from "../codecs/zigZag.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    type IntDataType02,
} from "./columns.ts";
import { decodeStream02, decodeU32Stream02, type Physical02, StreamFamily02 } from "./streamDecoder.ts";

/** The shift of the presence nibble, the high nibble of a column's type byte. */
export const PRESENCE_SHIFT = 4;
/** The presence nibble of a column whose every feature has a value. */
export const ALL_PRESENT_NIBBLE = 0;
/** The presence nibble of an inline `Bitmap` field. The next one is `Boolean RLE`. */
export const FIRST_INLINE_NIBBLE = 1;
/** The presence nibble between the inline codings and the shared fields, which is reserved. */
export const RESERVED_NIBBLE = 3;
/** The first presence nibble that names a shared presence field, the one at index `0`. */
export const FIRST_SHARED_NIBBLE = 4;
/** The last presence nibble that names a shared presence field, the one at index `6`. */
export const LAST_SHARED_NIBBLE = 10;

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * Reads the attribute columns of a v2 layer body at `offset`, and moves `offset` past the last one.
 *
 * `column_count` is a plain varint here, since a layer with m-values, which Morton-codes it, is rejected before.
 * `featureCount` and `sharedPresence` come from the layer header.
 * `encodings[i]` says how the data stream of `columns[i]` is stored, so an encoder can write the same bytes back.
 *
 * Only `Id` and 8- and 32-bit integer property columns, with a logical `None` data stream, are supported so far.
 */
export function decodeColumns02(
    data: Uint8Array,
    offset: IntWrapper,
    featureCount: number,
    sharedPresence: readonly BitVector[],
): { columns: Column02[]; encodings: ColumnEncoding02[] } {
    const columnCount = readVarint02(data, offset, "column counts");
    const bytesLeft = data.length - offset.get();
    if (columnCount > bytesLeft) {
        throw new Error(
            `The v2 column count ${columnCount} is more than the ${bytesLeft} bytes left, though each column takes at least its type byte`,
        );
    }

    const columns: Column02[] = [];
    const encodings: ColumnEncoding02[] = [];
    /** The index of the column holding each property name, ids aside, since they have none. */
    const names = new Map<string, number>();
    let idColumn: number | null = null;
    for (let i = 0; i < columnCount; i++) {
        const { type, presenceNibble } = readTypeByte(data, offset, i, sharedPresence.length, idColumn);
        let name = "";
        if (type === DataType02.Id) {
            idColumn = i;
        } else {
            name = readColumnName(data, offset, i);
            const holder = names.get(name);
            if (holder !== undefined) {
                throw new Error(`The v2 column name "${name}" of column ${i} is already the name of column ${holder}`);
            }
            names.set(name, i);
        }

        const presence = readPresence(data, offset, presenceNibble, featureCount);
        const count = presentCount(presence, featureCount, sharedPresence);
        const stream = decodeStream02(data, offset, StreamFamily02.Int32, count);
        if (stream.header.numValues !== count) {
            throw new Error(
                `The v2 data stream of ${describeColumn(type, name)} has an explicit count of ${stream.header.numValues}, but its presence implies ${count}`,
            );
        }
        const words = decodeU32Stream02(stream);
        // decodeU32Stream02 decodes only logical None, whose header has a physical field.
        const { physical } = stream.header as { physical: Physical02 };
        columns.push(intColumn(type, name, presence, words));
        encodings.push({ physical });
    }
    return { columns, encodings };
}

/**
 * Reads the type byte of column `index`, its data type and presence nibble, and validates it.
 *
 * Throws "not supported yet" for a data type outside the integer columns, after rejecting a malformed presence nibble,
 * except for a shared dictionary, whose high nibble is its dictionary kind and is not looked at.
 */
function readTypeByte(
    data: Uint8Array,
    offset: IntWrapper,
    index: number,
    sharedCount: number,
    idColumn: number | null,
): { type: IntDataType02; presenceNibble: number } {
    const pos = offset.get();
    if (pos >= data.length) {
        throw new Error(`The v2 column section ends before the type byte of column ${index}`);
    }
    offset.set(pos + 1);
    const typeByte = data[pos];
    const type: DataType02 = typeByte & 0xf;
    if (type === DataType02.SharedDict) {
        throw new Error("The v2 shared dictionary column type is not supported yet");
    }

    const presenceNibble = typeByte >> PRESENCE_SHIFT;
    const typeByteHex = `0x${typeByte.toString(16).padStart(2, "0")}`;
    if (presenceNibble === RESERVED_NIBBLE || presenceNibble > LAST_SHARED_NIBBLE) {
        throw new Error(
            `The v2 type byte ${typeByteHex} of column ${index} has reserved presence nibble ${presenceNibble}`,
        );
    }
    if (presenceNibble >= FIRST_SHARED_NIBBLE && presenceNibble - FIRST_SHARED_NIBBLE >= sharedCount) {
        throw new Error(
            `The v2 type byte ${typeByteHex} of column ${index} names shared presence field ${presenceNibble - FIRST_SHARED_NIBBLE}, but the layer has only ${sharedCount}`,
        );
    }
    if ((type === DataType02.Id || type === DataType02.LongId) && idColumn !== null) {
        throw new Error(`The v2 ${DataType02[type]} column ${index} is a second id column, after column ${idColumn}`);
    }

    switch (type) {
        case DataType02.Id:
        case DataType02.Int8:
        case DataType02.UInt8:
        case DataType02.Int32:
        case DataType02.UInt32:
            return { type, presenceNibble };
        default:
            throw new Error(`The v2 ${DataType02[type]} column type is not supported yet`);
    }
}

/** Reads the name field of column `index`: a varint byte length, then that many bytes of UTF-8. */
function readColumnName(data: Uint8Array, offset: IntWrapper, index: number): string {
    const length = readVarint02(data, offset, `column ${index} name length`);
    const start = offset.get();
    const end = start + length;
    if (end > data.length) {
        throw new Error(`The v2 name of column ${index} overruns the data: ${end} > ${data.length}`);
    }
    offset.set(end);
    try {
        return strictUtf8.decode(data.subarray(start, end));
    } catch {
        throw new Error(`The v2 name of column ${index} is not valid UTF-8`);
    }
}

/** Resolves a validated presence nibble, reading the column's inline presence field when it has one. */
function readPresence(
    data: Uint8Array,
    offset: IntWrapper,
    presenceNibble: number,
    featureCount: number,
): ColumnPresence02 {
    if (presenceNibble === ALL_PRESENT_NIBBLE) {
        return { kind: "all" };
    }
    if (presenceNibble < RESERVED_NIBBLE) {
        const coding: PresenceCoding = presenceNibble - FIRST_INLINE_NIBBLE;
        return { kind: "inline", bits: decodePresence(data, offset, featureCount, coding) };
    }
    return { kind: "shared", index: presenceNibble - FIRST_SHARED_NIBBLE };
}

/** The number of values a column holds: one per feature its presence marks, ignoring padding past `featureCount`. */
function presentCount(presence: ColumnPresence02, featureCount: number, sharedPresence: readonly BitVector[]): number {
    switch (presence.kind) {
        case "all":
            return featureCount;
        case "inline":
            return countPresent(presence.bits, featureCount);
        case "shared":
            return countPresent(sharedPresence[presence.index], featureCount);
    }
}

function countPresent(bits: BitVector, featureCount: number): number {
    let count = 0;
    for (let i = 0; i < featureCount; i++) {
        if (bits.get(i)) {
            count++;
        }
    }
    return count;
}

/** Turns the 32-bit words of a column's data stream into its values, un-zigzagging only the signed types. */
function intColumn(type: IntDataType02, name: string, presence: ColumnPresence02, words: Uint32Array): Column02 {
    switch (type) {
        case DataType02.Id:
            return { type, name, presence, values: words };
        case DataType02.UInt32:
            return { type, name, presence, values: words };
        case DataType02.Int32:
            return { type, name, presence, values: decodeZigZagInt32(words) };
        case DataType02.Int8: {
            const values = new Int8Array(words.length);
            for (let i = 0; i < words.length; i++) {
                const value = decodeZigZagInt32Value(words[i]);
                if (value < -128 || value > 127) {
                    throw new Error(`The v2 Int8 column "${name}" holds ${value}, outside -128..=127`);
                }
                values[i] = value;
            }
            return { type, name, presence, values };
        }
        case DataType02.UInt8: {
            const values = new Uint8Array(words.length);
            for (let i = 0; i < words.length; i++) {
                if (words[i] > 255) {
                    throw new Error(`The v2 UInt8 column "${name}" holds ${words[i]}, above 255`);
                }
                values[i] = words[i];
            }
            return { type, name, presence, values };
        }
    }
}

function describeColumn(type: IntDataType02, name: string): string {
    return type === DataType02.Id ? "the id column" : `column "${name}"`;
}
