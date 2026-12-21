import { encodeSmallestPresence, PresenceCoding } from "../codecs/presence.ts";
import { encodeVarintInt32Value } from "../codecs/varint.ts";
import { encodeZigZagInt32, encodeZigZagInt32Value } from "../codecs/zigZag.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { assertUint, concatenateBuffers } from "../encoding/encodingUtils.ts";
import {
    checkStrings02,
    PRESENCE_ALL,
    PRESENCE_BITMAP,
    PRESENCE_BOOLEAN_RLE,
    PRESENCE_FIRST_SHARED,
    PRESENCE_LAST_SHARED,
    PRESENCE_STEP,
} from "./columnDecoder.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    dataStreamFamily02,
    type StringColumn02,
    type Strings02,
} from "./columns.ts";
import { Physical02, type Stream02, StreamFamily02, StrLayout02 } from "./streamDecoder.ts";
import {
    encodeBoolStream02,
    encodeStream02,
    encodeStrStream02,
    encodeU32Stream02,
    encodeU8Stream02,
} from "./streamEncoder.ts";

const MAX_VARINT32_BYTES = 5;

const textEncoder = new TextEncoder();
/** Matches only a lone surrogate, since the `u` flag reads a surrogate pair as one code point. */
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

/**
 * Writes the column section of a v2 layer body without m-values.
 * `encodings[i]` is the physical encoding of column `i`'s data stream, or of a string column's lengths, `VarInt` if missing.
 * An 8-bit column ignores its encoding and writes one raw byte per value.
 * A Bool column ignores it too, and its data stream takes the smaller coding, as an inline presence field does.
 * A string column is written in the Plain layout, its strings as a raw Values blob.
 * Value counts are always left implied, and inline presence fields use the smaller coding.
 * An inline field with every bit set stays inline, as in `prop_i8`, rather than becoming nibble 0.
 * `featureCount` and `sharedPresence` are not checked against the layer header.
 */
export function encodeColumns02(
    columns: readonly Column02[],
    encodings: readonly ColumnEncoding02[],
    featureCount: number,
    sharedPresence: readonly (readonly boolean[])[] = [],
): Uint8Array {
    checkSharedPresence02(sharedPresence, featureCount);
    const sharedCounts = sharedPresence.map(countPresent);

    const names = new Set<string>();
    let hasId = false;
    const parts: Uint8Array[] = [];
    for (const [i, column] of columns.entries()) {
        if (column.type === DataType02.Id) {
            if (hasId) {
                throw new Error("A v2 layer holds at most one id column");
            }
            if (column.name !== "") {
                throw new Error(`An id column has no name field, so its name must be empty, not "${column.name}"`);
            }
            hasId = true;
        } else {
            // TextEncoder writes lone surrogates as U+FFFD, so two different names could end up the same in the tile.
            if (LONE_SURROGATE.test(column.name)) {
                throw new Error(`Column name "${column.name}" is not well-formed Unicode, so it has no UTF-8 form`);
            }
            if (names.has(column.name)) {
                throw new Error(`Column name "${column.name}" is already used by an earlier column`);
            }
            names.add(column.name);
        }

        const presence = encodeColumnPresence(column.presence, featureCount, sharedCounts);
        const count = valueCount(column);
        if (count !== presence.count) {
            throw new Error(`A column holds one value per present feature, ${presence.count}, not ${count}`);
        }

        const name = column.type === DataType02.Id ? null : textEncoder.encode(column.name);
        const head = new Uint8Array(1 + MAX_VARINT32_BYTES + (name?.length ?? 0));
        const offset = new IntWrapper(0);
        head[offset.increment()] = presence.presenceBits | column.type;
        if (name !== null) {
            encodeVarintInt32Value(name.length, head, offset);
            head.set(name, offset.get());
            offset.add(name.length);
        }
        const physical = encodings[i]?.physical ?? Physical02.VarInt;
        const data =
            column.type === DataType02.String
                ? encodeStrings02(column.values, physical, presence.count, `column "${column.name}"`)
                : encodeStream02(dataStreamOf(column, physical), dataStreamFamily02(column.type), presence.count);
        parts.push(head.subarray(0, offset.get()), presence.bytes, data);
    }

    const columnCountField = new Uint8Array(MAX_VARINT32_BYTES);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(columns.length, columnCountField, offset);
    return concatenateBuffers(columnCountField.subarray(0, offset.get()), ...parts);
}

