import { bestRiceParameter, RiceWriter } from "../codecs/rice.ts";
import { encodeZigZagInt32Value } from "../codecs/zigZag.ts";
import { encodeVarintInt32 } from "../codecs/varint.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import {
    COPIES_BIT,
    CORNER_RING_LENGTH,
    countVertexClasses02,
    minContinuedLength,
    paddedVertices02,
    StartGuess02,
    LINE_GUESS_SHIFT,
    LINE_REFERENCES_BIT,
    type PredictedHeader02,
    RUN_ALIGNED_BIT,
    rejectUnsupported,
    VERTEX_CLASS_COUNT,
    VertexClass02,
} from "./predictedDecoder.ts";
import { type Run02, RunKind02 } from "./topology.ts";
import { encodeVertexCopies02, type VertexCopy02 } from "./vertexCopies.ts";

enum VertexGuess02 {
    Previous,
    RunStart,
    Corner,
    ContinuedEdge,
}

type VertexPlan02 = {
    classes: Uint8Array;
    guesses: Uint8Array;
};

/** The six bits of `header`, which a predicted vertex stream's encoding byte holds in bits 6-1. */
export function encodePredictedHeader02(header: PredictedHeader02): number {
    return (
        header.startGuess |
        (header.lineGuess << LINE_GUESS_SHIFT) |
        (header.copies ? COPIES_BIT : 0) |
        (header.lineReferences ? LINE_REFERENCES_BIT : 0) |
        (header.runAligned ? RUN_ALIGNED_BIT : 0)
    );
}

/**
 * Each class takes the parameters that write its residuals in the fewest bits. The stream header carries `header`.
 * The caller picks the `copies`, in vertex order.
 */
export function encodePredicted02(
    vertices: Int32Array,
    runs: readonly Run02[],
    pointFeatures: ArrayLike<number>,
    header: PredictedHeader02,
    copies: readonly VertexCopy02[] = [],
): Uint8Array {
    rejectUnsupported(header);
    if (copies.length > 0 && !header.copies) {
        throw new Error(`The header has no copies bit for the ${copies.length} vertex copies`);
    }
    if (vertices.length % 2 !== 0) {
        throw new Error(`${vertices.length} words are not a whole number of (x, y) pairs`);
    }
    const vertexCount = vertices.length / 2;
    const classCounts = countVertexClasses02(runs, vertexCount);
    const { classes, guesses } = classifyVertices02(runs, vertexCount, header);
    const ops = encodeVertexCopies02(copies, vertices, runs);
    const copied = new Uint8Array(vertexCount);
    for (const { start, length } of copies) {
        copied.fill(1, start, start + length);
    }
    const sharedCounts = new Array<number>(VERTEX_CLASS_COUNT).fill(0);
    const residuals = residualsOf(vertices, classes, guesses);
    if (copies.length > 0) {
        for (let i = 0; i < vertexCount; i++) {
            sharedCounts[classes[i]] += copied[i];
        }
    }

    const { xs, ys, starts } = groupByClass(residuals, classes, copied, classCounts, sharedCounts);
    const parameters: number[] = [];
    const kx = new Uint8Array(VERTEX_CLASS_COUNT);
    const ky = new Uint8Array(VERTEX_CLASS_COUNT);
    for (let c = 0; c < VERTEX_CLASS_COUNT; c++) {
        if (starts[c + 1] === starts[c]) {
            continue;
        }
        kx[c] = bestRiceParameter(xs.subarray(starts[c], starts[c + 1]));
        ky[c] = bestRiceParameter(ys.subarray(starts[c], starts[c + 1]));
        parameters.push(kx[c] | (ky[c] << 4));
    }
    const padded = new Uint8Array(header.runAligned ? vertexCount : 0);
    if (header.runAligned) {
        for (const i of paddedVertices02(runs, pointFeatures, vertexCount)) {
            padded[i] = 1;
        }
    }
    const bits = new RiceWriter(vertices.length);
    for (let i = 0; i < vertexCount; i++) {
        if (header.runAligned && padded[i]) {
            bits.pad();
        }
        if (!copied[i]) {
            bits.write(residuals[2 * i], kx[classes[i]]);
            bits.write(residuals[2 * i + 1], ky[classes[i]]);
        }
    }
    const bitData = bits.finish();
    if (!header.copies) {
        return concatenateBuffers(Uint8Array.from(parameters), bitData);
    }
    const storedCounts = sharedCounts.filter((_, c) => classCounts[c] > 0);
    return concatenateBuffers(
        encodeVarintInt32(Uint32Array.from(storedCounts)),
        Uint8Array.from(parameters),
        encodeVarintInt32(Uint32Array.of(bitData.length)),
        bitData,
        ops,
    );
}

