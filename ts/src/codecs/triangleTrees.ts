import { assertUint } from "../encoding/encodingUtils.ts";

/**
 * Triangles stored as trees of neighbours, each a `(from, to, apex)` triple entered across `from -> to`.
 * See https://maplibre.org/maplibre-tile-spec/specification/v2/#triangle-trees.
 */
export type TriangleTrees = {
    /** One per triangle in preorder: bit 0 names a child across `to -> apex`, bit 1 one across `apex -> from`. */
    symbols: Uint32Array;
    /** The outline of each tree: the root's `from` and `to`, then the apex of every triangle in order. */
    cycles: Uint32Array;
};

const MAX_SYMBOL = 3;
const FRAME_WORDS = 3;
const INITIAL_FRAMES = 64;
/** The largest index for which an edge, `from * 2^26 + to`, is an exact number. */
const MAX_VERTEX_INDEX = 2 ** 26 - 1;
const NO_TWIN = -1;

/**
 * Rebuilds three vertex indices per symbol. The caller checks them against the vertex count.
 *
 * Symbols are close to random, so the loops have no branch on them: a symbol moves the stack pointer instead.
 */
export function decodeTriangleTrees({ symbols, cycles }: TriangleTrees): Uint32Array {
    const triangleCount = symbols.length;
    const sizes = subtreeSizes(symbols);
    const triangles = new Uint32Array(3 * triangleCount);
    // Each frame is a subtree still to visit: the edge it is entered across, and where its apexes start in `cycles`.
    let frames = new Uint32Array(INITIAL_FRAMES * FRAME_WORDS);
    let cycleStart = 0;
    let node = 0;
    while (node < triangleCount) {
        const treeEnd = node + sizes[node];
        const cycleEnd = cycleStart + 2 + sizes[node];
        if (cycleEnd > cycles.length) {
            throw new Error(`The triangle tree cycles end inside a tree: ${cycleEnd} > ${cycles.length}`);
        }
        frames[0] = cycles[cycleStart];
        frames[1] = cycles[cycleStart + 1];
        frames[2] = cycleStart + 2;
        let top = 0;
        for (; node < treeEnd; node++) {
            const from = frames[top];
            const to = frames[top + 1];
            const firstApex = frames[top + 2];
            const hasLeft = symbols[node] & 1;
            const hasRight = symbols[node] >> 1;
            const apexIndex = firstApex + (sizes[node + 1] & -hasLeft);
            const apex = cycles[apexIndex];
            const out = 3 * node;
            triangles[out] = from;
            triangles[out + 1] = to;
            triangles[out + 2] = apex;

            if (top + 2 * FRAME_WORDS > frames.length) {
                const grown = new Uint32Array(2 * frames.length);
                grown.set(frames);
                frames = grown;
            }
            // The left child goes on top of the right one, since it comes first in preorder.
            frames[top] = from;
            frames[top + 1] = apex;
            frames[top + 2] = apexIndex + 1;
            top += FRAME_WORDS * hasRight;
            frames[top] = apex;
            frames[top + 1] = to;
            frames[top + 2] = firstApex;
            top += FRAME_WORDS * hasLeft - FRAME_WORDS;
        }
        cycleStart = cycleEnd;
    }
    if (cycleStart !== cycles.length) {
        throw new Error(`The triangle trees take ${cycleStart} cycle entries, not ${cycles.length}`);
    }
    return triangles;
}

/**
 * The triangle count of the subtree at each symbol, and a zero past the last one.
 * Children come after their parent, so walking backwards finds both already sized.
 */
function subtreeSizes(symbols: Uint32Array): Uint32Array {
    const end = symbols.length;
    const sizes = new Uint32Array(end + 1);
    let allBits = 0;
    let missing = 0;
    for (let node = end - 1; node >= 0; node--) {
        const symbol = symbols[node];
        const hasLeft = symbol & 1;
        const hasRight = (symbol >> 1) & 1;
        const leftSize = sizes[node + 1] & -hasLeft;
        const right = node + 1 + leftSize;
        allBits |= symbol;
        missing |= (node + 1 === end ? hasLeft : 0) | (right === end ? hasRight : 0);
        sizes[node] = 1 + leftSize + (sizes[right] & -hasRight);
    }
    if ((allBits & ~MAX_SYMBOL) !== 0) {
        throw new Error(`Triangle tree symbol ${symbols.find((symbol) => symbol > MAX_SYMBOL)} is above ${MAX_SYMBOL}`);
    }
    if (missing !== 0) {
        throw new Error("The triangle tree symbols end inside a tree");
    }
    return sizes;
}

/**
 * Joins the triangles of each feature into trees, the inverse of {@link decodeTriangleTrees} up to the order of a feature's triangles and the corner each starts at.
 * `triangleLengths` holds the triangle count of each feature, and no tree spans two of them.
 */
