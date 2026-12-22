import { decodePresence, PresenceCoding } from "../codecs/presence.ts";
import { readVarint02 } from "../codecs/varint.ts";
import { decodeZigZagInt32, decodeZigZagInt32Value } from "../codecs/zigZag.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    dataStreamFamily02,
    type IntDataType02,
    type ScalarDataType02,
    type Strings02,
} from "./columns.ts";
import {
    decodeBoolValues02,
    decodeStream02,
    decodeStreamHeader02,
    decodeStreamPayload02,
    decodeStrStream02,
    decodeU32Stream02,
    decodeU8Stream02,
    Logical02,
    Physical02,
    type Stream02,
    StreamFamily02,
    StrLayout02,
} from "./streamDecoder.ts";

// The presence constants are the type byte's high nibble in place, as `typeByte & 0xf0` gives it.
/** Every feature has a value. */
export const PRESENCE_ALL = 0x00;
export const PRESENCE_BITMAP = 0x10;
export const PRESENCE_BOOLEAN_RLE = 0x20;
export const PRESENCE_RESERVED = 0x30;
/** Shared presence fields 0 to 6, `PRESENCE_STEP` apart. */
export const PRESENCE_FIRST_SHARED = 0x40;
export const PRESENCE_LAST_SHARED = 0xa0;
/** The nibble's lowest bit in place, so nibble `n` is `n * PRESENCE_STEP`. */
export const PRESENCE_STEP = 0x10;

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
    /** The column that holds each property name. */
    const names = new Map<string, number>();
    let idColumn: number | null = null;
    for (let i = 0; i < columnCount; i++) {
        const { type, presenceBits } = readTypeByte(data, offset, i, sharedPresence.length, idColumn);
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

        const presence = readPresence(data, offset, presenceBits, featureCount);
        const count = presentCount(presence, featureCount, sharedPresence);
        const { column, physical } =
            type === DataType02.String
                ? stringColumn(data, offset, name, presence, count)
                : scalarColumn(data, offset, type, name, presence, count);
        columns.push(column);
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
    sharedCount: number,
    idColumn: number | null,
): { type: Column02["type"]; presenceBits: number } {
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
    const typeByteHex = `0x${typeByte.toString(16).padStart(2, "0")}`;
    if (presenceBits === PRESENCE_RESERVED || presenceBits > PRESENCE_LAST_SHARED) {
        throw new Error(
            `The v2 type byte ${typeByteHex} of column ${index} has reserved presence nibble ${presenceBits / PRESENCE_STEP}`,
        );
    }
    const sharedField = (presenceBits - PRESENCE_FIRST_SHARED) / PRESENCE_STEP;
    if (presenceBits >= PRESENCE_FIRST_SHARED && sharedField >= sharedCount) {
        throw new Error(
            `The v2 type byte ${typeByteHex} of column ${index} names shared presence field ${sharedField}, but the layer has only ${sharedCount}`,
        );
    }
    if ((type === DataType02.Id || type === DataType02.LongId) && idColumn !== null) {
        throw new Error(`The v2 ${DataType02[type]} column ${index} is a second id column, after column ${idColumn}`);
    }

    switch (type) {
        case DataType02.Id:
        case DataType02.Bool:
        case DataType02.Int8:
        case DataType02.UInt8:
        case DataType02.Int32:
        case DataType02.UInt32:
        case DataType02.String:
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

/**
 * Reads a string stream set and moves `offset` past it.
 * `impliedCount` is `null` where the position implies no count, so the leading stream must carry one.
 * Otherwise the lengths must number `impliedCount`.
 * Only the Plain layout over a raw Values blob is supported so far.
 */
function decodeStrings02(
    data: Uint8Array,
    offset: IntWrapper,
    impliedCount: number | null,
    what: string,
): { strings: Strings02; physical: Physical02 } {
    const leading = decodeStrStream02(data, offset, impliedCount);
    if (leading.layout !== StrLayout02.Plain) {
        throw new Error(`The v2 ${StrLayout02[leading.layout]} string layout is not supported yet`);
    }
    // Front coding stores two lengths per string, so it must be ruled out before the count is checked.
    const blob = decodeStream02(data, offset, StreamFamily02.Bytes, null);
    if (blob.header.logical !== Logical02.None) {
        throw new Error(`A ${Logical02[blob.header.logical]} v2 Values blob is not supported yet`);
    }
    const { header } = leading;
    if (header.logical !== Logical02.None) {
        throw new Error(`${Logical02[header.logical]} v2 string lengths are not supported yet`);
    }
    // Checked before decoding, since a decoder allocates for the count the tile claims.
    if (impliedCount !== null && header.numValues !== impliedCount) {
        throw new Error(
            `The v2 lengths stream of ${what} has an explicit count of ${header.numValues}, but its presence implies ${impliedCount}`,
        );
    }
    const lengths = decodeU32Stream02(leading);
    // Bytes past the last string are allowed, so they are dropped here, after being checked as UTF-8.
    const end = checkStrings02(lengths, blob.payload, what);
    return { strings: { lengths, bytes: blob.payload.subarray(0, end) }, physical: header.physical };
}

/**
 * Throws unless `bytes` is valid UTF-8 and every string of `lengths` ends inside it on a character boundary.
 * Returns where the last string ends.
 */
export function checkStrings02(lengths: Uint32Array, bytes: Uint8Array, what: string): number {
    // Browsers validate UTF-8 only by decoding it, and native decoding beats a JS validator, dropped string and all.
    try {
        strictUtf8.decode(bytes);
    } catch {
        throw new Error(`The v2 Values blob of ${what} is not valid UTF-8`);
    }
    let end = 0;
    for (let i = 0; i < lengths.length; i++) {
        end += lengths[i];
        if (end > bytes.length) {
            throw new Error(`String ${i} of ${what} ends at byte ${end}, past the ${bytes.length}-byte Values blob`);
        }
        // A continuation byte follows the last byte of a character only inside a multi-byte one.
        if (end < bytes.length && (bytes[end] & 0xc0) === 0x80) {
            throw new Error(`String ${i} of ${what} ends at byte ${end}, inside a character`);
        }
    }
    return end;
}

function readPresence(
    data: Uint8Array,
    offset: IntWrapper,
    presenceBits: number,
    featureCount: number,
): ColumnPresence02 {
    if (presenceBits === PRESENCE_ALL) {
        return { kind: "all" };
    }
    if (presenceBits === PRESENCE_BITMAP || presenceBits === PRESENCE_BOOLEAN_RLE) {
        const coding = presenceBits === PRESENCE_BITMAP ? PresenceCoding.Bitmap : PresenceCoding.ByteRle;
        return { kind: "inline", bits: decodePresence(data, offset, featureCount, coding) };
    }
    return { kind: "shared", index: (presenceBits - PRESENCE_FIRST_SHARED) / PRESENCE_STEP };
}

/** Counts the features with a value, ignoring padding bits past `featureCount`. */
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

/** Reads the one data stream of a scalar column, checking its count against the presence before its payload. */
function scalarColumn(
    data: Uint8Array,
    offset: IntWrapper,
    type: ScalarDataType02,
    name: string,
    presence: ColumnPresence02,
    count: number,
): { column: Column02; physical: Physical02 } {
    const pending = decodeStreamHeader02(data, offset, dataStreamFamily02(type), count);
    if (pending.header.numValues !== count) {
        const label = type === DataType02.Id ? "the id column" : `column "${name}"`;
        throw new Error(
            `The v2 data stream of ${label} has an explicit count of ${pending.header.numValues}, but its presence implies ${count}`,
        );
    }
    if (type === DataType02.Bool) {
        // A Bool payload has no byte length, so it is decoded in the walk that finds its end.
        // Its stream has no physical field either, and the encoder ignores a Bool column's encoding.
        const values = decodeBoolValues02(data, offset, pending);
        return { column: { type, name, presence, values }, physical: Physical02.None };
    }
    const stream = decodeStreamPayload02(data, offset, pending);
    const column = intColumn(type, name, presence, stream);
    // The stream decoders decode only logical None, whose header has a physical field.
    const { physical } = stream.header as { physical: Physical02 };
    return { column, physical };
}

/** Converts the data stream's words to the column's values, zigzag-decoding the signed types. */
function intColumn(type: IntDataType02, name: string, presence: ColumnPresence02, stream: Stream02): Column02 {
    switch (type) {
        case DataType02.Id:
            return { type, name, presence, values: decodeU32Stream02(stream) };
        case DataType02.UInt32:
            return { type, name, presence, values: decodeU32Stream02(stream) };
        case DataType02.Int32:
            return { type, name, presence, values: decodeZigZagInt32(decodeU32Stream02(stream)) };
        case DataType02.UInt8:
            return { type, name, presence, values: decodeU8Stream02(stream) };
        case DataType02.Int8:
            // A byte zigzag-decodes to -128..=127, so every value fits.
            return { type, name, presence, values: Int8Array.from(decodeU8Stream02(stream), decodeZigZagInt32Value) };
    }
}

/** Reads the stream set of a string column, whose lengths number one per feature with a value. */
function stringColumn(
    data: Uint8Array,
    offset: IntWrapper,
    name: string,
    presence: ColumnPresence02,
    count: number,
): { column: Column02; physical: Physical02 } {
    const what = `column "${name}"`;
    const { strings, physical } = decodeStrings02(data, offset, count, what);
    return { column: { type: DataType02.String, name, presence, values: strings }, physical };
}
