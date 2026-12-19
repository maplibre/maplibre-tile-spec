import { encodeVarintInt32Value } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { type Column02, type ColumnEncoding02, DataType02 } from "./columns.ts";
import { Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";

const MAX_VARINT32_BYTES = 5;

/**
 * Writes the attribute-column section of a v2 layer body without m-values: `column_count` as a plain varint,
 * then each column.
 *
 * `encodings[i]` gives the physical encoding of column `i`'s data stream, `VarInt` where the entry is missing.
 * Each data stream leaves its value count implied by the column's presence.
 *
 * It rejects what the decoder would: a second id column, an id with a name,
 * and values whose count does not match the column's presence.
 */
export function encodeColumns02(
    columns: readonly Column02[],
    encodings: readonly ColumnEncoding02[],
    featureCount: number,
): Uint8Array {
    let hasId = false;
    const parts: Uint8Array[] = [];
    for (const [i, column] of columns.entries()) {
        // First, since it also rejects a data type this encoder cannot write.
        const words = wordsOf(column);
        if (column.type === DataType02.Id) {
            if (hasId) {
                throw new Error("A v2 layer holds at most one id column");
            }
            if (column.name !== "") {
                throw new Error(`An id column has no name field, so its name must be empty, not "${column.name}"`);
            }
            hasId = true;
        }

        // Every feature has a value, so the presence nibble is 0 and no presence field follows.
        if (column.values.length !== featureCount) {
            throw new Error(
                `A column holds one value per present feature, ${featureCount}, not ${column.values.length}`,
            );
        }

        // An id has no name field, so the type byte is all that comes before its data stream.
        const head = Uint8Array.of(column.type);
        const physical = encodings[i]?.physical ?? Physical02.VarInt;
        parts.push(head, encodeStream02(encodeU32Stream02(words, physical), StreamFamily02.Int32, featureCount));
    }

    const columnCountField = new Uint8Array(MAX_VARINT32_BYTES);
    const offset = new IntWrapper(0);
    encodeVarintInt32Value(columns.length, columnCountField, offset);
    return concatenateBuffers(columnCountField.subarray(0, offset.get()), ...parts);
}

/** The words of a column's data stream: an id's values as they are. */
function wordsOf(column: Column02): Uint32Array {
    switch (column.type) {
        case DataType02.Id:
            return column.values;
        default: {
            const type = (column as { type: number }).type;
            throw new Error(`v2 cannot encode ${DataType02[type] ?? type} columns yet: it writes only ids`);
        }
    }
}
