import { readVarint02 } from "../codecs/varint.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    type IntDataType02,
} from "./columns.ts";
import { decodeStream02, decodeU32Stream02, type Physical02, StreamFamily02 } from "./streamDecoder.ts";

/** The presence nibble is the high nibble of the type byte. */
export const PRESENCE_SHIFT = 4;
/** Every feature has a value. */
export const ALL_PRESENT_NIBBLE = 0;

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
    let idColumn: number | null = null;
    for (let i = 0; i < columnCount; i++) {
        const { type, presenceNibble } = readTypeByte(data, offset, i, idColumn);
        // readTypeByte lets only id columns through so far.
        idColumn = i;

        const presence = readPresence(presenceNibble);
        const count = featureCount;
        const stream = decodeStream02(data, offset, StreamFamily02.Int32, count);
        if (stream.header.numValues !== count) {
            throw new Error(
                `The v2 data stream of the id column has an explicit count of ${stream.header.numValues}, but its presence implies ${count}`,
            );
        }
        const words = decodeU32Stream02(stream);
        // decodeU32Stream02 decodes only logical None, whose header has a physical field.
        const { physical } = stream.header as { physical: Physical02 };
        columns.push({ type, name: "", presence, values: words });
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
    if ((type === DataType02.Id || type === DataType02.LongId) && idColumn !== null) {
        throw new Error(`The v2 ${DataType02[type]} column ${index} is a second id column, after column ${idColumn}`);
    }

    switch (type) {
        case DataType02.Id:
            return { type, presenceNibble };
        default:
            throw new Error(`The v2 ${DataType02[type]} column type is not supported yet`);
    }
}

function readPresence(presenceNibble: number): ColumnPresence02 {
    if (presenceNibble !== ALL_PRESENT_NIBBLE) {
        throw new Error(`The v2 presence nibble ${presenceNibble} is not supported yet`);
    }
    return { kind: "all" };
}
