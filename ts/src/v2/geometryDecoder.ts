import type { TriangleTrees } from "../codecs/triangleTrees.ts";
import type IntWrapper from "../decoding/intWrapper.ts";
import type { TopologyVector } from "../vector/geometry/topologyVector.ts";
import { GeoLayout02, isPlainLayout, isTessellatedLayout, LAYOUT_LEVELS } from "./geometryLayout.ts";
import { GEOMETRY_TYPE_MESH, type LayerHeader02 } from "./layerDecoder.ts";
import { checkPredictedPayload02, decodePredicted02, type PredictedHeader02 } from "./predictedDecoder.ts";
import { decodeStream02, type IntEncoding02, Logical02, StreamFamily02 } from "./streamDecoder.ts";
import { decodeTopology02, type Lengths02, maxTopologyItems02, pointFeatures02, vertexRuns02 } from "./topology.ts";
import { checkPolygonsOnly02, decodeTriangles02, type Triangles02 } from "./triangles.ts";
import { decodeAndRecordU32 } from "./valuesDecoder.ts";
import type { VertexCopy02 } from "./vertexCopies.ts";

/**
 * The geometry of a v2 layer, with the dense offset levels its layout stores.
 * The `TessPolygons` layout stores none, so there only the triangles say which vertices a feature has.
 */
export interface Geometry02 extends TopologyVector {
    /** A `GeometryType02` per feature, filled in for a uniform layer too. */
    types: Uint8Array;
    /** Interleaved `(x, y)` pairs; a polygon ring's closing vertex is not stored. */
    vertices: Int32Array;
    /** Set in the tessellated layouts only. */
    triangles?: Triangles02;
}

/** The part of a geometry section's encoding that the encoder cannot derive from the geometry. */
export type GeometryEncoding02 = {
    predicted: PredictedHeader02;
    /** The vertex copies in vertex order, empty without {@link PredictedHeader02.copies}. */
    copies: VertexCopy02[];
    /**
     * The physical encoding of each `Int32` stream, in stored order: the types, if stored, then each level's lengths.
     * A tessellated layout adds its triangle lengths, tree symbols and tree cycles.
     */
    physicals: IntEncoding02[];
    /** How the triangles are joined. The encoder joins them itself where a tessellated layout has none. */
    trees?: TriangleTrees;
};

/**
 * Reads the geometry section of a v2 layer at `offset` and moves `offset` past it.
 * Only layouts without vertex dictionary or meshes, with `(x, y)` vertices, are supported so far.
 * `encoding` records how the geometry was stored, so the encoder can write the same bytes.
 */
export function decodeGeometry02(
    data: Uint8Array,
    offset: IntWrapper,
    header: LayerHeader02,
): { geometry: Geometry02; encoding: GeometryEncoding02 } {
    const { featureCount, geometryLayout, uniformGeometryType } = header;
    const physicals: IntEncoding02[] = [];
    const typesStream = uniformGeometryType === null ? decodeTypes(data, offset, featureCount, physicals) : null;
    const tessellated = isTessellatedLayout(geometryLayout);
    if (!tessellated && !isPlainLayout(geometryLayout)) {
        throw new Error(`The v2 ${GeoLayout02[geometryLayout]} geometry layout is not supported yet`);
    }
    const lengthStreams = LAYOUT_LEVELS[geometryLayout].map((level) => ({
        level,
        stream: decodeStream02(data, offset, StreamFamily02.Int32, featureCount),
    }));
    const triangleStreams = tessellated
        ? {
              lengths: decodeStream02(data, offset, StreamFamily02.Int32, featureCount),
              symbols: decodeStream02(data, offset, StreamFamily02.Int32, featureCount),
              cycles: decodeStream02(data, offset, StreamFamily02.Int32, featureCount),
          }
        : undefined;

    const stream = decodeStream02(data, offset, StreamFamily02.Predicted, featureCount);
    const vertexHeader = stream.header;
    if (vertexHeader.logical !== Logical02.Predicted) {
        throw new Error(`A predicted vertex stream read as ${Logical02[vertexHeader.logical]}`);
    }
    if (vertexHeader.zAxis !== null) {
        throw new Error("Predicted (x, y, z) vertices are not supported yet");
    }
    const vertexCount = vertexHeader.numValues;
    if (geometryLayout === GeoLayout02.Points && vertexCount !== featureCount) {
        throw new Error(
            `The Points layout needs one vertex per feature, but its vertex stream holds ${vertexCount} for ${featureCount} features`,
        );
    }
    const { predicted } = vertexHeader;
    checkPredictedPayload02(stream.payload, predicted, vertexCount);

    const lengths: Lengths02 = {};
    for (const { level, stream } of lengthStreams) {
        lengths[level] = decodeAndRecordU32(stream, physicals);
    }
    const triangleLengths = triangleStreams && decodeAndRecordU32(triangleStreams.lengths, physicals);
    const trees = triangleStreams && {
        symbols: decodeAndRecordU32(triangleStreams.symbols, physicals),
        cycles: decodeAndRecordU32(triangleStreams.cycles, physicals),
    };
    const maxItems = maxTopologyItems02(lengths, vertexCount) + (triangleLengths?.length ?? 0);
    if (featureCount > maxItems) {
        throw new Error(`${featureCount} features are more than the ${maxItems} lengths and vertices stored`);
    }
    const types = typesStream ?? new Uint8Array(featureCount).fill(uniformGeometryType);
    if (geometryLayout === GeoLayout02.TessPolygons) {
        checkPolygonsOnly02(types);
    }
    const topology = geometryLayout === GeoLayout02.TessPolygons ? {} : decodeTopology02(types, lengths, vertexCount);
    const triangles =
        triangleLengths && trees ? decodeTriangles02(types, triangleLengths, trees, vertexCount) : undefined;
    const copies: VertexCopy02[] = [];
    const vertices = decodePredicted02(
        stream.payload,
        predicted,
        vertexRuns02(types, topology),
        predicted.runAligned ? pointFeatures02(types, topology) : [],
        vertexCount,
        copies,
    );
    return {
        geometry: { types, ...topology, vertices, triangles },
        encoding: { predicted, copies, physicals, trees },
    };
}

/** Reads the types stream a layer without a uniform geometry type leads its geometry section with. */
function decodeTypes(
    data: Uint8Array,
    offset: IntWrapper,
    featureCount: number,
    physicals: IntEncoding02[],
): Uint8Array {
    const types = decodeAndRecordU32(decodeStream02(data, offset, StreamFamily02.Int32, featureCount), physicals);
    if (types.length !== featureCount) {
        throw new Error(`The types stream has a count of ${types.length}, not the feature count ${featureCount}`);
    }
    for (let feature = 0; feature < featureCount; feature++) {
        const type = types[feature];
        if (type === GEOMETRY_TYPE_MESH) {
            throw new Error(
                `The types stream names geometry type Mesh for feature ${feature}, which only a Meshes layer's header byte may name`,
            );
        }
        if (type > GEOMETRY_TYPE_MESH) {
            throw new Error(`The types stream names geometry type ${type} for feature ${feature}, which is unassigned`);
        }
    }
    return Uint8Array.from(types);
}
