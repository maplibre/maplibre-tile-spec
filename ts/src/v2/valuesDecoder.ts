import { checkFsstCodes, checkSymbolTable, decodeFsst } from "../codecs/fsst/fsstDecoder.ts";
import { readVarint02 } from "../codecs/varint.ts";
import { decodeZigZagInt32, decodeZigZagInt32Value, decodeZigZagInt64 } from "../codecs/zigZag.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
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
    decodeBoolValues02,
    decodeF32Stream02,
    decodeF64Stream02,
    decodeStream02,
    decodeStreamHeader02,
    decodeStreamPayload02,
    decodeStrStream02,
    decodeU32Stream02,
    decodeU64Stream02,
    decodeU8Stream02,
    isDelta02,
    Logical02,
    type PendingStream02,
    type Stream02,
    StreamFamily02,
    StrLayout02,
} from "./streamDecoder.ts";

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * Reads the streams that hold `count` values of `type` and moves `offset` past them.
 * `countImplied` is `false` at or below a list or map, where the leading stream must carry the count itself.
 * `what` names the holder of the values in errors, and `encoding` gets the encoding of each integer stream.
 */
export function decodeValues02(
    data: Uint8Array,
    offset: IntWrapper,
    type: LeafDataType02,
    count: number,
    countImplied: boolean,
    what: string,
    encoding: ColumnEncoding02,
): Values02<LeafDataType02> {
    return type === DataType02.String
        ? { type, values: decodeStrings02(data, offset, count, countImplied, what, encoding) }
        : decodeScalars(data, offset, type, count, countImplied, what, encoding);
}

/** Reads one data stream, checking its count before its payload and zigzag-decoding the signed types. */
function decodeScalars(
    data: Uint8Array,
    offset: IntWrapper,
    type: ScalarDataType02,
    count: number,
    countImplied: boolean,
    what: string,
    encoding: ColumnEncoding02,
): Values02<ScalarDataType02> {
    const family = dataStreamFamily02(type);
    const pending = decodeCountedHeader02(data, offset, family, count, countImplied, `data stream of ${what}`);
    if (type === DataType02.Bool) {
        // A Bool payload has no byte length, so it is decoded in the walk that finds its end.
        return { type, values: decodeBoolValues02(data, offset, pending) };
    }
    const stream = decodeStreamPayload02(data, offset, pending);
    switch (type) {
        case DataType02.Id:
        case DataType02.UInt32:
            return { type, values: decodeAndRecordU32(stream, encoding) };
        case DataType02.Int32: {
            const words = decodeAndRecordU32(stream, encoding);
            return { type, values: isDelta(stream) ? new Int32Array(words.buffer) : decodeZigZagInt32(words) };
        }
        case DataType02.UInt8:
            return { type, values: decodeAndRecordU8(stream, encoding) };
        case DataType02.Int8: {
            const words = decodeAndRecordU8(stream, encoding);
            // A byte zigzag-decodes to -128..=127, so every value fits.
            const values = isDelta(stream)
                ? new Int8Array(words.buffer)
                : Int8Array.from(words, decodeZigZagInt32Value);
            return { type, values };
        }
        case DataType02.LongId:
        case DataType02.UInt64:
            return { type, values: decodeAndRecordU64(stream, encoding) };
        case DataType02.Int64: {
            const words = decodeAndRecordU64(stream, encoding);
            return { type, values: isDelta(stream) ? new BigInt64Array(words.buffer) : decodeZigZagInt64(words) };
        }
        case DataType02.Float:
            return { type, values: decodeF32Stream02(stream) };
        case DataType02.Double:
            return { type, values: decodeF64Stream02(stream) };
    }
}

/** Reads the lengths stream of `count` lists or maps, which must carry its count. */
export function decodeLengths02(
    data: Uint8Array,
    offset: IntWrapper,
    count: number,
    what: string,
    encoding: ColumnEncoding02,
): Uint32Array {
    const streamName = `lengths stream of ${what}`;
    const pending = decodeCountedHeader02(data, offset, StreamFamily02.Int32, count, false, streamName);
    return decodeAndRecordU32(decodeStreamPayload02(data, offset, pending), encoding);
}

