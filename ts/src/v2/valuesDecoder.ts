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
    Logical02,
    type PendingStream02,
    type Physical02,
    type Stream02,
    StreamFamily02,
    StrLayout02,
} from "./streamDecoder.ts";

const strictUtf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

/**
 * Reads the streams that hold `count` values of `type` and moves `offset` past them.
 * `countImplied` is `false` at or below a list or map, where the leading stream must carry the count itself.
 * `what` names the holder of the values in errors, and `encoding` gets the physical encoding of each `Int32` and `Int64` stream.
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
        case DataType02.Int32:
            return { type, values: decodeZigZagInt32(decodeAndRecordU32(stream, encoding)) };
        case DataType02.UInt8:
            return { type, values: decodeU8Stream02(stream) };
        case DataType02.Int8:
            // A byte zigzag-decodes to -128..=127, so every value fits.
            return { type, values: Int8Array.from(decodeU8Stream02(stream), decodeZigZagInt32Value) };
        case DataType02.LongId:
        case DataType02.UInt64:
            return { type, values: decodeAndRecordU64(stream, encoding) };
        case DataType02.Int64:
            return { type, values: decodeZigZagInt64(decodeAndRecordU64(stream, encoding)) };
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
    source = "its presence implies",
): PendingStream02 {
    const pending = decodeStreamHeader02(data, offset, family, countImplied ? count : null);
    const { numValues } = pending.header;
    if (numValues !== count) {
        throw new Error(`The v2 ${streamName} has an explicit count of ${numValues}, but ${source} ${count}`);
    }
    return pending;
}

/** Decodes an `Int32` stream and adds its physical encoding to `encoding`. */
export function decodeAndRecordU32(stream: Stream02, encoding: Physical02[]): Uint32Array {
    const words = decodeU32Stream02(stream);
    recordPhysical(stream, encoding);
    return words;
}

/** Decodes an `Int64` stream and adds its physical encoding to `encoding`. */
function decodeAndRecordU64(stream: Stream02, encoding: ColumnEncoding02): BigUint64Array {
    const words = decodeU64Stream02(stream);
    recordPhysical(stream, encoding);
    return words;
}

function recordPhysical({ header }: Stream02, encoding: ColumnEncoding02): void {
    // Always true, since only logical None decodes so far, and its header has the field.
    if ("physical" in header) {
        encoding.push(header.physical);
    }
}

/**
 * Reads the stream set of `count` strings.
 * Only the Plain layout over a raw Values blob is supported so far.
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
    if (header.numValues !== count) {
        throw new Error(
            `The v2 lengths stream of ${what} has an explicit count of ${header.numValues}, but its presence implies ${count}`,
        );
    }
    const lengths = decodeAndRecordU32(leading, encoding);
    // Bytes past the last string are allowed, so they are dropped here, after being checked as UTF-8.
    const end = checkStrings02(lengths, blob.payload, what);
    return { lengths, bytes: blob.payload.subarray(0, end) };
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
