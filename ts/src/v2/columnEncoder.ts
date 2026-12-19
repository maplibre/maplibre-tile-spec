import { encodeSmallestPresence } from "../codecs/presence.ts";
import { encodeVarintInt32Value } from "../codecs/varint.ts";
import { encodeZigZagInt32 } from "../codecs/zigZag.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { assertUint, concatenateBuffers } from "../encoding/encodingUtils.ts";
import {
    ALL_PRESENT_NIBBLE,
    FIRST_INLINE_NIBBLE,
    FIRST_SHARED_NIBBLE,
    LAST_SHARED_NIBBLE,
    PRESENCE_SHIFT,
} from "./columnDecoder.ts";
import { type Column02, type ColumnEncoding02, type ColumnPresence02, DataType02 } from "./columns.ts";
import { Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";

const MAX_VARINT32_BYTES = 5;

const textEncoder = new TextEncoder();
/** With the `u` flag a surrogate pair is one code point outside this range, so only an unpaired surrogate matches. */
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

/**
 * Writes the attribute-column section of a v2 layer body without m-values: `column_count` as a plain varint,
 * then each column.
 *
 * `encodings[i]` gives the physical encoding of column `i`'s data stream, `VarInt` where the entry is missing.
 * `sharedPresence` holds the layer's shared presence fields, as `encodeLayerHeader02` takes them.
 * An inline presence field uses whichever encoding is smaller,
 * and each data stream leaves its value count implied by the column's presence.
 * A column keeps the presence it is given: an inline field with every bit set, as in `prop_i8`, stays inline
 * rather than becoming nibble `0`.
 *
 * It rejects what the decoder would: a repeated column name, a second id column, an id with a name,
 * and presence fields or values whose counts do not match.
 * It does not check that `featureCount` and `sharedPresence` are the ones the layer header writes.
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
        const words = wordsOf(column);
        if (column.type === DataType02.Id) {
            if (hasId) {
                throw new Error("A v2 layer holds at most one id column");
            }
            if (column.name !== "") {
                throw new Error(`An id column has no name field, so its name must be empty, not "${column.name}"`);
            }
            hasId = true;
        } else {
            // TextEncoder writes every lone surrogate as U+FFFD, so two names that differ here could repeat in the tile.
            if (LONE_SURROGATE.test(column.name)) {
                throw new Error(`Column name "${column.name}" is not well-formed Unicode, so it has no UTF-8 form`);
            }
            if (names.has(column.name)) {
                throw new Error(`Column name "${column.name}" is already used by an earlier column`);
            }
            names.add(column.name);
        }

        const presence = encodeColumnPresence(column.presence, featureCount, sharedCounts);
        if (column.values.length !== presence.count) {
            throw new Error(
                `A column holds one value per present feature, ${presence.count}, not ${column.values.length}`,
            );
        }

        const name = column.type === DataType02.Id ? null : textEncoder.encode(column.name);
        const head = new Uint8Array(1 + MAX_VARINT32_BYTES + (name?.length ?? 0));
        const offset = new IntWrapper(0);
        head[offset.increment()] = (presence.nibble << PRESENCE_SHIFT) | column.type;
        if (name !== null) {
            encodeVarintInt32Value(name.length, head, offset);
            head.set(name, offset.get());
            offset.add(name.length);
        }
        const physical = encodings[i]?.physical ?? Physical02.VarInt;
        parts.push(
            head.subarray(0, offset.get()),
            presence.bytes,
            encodeStream02(encodeU32Stream02(words, physical), StreamFamily02.Int32, presence.count),
        );
    }

    const columnCountField = new Uint8Array(MAX_VARINT32_BYTES);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(columns.length, columnCountField, offset);
    return concatenateBuffers(columnCountField.subarray(0, offset.get()), ...parts);
}

/** The words of a column's data stream: signed values zigzagged, unsigned values and ids as they are. */
function wordsOf(column: Column02): Uint32Array {
    switch (column.type) {
        case DataType02.Id:
        case DataType02.UInt32:
            return column.values;
        case DataType02.UInt8:
            return Uint32Array.from(column.values);
        case DataType02.Int8:
            return encodeZigZagInt32(Int32Array.from(column.values));
        case DataType02.Int32:
            return encodeZigZagInt32(column.values);
    }
}

/** The presence nibble of a column, the bytes of its inline field, if any, and its present count. */
function encodeColumnPresence(
    presence: ColumnPresence02,
    featureCount: number,
    sharedCounts: readonly number[],
): { nibble: number; bytes: Uint8Array; count: number } {
    if (presence.kind === "all") {
        return { nibble: ALL_PRESENT_NIBBLE, bytes: new Uint8Array(), count: featureCount };
    }
    if (presence.kind === "inline") {
        const { bits } = presence;
        if (bits.size() !== featureCount) {
            throw new Error(`An inline presence field holds one bit per feature, ${featureCount}, not ${bits.size()}`);
        }
        const field = Array.from({ length: featureCount }, (_, i) => bits.get(i));
        const { coding, bytes } = encodeSmallestPresence(field);
        return { nibble: FIRST_INLINE_NIBBLE + coding, bytes, count: countPresent(field) };
    }
    const { index } = presence;
    assertUint("Shared presence index", index, LAST_SHARED_NIBBLE - FIRST_SHARED_NIBBLE);
    if (index >= sharedCounts.length) {
        throw new Error(`Shared presence index ${index} is past the layer's ${sharedCounts.length} shared fields`);
    }
    return { nibble: FIRST_SHARED_NIBBLE + index, bytes: new Uint8Array(), count: sharedCounts[index] };
}

/**
 * Rejects shared presence fields without one bit per feature.
 * The layer header writes them and the columns count their present values, so both check them here.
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
