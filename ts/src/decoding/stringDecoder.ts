import { decodeStreamMetadata } from "../metadata/tile/streamMetadataDecoder.ts";
import { StringFlatVector } from "../vector/flat/stringFlatVector.ts";
import { StringDictionaryVector } from "../vector/dictionary/stringDictionaryVector.ts";
import type IntWrapper from "./intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import type Vector from "../vector/vector.ts";
import { PhysicalStreamType } from "../metadata/tile/physicalStreamType.ts";
import { DictionaryType } from "../metadata/tile/dictionaryType.ts";
import { LengthType } from "../metadata/tile/lengthType.ts";
import { decodeUnsignedInt32Stream, decodeLengthStreamToOffsetBuffer } from "./integerStreamDecoder.ts";
import { type Column, ScalarType } from "../metadata/tileset/tilesetMetadata.ts";
import { decodeBooleanRle, skipColumn } from "./decodingUtils.ts";
import {
    type FsstDictionaryCache,
    StringFsstDictionaryVector,
} from "../vector/fsst-dictionary/stringFsstDictionaryVector.ts";
import { decodeVarintInt32 } from "../codecs/varint.ts";

export function decodeString(
    name: string,
    data: Uint8Array,
    offset: IntWrapper,
    numStreams: number,
    bitVector?: BitVector,
): Vector | undefined {
    let dictionaryLengthStream: Uint32Array | undefined;
    let offsetStream: Uint32Array | undefined;
    let dictionaryStream: Uint8Array | undefined;
    let symbolLengthStream: Uint32Array | undefined;
    let symbolTableStream: Uint8Array | undefined;
    let nullabilityBuffer: BitVector | undefined = bitVector;
    let plainLengthStream: Uint32Array | undefined;
    let plainDataStream: Uint8Array | undefined;

    for (let i = 0; i < numStreams; i++) {
        const streamMetadata = decodeStreamMetadata(data, offset);

        switch (streamMetadata.physicalStreamType) {
            case PhysicalStreamType.PRESENT: {
                const presentData = decodeBooleanRle(data, streamMetadata.numValues, streamMetadata.byteLength, offset);
                const presentStream = new BitVector(presentData, streamMetadata.numValues);
                nullabilityBuffer = bitVector ?? presentStream;
                break;
            }
            case PhysicalStreamType.OFFSET: {
                offsetStream = decodeUnsignedInt32Stream(data, offset, streamMetadata, undefined, nullabilityBuffer);
                break;
            }
            case PhysicalStreamType.LENGTH: {
                const lengthStream = decodeLengthStreamToOffsetBuffer(data, offset, streamMetadata);
                if (LengthType.DICTIONARY === streamMetadata.logicalStreamType.lengthType) {
                    dictionaryLengthStream = lengthStream;
                } else if (LengthType.SYMBOL === streamMetadata.logicalStreamType.lengthType) {
                    symbolLengthStream = lengthStream;
                } else {
                    // Plain string encoding uses VAR_BINARY length type
                    plainLengthStream = lengthStream;
                }
                break;
            }
            case PhysicalStreamType.DATA: {
                const dataStream = data.subarray(offset.get(), offset.get() + streamMetadata.byteLength);
                offset.add(streamMetadata.byteLength);
                const dictType = streamMetadata.logicalStreamType.dictionaryType;
                if (DictionaryType.FSST === dictType) {
                    symbolTableStream = dataStream;
                } else if (DictionaryType.SINGLE === dictType || DictionaryType.SHARED === dictType) {
                    dictionaryStream = dataStream;
                } else if (DictionaryType.NONE === dictType) {
                    plainDataStream = dataStream;
                }
                break;
            }
        }
    }

    return (
        decodeFsstDictionaryVector(
            name,
            symbolTableStream,
            offsetStream,
            dictionaryLengthStream,
            dictionaryStream,
            symbolLengthStream,
            nullabilityBuffer,
        ) ??
        decodeDictionaryVector(name, dictionaryStream, offsetStream, dictionaryLengthStream, nullabilityBuffer) ??
        decodePlainStringVector(name, plainLengthStream, plainDataStream, offsetStream, nullabilityBuffer)
    );
}

