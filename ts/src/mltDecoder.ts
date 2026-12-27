import FeatureTable from "./vector/featureTable.ts";
import { type Column, ScalarType } from "./metadata/tileset/tilesetMetadata.ts";
import IntWrapper from "./decoding/intWrapper.ts";
import { decodeStreamMetadata, type RleEncodedStreamMetadata } from "./metadata/tile/streamMetadataDecoder.ts";
import { VectorType } from "./vector/vectorType.ts";
import { Int32FlatVector } from "./vector/flat/int32FlatVector.ts";
import BitVector from "./vector/flat/bitVector.ts";
import {
    decodeUnsignedConstInt32Stream,
    decodeUnsignedConstInt64Stream,
    decodeUnsignedInt64AsFloat64Stream,
    decodeUnsignedInt32Stream,
    decodeUnsignedInt64Stream,
    decodeSequenceInt32Stream,
    decodeSequenceInt64Stream,
    getVectorType,
} from "./decoding/integerStreamDecoder.ts";
import { Int32SequenceVector } from "./vector/sequence/int32SequenceVector.ts";
import { Int64FlatVector } from "./vector/flat/int64FlatVector.ts";
import { Int64SequenceVector } from "./vector/sequence/int64SequenceVector.ts";
import type { IdVector } from "./vector/idVector.ts";
import { decodeGeometryColumn } from "./decoding/geometryDecoder.ts";
import { decodePropertyColumn } from "./decoding/propertyDecoder.ts";
import { Int32ConstVector } from "./vector/constant/int32ConstVector.ts";
import { Int64ConstVector } from "./vector/constant/int64ConstVector.ts";
import type GeometryScaling from "./decoding/geometryScaling.ts";
import { decodeBooleanRle, decodeString } from "./decoding/decodingUtils.ts";
import { DoubleFlatVector } from "./vector/flat/doubleFlatVector.ts";
import { decodeEmbeddedTileSetMetadata } from "./metadata/tileset/embeddedTilesetMetadataDecoder.ts";
import { hasStreamCount, isGeometryColumn, isLogicalIdColumn } from "./metadata/tileset/typeMap.ts";
import type { StreamMetadata } from "./metadata/tile/streamMetadataDecoder.ts";
import type { GeometryVector } from "./vector/geometry/geometryVector.ts";
import type Vector from "./vector/vector.ts";
import type { GpuVector } from "./vector/geometry/gpuVector.ts";
import { decodeVarintInt32 } from "./codecs/varint.ts";

type BlockPrefix = {
    prefixStart: number;
    blockEnd: number;
    tag: number;
};

function readVarint(tile: Uint8Array, offset: IntWrapper): number {
    return decodeVarintInt32(tile, offset, 1)[0] >>> 0;
}

/** Reads a block's length varint and tag, and checks that the block ends inside the tile. */
function readBlockPrefix(tile: Uint8Array, offset: IntWrapper): BlockPrefix {
    const prefixStart = offset.get();
    const blockLength = readVarint(tile, offset);
    const blockEnd = offset.get() + blockLength;
    if (blockEnd > tile.length) {
        throw new Error(`Block overruns tile: ${blockEnd} > ${tile.length}`);
    }
    const tag = readVarint(tile, offset);
    return { prefixStart, blockEnd, tag };
}

/** One layer block of a tile, located by {@link scanLayerBlocks} but not decoded. */
export interface LayerBlock {
    /** The layer name, the first field of the block's embedded metadata. */
    name: string;
    /** The block including its length varint, so `decodeTile` reads it as a tile with one layer. */
    bytes: Uint8Array;
}

