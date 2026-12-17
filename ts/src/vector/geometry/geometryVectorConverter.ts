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

/** The streams of a geometry column, read once so that each geometry does not look them up again. */
interface GeometryColumn {
    readonly vector: GeometryVector;
    readonly geometryOffsets: Uint32Array | undefined;
    readonly partOffsets: Uint32Array | undefined;
    readonly ringOffsets: Uint32Array | undefined;
    readonly vertexOffsets: Uint32Array | undefined;
    readonly vertexBuffer: Int32Array | Uint32Array;
    /** Whether the vertices follow each other in the vertex buffer rather than being looked up through the offsets. */
    readonly sequential: boolean;
    /** Whether the column holds polygons, which makes line strings count their vertices in the ring offsets. */
    readonly containsPolygon: boolean;
}

/**
 * Where the next geometry of a column starts in each of its streams. Each geometry advances only the streams its type
 * uses, so the start of a geometry is known only by walking the ones before it.
 */
interface GeometryCursor {
    geometryOffset: number;
    partOffset: number;
    ringOffset: number;
    vertexBufferOffset: number;
    vertexOffsetsOffset: number;
}

function toGeometryColumn(vector: GeometryVector): GeometryColumn {
    const { geometryOffsets, partOffsets, ringOffsets } = vector.topologyVector;
    const vertexOffsets = vector.vertexOffsets;
    return {
        vector,
        geometryOffsets,
        partOffsets,
        ringOffsets,
        vertexOffsets,
        vertexBuffer: vector.vertexBuffer ?? NO_VERTICES,
        sequential: !vertexOffsets || vertexOffsets.length === 0,
        containsPolygon: vector.containsPolygonGeometry(),
    };
}

function startCursor(): GeometryCursor {
    return {
        geometryOffset: 1,
        partOffset: 1,
        ringOffset: 1,
        vertexBufferOffset: 0,
        vertexOffsetsOffset: 0,
    };
}

export function convertGeometryVector(geometryVector: GeometryVector): CoordinatesArray[] {
    const column = toGeometryColumn(geometryVector);
    const cursor = startCursor();
    const geometries: CoordinatesArray[] = new Array(geometryVector.numGeometries);
    for (let i = 0; i < geometryVector.numGeometries; i++) {
        geometries[i] = readGeometry(column, geometryVector.geometryType(i), cursor);
    }
    return geometries;
}

/** The number of geometries between two positions {@link GeometryReader} keeps. */
const CHECKPOINT_INTERVAL = 32;

/** The number of {@link GeometryCursor} fields a checkpoint stores. */
const CURSOR_FIELDS = 5;

/**
 * Reads single geometries of a column without building the others. It walks the column once, without allocating, to
 * note where every 32nd geometry starts, and reads a geometry by walking on from the position before it, or from the
 * end of the geometry it read last when that is closer, so reading geometries in order walks the column only once. A
 * column of nothing but points needs no walk, since every point takes one entry of each stream.
 */
export class GeometryReader {
    private readonly column: GeometryColumn;
    private readonly onlyPoints: boolean;
    private readonly checkpoints?: Uint32Array;
    /** The index of the geometry read last, and the cursor at the end of it. */
    private lastIndex = -1;
    private lastCursor?: GeometryCursor;

    constructor(vector: GeometryVector) {
        this.column = toGeometryColumn(vector);
        const numGeometries = vector.numGeometries;
        this.onlyPoints = containsOnlyPoints(vector);
        if (this.onlyPoints) return;

        this.checkpoints = new Uint32Array(Math.ceil(numGeometries / CHECKPOINT_INTERVAL) * CURSOR_FIELDS);
        const cursor = startCursor();
        for (let i = 0; i < numGeometries; i++) {
            if (i % CHECKPOINT_INTERVAL === 0) this.saveCheckpoint(i / CHECKPOINT_INTERVAL, cursor);
            skipGeometry(this.column, vector.geometryType(i), cursor);
        }
    }

    /** Returns the geometry at `index`, which the caller has checked lies within the column. */
    read(index: number): CoordinatesArray {
        if (this.onlyPoints) {
            return readGeometry(this.column, GEOMETRY_TYPE.POINT, this.pointCursor(index));
        }
        const checkpointStart = Math.floor(index / CHECKPOINT_INTERVAL) * CHECKPOINT_INTERVAL;
        const continues = this.lastCursor !== undefined && index > this.lastIndex && this.lastIndex >= checkpointStart;
        const cursor = continues ? this.lastCursor : this.loadCheckpoint(checkpointStart / CHECKPOINT_INTERVAL);
        const vector = this.column.vector;
        for (let i = continues ? this.lastIndex + 1 : checkpointStart; i < index; i++) {
            skipGeometry(this.column, vector.geometryType(i), cursor);
        }
        const geometry = readGeometry(this.column, vector.geometryType(index), cursor);
        this.lastIndex = index;
        this.lastCursor = cursor;
        return geometry;
    }