function valueCount(column: Column02): number {
    switch (column.type) {
        case DataType02.Bool:
            return column.values.size();
        case DataType02.String:
            return column.values.lengths.length;
        default:
            return column.values.length;
    }
}

/** The single data stream of a column that is not a string one, with signed values zigzag-encoded. */
function dataStreamOf(column: Exclude<Column02, StringColumn02>, physical: Physical02): Stream02 {
    switch (column.type) {
        case DataType02.Id:
        case DataType02.UInt32:
            return encodeU32Stream02(column.values, physical);
        case DataType02.Int32:
            return encodeU32Stream02(encodeZigZagInt32(column.values), physical);
        case DataType02.UInt8:
            return encodeU8Stream02(column.values);
        case DataType02.Int8:
            return encodeU8Stream02(Uint8Array.from(column.values, encodeZigZagInt32Value));
        case DataType02.Bool:
            return encodeBoolStream02(column.values);
    }
}

/** Writes a string stream set in the Plain layout: the lengths, then the strings as a raw Values blob. */
function encodeStrings02(
    { lengths, bytes }: Strings02,
    physical: Physical02,
    impliedCount: number,
    what: string,
): Uint8Array {
    const end = checkStrings02(lengths, bytes, what);
    if (end !== bytes.length) {
        throw new Error(`The lengths of ${what} cover ${end} of its ${bytes.length} bytes of strings`);
    }
    return concatenateBuffers(
        encodeStrStream02({ layout: StrLayout02.Plain, ...encodeU32Stream02(lengths, physical) }, impliedCount),
        encodeStream02(encodeU8Stream02(bytes), StreamFamily02.Bytes, null),
    );
}

function encodeColumnPresence(
    presence: ColumnPresence02,
    featureCount: number,
    sharedCounts: readonly number[],
): { presenceBits: number; bytes: Uint8Array; count: number } {
    if (presence.kind === "all") {
        return { presenceBits: PRESENCE_ALL, bytes: new Uint8Array(), count: featureCount };
    }
    if (presence.kind === "inline") {
        const { bits } = presence;
        if (bits.size() !== featureCount) {
            throw new Error(`An inline presence field holds one bit per feature, ${featureCount}, not ${bits.size()}`);
        }
        const field = Array.from({ length: featureCount }, (_, i) => bits.get(i));
        const { coding, bytes } = encodeSmallestPresence(field);
        const presenceBits = coding === PresenceCoding.Bitmap ? PRESENCE_BITMAP : PRESENCE_BOOLEAN_RLE;
        return { presenceBits, bytes, count: countPresent(field) };
    }
    const { index } = presence;
    assertUint("Shared presence index", index, (PRESENCE_LAST_SHARED - PRESENCE_FIRST_SHARED) / PRESENCE_STEP);
    if (index >= sharedCounts.length) {
        throw new Error(`Shared presence index ${index} is past the layer's ${sharedCounts.length} shared fields`);
    }
    return {
        presenceBits: PRESENCE_FIRST_SHARED + index * PRESENCE_STEP,
        bytes: new Uint8Array(),
        count: sharedCounts[index],
    };
}

/**
 * Throws unless each shared presence field has one bit per feature.
 * Both the layer header and the column section need this.
 */
export function checkSharedPresence02(sharedPresence: readonly (readonly boolean[])[], featureCount: number): void {
    for (const field of sharedPresence) {
        if (field.length !== featureCount) {
            throw new Error(`A shared presence field holds one bit per feature, ${featureCount}, not ${field.length}`);
        }
    }
}

function countPresent(field: readonly boolean[]): number {
    let count = 0;
    for (const present of field) {
        if (present) {
            count++;
        }
    }
    return count;
}
