import { RiceReader } from "../codecs/rice.ts";
import { decodeZigZagInt32Value } from "../codecs/zigZag.ts";

/** The guess for the first vertex of a run, bit 0 of the header byte. */
export enum StartGuess02 {
    /** The vertex before it. */
    Previous,
    /** The first vertex of the run before, or the origin for the first run. */
    RunStart,
}

/** The guess for a line part vertex from the third on, bits 1-2 of the header byte. `3` is reserved. */
export enum LineGuess02 {
    /** The vertex before it. */
    Previous,
    /** The last edge continued in line parts of six or more vertices, the vertex before it in shorter ones. */
    ContinuedFromSix,
    /** The last edge continued. */
    ContinuedFromThree,
}

/** The header byte of a Predicted vertex payload. */
export interface PredictedHeader02 {
    startGuess: StartGuess02;
    lineGuess: LineGuess02;
    /** The payload holds vertex copies. */
    copies: boolean;
    /** The payload holds line endpoint references. */
    lineReferences: boolean;
    /** The bit data pads to a byte before the first vertex of every run and of every point feature. */
    runAligned: boolean;
}

export const START_GUESS_BIT = 0x01;
export const LINE_GUESS_SHIFT = 1;
export const COPIES_BIT = 0x08;
export const LINE_REFERENCES_BIT = 0x10;
export const RUN_ALIGNED_BIT = 0x20;
const LINE_GUESS_MASK = 0x3;
const RESERVED_BITS = 0xc0;

export enum RunKind02 {
    Line,
    Ring,
}

/** One polygon ring or line part: `length` vertices from vertex `start`. */
export interface Run02 {
    start: number;
    length: number;
    kind: RunKind02;
}

/** The class of a vertex, which picks its Rice parameters. */
export enum VertexClass02 {
    Start,
    Point,
    Ring,
    /** The fourth vertex of a ring of exactly four. */
    Corner,
    LineSecond,
    Line,
}

export const VERTEX_CLASS_COUNT = 6;

/** What a vertex is guessed from. */
export enum VertexGuess02 {
    /** The vertex before it, or the origin for vertex 0. */
    Previous,
    /** The first vertex of the run before, or the origin for the first run. */
    RunStart,
    /** The parallelogram `p[i-3] + p[i-1] - p[i-2]`. */
    Corner,
    /** The last edge continued, `2 p[i-1] - p[i-2]`. */
    ContinuedEdge,
}

/** The class and the guess of every vertex. */
export interface VertexPlan02 {
    classes: Uint8Array;
    guesses: Uint8Array;
}

const QUAD = 4;

export function decodePredictedHeader02(byte: number): PredictedHeader02 {
    if ((byte & RESERVED_BITS) !== 0) {
        throw new Error(`Predicted header byte 0x${hexByte(byte)} sets the reserved bits 7-6`);
    }
    const lineGuess = (byte >> LINE_GUESS_SHIFT) & LINE_GUESS_MASK;
    if (lineGuess > LineGuess02.ContinuedFromThree) {
        throw new Error(`Predicted header byte 0x${hexByte(byte)} has the reserved line guess 3`);
    }
    return {
        startGuess: byte & START_GUESS_BIT,
        lineGuess,
        copies: (byte & COPIES_BIT) !== 0,
        lineReferences: (byte & LINE_REFERENCES_BIT) !== 0,
        runAligned: (byte & RUN_ALIGNED_BIT) !== 0,
    };
}

/**
 * The class and the guess of each of `vertexCount` vertices over `runs`, which only the topology and the header's guesses decide.
 * Runs must be in vertex order and must not overlap.
 */
export function classifyVertices02(
    runs: readonly Run02[],
    vertexCount: number,
    { startGuess, lineGuess }: Pick<PredictedHeader02, "startGuess" | "lineGuess">,
): VertexPlan02 {
    const classes = new Uint8Array(vertexCount).fill(VertexClass02.Point);
    const guesses = new Uint8Array(vertexCount).fill(VertexGuess02.Previous);
    const startFrom = startGuess === StartGuess02.RunStart ? VertexGuess02.RunStart : VertexGuess02.Previous;
    const continuedFrom = minContinuedLength(lineGuess);
    let end = 0;
    for (const { start, length, kind } of runs) {
        if (start < end) {
            throw new Error(`A run at vertex ${start} starts before the run ahead of it ends at ${end}`);
        }
        if (length === 0) {
            continue;
        }
        end = start + length;
        if (end > vertexCount) {
            throw new Error(`A run of ${length} vertices at vertex ${start} ends past the ${vertexCount} vertices`);
        }
        classes[start] = VertexClass02.Start;
        guesses[start] = startFrom;
        if (kind === RunKind02.Ring) {
            classes.fill(VertexClass02.Ring, start + 1, end);
            if (length === QUAD) {
                classes[start + 3] = VertexClass02.Corner;
                guesses[start + 3] = VertexGuess02.Corner;
            }
        } else if (length >= 2) {
            classes[start + 1] = VertexClass02.LineSecond;
            classes.fill(VertexClass02.Line, start + 2, end);
            if (length >= continuedFrom) {
                guesses.fill(VertexGuess02.ContinuedEdge, start + 2, end);
            }
        }
    }
    return { classes, guesses };
}