    /** Returns where the point at `index` starts in a column of nothing but points. */
    private pointCursor(index: number): GeometryCursor {
        const { geometryOffsets, partOffsets, ringOffsets, sequential } = this.column;
        return {
            geometryOffset: geometryOffsets ? index + 1 : 1,
            partOffset: partOffsets ? index + 1 : 1,
            ringOffset: ringOffsets ? index + 1 : 1,
            vertexBufferOffset: sequential ? index * 2 : 0,
            vertexOffsetsOffset: sequential ? 0 : index,
        };
    }

    private saveCheckpoint(checkpoint: number, cursor: GeometryCursor): void {
        const at = checkpoint * CURSOR_FIELDS;
        this.checkpoints[at] = cursor.geometryOffset;
        this.checkpoints[at + 1] = cursor.partOffset;
        this.checkpoints[at + 2] = cursor.ringOffset;
        this.checkpoints[at + 3] = cursor.vertexBufferOffset;
        this.checkpoints[at + 4] = cursor.vertexOffsetsOffset;
    }

    private loadCheckpoint(checkpoint: number): GeometryCursor {
        const at = checkpoint * CURSOR_FIELDS;
        return {
            geometryOffset: this.checkpoints[at],
            partOffset: this.checkpoints[at + 1],
            ringOffset: this.checkpoints[at + 2],
            vertexBufferOffset: this.checkpoints[at + 3],
            vertexOffsetsOffset: this.checkpoints[at + 4],
        };
    }
}

function containsOnlyPoints(vector: GeometryVector): boolean {
    if (vector.containsSingleGeometryType()) {
        return vector.numGeometries > 0 && vector.geometryType(0) === GEOMETRY_TYPE.POINT;
    }
    for (let i = 0; i < vector.numGeometries; i++) {
        if (vector.geometryType(i) !== GEOMETRY_TYPE.POINT) return false;
    }
    return vector.numGeometries > 0;
}

/** Returns the geometry of the given type that starts at `cursor`, and moves the cursor past it. */
function readGeometry(column: GeometryColumn, geometryType: number, cursor: GeometryCursor): CoordinatesArray {
    switch (geometryType) {
        case GEOMETRY_TYPE.POINT: {
            const point = readVertices(column, cursor, 1, false);
            advancePointOffsets(column, cursor);
            return [point];
        }
        case GEOMETRY_TYPE.MULTIPOINT: {
            const numPoints = offsetSpan(column.geometryOffsets, cursor.geometryOffset++, "geometry");
            const points = readVertices(column, cursor, numPoints, false);
            cursor.partOffset += numPoints;
            cursor.ringOffset += numPoints;
            return points.map((point) => [point]);
        }
        case GEOMETRY_TYPE.LINESTRING: {
            const line = readLine(column, cursor);
            if (column.geometryOffsets) cursor.geometryOffset++;
            return [line];
        }
        case GEOMETRY_TYPE.POLYGON: {
            const rings = readPolygon(column, cursor);
            if (column.geometryOffsets) cursor.geometryOffset++;
            return rings;
        }
        case GEOMETRY_TYPE.MULTILINESTRING: {
            const numLines = offsetSpan(column.geometryOffsets, cursor.geometryOffset++, "geometry");
            const lines: CoordinatesArray = new Array(numLines);
            for (let i = 0; i < numLines; i++) lines[i] = readLine(column, cursor);
            return lines;
        }
        case GEOMETRY_TYPE.MULTIPOLYGON: {
            const numPolygons = offsetSpan(column.geometryOffsets, cursor.geometryOffset++, "geometry");
            const rings: CoordinatesArray = [];
            for (let i = 0; i < numPolygons; i++) {
                for (const ring of readPolygon(column, cursor)) rings.push(ring);
            }
            return rings;
        }
        default:
            throw new Error(`The specified geometry type (${geometryType}) is currently not supported.`);
    }
}