/** Locates the layer blocks of a tile and reads their names, without decoding any column. */
export function scanLayerBlocks(tile: Uint8Array): LayerBlock[] {
    const layerBlocks: LayerBlock[] = [];
    const offset = new IntWrapper(0);

    while (offset.get() < tile.length) {
        const { prefixStart, blockEnd, tag } = readBlockPrefix(tile, offset);
        if (tag === 1) {
            const nameByteLength = readVarint(tile, offset);
            const nameStart = offset.get();
            const name = decodeString(tile, nameStart, nameStart + nameByteLength);
            layerBlocks.push({ name, bytes: tile.subarray(prefixStart, blockEnd) });
        }
        offset.set(blockEnd);
    }

    return layerBlocks;
}

/**
 * Decodes a tile with embedded metadata (Tag 0x01 format).
 * This is the primary decoder function for MLT tiles.
 *
 * @param tile The tile data to decode (will be decompressed if gzip-compressed)
 * @param geometryScaling Optional geometry scaling parameters
 * @param idWithinMaxSafeInteger If true, limits ID values to JavaScript safe integer range (53 bits)
 * @param integersAsNumbers If true, features give 64-bit integer property values, nested ones included, as numbers
 * rather than bigints. Values beyond the safe integer range lose precision.
 */
export default function decodeTile(
    tile: Uint8Array,
    geometryScaling?: GeometryScaling,
    idWithinMaxSafeInteger = true,
    integersAsNumbers = false,
): FeatureTable[] {
    const offset = new IntWrapper(0);
    const featureTables: FeatureTable[] = [];

    while (offset.get() < tile.length) {
        const { blockEnd, tag } = readBlockPrefix(tile, offset);
        if (tag !== 1) {
            // Skip other block types, including v2 layers (tag 0x02), which this decoder cannot read yet
            offset.set(blockEnd);
            continue;
        }

        const [metadata, extent] = decodeEmbeddedTileSetMetadata(tile, offset);
        const featureTableMetadata = metadata.featureTables[0];

        let idVector: IdVector | null = null;
        let geometryVector: GeometryVector | GpuVector | null = null;
        const propertyVectors: Vector[] = [];
        let numFeatures = 0;

        for (const columnMetadata of featureTableMetadata.columns) {
            const columnName = columnMetadata.name;

            if (isLogicalIdColumn(columnMetadata)) {
                let nullabilityBuffer = null;
                // Check column metadata nullable flag, not numStreams (ID columns don't have stream count)
                if (columnMetadata.nullable) {
                    const presentStreamMetadata = decodeStreamMetadata(tile, offset);
                    const streamDataStart = offset.get();
                    const values = decodeBooleanRle(
                        tile,
                        presentStreamMetadata.numValues,
                        presentStreamMetadata.byteLength,
                        offset,
                    );
                    offset.set(streamDataStart + presentStreamMetadata.byteLength);
                    nullabilityBuffer = new BitVector(values, presentStreamMetadata.numValues);
                }

                const idDataStreamMetadata = decodeStreamMetadata(tile, offset);
                // decompressedCount is the count WITHOUT nulls, but we may have nulls
                numFeatures = nullabilityBuffer ? nullabilityBuffer.size() : idDataStreamMetadata.decompressedCount;

                idVector = decodeIdColumn(
                    tile,
                    columnMetadata,
                    offset,
                    columnName,
                    idDataStreamMetadata,
                    nullabilityBuffer ?? numFeatures,
                    idWithinMaxSafeInteger,
                );
            } else if (isGeometryColumn(columnMetadata)) {
                const numStreams = decodeVarintInt32(tile, offset, 1)[0];

                // If no ID column, get numFeatures from geometry type stream metadata
                if (numFeatures === 0) {
                    const savedOffset = offset.get();
                    const geometryTypeMetadata = decodeStreamMetadata(tile, offset);
                    numFeatures = geometryTypeMetadata.decompressedCount;
                    offset.set(savedOffset); // Reset to re-read in decodeGeometryColumn
                }

                if (geometryScaling) {
                    geometryScaling.scale = geometryScaling.extent / extent;
                }

                geometryVector = decodeGeometryColumn(tile, numStreams, offset, numFeatures, geometryScaling);
            } else {
                const columnHasStreamCount = hasStreamCount(columnMetadata);
                const numStreams = columnHasStreamCount ? decodeVarintInt32(tile, offset, 1)[0] : 1;

                if (numStreams === 0) {
                    continue;
                }

                const propertyVector = decodePropertyColumn(
                    tile,
                    offset,
                    columnMetadata,
                    numStreams,
                    numFeatures,
                    undefined,
                );
                if (propertyVector) {
                    if (Array.isArray(propertyVector)) {
                        for (const property of propertyVector) {
                            propertyVectors.push(property);
                        }
                    } else {
                        propertyVectors.push(propertyVector);
                    }
                }
            }
        }

        const featureTable = new FeatureTable(
            featureTableMetadata.name,
            geometryVector,
            idVector,
            propertyVectors,
            extent,
            integersAsNumbers,
        );
        featureTables.push(featureTable);
        offset.set(blockEnd);
    }

    return featureTables;
}