/** Reads a stream header and checks its count, so that nothing is allocated or walked for the count a tile claims. */
export function decodeCountedHeader02(
    data: Uint8Array,
    offset: IntWrapper,
    family: StreamFamily02,
    count: number,
    countImplied: boolean,
    streamName: string,
    source?: string,
): PendingStream02 {
    const pending = decodeStreamHeader02(data, offset, family, countImplied ? count : null);
    checkCount(pending.header.numValues, count, streamName, source);
    return pending;
}

function checkCount(numValues: number, count: number, streamName: string, source = "its presence implies"): void {
    if (numValues !== count) {
        throw new Error(`The v2 ${streamName} has an explicit count of ${numValues}, but ${source} ${count}`);
    }
}

/** Decodes an `Int32` stream and adds its encoding to `encoding`. */
export function decodeAndRecordU32(stream: Stream02, encoding: ColumnEncoding02): Uint32Array {
    const words = decodeU32Stream02(stream);
    recordEncoding(stream, encoding);
    return words;
}

/** Decodes an `Int8` stream and adds its encoding to `encoding`. */
function decodeAndRecordU8(stream: Stream02, encoding: ColumnEncoding02): Uint8Array {
    const words = decodeU8Stream02(stream);
    recordEncoding(stream, encoding);
    return words;
}

/** Decodes an `Int64` stream and adds its encoding to `encoding`. */
function decodeAndRecordU64(stream: Stream02, encoding: ColumnEncoding02): BigUint64Array {
    const words = decodeU64Stream02(stream);
    recordEncoding(stream, encoding);
    return words;
}

function isDelta({ header }: Stream02): boolean {
    return isDelta02(header.logical);
}

/** Adds the encoding of an integer stream that was decoded to `encoding`. */
function recordEncoding({ header }: Stream02, encoding: ColumnEncoding02): void {
    switch (header.logical) {
        case Logical02.None:
            encoding.push(header.physical);
            break;
        case Logical02.Delta:
            encoding.push({ logical: header.logical, physical: header.physical });
            break;
        case Logical02.Rle:
        case Logical02.DeltaRle:
            encoding.push({ logical: header.logical });
            break;
    }
}

/**
 * Reads the stream set of `count` strings.
 * A front-coded blob is not supported yet.
 */
export function decodeStrings02(
    data: Uint8Array,
    offset: IntWrapper,
    count: number,
    countImplied: boolean,
    what: string,
    encoding: ColumnEncoding02,
): Strings02 {
    const leading = decodeStrStream02(data, offset, countImplied ? count : null);
    const { layout } = leading;
    const isFsst = layout === StrLayout02.Fsst || layout === StrLayout02.FsstDict;
    if (layout === StrLayout02.Plain || layout === StrLayout02.Fsst) {
        // Front coding stores two lengths per string, so it must be ruled out before the count is checked.
        const blob = readBlob(data, offset, isFsst, count);
        checkCount(leading.header.numValues, count, `lengths stream of ${what}`);
        return { codes: undefined, ...decodeStringsInBlob(leading, blob, what, encoding) };
    }
    checkCount(leading.header.numValues, count, `codes stream of ${what}`);
    const lengths = decodeStream02(data, offset, StreamFamily02.Int32, count);
    const blob = readBlob(data, offset, isFsst, count);
    const codes = decodeAndRecordU32(leading, encoding);
    const entries = decodeStringsInBlob(lengths, blob, `the dictionary of ${what}`, encoding);
    checkCodes02(codes, entries.lengths.length, what);
    return { codes, ...entries };
}

/**
 * Reads the entries of a shared dictionary.
 * Nothing implies how many there are, so their lengths stream must carry its count.
 */
export function decodeSharedEntries02(
    data: Uint8Array,
    offset: IntWrapper,
    isFsst: boolean,
    what: string,
    encoding: ColumnEncoding02,
): Omit<Strings02, "codes"> {
    const lengths = decodeStream02(data, offset, StreamFamily02.Int32, null);
    return decodeStringsInBlob(lengths, readBlob(data, offset, isFsst, null), what, encoding);
}

