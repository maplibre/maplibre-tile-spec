import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import type { TopologyVector } from "../vector/geometry/topologyVector.ts";
import { TopologyLevel02 } from "./geometryLayout.ts";

/** The length streams of a geometry section by level, each stored or not. */
export type Lengths02 = Partial<Record<TopologyLevel02, Uint32Array>>;

export enum RunKind02 {
    Line,
    Ring,
}

/** One polygon ring or line part: `length` vertices from vertex `start`. */
export type Run02 = {
    start: number;
    length: number;
    kind: RunKind02;
};

const MAX_UINT32 = 0xffffffff;

const { Geometries, Parts, Rings } = TopologyLevel02;

/** Every topology level, in the order a layout writes its length streams. */
export const LEVELS = [Geometries, Parts, Rings] as const;

const LEVEL_NAMES = {
    [Geometries]: "geometry",
    [Parts]: "part",
    [Rings]: "ring",
} as const satisfies Record<TopologyLevel02, string>;

/**
 * Rebuilds the dense offset levels of a geometry section from the length streams it stores, which keep their v1 meaning.
 * Every item of a level has one entry: its length where its feature type stores one, and `1` where it does not.
 *
 * `vertexCount` comes from the vertex stream, whose payload bounds it.
 * Every level holds at most as many items as there are stored lengths and vertices, so a larger count is rejected before it is allocated.
 */
export function decodeTopology02(types: Uint8Array, lengths: Lengths02, vertexCount: number): TopologyVector {
    checkReached(types, lengths);
    const maxItems = maxTopologyItems02(lengths, vertexCount);
    const hasRings = lengths[Rings] !== undefined;

    const levels: Uint32Array[] = [];
    let itemCount = types.length;
    const built: (Uint32Array | undefined)[] = [];
    for (const level of LEVELS) {
        const levelLengths = lengths[level];
        if (levelLengths === undefined) {
            continue;
        }
        if (itemCount > maxItems) {
            throw new Error(
                `The ${LEVEL_NAMES[level]} lengths would cover ${itemCount} items, more than the ${maxItems} lengths and vertices stored`,
            );
        }
        const offsets = new Uint32Array(itemCount + 1);
        let used = 0;
        let end = 0;
        forEachItem(types, levels, (feature, item) => {
            const type = types[feature];
            let length = 1;
            if (storesLength(type, level, hasRings)) {
                if (used >= levelLengths.length) {
                    throw new Error(
                        `Feature ${feature} needs more than the ${levelLengths.length} ${LEVEL_NAMES[level]} lengths stored`,
                    );
                }
                length = levelLengths[used++];
                if (length === 0 && level === Parts && hasRings && isPolygon(type)) {
                    throw new Error(`Feature ${feature} has a polygon of 0 rings, which has no exterior`);
                }
            }
            end += length;
            if (end > MAX_UINT32) {
                throw new Error(`The ${LEVEL_NAMES[level]} lengths sum past 2^32 - 1`);
            }
            offsets[item + 1] = end;
        });
        if (used !== levelLengths.length) {
            throw new Error(
                `The ${LEVEL_NAMES[level]} lengths hold ${levelLengths.length} values, but the features read ${used} of them`,
            );
        }
        levels.push(offsets);
        built[level] = offsets;
        itemCount = end;
    }

    if (levels.length === 0 && itemCount !== vertexCount) {
        throw new Error(
            `${itemCount} features without length streams need ${itemCount} vertices, but the layer holds ${vertexCount}`,
        );
    }
    if (itemCount !== vertexCount) {
        throw new Error(`The geometry offsets end at vertex ${itemCount}, but the layer holds ${vertexCount} vertices`);
    }
    return { geometryOffsets: built[Geometries], partOffsets: built[Parts], ringOffsets: built[Rings] };
}

/**
 * The most items any level of a valid topology holds: an item either stores a length or holds one item of the level below, and the deepest level holds the vertices.
 * The feature count is the item count of the outermost level, so a larger one is malformed.
 */
export function maxTopologyItems02(lengths: Lengths02, vertexCount: number): number {
    return LEVELS.reduce((sum, level) => sum + (lengths[level]?.length ?? 0), vertexCount);
}

/**
 * The length streams `topology` stores, the inverse of {@link decodeTopology02}.
 * It rejects offsets {@link decodeTopology02} could not have produced, since their lengths would not decode back to them.
 */
export function encodeTopology02(types: Uint8Array, topology: TopologyVector): Lengths02 {
    const given = topologyLevels02(topology);
    const hasRings = given[Rings] !== undefined;
    const levels: Uint32Array[] = [];
    const encoded: Lengths02 = {};
    let itemCount = types.length;
    for (const level of LEVELS) {
        const offsets = given[level];
        if (offsets === undefined) {
            continue;
        }
        const name = LEVEL_NAMES[level];
        if (offsets.length !== itemCount + 1) {
            throw new Error(
                `The ${name} offsets hold ${offsets.length} entries, but the features reach ${itemCount} items, so they need ${itemCount + 1}`,
            );
        }
        if (offsets[0] !== 0) {
            throw new Error(`The ${name} offsets start at ${offsets[0]}, not 0`);
        }
        const stored: number[] = [];
        forEachItem(types, levels, (feature, item) => {
            const type = types[feature];
            const length = offsets[item + 1] - offsets[item];
            if (length < 0) {
                throw new Error(`The ${name} offsets decrease from ${offsets[item]} to ${offsets[item + 1]}`);
            }
            if (storesLength(type, level, hasRings)) {
                if (length === 0 && level === Parts && hasRings && isPolygon(type)) {
                    throw new Error(`Feature ${feature} has a polygon of 0 rings, which has no exterior`);
                }
                stored.push(length);
            } else if (length !== 1) {
                throw new Error(
                    `Feature ${feature}, a ${GEOMETRY_TYPE[type]}, stores no ${name} length, so it holds 1 item there, not ${length}`,
                );
            }
        });
        levels.push(offsets);
        encoded[level] = Uint32Array.from(stored);
        itemCount = offsets[itemCount];
    }
    checkReached(types, encoded);
    return encoded;
}

