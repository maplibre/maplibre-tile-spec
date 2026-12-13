import { bestRiceParameter, RiceWriter } from "../codecs/rice.ts";
import { encodeZigZagInt32Value } from "../codecs/zigZag.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import {
    alignedVertices02,
    COPIES_BIT,
    classifyVertices02,
    guessComponent,
    LINE_GUESS_SHIFT,
    LINE_REFERENCES_BIT,
    type PredictedHeader02,
    RUN_ALIGNED_BIT,
    type Run02,
    rejectUnsupported,
    VERTEX_CLASS_COUNT,
    VertexClass02,
} from "./predictedDecoder.ts";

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
 * Writes the interleaved `(x, y)` pairs `vertices` over `runs` and `pointFeatures` as a Predicted payload with the guesses and run alignment of `header`.
 * Each class takes the parameters that write its residuals in the fewest bits.
 */
export function encodePredicted02(
    vertices: Int32Array,
    runs: readonly Run02[],
    pointFeatures: ArrayLike<number>,
    header: PredictedHeader02,
): Uint8Array {
    rejectUnsupported(header);
    if (vertices.length % 2 !== 0) {
        throw new Error(`${vertices.length} words are not a whole number of (x, y) pairs`);
    }
    const vertexCount = vertices.length / 2;
    const { classes, guesses } = classifyVertices02(runs, vertexCount, header);
    const residuals = new Uint32Array(vertices.length);
    const xs: number[][] = Array.from({ length: VERTEX_CLASS_COUNT }, () => []);
    const ys: number[][] = Array.from({ length: VERTEX_CLASS_COUNT }, () => []);
    let runStart = -1;
    for (let i = 0; i < vertexCount; i++) {
        const c = classes[i];
        for (let axis = 0; axis < 2; axis++) {
            const guess = guessComponent(vertices, i, guesses[i], runStart, axis);
            residuals[2 * i + axis] = encodeZigZagInt32Value((vertices[2 * i + axis] - guess) | 0);
        }
        xs[c].push(residuals[2 * i]);
        ys[c].push(residuals[2 * i + 1]);
        if (c === VertexClass02.Start) {
            runStart = i;
        }
    }

    const out = [encodePredictedHeader02(header)];
    const kx = xs.map(bestRiceParameter);
    const ky = ys.map(bestRiceParameter);
    for (let c = 0; c < VERTEX_CLASS_COUNT; c++) {
        if (xs[c].length > 0) {
            out.push(kx[c] | (ky[c] << 4));
        }
    }
    const aligned = header.runAligned ? alignedVertices02(runs, pointFeatures, vertexCount) : null;
    const bits = new RiceWriter();
    for (let i = 0; i < vertexCount; i++) {
        if (aligned?.[i]) {
            bits.pad();
        }
        bits.write(residuals[2 * i], kx[classes[i]]);
        bits.write(residuals[2 * i + 1], ky[classes[i]]);
    }
    return concatenateBuffers(Uint8Array.from(out), bits.finish());
}