/** Reads the codes of `count` strings in a shared dictionary of `entryCount` entries. */
export function decodeSharedCodes02(
    data: Uint8Array,
    offset: IntWrapper,
    count: number,
    entryCount: number,
    what: string,
    encoding: ColumnEncoding02,
): Uint32Array {
    const stream = decodeStrStream02(data, offset, count);
    if (stream.layout !== StrLayout02.Dict) {
        throw new Error(`The v2 codes stream of ${what} has the ${StrLayout02[stream.layout]} string layout, not Dict`);
    }
    checkCount(stream.header.numValues, count, `codes stream of ${what}`);
    const codes = decodeAndRecordU32(stream, encoding);
    checkCodes02(codes, entryCount, what);
    return codes;
}

/** The bytes of strings as stored, with the symbol table they are compressed with, if they are. */
type Blob02 = {
    payload: Uint8Array;
    symbols: { lengths: Stream02; bytes: Uint8Array } | undefined;
};

/** Reads the streams after the lengths of strings. `impliedCount` is that of the symbol lengths. */
function readBlob(data: Uint8Array, offset: IntWrapper, isFsst: boolean, impliedCount: number | null): Blob02 {
    if (!isFsst) {
        return { payload: decodeRawBlob(data, offset), symbols: undefined };
    }
    const lengths = decodeStream02(data, offset, StreamFamily02.Int32, impliedCount);
    const bytes = decodeRawBlob(data, offset);
    return { payload: decodeRawBlob(data, offset), symbols: { lengths, bytes } };
}

/** Reads a byte blob that is not front-coded. */
function decodeRawBlob(data: Uint8Array, offset: IntWrapper): Uint8Array {
    const { header, payload } = decodeStream02(data, offset, StreamFamily02.Bytes, null);
    if (header.logical !== Logical02.None) {
        throw new Error(`A ${Logical02[header.logical]} v2 Values blob is not supported yet`);
    }
    return payload;
}

/** Decodes the lengths of the strings in `blob`, and expands them if they are compressed. */
function decodeStringsInBlob(
    lengthsStream: Stream02,
    { payload, symbols }: Blob02,
    what: string,
    encoding: ColumnEncoding02,
): Omit<Strings02, "codes"> {
    const lengths = decodeAndRecordU32(lengthsStream, encoding);
    // Bytes past the last string are allowed, so they are dropped here, after being checked as UTF-8.
    if (symbols === undefined) {
        return { lengths, bytes: payload.subarray(0, checkStrings02(lengths, payload, what)) };
    }
    const symbolTable = { lengths: decodeAndRecordU32(symbols.lengths, encoding), bytes: symbols.bytes };
    checkSymbolTable(symbolTable.bytes, symbolTable.lengths);
    checkFsstCodes(payload, symbolTable.lengths.length);
    const expanded = decodeFsst(symbolTable.bytes, symbolTable.lengths, payload);
    return { lengths, bytes: expanded.subarray(0, checkStrings02(lengths, expanded, what)), symbolTable };
}

/** Throws unless every code names one of the `entryCount` dictionary entries. */
export function checkCodes02(codes: Uint32Array, entryCount: number, what: string): void {
    for (let i = 0; i < codes.length; i++) {
        if (codes[i] >= entryCount) {
            throw new Error(`Code ${i} of ${what} is ${codes[i]}, but its dictionary has ${entryCount} entries`);
        }
    }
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

/** Reads the name field of `owner`: a varint byte length, then that many bytes of UTF-8. */
export function readName02(data: Uint8Array, offset: IntWrapper, owner: string): string {
    const length = readVarint02(data, offset, `${owner} name length`);
    const start = offset.get();
    const end = start + length;
    if (end > data.length) {
        throw new Error(`The v2 name of ${owner} overruns the data: ${end} > ${data.length}`);
    }
    offset.set(end);
    return decodeName02(data.subarray(start, end), `name of ${owner}`);
}

/** Decodes the bytes of a layer or column name, which must be valid UTF-8. */
export function decodeName02(bytes: Uint8Array, what: string): string {
    try {
        return strictUtf8.decode(bytes);
    } catch {
        throw new Error(`The v2 ${what} is not valid UTF-8`);
    }
}

/** Counts the set bits, without any padding past the vector's size. */
export function countPresent02(bits: BitVector): number {
    let count = 0;
    for (let i = 0; i < bits.size(); i++) {
        if (bits.get(i)) {
            count++;
        }
    }
    return count;
}
