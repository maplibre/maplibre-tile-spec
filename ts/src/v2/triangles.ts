import { decodeTriangleTrees, encodeTriangleTrees, type TriangleTrees } from "../codecs/triangleTrees.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { isPolygon } from "./topology.ts";

/** The triangles the polygons of a layer are cut into. */
export type Triangles02 = {
    /** The first triangle of each feature, and the triangle count at the end. Only polygons own triangles. */
    offsets: Uint32Array;
    /** Three vertices per triangle, counted from the first vertex of the layer and not of the feature as in v1. */
    indices: Uint32Array;
};

/** Rebuilds the triangles of a layer from the `lengths` of its polygon features and their `trees`. */
export function decodeTriangles02(
    types: Uint8Array,
    lengths: Uint32Array,
    trees: TriangleTrees,
    vertexCount: number,
): Triangles02 {
    const offsets = new Uint32Array(types.length + 1);
    let used = 0;
    let end = 0;
    for (let feature = 0; feature < types.length; feature++) {
        if (isPolygon(types[feature])) {
            end += lengths[used++] ?? 0;
        }
        offsets[feature + 1] = end;
    }
    if (used !== lengths.length) {
        throw new Error(`The layer holds ${lengths.length} triangle lengths for ${used} polygon features`);
    }
    if (end !== trees.symbols.length) {
        throw new Error(`The triangle lengths sum to ${end}, but there are ${trees.symbols.length} tree symbols`);
    }
    checkVertices(trees.cycles, vertexCount);
    return { offsets, indices: decodeTriangleTrees(trees) };
}

/**
 * The triangle lengths and trees that decode to `triangles`.
 * `trees` is written as it is where given, since the same triangles can be joined in more than one way.
 */
export function encodeTriangles02(
    types: Uint8Array,
    { offsets, indices }: Triangles02,
    trees: TriangleTrees | undefined,
    vertexCount: number,
): { lengths: Uint32Array; trees: TriangleTrees } {
    if (offsets.length !== types.length + 1) {
        throw new Error(
            `The triangle offsets hold ${offsets.length} entries, but ${types.length} features need ${types.length + 1}`,
        );
    }
    const lengths: number[] = [];
    for (let feature = 0; feature < types.length; feature++) {
        const length = offsets[feature + 1] - offsets[feature];
        if (length < 0) {
            throw new Error(`The triangle offsets decrease from ${offsets[feature]} to ${offsets[feature + 1]}`);
        }
        if (isPolygon(types[feature])) {
            lengths.push(length);
        } else if (length !== 0) {
            throw new Error(`Feature ${feature}, a ${GEOMETRY_TYPE[types[feature]]}, cannot own ${length} triangles`);
        }
    }
    if (offsets[0] !== 0 || 3 * offsets[types.length] !== indices.length) {
        throw new Error(
            `The triangle offsets run from ${offsets[0]} to ${offsets[types.length]}, but there are ${indices.length / 3} triangles`,
        );
    }
    checkVertices(indices, vertexCount);
    if (trees === undefined) {
        return { lengths: Uint32Array.from(lengths), trees: encodeTriangleTrees(indices, lengths) };
    }
    const decoded = decodeTriangleTrees(trees);
    if (decoded.length !== indices.length || decoded.some((vertex, i) => vertex !== indices[i])) {
        throw new Error("The triangle trees given do not decode to the triangles of the geometry");
    }
    return { lengths: Uint32Array.from(lengths), trees };
}

/** Rejects a feature that is not a polygon in a layer that stores its triangles and nothing else. */
export function checkPolygonsOnly02(types: Uint8Array): void {
    const feature = types.findIndex((type) => !isPolygon(type));
    if (feature >= 0) {
        throw new Error(
            `Feature ${feature}, a ${GEOMETRY_TYPE[types[feature]]}, needs outlines the TessPolygons layout does not store`,
        );
    }
}

function checkVertices(indices: Uint32Array, vertexCount: number): void {
    for (const vertex of indices) {
        if (vertex >= vertexCount) {
            throw new Error(`A triangle names vertex ${vertex}, but the layer holds only ${vertexCount} vertices`);
        }
    }
}
