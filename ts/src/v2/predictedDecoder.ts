import { RiceReader } from "../codecs/rice.ts";
import { readVarint02 } from "../codecs/varint.ts";
import { decodeZigZagInt32Value } from "../codecs/zigZag.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { type CheckedVertexCopy02, copyVertices02, decodeVertexCopies02, type VertexCopy02 } from "./vertexCopies.ts";

/** The guess for the first vertex of a run, bit 0 of the predicted header. */
export enum StartGuess02 {
    Previous,
    /** The first vertex of the run before, or the origin for the first run. */
    RunStart,
}

/** The guess for a line part vertex from the third on, bits 1-2 of the predicted header. `3` is reserved. */
export enum LineGuess02 {
    Previous,
    ContinuedFromSix,
    ContinuedFromThree,
}

/** The six header bits a predicted vertex stream's encoding byte holds in bits 6-1. */
export interface PredictedHeader02 {
    startGuess: StartGuess02;
    lineGuess: LineGuess02;
    copies: boolean;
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
/** The vertices whose `(x, y)` pairs fill the 64 MiB the Rust decoder allows a tile by default. */
const MAX_COPIED_VERTICES = 2 ** 23;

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
    Corner,
    LineSecond,
    Line,
}

export const VERTEX_CLASS_COUNT = 6;
/** Only a ring of this length has a corner. */
export const CORNER_RING_LENGTH = 4;

/** Reads the six `bits` of a predicted header. */
export function decodePredictedHeader02(bits: number): PredictedHeader02 {
    const lineGuess = (bits >> LINE_GUESS_SHIFT) & LINE_GUESS_MASK;
    if (lineGuess > LineGuess02.ContinuedFromThree) {
        throw new Error(`Predicted header 0x${hexByte(bits)} has the reserved line guess 3`);
    }
    return {
        startGuess: bits & START_GUESS_BIT,
        lineGuess,
        copies: (bits & COPIES_BIT) !== 0,
        lineReferences: (bits & LINE_REFERENCES_BIT) !== 0,
        runAligned: (bits & RUN_ALIGNED_BIT) !== 0,
    };
}

/**
 * Decodes the `vertexCount` interleaved `(x, y)` pairs of a Predicted payload over `runs`, the rings and line parts of the layer in vertex order.
 * `pointFeatures` holds the first vertex of every point feature in ascending order, which only run-aligned bit data reads.
 * `recordedCopies` takes the vertex copies, so the encoder can write the same ones.
 * See https://maplibre.org/maplibre-tile-spec/encodings/#predicted-vertices.
 */
export function decodePredicted02(
    payload: Uint8Array,
    header: PredictedHeader02,
    runs: readonly Run02[],
    pointFeatures: ArrayLike<number>,
    vertexCount: number,
    recordedCopies: VertexCopy02[] = [],
): Int32Array {
    checkPredictedPayload02(payload, header, vertexCount);
    const { residualCounts, kx, ky, bitData, copies } = decodePredictedSections02(payload, header, runs, vertexCount);
    const vertices = new Int32Array(2 * vertexCount);
    const bits = new RiceReader(bitData);
    const pads = header.runAligned ? paddedVertices(runs, pointFeatures, vertexCount) : [];
    const residuals = new ResidualDecoder02(vertices, bits, runs, header, kx, ky, residualCounts, pads);
    let end = 0;
    for (const copy of copies) {
        residuals.decode(end, copy.start);
        copyVertices02(vertices, copy);
        recordedCopies.push(copy);
        end = copy.start + copy.length;
    }
    residuals.decode(end, vertexCount);
    residuals.finish();
    return vertices;
}

type PredictedSections02 = {
    /** The vertices of each class that no copy writes, by the shared vertex counts. */
    residualCounts: number[];
    /** The Rice parameters of each class, `0` for a class without residuals. */
    kx: Uint8Array;
    ky: Uint8Array;
    bitData: Uint8Array;
    copies: CheckedVertexCopy02[];
};

