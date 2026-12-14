import type { GeometryVector, MortonSettings, CoordinatesArray } from "./geometryVector.ts";
import { decodeZOrderCurve } from "../../codecs/zOrderCurve.ts";
import { GEOMETRY_TYPE } from "./geometryType.ts";
import { VertexBufferType } from "./vertexBufferType.ts";
import Point from "@mapbox/point-geometry";

/*
 * Every count used below (geometries, parts, rings, vertices) comes from the tile, and a tile can claim far more
 * than it holds: a 30-byte tile can declare tens of millions of vertices or features. Each count is checked against
 * the data actually present before anything is allocated for it, so a malformed tile throws an Error instead of
 * exhausting the heap.
 */

const NO_VERTICES = new Int32Array(0);

/** The number of elements between `offsets[index - 1]` and `offsets[index]`. */
function offsetSpan(offsets: Uint32Array | undefined, index: number, name: string): number {
    if (offsets === undefined || index >= offsets.length) {
        throw new Error(`Invalid geometry: the ${name} offsets have no entry ${index}`);
    }
    const span = offsets[index] - offsets[index - 1];
    if (span < 0) {
        throw new Error(`Invalid geometry: the ${name} offsets decrease at entry ${index}`);
    }
    return span;
}

/** Throws unless `count` elements starting at `start` lie within a buffer of `available` elements. */
function checkRange(start: number, count: number, available: number, name: string): void {
    if (start + count > available) {
        throw new Error(
            `Invalid geometry: ${count} ${name} needed from index ${start}, but there are only ${available}`,
        );
    }
}

