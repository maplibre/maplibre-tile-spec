import type { MortonSettings, CoordinatesArray } from "./geometryVector.ts";
import type { TopologyVector } from "./topologyVector.ts";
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

/** Returns `offsets[index]`, throwing if the offsets have no such entry. */
function offsetAt(offsets: Uint32Array, index: number, name: string): number {
    if (index >= offsets.length) {
        throw new Error(`Invalid geometry: the ${name} offsets have no entry ${index}`);
    }
    return offsets[index];
}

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

/** The streams of a geometry column that reading its geometries needs. */
export interface GeometryStreams {
    readonly topologyVector: TopologyVector;
    readonly vertexBufferType: VertexBufferType;
    readonly vertexOffsets?: Uint32Array;
    readonly vertexBuffer: Int32Array | Uint32Array;
    readonly mortonSettings?: MortonSettings;
}

/**
 * Reads the geometries of a column from a position in its streams, and moves past each one it reads.
 *
 * Each level of the topology has an entry for every element of the level above, one for each that the type does not
 * split further, so the position of a geometry follows from the offsets of the levels above it.
 */
export class GeometryReader {
    private readonly geometryOffsets?: Uint32Array;
    private readonly partOffsets?: Uint32Array;
    private readonly ringOffsets?: Uint32Array;
    private readonly vertexOffsets?: Uint32Array;
    private readonly vertexBuffer: Int32Array | Uint32Array;
    private readonly vertexBufferType: VertexBufferType;
    private readonly mortonSettings?: MortonSettings;
    /** Whether the vertices follow each other in the vertex buffer rather than being looked up through the offsets. */
    private readonly sequential: boolean;

    private geometryOffset = 1;
    private partOffset = 1;
    private ringOffset = 1;
    private vertexBufferOffset = 0;
    private vertexOffsetsOffset = 0;

    /** Creates a reader at the first geometry of the column. */
    constructor(streams: GeometryStreams) {
        this.geometryOffsets = streams.topologyVector.geometryOffsets;
        this.partOffsets = streams.topologyVector.partOffsets;
        this.ringOffsets = streams.topologyVector.ringOffsets;
        this.vertexOffsets = streams.vertexOffsets;
        this.vertexBuffer = streams.vertexBuffer ?? NO_VERTICES;
        this.vertexBufferType = streams.vertexBufferType;
        this.mortonSettings = streams.mortonSettings;
        this.sequential = !this.vertexOffsets || this.vertexOffsets.length === 0;
    }

    /** Moves the reader to the first geometry of the column. */
    rewind(): void {
        this.geometryOffset = 1;
        this.partOffset = 1;
        this.ringOffset = 1;
        this.vertexBufferOffset = 0;
        this.vertexOffsetsOffset = 0;
    }

    /**
     * Moves the reader to the geometry at `index`.
     *
     * @throws RangeError when `index` is not a non-negative integer, and Error when the column has no geometry there
     */
    seek(index: number): void {
        if (!Number.isInteger(index) || index < 0) {
            throw new RangeError(`Invalid geometry index ${index}`);
        }
        this.rewind();
        let start = index;
        if (this.geometryOffsets) {
            this.geometryOffset = start + 1;
            start = offsetAt(this.geometryOffsets, start, "geometry");
        }
        if (this.partOffsets) {
            this.partOffset = start + 1;
            start = offsetAt(this.partOffsets, start, "part");
        }
        if (this.ringOffsets) {
            this.ringOffset = start + 1;
            start = offsetAt(this.ringOffsets, start, "ring");
        }
        if (this.sequential) {
            this.vertexBufferOffset = start * 2;
        } else {
            this.vertexOffsetsOffset = start;
        }
    }

    /** Returns the geometry of the given type at the position of the reader, and moves past it. */
    read(geometryType: number): CoordinatesArray {
        switch (geometryType) {
            case GEOMETRY_TYPE.POINT: {
                const point = this.readVertices(1, false);
                if (this.geometryOffsets) this.geometryOffset++;
                if (this.partOffsets) this.partOffset++;
                if (this.ringOffsets) this.ringOffset++;
                return [point];
            }
            case GEOMETRY_TYPE.MULTIPOINT: {
                const numPoints = offsetSpan(this.geometryOffsets, this.geometryOffset++, "geometry");
                const points = this.readVertices(numPoints, false);
                this.partOffset += numPoints;
                this.ringOffset += numPoints;
                return points.map((point) => [point]);
            }
            case GEOMETRY_TYPE.LINESTRING: {
                const line = this.readLine();
                if (this.geometryOffsets) this.geometryOffset++;
                return [line];
            }
            case GEOMETRY_TYPE.POLYGON: {
                const rings = this.readPolygon();
                if (this.geometryOffsets) this.geometryOffset++;
                return rings;
            }
            case GEOMETRY_TYPE.MULTILINESTRING: {
                const numLines = offsetSpan(this.geometryOffsets, this.geometryOffset++, "geometry");
                const lines: CoordinatesArray = new Array(numLines);
                for (let i = 0; i < numLines; i++) lines[i] = this.readLine();
                return lines;
            }
            case GEOMETRY_TYPE.MULTIPOLYGON: {
                const numPolygons = offsetSpan(this.geometryOffsets, this.geometryOffset++, "geometry");
                const rings: CoordinatesArray = [];
                for (let i = 0; i < numPolygons; i++) {
                    for (const ring of this.readPolygon()) rings.push(ring);
                }
                return rings;
            }
            default:
                throw new Error(`The specified geometry type (${geometryType}) is currently not supported.`);
        }
    }

    /** A line string counts its vertices in the ring offsets when the column has them, and in the part offsets if not. */
    private readLine(): Point[] {
        const numVertices = this.ringOffsets
            ? offsetSpan(this.ringOffsets, this.ringOffset++, "ring")
            : offsetSpan(this.partOffsets, this.partOffset, "part");
        this.partOffset++;
        return this.readVertices(numVertices, false);
    }

    private readPolygon(): CoordinatesArray {
        const numRings = offsetSpan(this.partOffsets, this.partOffset++, "part");
        if (numRings === 0) {
            throw new Error("Invalid geometry: a polygon has no rings");
        }
        const rings: CoordinatesArray = new Array(numRings);
        for (let i = 0; i < numRings; i++) {
            rings[i] = this.readVertices(offsetSpan(this.ringOffsets, this.ringOffset++, "ring"), true);
        }
        return rings;
    }

    /** Returns the next `numVertices` vertices, closing them if they form a ring. */
    private readVertices(numVertices: number, isRing: boolean): Point[] {
        if (this.sequential) {
            const vertices = getLineStringOrRing(this.vertexBuffer, this.vertexBufferOffset, numVertices, isRing);
            this.vertexBufferOffset += numVertices * 2;
            return vertices;
        }
        const vertices = decodeDictionaryEncodedVertices(
            this.vertexBufferType,
            this.vertexBuffer,
            this.vertexOffsets,
            this.vertexOffsetsOffset,
            numVertices,
            isRing,
            this.mortonSettings,
        );
        this.vertexOffsetsOffset += numVertices;
        return vertices;
    }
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
