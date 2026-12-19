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

/** The shift of the presence nibble, the high nibble of a column's type byte. */
export const PRESENCE_SHIFT = 4;
/** The presence nibble of a column whose every feature has a value. */
export const ALL_PRESENT_NIBBLE = 0;

/**
 * Reads the attribute columns of a v2 layer body at `offset`, and moves `offset` past the last one.
 *
 * `column_count` is a plain varint here, since a layer with m-values, which Morton-codes it, is rejected before.
 * `featureCount` comes from the layer header.
 * `encodings[i]` says how the data stream of `columns[i]` is stored, so an encoder can write the same bytes back.
 *
 * Only `Id` columns where every feature has a value, with a logical `None` data stream, are supported so far.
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
        // Only an id column gets past readColumnType so far.
        idColumn = i;

        const presence = readPresence(presenceNibble);
        // Every feature has a value, so the stream holds one per feature.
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
 * Reads the type byte of column `index`, its data type and presence nibble, and validates it.
 *
 * Throws "not supported yet" for a data type other than `Id`.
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

/** Resolves a presence nibble. Only `0`, where every feature has a value, is supported so far. */
function readPresence(presenceNibble: number): ColumnPresence02 {
    if (presenceNibble !== ALL_PRESENT_NIBBLE) {
        throw new Error(`The v2 presence nibble ${presenceNibble} is not supported yet`);
    }
    return { kind: "all" };
}