export function encodeTriangleTrees(triangles: Uint32Array, triangleLengths: ArrayLike<number>): TriangleTrees {
    const symbols: number[] = [];
    const cycles: number[] = [];
    const twins = new Int32Array(triangles.length).fill(NO_TWIN);
    let first = 0;
    for (let feature = 0; feature < triangleLengths.length; feature++) {
        const end = first + 3 * triangleLengths[feature];
        if (end > triangles.length) {
            throw new Error(`The triangle lengths take ${end} vertex indices, but there are ${triangles.length}`);
        }
        for (const root of joinTrees(triangles, first, end, twins)) {
            const outline = outlineSides(root, twins);
            const start = outlineStart(triangles, outline);
            pushSymbols(outline[start], twins, symbols);
            for (let i = 0; i < outline.length; i++) {
                cycles.push(triangles[outline[(start + i) % outline.length]]);
            }
        }
        first = end;
    }
    if (first !== triangles.length) {
        throw new Error(`The triangle lengths take ${first} vertex indices, but there are ${triangles.length}`);
    }
    return { symbols: Uint32Array.from(symbols), cycles: Uint32Array.from(cycles) };
}

/**
 * Joins the triangles between the sides `first` and `end`, where side `3 * triangle + k` runs from corner `k` to the next.
 * It records the neighbour across each joined side in `twins` and returns the first side of every root.
 */
function joinTrees(triangles: Uint32Array, first: number, end: number, twins: Int32Array): number[] {
    // The sides of each directed edge, the lowest last.
    const sidesByEdge = new Map<number, number[]>();
    for (let side = end - 1; side >= first; side--) {
        const edge = edgeKey(triangles[side], triangles[nextSide(side)]);
        const sides = sidesByEdge.get(edge);
        if (sides === undefined) {
            sidesByEdge.set(edge, [side]);
        } else {
            sides.push(side);
        }
    }

    const claimed = new Uint8Array((end - first) / 3);
    const triangleOf = (side: number): number => Math.floor((side - first) / 3);
    const roots: number[] = [];
    for (let root = first; root < end; root += 3) {
        if (claimed[triangleOf(root)] === 1) {
            continue;
        }
        claimed[triangleOf(root)] = 1;
        roots.push(root);
        const stack = [root];
        for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
            const left = nextSide(entry);
            const right = nextSide(left);
            for (const side of [right, left]) {
                const facing = sidesByEdge.get(edgeKey(triangles[nextSide(side)], triangles[side])) ?? [];
                while (facing.length > 0 && claimed[triangleOf(facing[facing.length - 1])] === 1) {
                    facing.pop();
                }
                const child = facing.pop();
                if (child !== undefined) {
                    claimed[triangleOf(child)] = 1;
                    twins[side] = child;
                    twins[child] = side;
                    stack.push(child);
                }
            }
        }
    }
    return roots;
}

/** The sides of a tree that join nothing, in winding order from `root`. */
function outlineSides(root: number, twins: Int32Array): number[] {
    const outline = [root];
    const stack = [nextSide(nextSide(root)), nextSide(root)];
    for (let side = stack.pop(); side !== undefined; side = stack.pop()) {
        const child = twins[side];
        if (child === NO_TWIN) {
            outline.push(side);
        } else {
            stack.push(nextSide(nextSide(child)), nextSide(child));
        }
    }
    return outline;
}

/** Where the outline reaches its smallest vertex, so that the cycles of consecutive trees have small deltas. */
function outlineStart(triangles: Uint32Array, outline: readonly number[]): number {
    const stepsByOne = (side: number): boolean => triangles[nextSide(side)] === triangles[side] + 1;
    let best = 0;
    for (let i = 1; i < outline.length; i++) {
        const from = triangles[outline[i]];
        const bestFrom = triangles[outline[best]];
        if (from < bestFrom || (from === bestFrom && stepsByOne(outline[i]) && !stepsByOne(outline[best]))) {
            best = i;
        }
    }
    return best;
}

/** Appends the symbols of the tree entered across `root`, in preorder. */
function pushSymbols(root: number, twins: Int32Array, symbols: number[]): void {
    const stack = [root];
    for (let entry = stack.pop(); entry !== undefined; entry = stack.pop()) {
        const left = twins[nextSide(entry)];
        const right = twins[nextSide(nextSide(entry))];
        symbols.push((left === NO_TWIN ? 0 : 1) | (right === NO_TWIN ? 0 : 2));
        if (right !== NO_TWIN) {
            stack.push(right);
        }
        if (left !== NO_TWIN) {
            stack.push(left);
        }
    }
}

function nextSide(side: number): number {
    return side % 3 === 2 ? side - 2 : side + 1;
}

function edgeKey(from: number, to: number): number {
    assertUint("Triangle vertex index", from, MAX_VERTEX_INDEX);
    assertUint("Triangle vertex index", to, MAX_VERTEX_INDEX);
    return from * (MAX_VERTEX_INDEX + 1) + to;
}