/**
 * The rings and line parts of a layer in vertex order, which Predicted vertices are guessed over.
 * Points belong to no run.
 */
export function vertexRuns02(types: Uint8Array, topology: TopologyVector): Run02[] {
    const levels = presentLevels(topology);
    const deepest = levels.pop();
    if (deepest === undefined) {
        return [];
    }
    const runs: Run02[] = [];
    for (let feature = 0; feature < types.length; feature++) {
        const type = types[feature];
        if (!isLine(type) && !isPolygon(type)) {
            continue;
        }
        const kind = isLine(type) ? RunKind02.Line : RunKind02.Ring;
        const [first, end] = itemRange(levels, feature);
        for (let run = first; run < end; run++) {
            runs.push({ start: deepest[run], length: deepest[run + 1] - deepest[run], kind });
        }
    }
    return runs;
}

/** The first vertex of every feature that is neither a line nor a polygon, in order, where run-aligned Predicted bit data pads. */
export function pointFeatures02(types: Uint8Array, topology: TopologyVector): Uint32Array {
    const levels = presentLevels(topology);
    const deepest = levels.pop();
    const starts: number[] = [];
    for (let feature = 0; feature < types.length; feature++) {
        const type = types[feature];
        if (isLine(type) || isPolygon(type)) {
            continue;
        }
        starts.push(deepest === undefined ? feature : deepest[itemRange(levels, feature)[0]]);
    }
    return Uint32Array.from(starts);
}

/**
 * Rejects a feature that reaches a level the section does not store.
 * A multi geometry of length 0 reaches no level below its geometry lengths.
 */
function checkReached(types: Uint8Array, lengths: Lengths02): void {
    const geometries = lengths[Geometries];
    const parts = lengths[Parts];
    const rings = lengths[Rings];
    if (geometries !== undefined && parts !== undefined && rings !== undefined) {
        return;
    }
    let multi = 0;
    for (let feature = 0; feature < types.length; feature++) {
        const type = types[feature];
        if (type >= GEOMETRY_TYPE.MULTIPOINT) {
            if (geometries === undefined) {
                throw new Error(
                    `Feature ${feature}, a ${GEOMETRY_TYPE[type]}, needs geometry lengths the layout does not store`,
                );
            }
            if (geometries[multi++] === 0) {
                continue;
            }
        }
        if (parts === undefined && (isLine(type) || isPolygon(type))) {
            throw new Error(
                `Feature ${feature}, a ${GEOMETRY_TYPE[type]}, needs part lengths the layout does not store`,
            );
        }
        if (rings === undefined && isPolygon(type)) {
            throw new Error(
                `Feature ${feature}, a ${GEOMETRY_TYPE[type]}, needs ring lengths the layout does not store`,
            );
        }
    }
}

/**
 * Whether an item of a feature of `type` stores its length at `level`, or holds exactly one item there.
 * A line stores its vertex count at the ring level where there is one, and at the part level otherwise.
 */
function storesLength(type: number, level: TopologyLevel02, hasRings: boolean): boolean {
    switch (level) {
        case Geometries:
            return type >= GEOMETRY_TYPE.MULTIPOINT;
        case Parts:
            return hasRings ? isPolygon(type) : isLine(type);
        case Rings:
            return isLine(type) || isPolygon(type);
    }
}

/** Calls `visit` for every item of the level below `levels`, in order, with the feature it belongs to. */
function forEachItem(
    types: Uint8Array,
    levels: readonly Uint32Array[],
    visit: (feature: number, item: number) => void,
): void {
    for (let feature = 0; feature < types.length; feature++) {
        const [first, end] = itemRange(levels, feature);
        for (let item = first; item < end; item++) {
            visit(feature, item);
        }
    }
}

/** The items of `feature` in the level below `levels`. */
function itemRange(levels: readonly Uint32Array[], feature: number): [number, number] {
    let first = feature;
    let end = feature + 1;
    for (const level of levels) {
        first = level[first];
        end = level[end];
    }
    return [first, end];
}

/** The offset levels of `topology`, indexed by {@link TopologyLevel02}. */
export function topologyLevels02({
    geometryOffsets,
    partOffsets,
    ringOffsets,
}: TopologyVector): (Uint32Array | undefined)[] {
    return [geometryOffsets, partOffsets, ringOffsets];
}

function presentLevels(topology: TopologyVector): Uint32Array[] {
    return topologyLevels02(topology).filter((level) => level !== undefined);
}

function isLine(type: number): boolean {
    return type === GEOMETRY_TYPE.LINESTRING || type === GEOMETRY_TYPE.MULTILINESTRING;
}

function isPolygon(type: number): boolean {
    return type === GEOMETRY_TYPE.POLYGON || type === GEOMETRY_TYPE.MULTIPOLYGON;
}