export function convertGeometryVector(geometryVector: GeometryVector): CoordinatesArray[] {
    const geometries: CoordinatesArray[] = new Array(geometryVector.numGeometries);
    let partOffsetCounter = 1;
    let ringOffsetsCounter = 1;
    let geometryOffsetsCounter = 1;
    let geometryCounter = 0;
    let vertexBufferOffset = 0;
    let vertexOffsetsOffset = 0;

    const mortonSettings = geometryVector.mortonSettings;
    const topologyVector = geometryVector.topologyVector;
    const geometryOffsets = topologyVector.geometryOffsets;
    const partOffsets = topologyVector.partOffsets;
    const ringOffsets = topologyVector.ringOffsets;
    const vertexOffsets = geometryVector.vertexOffsets;
    const nonOffset = !vertexOffsets || vertexOffsets.length === 0;

    const containsPolygon = geometryVector.containsPolygonGeometry();
    const vertexBuffer = geometryVector.vertexBuffer ?? NO_VERTICES;

    for (let i = 0; i < geometryVector.numGeometries; i++) {
        const geometryType = geometryVector.geometryType(i);
        switch (geometryType) {
            case GEOMETRY_TYPE.POINT:
                {
                    let x: number;
                    let y: number;
                    if (nonOffset) {
                        checkRange(vertexBufferOffset, 2, vertexBuffer.length, "vertex coordinates");
                        x = vertexBuffer[vertexBufferOffset++];
                        y = vertexBuffer[vertexBufferOffset++];
                    } else if (geometryVector.vertexBufferType === VertexBufferType.MORTON) {
                        checkRange(vertexOffsetsOffset, 1, vertexOffsets.length, "vertex offsets");
                        const offset = vertexOffsets[vertexOffsetsOffset++];
                        checkRange(offset, 1, vertexBuffer.length, "Morton vertices");
                        const mortonCode = vertexBuffer[offset];
                        const vertex = decodeZOrderCurve(
                            mortonCode,
                            mortonSettings.numBits,
                            mortonSettings.coordinateShift,
                        );
                        x = vertex.x;
                        y = vertex.y;
                    } else {
                        checkRange(vertexOffsetsOffset, 1, vertexOffsets.length, "vertex offsets");
                        const offset = vertexOffsets[vertexOffsetsOffset++] * 2;
                        checkRange(offset, 2, vertexBuffer.length, "vertex coordinates");
                        x = vertexBuffer[offset];
                        y = vertexBuffer[offset + 1];
                    }
                    geometries[geometryCounter++] = [[new Point(x, y)]];
                    if (geometryOffsets) geometryOffsetsCounter++;
                    if (partOffsets) partOffsetCounter++;
                    if (ringOffsets) ringOffsetsCounter++;
                }
                break;
            case GEOMETRY_TYPE.MULTIPOINT:
                {
                    const numPoints = offsetSpan(geometryOffsets, geometryOffsetsCounter, "geometry");
                    geometryOffsetsCounter++;
                    let points: Point[];
                    if (nonOffset) {
                        checkRange(vertexBufferOffset, numPoints * 2, vertexBuffer.length, "vertex coordinates");
                        points = new Array(numPoints);
                        for (let j = 0; j < numPoints; j++) {
                            const x = vertexBuffer[vertexBufferOffset++];
                            const y = vertexBuffer[vertexBufferOffset++];
                            points[j] = new Point(x, y);
                        }
                    } else {
                        points = decodeDictionaryEncodedVertices(
                            geometryVector.vertexBufferType,
                            vertexBuffer,
                            vertexOffsets,
                            vertexOffsetsOffset,
                            numPoints,
                            false,
                            mortonSettings,
                        );
                        vertexOffsetsOffset += numPoints;
                    }
                    geometries[geometryCounter++] = points.map((point) => [point]);
                    // MULTIPOINT must increment offset counters like POINT does
                    partOffsetCounter += numPoints;
                    ringOffsetsCounter += numPoints;
                }
                break;
            case GEOMETRY_TYPE.LINESTRING:
                {
                    let numVertices: number;
                    if (containsPolygon) {
                        numVertices = offsetSpan(ringOffsets, ringOffsetsCounter, "ring");
                        ringOffsetsCounter++;
                    } else {
                        numVertices = offsetSpan(partOffsets, partOffsetCounter, "part");
                    }
                    partOffsetCounter++;

                    let vertices: Point[];
                    if (nonOffset) {
                        vertices = getLineStringOrRing(vertexBuffer, vertexBufferOffset, numVertices, false);
                        vertexBufferOffset += numVertices * 2;
                    } else {
                        vertices = decodeDictionaryEncodedVertices(
                            geometryVector.vertexBufferType,
                            vertexBuffer,
                            vertexOffsets,
                            vertexOffsetsOffset,
                            numVertices,
                            false,
                            mortonSettings,
                        );
                        vertexOffsetsOffset += numVertices;
                    }

                    geometries[geometryCounter++] = [vertices];

                    if (geometryOffsets) geometryOffsetsCounter++;
                }
                break;
            case GEOMETRY_TYPE.POLYGON:
                {
                    const numRings = offsetSpan(partOffsets, partOffsetCounter, "part");
                    if (numRings === 0) {
                        throw new Error("Invalid geometry: a polygon has no rings");
                    }
                    partOffsetCounter++;
                    const rings: CoordinatesArray = [];
                    let shell: Point[];
                    let numVertices = offsetSpan(ringOffsets, ringOffsetsCounter, "ring");
                    ringOffsetsCounter++;

                    if (nonOffset) {
                        shell = getLineStringOrRing(vertexBuffer, vertexBufferOffset, numVertices, true);
                        vertexBufferOffset += numVertices * 2;
                        for (let j = 0; j < numRings - 1; j++) {
                            numVertices = offsetSpan(ringOffsets, ringOffsetsCounter, "ring");
                            ringOffsetsCounter++;
                            rings[j] = getLineStringOrRing(vertexBuffer, vertexBufferOffset, numVertices, true);
                            vertexBufferOffset += numVertices * 2;
                        }
                    } else {
                        shell = decodeDictionaryEncodedVertices(
                            geometryVector.vertexBufferType,
                            vertexBuffer,
                            vertexOffsets,
                            vertexOffsetsOffset,
                            numVertices,
                            true,
                            mortonSettings,
                        );
                        vertexOffsetsOffset += numVertices;
                        for (let j = 0; j < numRings - 1; j++) {
                            numVertices = offsetSpan(ringOffsets, ringOffsetsCounter, "ring");
                            ringOffsetsCounter++;
                            rings[j] = decodeDictionaryEncodedVertices(
                                geometryVector.vertexBufferType,
                                vertexBuffer,
                                vertexOffsets,
                                vertexOffsetsOffset,
                                numVertices,
                                true,
                                mortonSettings,
                            );
                            vertexOffsetsOffset += numVertices;
                        }
                    }
                    geometries[geometryCounter++] = [shell].concat(rings);
                    if (geometryOffsets) geometryOffsetsCounter++;
                }
                break;
            case GEOMETRY_TYPE.MULTILINESTRING:
                {
                    const numLineStrings = offsetSpan(geometryOffsets, geometryOffsetsCounter, "geometry");
                    geometryOffsetsCounter++;
                    const lineStrings: CoordinatesArray = [];
                    for (let j = 0; j < numLineStrings; j++) {
                        let numVertices: number;
                        if (containsPolygon) {
                            numVertices = offsetSpan(ringOffsets, ringOffsetsCounter, "ring");
                            ringOffsetsCounter++;
                        } else {
                            numVertices = offsetSpan(partOffsets, partOffsetCounter, "part");
                        }
                        partOffsetCounter++;
                        if (nonOffset) {
                            lineStrings[j] = getLineStringOrRing(vertexBuffer, vertexBufferOffset, numVertices, false);
                            vertexBufferOffset += numVertices * 2;
                        } else {
                            const vertices = decodeDictionaryEncodedVertices(
                                geometryVector.vertexBufferType,
                                vertexBuffer,
                                vertexOffsets,
                                vertexOffsetsOffset,
                                numVertices,
                                false,
                                mortonSettings,
                            );
                            lineStrings[j] = vertices;
                            vertexOffsetsOffset += numVertices;
                        }
                    }
                    geometries[geometryCounter++] = lineStrings;
                }
                break;
            case GEOMETRY_TYPE.MULTIPOLYGON:
                {
                    const numPolygons = offsetSpan(geometryOffsets, geometryOffsetsCounter, "geometry");
                    geometryOffsetsCounter++;
                    const polygons: CoordinatesArray[] = [];
                    for (let j = 0; j < numPolygons; j++) {
                        const numRings = offsetSpan(partOffsets, partOffsetCounter, "part");
                        if (numRings === 0) {
                            throw new Error("Invalid geometry: a polygon has no rings");
                        }
                        partOffsetCounter++;
                        let shell: Point[];
                        const rings: CoordinatesArray = [];
                        const numVertices = offsetSpan(ringOffsets, ringOffsetsCounter, "ring");
                        ringOffsetsCounter++;
                        if (nonOffset) {
                            shell = getLineStringOrRing(vertexBuffer, vertexBufferOffset, numVertices, true);
                            vertexBufferOffset += numVertices * 2;
                        } else {
                            shell = decodeDictionaryEncodedVertices(
                                geometryVector.vertexBufferType,
                                vertexBuffer,
                                vertexOffsets,
                                vertexOffsetsOffset,
                                numVertices,
                                true,
                                mortonSettings,
                            );
                            vertexOffsetsOffset += numVertices;
                        }
                        for (let k = 0; k < numRings - 1; k++) {
                            const numRingVertices = offsetSpan(ringOffsets, ringOffsetsCounter, "ring");
                            ringOffsetsCounter++;
                            if (nonOffset) {
                                rings[k] = getLineStringOrRing(vertexBuffer, vertexBufferOffset, numRingVertices, true);
                                vertexBufferOffset += numRingVertices * 2;
                            } else {
                                rings[k] = decodeDictionaryEncodedVertices(
                                    geometryVector.vertexBufferType,
                                    vertexBuffer,
                                    vertexOffsets,
                                    vertexOffsetsOffset,
                                    numRingVertices,
                                    true,
                                    mortonSettings,
                                );
                                vertexOffsetsOffset += numRingVertices;
                            }
                        }
                        polygons[j] = [shell].concat(rings);
                    }
                    geometries[geometryCounter++] = polygons.flat();
                }
                break;
            default:
                throw new Error(`The specified geometry type (${geometryType}) is currently not supported.`);
        }
    }

    return geometries;
}