function decodeFsstDictionaryVector(
    name: string,
    symbolTableStream: Uint8Array | undefined,
    offsetStream: Uint32Array | undefined,
    dictionaryLengthStream: Uint32Array | undefined,
    dictionaryStream: Uint8Array | undefined,
    symbolLengthStream: Uint32Array | undefined,
    nullabilityBuffer: BitVector | undefined,
): Vector | undefined {
    if (!symbolTableStream) {
        return undefined;
    }
    if (!dictionaryLengthStream || !dictionaryStream || !symbolLengthStream) {
        throw new Error(`Incomplete FSST dictionary string column "${name}"`);
    }
    return new StringFsstDictionaryVector(
        name,
        offsetStream ?? identityOffsets(dictionaryLengthStream.length - 1, nullabilityBuffer),
        dictionaryLengthStream,
        dictionaryStream,
        symbolLengthStream,
        symbolTableStream,
        nullabilityBuffer,
    );
}

/**
 * The offsets of a string column without `Offset/String`, which holds one value per present feature in order,
 * spread over the features as a decoded offset stream is.
 */
function identityOffsets(numValues: number, nullabilityBuffer: BitVector | undefined): Uint32Array {
    if (!nullabilityBuffer) {
        return Uint32Array.from({ length: numValues }, (_, i) => i);
    }
    const offsets = new Uint32Array(nullabilityBuffer.size());
    let next = 0;
    for (let i = 0; i < offsets.length; i++) {
        if (nullabilityBuffer.get(i)) {
            if (next >= numValues) {
                throw new Error(`FSST string column has ${numValues} values but more present features`);
            }
            offsets[i] = next++;
        }
    }
    if (next !== numValues) {
        throw new Error(`FSST string column has ${numValues} values but ${next} present features`);
    }
    return offsets;
}

function decodeDictionaryVector(
    name: string,
    dictionaryStream: Uint8Array | undefined,
    offsetStream: Uint32Array | undefined,
    dictionaryLengthStream: Uint32Array | undefined,
    nullabilityBuffer: BitVector | undefined,
): Vector | undefined {
    if (!dictionaryStream) {
        return undefined;
    }
    if (!offsetStream || !dictionaryLengthStream) {
        throw new Error(`Incomplete dictionary string column "${name}"`);
    }
    return nullabilityBuffer
        ? new StringDictionaryVector(name, offsetStream, dictionaryLengthStream, dictionaryStream, nullabilityBuffer)
        : new StringDictionaryVector(name, offsetStream, dictionaryLengthStream, dictionaryStream);
}

function decodePlainStringVector(
    name: string,
    plainLengthStream: Uint32Array | undefined,
    plainDataStream: Uint8Array | undefined,
    offsetStream: Uint32Array | undefined,
    nullabilityBuffer: BitVector | undefined,
): Vector | undefined {
    if (!plainLengthStream || !plainDataStream) {
        return undefined;
    }

    if (offsetStream) {
        return nullabilityBuffer
            ? new StringDictionaryVector(name, offsetStream, plainLengthStream, plainDataStream, nullabilityBuffer)
            : new StringDictionaryVector(name, offsetStream, plainLengthStream, plainDataStream);
    }

    if (nullabilityBuffer && nullabilityBuffer.size() !== plainLengthStream.length - 1) {
        const sparseOffsetStream = new Uint32Array(nullabilityBuffer.size());
        let valueIndex = 0;
        for (let i = 0; i < nullabilityBuffer.size(); i++) {
            if (nullabilityBuffer.get(i)) {
                sparseOffsetStream[i] = valueIndex++;
            } else {
                sparseOffsetStream[i] = 0;
            }
        }
        return new StringDictionaryVector(
            name,
            sparseOffsetStream,
            plainLengthStream,
            plainDataStream,
            nullabilityBuffer,
        );
    }

    return nullabilityBuffer
        ? new StringFlatVector(name, plainLengthStream, plainDataStream, nullabilityBuffer)
        : new StringFlatVector(name, plainLengthStream, plainDataStream);
}

