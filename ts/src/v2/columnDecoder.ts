import { decodePresence, PresenceCoding } from "../codecs/presence.ts";
import { readVarint02 } from "../codecs/varint.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import {
    type Column02,
    type ColumnEncoding02,
    type ColumnPresence02,
    DataType02,
    isIdType02,
    type SharedDict02,
    type SharedDictChild02,
} from "./columns.ts";
import { decodeBody02 } from "./nestedDecoder.ts";
import { countPresent02, decodeSharedCodes02, decodeSharedEntries02, readName02 } from "./valuesDecoder.ts";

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

// A shared dictionary's high nibble in place, which is its dictionary kind and not a presence nibble.
export const SHARED_DICT_PLAIN = 0x00;
const SHARED_DICT_FSST = 0x10;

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
): { columns: (Column02 | SharedDict02)[]; encodings: ColumnEncoding02[] } {
    const columnCount = readVarint02(data, offset, "column counts");
    checkColumnsFit(data, offset, "column count", columnCount);

    const columns: (Column02 | SharedDict02)[] = [];
    const encodings: ColumnEncoding02[] = [];
    /** The column that holds each property name. */
    const names = new Map<string, number>();
    let idColumn: number | null = null;
    for (let i = 0; i < columnCount; i++) {
        const owner = `column ${i}`;
        const typeByte = readTypeByte(data, offset, owner);
        const type: DataType02 = typeByte & 0x0f;
        const encoding: ColumnEncoding02 = [];
        encodings.push(encoding);
        if (type === DataType02.SharedDict) {
            const dictionary = decodeSharedDict(data, offset, typeByte, owner, featureCount, sharedPresence, encoding);
            for (const [k, child] of dictionary.children.entries()) {
                claimName(names, dictionary.name + child.name, i, `child ${k} of ${owner}`);
            }
            columns.push(dictionary);
            continue;
        }

        const presenceBits = checkPresenceBits(typeByte, owner, sharedPresence.length);
        let name = "";
        if (isIdType02(type)) {
            if (idColumn !== null) {
                throw new Error(`The v2 ${DataType02[type]} ${owner} is a second id column, after column ${idColumn}`);
            }
            idColumn = i;
        } else {
            name = readName02(data, offset, owner);
            claimName(names, name, i, owner);
        }

        const presence = readPresence(data, offset, presenceBits, featureCount);
        const count = presentCount(presence, featureCount, sharedPresence);
        const what = isIdType02(type) ? "the id column" : `column "${name}"`;
        const body = decodeBody02(data, offset, type, count, { what, depth: 1, countImplied: true }, encoding);
        columns.push({ ...body, name, presence });
    }
    return { columns, encodings };
}

/** Reads a shared dictionary after its type byte: the dictionary, then the string columns that index into it. */
function decodeSharedDict(
    data: Uint8Array,
    offset: IntWrapper,
    typeByte: number,
    owner: string,
    featureCount: number,
    sharedPresence: readonly BitVector[],
    encoding: ColumnEncoding02,
): SharedDict02 {
    const kind = typeByte & 0xf0;
    if (kind === SHARED_DICT_FSST) {
        throw new Error("An FSST v2 shared dictionary is not supported yet");
    }
    if (kind !== SHARED_DICT_PLAIN) {
        throw new Error(
            `The v2 type byte ${hexByte(typeByte)} of ${owner} has reserved shared dictionary kind ${kind >> 4}`,
        );
    }
    const name = readName02(data, offset, owner);
    const childCount = readVarint02(data, offset, "shared dictionary child counts");
    checkColumnsFit(data, offset, `child count of ${owner}`, childCount);
    const entries = decodeSharedEntries02(data, offset, `shared dictionary "${name}"`, encoding);

    const children: SharedDictChild02[] = [];
    for (let k = 0; k < childCount; k++) {
        const child = `child ${k} of ${owner}`;
        const childTypeByte = readTypeByte(data, offset, child);
        const childType = childTypeByte & 0x0f;
        if (childType !== DataType02.String) {
            throw new Error(
                `The v2 ${child} has type ${DataType02[childType]}, but a shared dictionary holds only String`,
            );
        }
        const presenceBits = checkPresenceBits(childTypeByte, child, sharedPresence.length);
        const childName = readName02(data, offset, child);
        const presence = readPresence(data, offset, presenceBits, featureCount);
        const count = presentCount(presence, featureCount, sharedPresence);
        const what = `column "${name}${childName}"`;
        const codes = decodeSharedCodes02(data, offset, count, entries.lengths.length, what, encoding);
        children.push({ name: childName, presence, codes });
    }
    return { type: DataType02.SharedDict, name, entries, children };
}

/** Throws when `count` columns cannot fit in the bytes left, so that no loop runs for the count a tile claims. */
function checkColumnsFit(data: Uint8Array, offset: IntWrapper, what: string, count: number): void {
    const bytesLeft = data.length - offset.get();
    if (count > bytesLeft) {
        throw new Error(
            `The v2 ${what} ${count} is more than the ${bytesLeft} bytes left, though each column takes at least its type byte`,
        );
    }
}

/** Records that column `index` holds `name`, which no column before it may. */
function claimName(names: Map<string, number>, name: string, index: number, owner: string): void {
    const holder = names.get(name);
    if (holder !== undefined) {
        throw new Error(`The v2 column name "${name}" of ${owner} is already the name of column ${holder}`);
    }
    names.set(name, index);
}

function readTypeByte(data: Uint8Array, offset: IntWrapper, owner: string): number {
    if (offset.get() >= data.length) {
        throw new Error(`The v2 column section ends before the type byte of ${owner}`);
    }
    return data[offset.increment()];
}

/** Returns the presence nibble of `typeByte`, in place, after checking that it is assigned and names a field the layer has. */
function checkPresenceBits(typeByte: number, owner: string, sharedCount: number): number {
    const presenceBits = typeByte & 0xf0;
    if (presenceBits === PRESENCE_RESERVED || presenceBits > PRESENCE_LAST_SHARED) {
        throw new Error(
            `The v2 type byte ${hexByte(typeByte)} of ${owner} has reserved presence nibble ${presenceBits / PRESENCE_STEP}`,
        );
    }
    const sharedField = (presenceBits - PRESENCE_FIRST_SHARED) / PRESENCE_STEP;
    if (presenceBits >= PRESENCE_FIRST_SHARED && sharedField >= sharedCount) {
        throw new Error(
            `The v2 type byte ${hexByte(typeByte)} of ${owner} names shared presence field ${sharedField}, but the layer has only ${sharedCount}`,
        );
    }
    return presenceBits;
}

function hexByte(byte: number): string {
    return `0x${byte.toString(16).padStart(2, "0")}`;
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

/** Counts the features with a value. */
function presentCount(presence: ColumnPresence02, featureCount: number, sharedPresence: readonly BitVector[]): number {
    switch (presence.kind) {
        case "all":
            return featureCount;
        case "inline":
            return countPresent02(presence.bits);
        case "shared":
            return countPresent02(sharedPresence[presence.index]);
    }
}