function decodeDictionaryEncodedVertices(
    vertexBufferType: VertexBufferType,
    vertexBuffer: Int32Array | Uint32Array,
    vertexOffsets: Uint32Array,
    vertexOffset: number,
    numVertices: number,
    isRing: boolean,
    mortonSettings: MortonSettings,
): Point[] {
    checkRange(vertexOffset, numVertices, vertexOffsets.length, "vertex offsets");
    if (vertexBufferType === VertexBufferType.MORTON) {
        return decodeMortonDictionaryEncodedVertices(
            vertexBuffer,
            vertexOffsets,
            vertexOffset,
            numVertices,
            isRing,
            mortonSettings,
        );
    } else {
        return decodeVec2DictionaryEncodedVertices(vertexBuffer, vertexOffsets, vertexOffset, numVertices, isRing);
    }
}

function getLineStringOrRing(
    vertexBuffer: Int32Array | Uint32Array,
    startIndex: number,
    numVertices: number,
    isRing: boolean,
): Point[] {
    checkRange(startIndex, numVertices * 2, vertexBuffer.length, "vertex coordinates");
    const closed = isRing && numVertices > 0;
    const vertices: Point[] = new Array(closed ? numVertices + 1 : numVertices);
    for (let i = 0; i < numVertices * 2; i += 2) {
        const x = vertexBuffer[startIndex + i];
        const y = vertexBuffer[startIndex + i + 1];
        vertices[i / 2] = new Point(x, y);
    }

    if (closed) {
        vertices[vertices.length - 1] = vertices[0];
    }
    return vertices;
}