function decodeIdColumn(
    tile: Uint8Array,
    columnMetadata: Column,
    offset: IntWrapper,
    columnName: string,
    idDataStreamMetadata: StreamMetadata,
    sizeOrNullabilityBuffer: number | BitVector,
    idWithinMaxSafeInteger = false,
): IdVector {
    const idDataType = columnMetadata.scalarType?.longID ? ScalarType.UINT_64 : ScalarType.UINT_32;
    const nullabilityBuffer = typeof sizeOrNullabilityBuffer === "number" ? undefined : sizeOrNullabilityBuffer;

    const vectorType = getVectorType(
        idDataStreamMetadata,
        sizeOrNullabilityBuffer,
        tile,
        offset,
        idDataType === ScalarType.UINT_64 ? "int64" : "int32",
    );
    if (idDataType === ScalarType.UINT_32) {
        switch (vectorType) {
            case VectorType.FLAT: {
                const id = decodeUnsignedInt32Stream(tile, offset, idDataStreamMetadata, undefined, nullabilityBuffer);
                return new Int32FlatVector(columnName, id, sizeOrNullabilityBuffer);
            }
            case VectorType.SEQUENCE: {
                const id = decodeSequenceInt32Stream(tile, offset, idDataStreamMetadata);
                return new Int32SequenceVector(
                    columnName,
                    id[0],
                    id[1],
                    (idDataStreamMetadata as RleEncodedStreamMetadata).numRleValues,
                    false,
                );
            }
            case VectorType.CONST: {
                const id = decodeUnsignedConstInt32Stream(tile, offset, idDataStreamMetadata);
                return new Int32ConstVector(columnName, id, sizeOrNullabilityBuffer, false);
            }
        }
    }
    switch (vectorType) {
        case VectorType.FLAT: {
            if (idWithinMaxSafeInteger) {
                const id = decodeUnsignedInt64AsFloat64Stream(tile, offset, idDataStreamMetadata, nullabilityBuffer);
                return new DoubleFlatVector(columnName, id, sizeOrNullabilityBuffer);
            }
            const id = decodeUnsignedInt64Stream(tile, offset, idDataStreamMetadata, nullabilityBuffer);
            return new Int64FlatVector(columnName, id, sizeOrNullabilityBuffer);
        }
        case VectorType.SEQUENCE: {
            const id = decodeSequenceInt64Stream(tile, offset, idDataStreamMetadata);
            return new Int64SequenceVector(
                columnName,
                id[0],
                id[1],
                (idDataStreamMetadata as RleEncodedStreamMetadata).numRleValues,
                false,
            );
        }
        case VectorType.CONST: {
            const id = decodeUnsignedConstInt64Stream(tile, offset, idDataStreamMetadata);
            return new Int64ConstVector(columnName, id, sizeOrNullabilityBuffer, false);
        }
    }

    throw new Error("Vector type not supported for id column.");
}
