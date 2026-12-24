import { encodeVarintInt32, readVarint02 } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { type Run02, RunKind02 } from "./predictedDecoder.ts";

/** `length` vertices from vertex `start` on, copied from vertex `start - distance` on. */
export type VertexCopy02 = {
    start: number;
    length: number;
    distance: number;
    /** The source steps backwards. */
    backward: boolean;
};

/** A copy whose source is known to be decoded before it. */
export type CheckedVertexCopy02 = VertexCopy02 & {
    /** The ring the source wraps around, or `undefined` for a source outside rings, which steps over the runs. */
    ring: Run02 | undefined;
};

/** Decodes the copy ops of a Predicted payload, which are in vertex order and do not overlap. */
export function decodeVertexCopies02(
    ops: Uint8Array,
    runs: readonly Run02[],
    vertexCount: number,
): CheckedVertexCopy02[] {
    const copies: CheckedVertexCopy02[] = [];
    const offset = new IntWrapper(0);
    let end = 0;
    let near = 0;
    while (offset.get() < ops.length) {
        const start = end + readVarint02(ops, offset, "copy gap");
        const source = readVarint02(ops, offset, "copy source");
        const length = readVarint02(ops, offset, "copy length") + 1;
        while (near < runs.length && runs[near].start + runs[near].length <= start) {
            near++;
        }
        copies.push(checkVertexCopy(start, length, source >>> 1, (source & 1) === 1, runs, vertexCount, near));
        end = start + length;
    }
    return copies;
}

/** Encodes `copies`, rejecting one that does not write the vertices already at its destination. */
export function encodeVertexCopies02(
    copies: readonly VertexCopy02[],
    vertices: Int32Array,
    runs: readonly Run02[],
): Uint8Array {
    const ops: number[] = [];
    const copied = vertices.slice();
    let end = 0;
    for (const { start, length, distance, backward } of copies) {
        if (start < end) {
            throw new Error(`A copy to vertex ${start} starts before the copy ahead of it ends at ${end}`);
        }
        copyVertices02(
            copied,
            checkVertexCopy(start, length, distance, backward, runs, vertices.length / 2, runs.length),
        );
        for (let word = 2 * start; word < 2 * (start + length); word++) {
            if (copied[word] !== vertices[word]) {
                throw new Error(`The copy to vertex ${start} does not write the position of vertex ${word >> 1}`);
            }
        }
        ops.push(start - end, 2 * distance + (backward ? 1 : 0), length - 1);
        end = start + length;
    }
    return encodeVarintInt32(Uint32Array.from(ops));
}

function checkVertexCopy(
    start: number,
    length: number,
    distance: number,
    backward: boolean,
    runs: readonly Run02[],
    vertexCount: number,
    near: number,
): CheckedVertexCopy02 {
    if (length < 1) {
        throw new Error(`The copy to vertex ${start} has a length of ${length}`);
    }
    if (start + length > vertexCount) {
        throw new Error(`A copy of ${length} vertices to vertex ${start} ends past the ${vertexCount} vertices`);
    }
    if (distance < 1 || distance > start) {
        throw new Error(`The copy to vertex ${start} has its source ${distance} vertices before it`);
    }
    if (length === 1 && backward) {
        throw new Error(`The copy of one vertex to vertex ${start} steps backwards`);
    }
    const run = findRun(runs, start - distance, near);
    const ring = run?.kind === RunKind02.Ring ? run : undefined;
    if (backward) {
        // Forwards, the source stays behind the destination. Backwards, it can pass it only at its first wrap.
        const beforeWrap = start - distance - (ring?.start ?? 0) + 1;
        const wrapsTo = ring === undefined ? Number.POSITIVE_INFINITY : ring.start + ring.length - 1;
        if (length > beforeWrap && wrapsTo >= start + beforeWrap) {
            throw new Error(`The copy to vertex ${start} reads a vertex that is not decoded before it`);
        }
    }
    return { start, length, distance, backward, ring };
}

/** Writes the vertices of a copy into the interleaved `(x, y)` pairs `vertices`. */
export function copyVertices02(
    vertices: Int32Array,
    { start, length, distance, backward, ring }: CheckedVertexCopy02,
): void {
    const first = ring === undefined ? 0 : ring.start;
    const last = ring === undefined ? vertices.length / 2 - 1 : ring.start + ring.length - 1;
    let from = start - distance;
    let to = start;
    const end = start + length;
    // One vertex at a time, since a copy longer than its distance reads what it has just written.
    while (to < end) {
        if (backward) {
            for (const stop = Math.min(end, to + from - first + 1); to < stop; to++, from--) {
                vertices[2 * to] = vertices[2 * from];
                vertices[2 * to + 1] = vertices[2 * from + 1];
            }
            from = last;
        } else {
            for (const stop = Math.min(end, to + last - from + 1); to < stop; to++, from++) {
                vertices[2 * to] = vertices[2 * from];
                vertices[2 * to + 1] = vertices[2 * from + 1];
            }
            from = first;
        }
    }
}

/** The run that holds `vertex`, or `undefined` for a point. Searches back from run `near` in doubling steps, since most sources are close. */
function findRun(runs: readonly Run02[], vertex: number, near: number): Run02 | undefined {
    let high = Math.min(near + 1, runs.length);
    if (high < runs.length && runs[high].start <= vertex) {
        high = runs.length;
    }
    let step = 1;
    while (high >= step && runs[high - step].start > vertex) {
        high -= step;
        step *= 2;
    }
    let low = Math.max(0, high - step);
    while (low < high) {
        const middle = (low + high) >>> 1;
        if (runs[middle].start <= vertex) {
            low = middle + 1;
        } else {
            high = middle;
        }
    }
    if (low === 0) {
        return undefined;
    }
    const run = runs[low - 1];
    return vertex < run.start + run.length ? run : undefined;
}
