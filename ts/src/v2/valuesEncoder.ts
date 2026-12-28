import { checkSymbolTable } from "../codecs/fsst/fsstDecoder.ts";
import { encodeFsst } from "../codecs/fsst/fsstEncoder.ts";
import { encodeVarintInt32Value } from "../codecs/varint.ts";
import { encodeZigZagInt32, encodeZigZagInt32Value, encodeZigZagInt64 } from "../codecs/zigZag.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import {
    type ColumnEncoding02,
    DataType02,
    dataStreamFamily02,
    type LeafDataType02,
    type ScalarDataType02,
    type Strings02,
    type Values02,
} from "./columns.ts";
import {
    type IntEncoding02,
    isDelta02,
    Physical02,
    type Stream02,
    StreamFamily02,
    StrLayout02,
} from "./streamDecoder.ts";
import {
    encodeBoolStream02,
    encodeF32Stream02,
    encodeF64Stream02,
    encodeStream02,
    encodeStrStream02,
    encodeU32Stream02,
    encodeU64Stream02,
    encodeU8Stream02,
} from "./streamEncoder.ts";
import { checkCodes02, checkStrings02 } from "./valuesDecoder.ts";

const MAX_VARINT32_BYTES = 5;

const textEncoder = new TextEncoder();
/** Matches only a lone surrogate, since the `u` flag reads a surrogate pair as one code point. */
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

/** Hands out the encodings of a column's integer streams in stored order, and `VarInt` past the last one. */
export type NextPhysical02 = () => IntEncoding02;

export function createNextPhysical02(encoding: ColumnEncoding02 = []): NextPhysical02 {
    let next = 0;
    return () => encoding[next++] ?? Physical02.VarInt;
}

/**
 * Writes the streams that hold `column`'s `count` values. The inverse of `decodeValues02`.
 * The leading stream carries the count unless `countImplied` is set.
 */
export function encodeValues02(
    column: Values02<LeafDataType02>,
    nextPhysical: NextPhysical02,
    count: number,
    countImplied: boolean,
    what: string,
): Uint8Array {
    checkValueCount02(countValues(column), count, what);
    const impliedCount = countImplied ? count : null;
    return column.type === DataType02.String
        ? encodeStrings(column.values, nextPhysical, impliedCount, what)
        : encodeStream02(encodeScalarStream(column, nextPhysical), dataStreamFamily02(column.type), impliedCount);
}

export function checkValueCount02(valueCount: number, count: number, what: string): void {
    if (valueCount !== count) {
        throw new Error(`The values of ${what} number ${valueCount}, but its presence implies ${count}`);
    }
}

function countValues(column: Values02<LeafDataType02>): number {
    switch (column.type) {
        case DataType02.Bool:
            return column.values.size();
        case DataType02.String:
            return (column.values.codes ?? column.values.lengths).length;
        default:
            return column.values.length;
    }
}

/** Whether `encoding` zigzag-encodes the differences of signed values rather than the values. */
function isDelta(encoding: IntEncoding02): boolean {
    return typeof encoding === "object" && isDelta02(encoding.logical);
}

/** Encodes scalar values as their single data stream, with signed ones zigzag-encoded unless they are Delta-encoded. */
function encodeScalarStream(column: Values02<ScalarDataType02>, nextPhysical: NextPhysical02): Stream02 {
    switch (column.type) {
        case DataType02.Id:
        case DataType02.UInt32:
            return encodeU32Stream02(column.values, nextPhysical());
        case DataType02.Int32: {
            const encoding = nextPhysical();
            const values = column.values;
            const words = isDelta(encoding)
                ? new Uint32Array(values.buffer, values.byteOffset, values.length)
                : encodeZigZagInt32(values);
            return encodeU32Stream02(words, encoding);
        }
        case DataType02.LongId:
        case DataType02.UInt64:
            return encodeU64Stream02(column.values, nextPhysical());
        case DataType02.Int64: {
            const encoding = nextPhysical();
            const values = column.values;
            const words = isDelta(encoding)
                ? new BigUint64Array(values.buffer, values.byteOffset, values.length)
                : encodeZigZagInt64(values);
            return encodeU64Stream02(words, encoding);
        }
        case DataType02.UInt8:
            return encodeU8Stream02(column.values, nextPhysical());
        case DataType02.Int8: {
            const encoding = nextPhysical();
            const values = column.values;
            const words = isDelta(encoding)
                ? new Uint8Array(values.buffer, values.byteOffset, values.length)
                : Uint8Array.from(values, encodeZigZagInt32Value);
            return encodeU8Stream02(words, encoding);
        }
        case DataType02.Bool:
            return encodeBoolStream02(column.values);
        case DataType02.Float:
            return encodeF32Stream02(column.values);
        case DataType02.Double:
            return encodeF64Stream02(column.values);
    }
}