/**
 * Decodes the `vertexCount` interleaved `(x, y)` pairs of a Predicted payload over `runs`, the rings and line parts of the layer in vertex order.
 * `pointFeatures` holds the first vertex of every point feature in ascending order, which only run-aligned bit data reads.
 * See https://maplibre.org/maplibre-tile-spec/encodings/#predicted-vertices.
 */
export function decodePredicted02(
    payload: Uint8Array,
    runs: readonly Run02[],
    pointFeatures: ArrayLike<number>,
    vertexCount: number,
): Int32Array {
    if (payload.length === 0) {
        throw new Error("A Predicted vertex payload has no header byte");
    }
    const header = decodePredictedHeader02(payload[0]);
    rejectUnsupported(header);
    const { classes, guesses } = classifyVertices02(runs, vertexCount, header);
    const counts = new Array<number>(VERTEX_CLASS_COUNT).fill(0);
    for (const c of classes) {
        counts[c]++;
    }

    const kx = new Uint8Array(VERTEX_CLASS_COUNT);
    const ky = new Uint8Array(VERTEX_CLASS_COUNT);
    let pos = 1;
    for (let c = 0; c < VERTEX_CLASS_COUNT; c++) {
        if (counts[c] === 0) {
            continue;
        }
        if (pos >= payload.length) {
            throw new Error(
                `The Predicted vertex payload ends before the Rice parameters of the ${VertexClass02[c]} class`,
            );
        }
        kx[c] = payload[pos] & 0xf;
        ky[c] = payload[pos] >> 4;
        pos++;
    }

    const bits = new RiceReader(payload.subarray(pos));
    const aligned = header.runAligned ? alignedVertices02(runs, pointFeatures, vertexCount) : null;
    const vertices = new Int32Array(2 * vertexCount);
    let runStart = -1;
    for (let i = 0; i < vertexCount; i++) {
        if (aligned?.[i]) {
            bits.align();
        }
        const c = classes[i];
        const guess = guesses[i];
        vertices[2 * i] = guessComponent(vertices, i, guess, runStart, 0) + decodeZigZagInt32Value(bits.read(kx[c]));
        vertices[2 * i + 1] =
            guessComponent(vertices, i, guess, runStart, 1) + decodeZigZagInt32Value(bits.read(ky[c]));
        if (c === VertexClass02.Start) {
            runStart = i;
        }
    }
    bits.finish();
    return vertices;
}

/**
 * The guess for component `axis` of vertex `i` of the interleaved pairs `vertices`, wrapped to 32 bits.
 * `runStart` is the first vertex of the latest run before `i`, or `-1` before the first run.
 */
export function guessComponent(
    vertices: Int32Array,
    i: number,
    guess: VertexGuess02,
    runStart: number,
    axis: number,
): number {
    const previous = i > 0 ? vertices[2 * (i - 1) + axis] : 0;
    switch (guess) {
        case VertexGuess02.Previous:
            return previous;
        case VertexGuess02.RunStart:
            return runStart < 0 ? 0 : vertices[2 * runStart + axis];
        case VertexGuess02.Corner:
            return (vertices[2 * (i - 3) + axis] + previous - vertices[2 * (i - 2) + axis]) | 0;
        case VertexGuess02.ContinuedEdge:
            return (2 * previous - vertices[2 * (i - 2) + axis]) | 0;
    }
}

export function rejectUnsupported(header: PredictedHeader02): void {
    if (header.copies) {
        throw new Error("Predicted vertex copies are not supported yet");
    }
    if (header.lineReferences) {
        throw new Error("Predicted line endpoint references are not supported yet");
    }
}

/**
 * Marks the vertices run-aligned bit data pads before: the first of every run, and the first of every point feature.
 * A point feature start inside a run or past the last vertex comes only from malformed topology, and pads nothing.
 */
export function alignedVertices02(
    runs: readonly Run02[],
    pointFeatures: ArrayLike<number>,
    vertexCount: number,
): Uint8Array {
    const aligned = new Uint8Array(vertexCount);
    const inRun = new Uint8Array(vertexCount);
    for (const { start, length } of runs) {
        if (length > 0) {
            aligned[start] = 1;
            inRun.fill(1, start, start + length);
        }
    }
    for (let f = 0; f < pointFeatures.length; f++) {
        const start = pointFeatures[f];
        if (start < vertexCount && !inRun[start]) {
            aligned[start] = 1;
        }
    }
    return aligned;
}

function minContinuedLength(lineGuess: LineGuess02): number {
    switch (lineGuess) {
        case LineGuess02.Previous:
            return Number.POSITIVE_INFINITY;
        case LineGuess02.ContinuedFromSix:
            return 6;
        case LineGuess02.ContinuedFromThree:
            return 3;
    }
}

function hexByte(byte: number): string {
    return byte.toString(16).padStart(2, "0");
}