function decodeVec2DictionaryEncodedVertices(
    vertexBuffer: Int32Array | Uint32Array,
    vertexOffsets: Uint32Array,
    vertexOffset: number,
    numVertices: number,
    isRing: boolean,
): Point[] {
    const closed = isRing && numVertices > 0;
    const vertices: Point[] = new Array(closed ? numVertices + 1 : numVertices);
    for (let i = 0; i < numVertices * 2; i += 2) {
        const offset = vertexOffsets[vertexOffset + i / 2] * 2;
        checkRange(offset, 2, vertexBuffer.length, "vertex coordinates");
        const x = vertexBuffer[offset];
        const y = vertexBuffer[offset + 1];
        vertices[i / 2] = new Point(x, y);
    }

    if (closed) {
        vertices[vertices.length - 1] = vertices[0];
    }
    return vertices;
}

function decodeMortonDictionaryEncodedVertices(
    vertexBuffer: Int32Array | Uint32Array,
    vertexOffsets: Uint32Array,
    vertexOffset: number,
    numVertices: number,
    isRing: boolean,
    mortonSettings: MortonSettings,
): Point[] {
    const closed = isRing && numVertices > 0;
    const vertices: Point[] = new Array(closed ? numVertices + 1 : numVertices);
    for (let i = 0; i < numVertices; i++) {
        const offset = vertexOffsets[vertexOffset + i];
        checkRange(offset, 1, vertexBuffer.length, "Morton vertices");
        const mortonEncodedVertex = vertexBuffer[offset];
        const vertex = decodeZOrderCurve(mortonEncodedVertex, mortonSettings.numBits, mortonSettings.coordinateShift);
        vertices[i] = new Point(vertex.x, vertex.y);
    }
    if (closed) {
        vertices[vertices.length - 1] = vertices[0];
    }

    return vertices;
}
