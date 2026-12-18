import type { MortonSettings, CoordinatesArray } from "./geometryVector.ts";
import type { TopologyVector } from "./topologyVector.ts";
import { decodeZOrderCurve } from "../../codecs/zOrderCurve.ts";
import { GEOMETRY_TYPE } from "./geometryType.ts";
import { VertexBufferType } from "./vertexBufferType.ts";
import type { GeometryTypeVector } from "./geometryTypeVector.ts";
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
    readonly geometryTypeVector: GeometryTypeVector;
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
    private readonly geometryTypeVector: GeometryTypeVector;

    /** The index of the geometry the reader is at. */
    private index = 0;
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
        this.geometryTypeVector = streams.geometryTypeVector;
    }

    /**
     * Returns the geometry at `index` without building the others.
     *
     * @throws RangeError when the column has no geometry at `index`
     */
    readAt(index: number): CoordinatesArray {
        this.seek(index);
        return this.read();
    }

    /** Returns every geometry of the column. */
    readAll(): CoordinatesArray[] {
        const numGeometries = this.geometryTypeVector.numGeometries;
        if (numGeometries === 0) return [];
        this.seek(0);
        return Array.from({ length: numGeometries }, () => this.read());
    }

    /** Moves the reader to the geometry at `index`. */
    private seek(index: number): void {
        const numGeometries = this.geometryTypeVector.numGeometries;
        if (!Number.isInteger(index) || index < 0 || index >= numGeometries) {
            throw new RangeError(`Geometry index ${index} is out of range for ${numGeometries} geometries`);
        }
        const partIndex = this.geometryOffsets ? offsetAt(this.geometryOffsets, index, "geometry") : index;
        const ringIndex = this.partOffsets ? offsetAt(this.partOffsets, partIndex, "part") : partIndex;
        const vertexIndex = this.ringOffsets ? offsetAt(this.ringOffsets, ringIndex, "ring") : ringIndex;

        this.index = index;
        this.geometryOffset = index + 1;
        this.partOffset = partIndex + 1;
        this.ringOffset = ringIndex + 1;
        this.vertexBufferOffset = this.sequential ? vertexIndex * 2 : 0;
        this.vertexOffsetsOffset = this.sequential ? 0 : vertexIndex;
    }

    /** Returns the geometry at the position of the reader, and moves past it. */
    private read(): CoordinatesArray {
        const geometryType = this.geometryTypeVector.geometryType(this.index++);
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
                const lines: CoordinatesArray = [];
                for (let i = 0; i < numLines; i++) lines.push(this.readLine());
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
        const rings: CoordinatesArray = [];
        for (let i = 0; i < numRings; i++) {
            rings.push(this.readVertices(offsetSpan(this.ringOffsets, this.ringOffset++, "ring"), true));
        }
        return rings;
    }

    /** Returns the next `numVertices` vertices, closing them if they form a ring. */
    private readVertices(numVertices: number, isRing: boolean): Point[] {
        const vertices = this.readOpenVertices(numVertices);
        if (isRing && numVertices > 0) {
            vertices.push(vertices[0]);
        }
        return vertices;
    }

    private readOpenVertices(numVertices: number): Point[] {
        if (this.sequential) {
            return this.readSequentialVertices(numVertices);
        }
        checkRange(this.vertexOffsetsOffset, numVertices, this.vertexOffsets.length, "vertex offsets");
        return this.vertexBufferType === VertexBufferType.MORTON
            ? this.readMortonDictionaryVertices(numVertices)
            : this.readVec2DictionaryVertices(numVertices);
    }

    /** Returns the next `numVertices` vertices of a vertex buffer that holds every vertex in order. */
    private readSequentialVertices(numVertices: number): Point[] {
        checkRange(this.vertexBufferOffset, numVertices * 2, this.vertexBuffer.length, "vertex coordinates");
        const vertices: Point[] = new Array(numVertices);
        for (let i = 0; i < numVertices; i++) {
            vertices[i] = new Point(
                this.vertexBuffer[this.vertexBufferOffset],
                this.vertexBuffer[this.vertexBufferOffset + 1],
            );
            this.vertexBufferOffset += 2;
        }
        return vertices;
    }

    /** Returns the vertices the next `numVertices` vertex offsets point at, in a buffer of x and y pairs. */
    private readVec2DictionaryVertices(numVertices: number): Point[] {
        const vertices: Point[] = new Array(numVertices);
        for (let i = 0; i < numVertices; i++) {
            const offset = this.vertexOffsets[this.vertexOffsetsOffset++] * 2;
            checkRange(offset, 2, this.vertexBuffer.length, "vertex coordinates");
            vertices[i] = new Point(this.vertexBuffer[offset], this.vertexBuffer[offset + 1]);
        }
        return vertices;
    }

    /** Returns the vertices the next `numVertices` vertex offsets point at, in a buffer of Morton codes. */
    private readMortonDictionaryVertices(numVertices: number): Point[] {
        const { numBits, coordinateShift } = this.mortonSettings;
        const vertices: Point[] = new Array(numVertices);
        for (let i = 0; i < numVertices; i++) {
            const offset = this.vertexOffsets[this.vertexOffsetsOffset++];
            checkRange(offset, 1, this.vertexBuffer.length, "Morton vertices");
            const vertex = decodeZOrderCurve(this.vertexBuffer[offset], numBits, coordinateShift);
            vertices[i] = new Point(vertex.x, vertex.y);
        }
        return vertices;
    }
}