export function decodeSharedDictionary(
    data: Uint8Array,
    offset: IntWrapper,
    column: Column,
    propertyColumnNames?: Set<string>,
): Vector[] {
    let dictionaryOffsetBuffer: Uint32Array | undefined;
    let dictionaryBuffer: Uint8Array | undefined;
    let symbolOffsetBuffer: Uint32Array | undefined;
    let symbolTableBuffer: Uint8Array | undefined;

    let dictionaryStreamDecoded = false;
    while (!dictionaryStreamDecoded) {
        const streamMetadata = decodeStreamMetadata(data, offset);
        switch (streamMetadata.physicalStreamType) {
            case PhysicalStreamType.LENGTH:
                if (LengthType.DICTIONARY === streamMetadata.logicalStreamType.lengthType) {
                    dictionaryOffsetBuffer = decodeLengthStreamToOffsetBuffer(data, offset, streamMetadata);
                } else {
                    symbolOffsetBuffer = decodeLengthStreamToOffsetBuffer(data, offset, streamMetadata);
                }
                break;
            case PhysicalStreamType.DATA:
                if (
                    DictionaryType.SINGLE === streamMetadata.logicalStreamType.dictionaryType ||
                    DictionaryType.SHARED === streamMetadata.logicalStreamType.dictionaryType
                ) {
                    dictionaryBuffer = data.subarray(offset.get(), offset.get() + streamMetadata.byteLength);
                    dictionaryStreamDecoded = true;
                } else {
                    symbolTableBuffer = data.subarray(offset.get(), offset.get() + streamMetadata.byteLength);
                }
                offset.add(streamMetadata.byteLength);
                break;
        }
    }

    if (column.type !== "complexType") {
        throw new Error(`Shared dictionary column ${column.name} must be a complex (struct) column.`);
    }
    if (!dictionaryOffsetBuffer || !dictionaryBuffer) {
        throw new Error(`Incomplete shared dictionary for column "${column.name}"`);
    }
    const childFields = column.complexType.children;
    const stringDictionaryVectors = [];
    /** Shared by every FSST child-column vector in this SharedDict and populated on first access. */
    const sharedDictionaryCache: FsstDictionaryCache | undefined = symbolTableBuffer ? {} : undefined;
    let i = 0;
    for (const childField of childFields) {
        const numStreams = decodeVarintInt32(data, offset, 1)[0];
        if (numStreams === 0) {
            /* Column is not present in the tile */
            continue;
        }

        const columnName = childField.name ? `${column.name}${childField.name}` : column.name;
        if (propertyColumnNames) {
            if (!propertyColumnNames.has(columnName)) {
                //TODO: add size of sub column to Mlt for faster skipping
                skipColumn(numStreams, data, offset);
                continue;
            }
        }

        if (childField.type !== "scalarField" || childField.scalarField.physicalType !== ScalarType.STRING) {
            throw new Error("Currently only scalar string fields are implemented for a struct.");
        }
        if ((numStreams > 1 && !childField.nullable) || (numStreams === 1 && childField.nullable)) {
            throw new Error(
                `The number of streams for the child field ${childField.name} does not match its nullability. nullibilty: ${childField.nullable}, numStreams: ${numStreams}`,
            );
        }

        let presentStreamBitVector: BitVector | undefined;
        if (childField.nullable) {
            const presentStreamMetadata = decodeStreamMetadata(data, offset);
            const presentStream = decodeBooleanRle(
                data,
                presentStreamMetadata.numValues,
                presentStreamMetadata.byteLength,
                offset,
            );
            presentStreamBitVector = new BitVector(presentStream, presentStreamMetadata.numValues);
        }
        const offsetStreamMetadata = decodeStreamMetadata(data, offset);
        const offsetStream = decodeUnsignedInt32Stream(
            data,
            offset,
            offsetStreamMetadata,
            undefined,
            presentStreamBitVector,
        );

        if (symbolTableBuffer) {
            if (!symbolOffsetBuffer) {
                throw new Error(`Incomplete shared FSST dictionary for column "${columnName}"`);
            }
            stringDictionaryVectors[i++] = new StringFsstDictionaryVector(
                columnName,
                offsetStream,
                dictionaryOffsetBuffer,
                dictionaryBuffer,
                symbolOffsetBuffer,
                symbolTableBuffer,
                presentStreamBitVector,
                sharedDictionaryCache,
            );
        } else {
            stringDictionaryVectors[i++] = new StringDictionaryVector(
                columnName,
                offsetStream,
                dictionaryOffsetBuffer,
                dictionaryBuffer,
                presentStreamBitVector,
            );
        }
    }

    return stringDictionaryVectors;
}
