import { encodeVarintInt32Value } from "../codecs/varint.ts";
import { encodeZigZagInt32 } from "../codecs/zigZag.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { type Column02, type ColumnEncoding02, DataType02 } from "./columns.ts";
import { Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";

const MAX_VARINT32_BYTES = 5;

const textEncoder = new TextEncoder();
/** Matches only a lone surrogate, since the `u` flag reads a surrogate pair as one code point. */
const LONE_SURROGATE = /[\uD800-\uDFFF]/u;

/**
 * Writes the column section of a v2 layer body without m-values.
 * `encodings[i]` is the physical encoding of column `i`'s data stream, `VarInt` if missing.
 * Value counts are always left implied.
 */
export function encodeColumns02(
    columns: readonly Column02[],
    encodings: readonly ColumnEncoding02[],
    featureCount: number,
): Uint8Array {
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
            // TextEncoder writes lone surrogates as U+FFFD, so two different names could end up the same in the tile.
            if (LONE_SURROGATE.test(column.name)) {
                throw new Error(`Column name "${column.name}" is not well-formed Unicode, so it has no UTF-8 form`);
            }
            if (names.has(column.name)) {
                throw new Error(`Column name "${column.name}" is already used by an earlier column`);
            }
            names.add(column.name);
        }

        // Every feature has a value: presence nibble 0, and no presence field.
        if (column.values.length !== featureCount) {
            throw new Error(
                `A column holds one value per present feature, ${featureCount}, not ${column.values.length}`,
            );
        }

        const name = column.type === DataType02.Id ? null : textEncoder.encode(column.name);
        const head = new Uint8Array(1 + MAX_VARINT32_BYTES + (name?.length ?? 0));
        const offset = new IntWrapper(0);
        head[offset.increment()] = column.type;
        if (name !== null) {
            encodeVarintInt32Value(name.length, head, offset);
            head.set(name, offset.get());
            offset.add(name.length);
        }
        const physical = encodings[i]?.physical ?? Physical02.VarInt;
        parts.push(
            head.subarray(0, offset.get()),
            encodeStream02(encodeU32Stream02(words, physical), StreamFamily02.Int32, featureCount),
        );
    }

    const columnCountField = new Uint8Array(MAX_VARINT32_BYTES);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(columns.length, columnCountField, offset);
    return concatenateBuffers(columnCountField.subarray(0, offset.get()), ...parts);
}

/** The data stream's words, with signed values zigzag-encoded. */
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
