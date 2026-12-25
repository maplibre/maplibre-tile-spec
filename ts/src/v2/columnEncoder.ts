import { encodeSmallestPresence, PresenceCoding } from "../codecs/presence.ts";
import { encodeVarintInt32Value } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { assertUint, concatenateBuffers } from "../encoding/encodingUtils.ts";
import {
    PRESENCE_ALL,
    PRESENCE_BITMAP,
    PRESENCE_BOOLEAN_RLE,
    PRESENCE_FIRST_SHARED,
    PRESENCE_LAST_SHARED,
    PRESENCE_STEP,
    SHARED_DICT_FSST,
    SHARED_DICT_PLAIN,
} from "./columnDecoder.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    isIdType02,
    type SharedDict02,
} from "./columns.ts";
import { encodeBody02 } from "./nestedEncoder.ts";
import { StrLayout02 } from "./streamDecoder.ts";
import {
    checkValueCount02,
    createNextPhysical02,
    encodeCodes02,
    encodeEntries02,
    encodeName02,
    type NextPhysical02,
} from "./valuesEncoder.ts";

const MAX_VARINT32_BYTES = 5;

/**
 * Writes the column section of a v2 layer body without m-values.
 * `encodings[i]` holds the physical encodings of column `i`'s `Int32` and `Int64` streams, each `VarInt` if missing.
 * An 8-bit column has no such stream and writes one raw byte per value.
 * A float column is written as raw floats.
 * A Bool column has no such stream either, and its data stream takes the smaller coding, as an inline presence field does.
 * Strings are written as a dictionary if they have codes, and compressed if they have a symbol table.
 * No blob is front-coded.
 * Value counts are left implied wherever the position implies them, and inline presence fields use the smaller coding.
 * An inline field with every bit set stays inline, as in `prop_i8`, rather than becoming nibble 0.
 * `featureCount` and `sharedPresence` are not checked against the layer header.
 */
export function encodeColumns02(
    columns: readonly (Column02 | SharedDict02)[],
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
        const nextPhysical = createNextPhysical02(encodings[i]);
        if (column.type === DataType02.SharedDict) {
            for (const child of column.children) {
                claimName(names, column.name + child.name);
            }
            parts.push(encodeSharedDict(column, nextPhysical, featureCount, sharedCounts));
            continue;
        }
        if (isIdType02(column.type)) {
            if (hasId) {
                throw new Error("A v2 layer holds at most one id column");
            }
            if (column.name !== "") {
                throw new Error(`An id column has no name field, so its name must be empty, not "${column.name}"`);
            }
            hasId = true;
        } else {
            claimName(names, column.name);
        }

        const presence = encodeColumnPresence(column.presence, featureCount, sharedCounts);
        const isId = isIdType02(column.type);
        const what = isId ? "the id column" : `column "${column.name}"`;
        parts.push(
            Uint8Array.of(presence.presenceBits | column.type),
            isId ? new Uint8Array() : encodeName02(column.name),
            presence.bytes,
            encodeBody02(column, nextPhysical, presence.count, {
                what,
                depth: 1,
                countImplied: true,
            }),
        );
    }

    return concatenateBuffers(encodeCount(columns.length), ...parts);
}

/** Writes a shared dictionary, then the string columns that index into it. The inverse of `decodeSharedDict`. */
function encodeSharedDict(
    { type, name, entries, children }: SharedDict02,
    nextPhysical: NextPhysical02,
    featureCount: number,
    sharedCounts: readonly number[],
): Uint8Array {
    const parts = [
        Uint8Array.of((entries.symbolTable === undefined ? SHARED_DICT_PLAIN : SHARED_DICT_FSST) | type),
        encodeName02(name),
        encodeCount(children.length),
        encodeEntries02(entries, nextPhysical, `shared dictionary "${name}"`),
    ];
    for (const child of children) {
        const what = `column "${name}${child.name}"`;
        const { presenceBits, bytes, count } = encodeColumnPresence(child.presence, featureCount, sharedCounts);
        checkValueCount02(child.codes.length, count, what);
        parts.push(
            Uint8Array.of(presenceBits | DataType02.String),
            encodeName02(child.name),
            bytes,
            encodeCodes02(child.codes, entries.lengths.length, StrLayout02.Dict, nextPhysical, count, what),
        );
    }
    return concatenateBuffers(...parts);
}

function claimName(names: Set<string>, name: string): void {
    if (names.has(name)) {
        throw new Error(`Column name "${name}" is already used by an earlier column`);
    }
    names.add(name);
}

function encodeCount(count: number): Uint8Array {
    const field = new Uint8Array(MAX_VARINT32_BYTES);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(count, field, offset);
    return field.subarray(0, offset.get());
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