/** Splits a Predicted payload into its sections. */
function decodePredictedSections02(
    payload: Uint8Array,
    header: PredictedHeader02,
    runs: readonly Run02[],
    vertexCount: number,
): PredictedSections02 {
    const residualCounts = countVertexClasses02(runs, vertexCount);
    const offset = new IntWrapper(0);
    if (header.copies) {
        for (let c = 0; c < VERTEX_CLASS_COUNT; c++) {
            const count = residualCounts[c];
            if (count === 0) {
                continue;
            }
            const shared = readVarint02(payload, offset, "shared vertex count");
            if (shared > count) {
                throw new Error(`The ${VertexClass02[c]} class shares ${shared} vertices, but holds only ${count}`);
            }
            residualCounts[c] = count - shared;
        }
    }

    const kx = new Uint8Array(VERTEX_CLASS_COUNT);
    const ky = new Uint8Array(VERTEX_CLASS_COUNT);
    let pos = offset.get();
    for (let c = 0; c < VERTEX_CLASS_COUNT; c++) {
        if (residualCounts[c] === 0) {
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
    if (!header.copies) {
        return { residualCounts, kx, ky, bitData: payload.subarray(pos), copies: [] };
    }

    offset.set(pos);
    const byteLength = readVarint02(payload, offset, "bit data length");
    pos = offset.get();
    if (byteLength > payload.length - pos) {
        throw new Error(
            `The Predicted bit data takes ${byteLength} bytes, but the payload holds ${payload.length - pos} more`,
        );
    }
    return {
        residualCounts,
        kx,
        ky,
        bitData: payload.subarray(pos, pos + byteLength),
        copies: decodeVertexCopies02(payload.subarray(pos + byteLength), runs, vertexCount),
    };
}

/** Counts the vertices of each {@link VertexClass02}, rejecting runs that overlap or end past the last vertex. */
export function countVertexClasses02(runs: readonly Run02[], vertexCount: number): number[] {
    const counts = new Array<number>(VERTEX_CLASS_COUNT).fill(0);
    let points = vertexCount;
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
        points -= length;
        counts[VertexClass02.Start]++;
        if (kind === RunKind02.Ring) {
            const corners = length === CORNER_RING_LENGTH ? 1 : 0;
            counts[VertexClass02.Corner] += corners;
            counts[VertexClass02.Ring] += length - 1 - corners;
        } else if (length >= 2) {
            counts[VertexClass02.LineSecond]++;
            counts[VertexClass02.Line] += length - 2;
        }
    }
    counts[VertexClass02.Point] = points;
    return counts;
}

/** Decodes the stretches of vertices between copies from their residuals, run by run. */
class ResidualDecoder02 {
    /** The run that holds the next vertex or comes after it. */
    private run = 0;
    private previousRunStart = -1;
    private pad = 0;
    private readonly fromRunStart: boolean;
    private readonly continuedFrom: number;

    constructor(
        private readonly vertices: Int32Array,
        private readonly bits: RiceReader,
        private readonly runs: readonly Run02[],
        header: PredictedHeader02,
        private readonly kx: Uint8Array,
        private readonly ky: Uint8Array,
        private readonly residualCounts: number[],
        /** The vertices the bit data pads before. */
        private readonly pads: readonly number[],
    ) {
        this.fromRunStart = header.startGuess === StartGuess02.RunStart;
        this.continuedFrom = minContinuedLength(header.lineGuess);
    }

    /** Decodes the vertices `from` to `to`; every vertex before `from` is decoded already. */
    decode(from: number, to: number): void {
        const { runs, pads } = this;
        let i = from;
        while (i < to) {
            while (this.run < runs.length && runs[this.run].start + runs[this.run].length <= i) {
                if (runs[this.run].length > 0) {
                    this.previousRunStart = runs[this.run].start;
                }
                this.run++;
            }
            if (this.pad < pads.length && pads[this.pad] <= i) {
                this.bits.align();
                while (this.pad < pads.length && pads[this.pad] <= i) {
                    this.pad++;
                }
            }
            const start = this.run < runs.length ? runs[this.run].start : to;
            if (i < start) {
                const stop = Math.min(to, start, this.pad < pads.length ? pads[this.pad] : to);
                this.deltas(VertexClass02.Point, i, stop);
                i = stop;
                continue;
            }
            const { length, kind } = runs[this.run];
            const end = start + length;
            const stop = Math.min(to, end);
            if (i === start) {
                this.vertexAfter(VertexClass02.Start, i, this.fromRunStart ? this.previousRunStart : i - 1);
                i++;
            }
            if (kind === RunKind02.Ring) {
                if (length === CORNER_RING_LENGTH) {
                    this.deltas(VertexClass02.Ring, i, Math.min(stop, end - 1));
                    if (stop === end) {
                        this.corner(end - 1);
                    }
                } else {
                    this.deltas(VertexClass02.Ring, i, stop);
                }
            } else {
                if (i === start + 1 && i < stop) {
                    this.vertexAfter(VertexClass02.LineSecond, i, i - 1);
                    i++;
                }
                if (length >= this.continuedFrom) {
                    this.continuedEdges(i, stop);
                } else {
                    this.deltas(VertexClass02.Line, i, stop);
                }
            }
            i = stop;
        }
    }

    finish(): void {
        const c = this.residualCounts.findIndex((left) => left !== 0);
        if (c >= 0) {
            throw new Error(
                `The ${VertexClass02[c]} class has a shared vertex count that differs from the vertices copied`,
            );
        }
        this.bits.finish();
    }

    private vertexAfter(c: VertexClass02, i: number, guess: number): void {
        const { vertices, bits } = this;
        this.residualCounts[c]--;
        const x = guess < 0 ? 0 : vertices[2 * guess];
        const y = guess < 0 ? 0 : vertices[2 * guess + 1];
        vertices[2 * i] = x + decodeZigZagInt32Value(bits.read(this.kx[c]));
        vertices[2 * i + 1] = y + decodeZigZagInt32Value(bits.read(this.ky[c]));
    }

    private corner(i: number): void {
        const { vertices: v, bits } = this;
        this.residualCounts[VertexClass02.Corner]--;
        const at = 2 * i;
        v[at] = v[at - 6] + v[at - 2] - v[at - 4] + decodeZigZagInt32Value(bits.read(this.kx[VertexClass02.Corner]));
        v[at + 1] =
            v[at - 5] + v[at - 1] - v[at - 3] + decodeZigZagInt32Value(bits.read(this.ky[VertexClass02.Corner]));
    }

    private deltas(c: VertexClass02, from: number, to: number): void {
        if (from >= to) {
            return;
        }
        const { vertices, bits } = this;
        const kx = this.kx[c];
        const ky = this.ky[c];
        this.residualCounts[c] -= to - from;
        let x = from > 0 ? vertices[2 * from - 2] : 0;
        let y = from > 0 ? vertices[2 * from - 1] : 0;
        for (let i = from; i < to; i++) {
            x = (x + decodeZigZagInt32Value(bits.read(kx))) | 0;
            y = (y + decodeZigZagInt32Value(bits.read(ky))) | 0;
            vertices[2 * i] = x;
            vertices[2 * i + 1] = y;
        }
    }

    private continuedEdges(from: number, to: number): void {
        if (from >= to) {
            return;
        }
        const { vertices: v, bits } = this;
        const kx = this.kx[VertexClass02.Line];
        const ky = this.ky[VertexClass02.Line];
        this.residualCounts[VertexClass02.Line] -= to - from;
        for (let at = 2 * from; at < 2 * to; at += 2) {
            v[at] = 2 * v[at - 2] - v[at - 4] + decodeZigZagInt32Value(bits.read(kx));
            v[at + 1] = 2 * v[at - 1] - v[at - 3] + decodeZigZagInt32Value(bits.read(ky));
        }
    }
}

function paddedVertices(runs: readonly Run02[], pointFeatures: ArrayLike<number>, vertexCount: number): number[] {
    const aligned = alignedVertices02(runs, pointFeatures, vertexCount);
    const pads: number[] = [];
    for (let i = 0; i < vertexCount; i++) {
        if (aligned[i]) {
            pads.push(i);
        }
    }
    return pads;
}

/**
 * Rejects a header this decoder does not support yet and a vertex count that is too large, before anything is allocated for it.
 * Without shared vertices, every vertex takes at least one bit per axis.
 * With copies, a few bytes hold any number of vertices, so only a fixed limit bounds them.
 */
export function checkPredictedPayload02(payload: Uint8Array, header: PredictedHeader02, vertexCount: number): void {
    rejectUnsupported(header);
    if (header.copies) {
        if (vertexCount > MAX_COPIED_VERTICES) {
            throw new Error(
                `A layer with vertex copies holds ${vertexCount} vertices, more than the ${MAX_COPIED_VERTICES} supported`,
            );
        }
    } else if (vertexCount > 4 * payload.length) {
        throw new Error(`A Predicted payload of ${payload.length} bytes cannot hold ${vertexCount} vertices`);
    }
}

export function rejectUnsupported(header: PredictedHeader02): void {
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

export function minContinuedLength(lineGuess: LineGuess02): number {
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
