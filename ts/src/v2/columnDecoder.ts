import { readVarint02 } from "../codecs/varint.ts";
import { decodeZigZagInt32, decodeZigZagInt32Value } from "../codecs/zigZag.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    type IntDataType02,
} from "./columns.ts";
import { decodeStream02, decodeU32Stream02, type Physical02, StreamFamily02 } from "./streamDecoder.ts";

// The presence constants are the type byte's high nibble in place, as `typeByte & 0xf0` gives it.
/** Every feature has a value. */
export const PRESENCE_ALL = 0x00;

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * Reads the column section of a v2 layer body and moves `offset` past it.
 *
 * The caller must reject m-values first, since they turn `column_count` into a Morton code.
 * `encodings[i]` records how `columns[i]` was stored, so the encoder can write the same bytes.
 */
export function decodeColumns02(
    data: Uint8Array,
    offset: IntWrapper,
    featureCount: number,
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
    /** The column that holds each property name. */
    const names = new Map<string, number>();
    let idColumn: number | null = null;
    for (let i = 0; i < columnCount; i++) {
        const { type, presenceBits } = readTypeByte(data, offset, i, idColumn);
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

        const presence = readPresence(presenceBits);
        const count = featureCount;
        const stream = decodeStream02(data, offset, StreamFamily02.Int32, count);
        if (stream.header.numValues !== count) {
            const label = type === DataType02.Id ? "the id column" : `column "${name}"`;
            throw new Error(
                `The v2 data stream of ${label} has an explicit count of ${stream.header.numValues}, but its presence implies ${count}`,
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
 * Reads and checks the type byte of column `index`.
 * A shared dictionary's high nibble is its dictionary kind, so it is never checked as a presence nibble.
 */
function readTypeByte(
    data: Uint8Array,
    offset: IntWrapper,
    index: number,
    idColumn: number | null,
): { type: IntDataType02; presenceBits: number } {
    const pos = offset.get();
    if (pos >= data.length) {
        throw new Error(`The v2 column section ends before the type byte of column ${index}`);
    }
    offset.set(pos + 1);
    const typeByte = data[pos];
    const type: DataType02 = typeByte & 0x0f;
    if (type === DataType02.SharedDict) {
        throw new Error("The v2 shared dictionary column type is not supported yet");
    }

    const presenceBits = typeByte & 0xf0;
    if ((type === DataType02.Id || type === DataType02.LongId) && idColumn !== null) {
        throw new Error(`The v2 ${DataType02[type]} column ${index} is a second id column, after column ${idColumn}`);
    }

    switch (type) {
        case DataType02.Id:
        case DataType02.Int8:
        case DataType02.UInt8:
        case DataType02.Int32:
        case DataType02.UInt32:
            return { type, presenceBits };
        default:
            throw new Error(`The v2 ${DataType02[type]} column type is not supported yet`);
    }
}

/** Reads a name field: a varint byte length, then that many bytes of UTF-8. */
function readColumnName(data: Uint8Array, offset: IntWrapper, index: number): string {
    const length = readVarint02(data, offset, `column ${index} name length`);
    const start = offset.get();
    const end = start + length;
    if (end > data.length) {
        throw new Error(`The v2 name of column ${index} overruns the data: ${end} > ${data.length}`);
    }
    offset.set(end);
    return decodeName02(data.subarray(start, end), `name of column ${index}`);
}

/** Decodes the bytes of a layer or column name, which must be valid UTF-8. */
export function decodeName02(bytes: Uint8Array, what: string): string {
    try {
        return strictUtf8.decode(bytes);
    } catch {
        throw new Error(`The v2 ${what} is not valid UTF-8`);
    }
}

function readPresence(presenceBits: number): ColumnPresence02 {
    if (presenceBits !== PRESENCE_ALL) {
        throw new Error(`The v2 presence nibble ${presenceBits / 0x10} is not supported yet`);
    }
    return { kind: "all" };
}

/** Converts the data stream's words to the column's values, zigzag-decoding the signed types. */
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