/** Writes a string stream set, in the layout that the codes and symbol table of the strings call for. */
function encodeStrings(
    { codes, ...entries }: Strings02,
    nextPhysical: NextPhysical02,
    impliedCount: number | null,
    what: string,
): Uint8Array {
    const isFsst = entries.symbolTable !== undefined;
    if (codes === undefined) {
        const layout = isFsst ? StrLayout02.Fsst : StrLayout02.Plain;
        const leading = { layout, ...encodeU32Stream02(entries.lengths, nextPhysical()) };
        return concatenateBuffers(encodeStrStream02(leading, impliedCount), encodeBlob(entries, nextPhysical, what));
    }
    const layout = isFsst ? StrLayout02.FsstDict : StrLayout02.Dict;
    return concatenateBuffers(
        encodeCodes02(codes, entries.lengths.length, layout, nextPhysical, impliedCount, what),
        encodeEntries02(entries, nextPhysical, `the dictionary of ${what}`),
    );
}

/** Writes the codes of strings in a dictionary of `entryCount` entries. The inverse of `decodeSharedCodes02`. */
export function encodeCodes02(
    codes: Uint32Array,
    entryCount: number,
    layout: StrLayout02,
    nextPhysical: NextPhysical02,
    impliedCount: number | null,
    what: string,
): Uint8Array {
    checkCodes02(codes, entryCount, what);
    const stream = { layout, ...encodeU32Stream02(codes, nextPhysical()) };
    return encodeStrStream02(stream, impliedCount);
}

/** Writes the entries of a dictionary. The inverse of `decodeSharedEntries02`. */
export function encodeEntries02(
    entries: Omit<Strings02, "codes">,
    nextPhysical: NextPhysical02,
    what: string,
): Uint8Array {
    return concatenateBuffers(
        // The dictionary's size is not implied, so its count is always written, as the Rust encoder does.
        encodeStream02(encodeU32Stream02(entries.lengths, nextPhysical()), StreamFamily02.Int32, null),
        encodeBlob(entries, nextPhysical, what),
    );
}

/** Writes the streams after the lengths of strings: a raw blob, or a symbol table and the corpus it compresses. */
function encodeBlob(
    { lengths, bytes, symbolTable }: Omit<Strings02, "codes">,
    nextPhysical: NextPhysical02,
    what: string,
): Uint8Array {
    const end = checkStrings02(lengths, bytes, what);
    if (end !== bytes.length) {
        throw new Error(`The lengths of ${what} cover ${end} of its ${bytes.length} bytes of strings`);
    }
    if (symbolTable === undefined) {
        return encodeStream02(encodeU8Stream02(bytes), StreamFamily02.Bytes, null);
    }
    checkSymbolTable(symbolTable.bytes, symbolTable.lengths);
    const corpus = encodeFsst(symbolTable.bytes, symbolTable.lengths, bytes);
    return concatenateBuffers(
        encodeStream02(encodeU32Stream02(symbolTable.lengths, nextPhysical()), StreamFamily02.Int32, null),
        encodeStream02(encodeU8Stream02(symbolTable.bytes), StreamFamily02.Bytes, null),
        encodeStream02(encodeU8Stream02(corpus), StreamFamily02.Bytes, null),
    );
}

/** Writes a name field: a varint byte length, then the name as UTF-8. The inverse of `readName02`. */
export function encodeName02(name: string): Uint8Array {
    // TextEncoder writes lone surrogates as U+FFFD, so two different names could end up the same in the tile.
    if (LONE_SURROGATE.test(name)) {
        throw new Error(`Name "${name}" is not well-formed Unicode, so it has no UTF-8 form`);
    }
    const bytes = textEncoder.encode(name);
    const field = new Uint8Array(MAX_VARINT32_BYTES + bytes.length);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(bytes.length, field, offset);
    field.set(bytes, offset.get());
    return field.subarray(0, offset.get() + bytes.length);
}
