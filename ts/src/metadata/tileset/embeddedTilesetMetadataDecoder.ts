import type IntWrapper from "../../decoding/intWrapper.ts";
import { decodeVarintInt32 } from "../../decoding/integerDecodingUtils.ts";
import type { Column, FeatureTableSchema, Field, TileSetMetadata } from "./tilesetMetadata.ts";
import { ColumnTypeCode, columnTypeHasChildren, columnTypeHasName, decodeColumnType } from "./typeMap.ts";

const textDecoder = new TextDecoder("utf-8", { ignoreBOM: true });

const SUPPORTED_COLUMN_TYPES = "0-3(ID), 4(GEOMETRY), 10-29(scalars), 30(STRUCT), 31(MAP)";
const SUPPORTED_FIELD_TYPES = "10-29(scalars), 30(STRUCT), 31(MAP)";

/**
 * Decodes a length-prefixed UTF-8 string.
 * Layout: [len: varint32][bytes: len]
 */
function decodeString(src: Uint8Array, offset: IntWrapper): string {
    const length = decodeVarintInt32(src, offset, 1)[0];
    if (length === 0) {
        return "";
    }
    const start = offset.get();
    const end = start + length;
    const view = src.subarray(start, end);
    offset.add(length);
    return textDecoder.decode(view);
}

/**
 * Converts a Column to a Field.
 * Used when decoding Field metadata which has the same format as Column.
 */
function columnToField(column: Column): Field {
    const name = column.name;
    const nullable = column.nullable;
    return column.type === "scalarType"
        ? { type: "scalarField", scalarField: column.scalarType, name, nullable }
        : { type: "complexField", complexField: column.complexType, name, nullable };
}

/**
 * Decodes a Field used as part of complex types (STRUCT children).
 */
export function decodeField(src: Uint8Array, offset: IntWrapper): Field {
    const typeCode = decodeVarintInt32(src, offset, 1)[0] >>> 0;

    const base = typeCode >= ColumnTypeCode.SCALAR_BASE ? decodeColumnType(typeCode) : null;
    if (!base) {
        throw new Error(`Unsupported field type code ${typeCode}. Supported: ${SUPPORTED_FIELD_TYPES}`);
    }

    // Field type codes (10-30) always carry an explicit name.
    const column: Column = { ...base, name: decodeString(src, offset) };

    if (column.type === "complexType" && columnTypeHasChildren(typeCode)) {
        const complexCol = column.complexType;
        const childCount = decodeVarintInt32(src, offset, 1)[0] >>> 0;
        complexCol.children = new Array(childCount);
        for (let i = 0; i < childCount; i++) {
            complexCol.children[i] = decodeField(src, offset);
        }
    }

    return columnToField(column);
}

/**
 * The typeCode encodes the column type, nullable flag, and whether it has name/children.
 */
function decodeColumn(src: Uint8Array, offset: IntWrapper): Column {
    const typeCode = decodeVarintInt32(src, offset, 1)[0] >>> 0;
    const base = decodeColumnType(typeCode);

    if (!base) {
        throw new Error(`Unsupported column type code ${typeCode}. Supported: ${SUPPORTED_COLUMN_TYPES}`);
    }

    let name: string;
    if (columnTypeHasName(typeCode)) {
        name = decodeString(src, offset);
    } else if (typeCode < ColumnTypeCode.GEOMETRY) {
        name = "id";
    } else if (typeCode === ColumnTypeCode.GEOMETRY) {
        name = "geometry";
    } else {
        throw new Error(`Unsupported column type code ${typeCode}. Supported: ${SUPPORTED_COLUMN_TYPES}`);
    }

    const column: Column = { ...base, name };

    if (column.type === "complexType" && columnTypeHasChildren(typeCode)) {
        const childCount = decodeVarintInt32(src, offset, 1)[0] >>> 0;
        const complexCol = column.complexType;
        complexCol.children = new Array(childCount);
        for (let i = 0; i < childCount; i++) {
            complexCol.children[i] = decodeField(src, offset);
        }
    }

    return column;
}

/**
 * Top-level decoder for embedded tileset metadata.
 * Reads exactly ONE FeatureTableSchema from the stream.
 *
 * @param bytes The byte array containing the metadata
 * @param offset The current offset in the byte array (will be advanced)
 */
export function decodeEmbeddedTileSetMetadata(bytes: Uint8Array, offset: IntWrapper): [TileSetMetadata, number] {
    const meta = {} as TileSetMetadata;
    meta.featureTables = [];

    const table = {} as FeatureTableSchema;
    table.name = decodeString(bytes, offset);
    if (table.name.length === 0) {
        throw new Error("Missing layer name");
    }
    const extent = decodeVarintInt32(bytes, offset, 1)[0] >>> 0;

    const columnCount = decodeVarintInt32(bytes, offset, 1)[0] >>> 0;
    table.columns = new Array(columnCount);
    for (let j = 0; j < columnCount; j++) {
        table.columns[j] = decodeColumn(bytes, offset);
    }

    meta.featureTables.push(table);

    return [meta, extent];
}