/** Moves `cursor` past the geometry of the given type that starts there, as {@link readGeometry} does. */
function skipGeometry(column: GeometryColumn, geometryType: number, cursor: GeometryCursor): void {
    switch (geometryType) {
        case GEOMETRY_TYPE.POINT:
            skipVertices(column, cursor, 1);
            advancePointOffsets(column, cursor);
            return;
        case GEOMETRY_TYPE.MULTIPOINT: {
            const numPoints = offsetSpan(column.geometryOffsets, cursor.geometryOffset++, "geometry");
            skipVertices(column, cursor, numPoints);
            cursor.partOffset += numPoints;
            cursor.ringOffset += numPoints;
            return;
        }
        case GEOMETRY_TYPE.LINESTRING:
            skipLine(column, cursor);
            if (column.geometryOffsets) cursor.geometryOffset++;
            return;
        case GEOMETRY_TYPE.POLYGON:
            skipPolygon(column, cursor);
            if (column.geometryOffsets) cursor.geometryOffset++;
            return;
        case GEOMETRY_TYPE.MULTILINESTRING: {
            const numLines = offsetSpan(column.geometryOffsets, cursor.geometryOffset++, "geometry");
            for (let i = 0; i < numLines; i++) skipLine(column, cursor);
            return;
        }
        case GEOMETRY_TYPE.MULTIPOLYGON: {
            const numPolygons = offsetSpan(column.geometryOffsets, cursor.geometryOffset++, "geometry");
            for (let i = 0; i < numPolygons; i++) skipPolygon(column, cursor);
            return;
        }
        default:
            throw new Error(`The specified geometry type (${geometryType}) is currently not supported.`);
    }
}

/** A point takes one entry of each offset stream the column has. */
function advancePointOffsets(column: GeometryColumn, cursor: GeometryCursor): void {
    if (column.geometryOffsets) cursor.geometryOffset++;
    if (column.partOffsets) cursor.partOffset++;
    if (column.ringOffsets) cursor.ringOffset++;
}

/** Returns the number of vertices of the line string at `cursor`, and moves the cursor past its offsets. */
function lineLength(column: GeometryColumn, cursor: GeometryCursor): number {
    const numVertices = column.containsPolygon
        ? offsetSpan(column.ringOffsets, cursor.ringOffset++, "ring")
        : offsetSpan(column.partOffsets, cursor.partOffset, "part");
    cursor.partOffset++;
    return numVertices;
}

function readLine(column: GeometryColumn, cursor: GeometryCursor): Point[] {
    return readVertices(column, cursor, lineLength(column, cursor), false);
}

function skipLine(column: GeometryColumn, cursor: GeometryCursor): void {
    skipVertices(column, cursor, lineLength(column, cursor));
}

/** Returns the number of rings of the polygon at `cursor`, and moves the cursor past its part offset. */
function ringCount(column: GeometryColumn, cursor: GeometryCursor): number {
    const numRings = offsetSpan(column.partOffsets, cursor.partOffset++, "part");
    if (numRings === 0) {
        throw new Error("Invalid geometry: a polygon has no rings");
    }
    return numRings;
}

function readPolygon(column: GeometryColumn, cursor: GeometryCursor): CoordinatesArray {
    const numRings = ringCount(column, cursor);
    const rings: CoordinatesArray = new Array(numRings);
    for (let i = 0; i < numRings; i++) {
        rings[i] = readVertices(column, cursor, offsetSpan(column.ringOffsets, cursor.ringOffset++, "ring"), true);
    }
    return rings;
}

function skipPolygon(column: GeometryColumn, cursor: GeometryCursor): void {
    const numRings = ringCount(column, cursor);
    for (let i = 0; i < numRings; i++) {
        skipVertices(column, cursor, offsetSpan(column.ringOffsets, cursor.ringOffset++, "ring"));
    }
}

/** Returns the `numVertices` vertices at `cursor`, closing them if they form a ring, and moves the cursor past them. */
function readVertices(column: GeometryColumn, cursor: GeometryCursor, numVertices: number, isRing: boolean): Point[] {
    if (column.sequential) {
        const vertices = getLineStringOrRing(column.vertexBuffer, cursor.vertexBufferOffset, numVertices, isRing);
        cursor.vertexBufferOffset += numVertices * 2;
        return vertices;
    }
    const vertices = decodeDictionaryEncodedVertices(
        column.vector.vertexBufferType,
        column.vertexBuffer,
        column.vertexOffsets,
        cursor.vertexOffsetsOffset,
        numVertices,
        isRing,
        column.vector.mortonSettings,
    );
    cursor.vertexOffsetsOffset += numVertices;
    return vertices;
}

function skipVertices(column: GeometryColumn, cursor: GeometryCursor, numVertices: number): void {
    if (column.sequential) {
        cursor.vertexBufferOffset += numVertices * 2;
    } else {
        cursor.vertexOffsetsOffset += numVertices;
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