/** The zigzag-encoded difference of each component of `vertices` from its guess, in the same interleaved order. */
function residualsOf(vertices: Int32Array, classes: Uint8Array, guesses: Uint8Array): Uint32Array {
    const residuals = new Uint32Array(vertices.length);
    let runStart = -1;
    let previousX = 0;
    let previousY = 0;
    for (let i = 0; i < classes.length; i++) {
        const guess = guesses[i];
        const x = vertices[2 * i];
        const y = vertices[2 * i + 1];
        const guessX = guess === VertexGuess02.Previous ? previousX : guessComponent(vertices, i, guess, runStart, 0);
        const guessY = guess === VertexGuess02.Previous ? previousY : guessComponent(vertices, i, guess, runStart, 1);
        residuals[2 * i] = encodeZigZagInt32Value((x - guessX) | 0);
        residuals[2 * i + 1] = encodeZigZagInt32Value((y - guessY) | 0);
        previousX = x;
        previousY = y;
        if (classes[i] === VertexClass02.Start) {
            runStart = i;
        }
    }
    return residuals;
}

/**
 * The x and y residuals of the vertices that are not `copied`, gathered class by class: class `c` holds the entries
 * from `starts[c]` up to `starts[c + 1]`, in vertex order.
 */
function groupByClass(
    residuals: Uint32Array,
    classes: Uint8Array,
    copied: Uint8Array,
    classCounts: readonly number[],
    sharedCounts: readonly number[],
): { xs: Uint32Array; ys: Uint32Array; starts: Int32Array } {
    const starts = new Int32Array(VERTEX_CLASS_COUNT + 1);
    for (let c = 0; c < VERTEX_CLASS_COUNT; c++) {
        starts[c + 1] = starts[c] + classCounts[c] - sharedCounts[c];
    }
    const next = starts.slice(0, VERTEX_CLASS_COUNT);
    const xs = new Uint32Array(starts[VERTEX_CLASS_COUNT]);
    const ys = new Uint32Array(starts[VERTEX_CLASS_COUNT]);
    for (let i = 0; i < classes.length; i++) {
        if (copied[i]) {
            continue;
        }
        const slot = next[classes[i]]++;
        xs[slot] = residuals[2 * i];
        ys[slot] = residuals[2 * i + 1];
    }
    return { xs, ys, starts };
}

/**
 * The guess for component `axis` of vertex `i` of the interleaved pairs `vertices`, wrapped to 32 bits.
 * `runStart` is the first vertex of the latest run before `i`, or `-1` before the first run.
 */
function guessComponent(vertices: Int32Array, i: number, guess: VertexGuess02, runStart: number, axis: number): number {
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

/** The class and guess of every vertex. */
function classifyVertices02(
    runs: readonly Run02[],
    vertexCount: number,
    { startGuess, lineGuess }: Pick<PredictedHeader02, "startGuess" | "lineGuess">,
): VertexPlan02 {
    const classes = new Uint8Array(vertexCount).fill(VertexClass02.Point);
    const guesses = new Uint8Array(vertexCount).fill(VertexGuess02.Previous);
    const startFrom = startGuess === StartGuess02.RunStart ? VertexGuess02.RunStart : VertexGuess02.Previous;
    const continuedFrom = minContinuedLength(lineGuess);
    for (const { start, length, kind } of runs) {
        if (length === 0) {
            continue;
        }
        const end = start + length;
        classes[start] = VertexClass02.Start;
        guesses[start] = startFrom;
        if (kind === RunKind02.Ring) {
            classes.fill(VertexClass02.Ring, start + 1, end);
            if (length === CORNER_RING_LENGTH) {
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
