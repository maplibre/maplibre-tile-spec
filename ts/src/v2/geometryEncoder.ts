import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import type { Geometry02 } from "./geometryDecoder.ts";
import { GeoLayout02, isPlainLayout, LAYOUT_LEVELS, type TopologyLevel02 } from "./geometryLayout.ts";
import type { LayerHeader02 } from "./layerDecoder.ts";
import type { PredictedHeader02 } from "./predictedDecoder.ts";
import { encodePredicted02 } from "./predictedEncoder.ts";
import { Logical02, type Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";
import { encodeTopology02, LEVELS, pointFeatures02, topologyLevels02, vertexRuns02 } from "./topology.ts";

/** How the streams of a geometry section are encoded. */
export interface GeometryEncoding02 {
    predicted: PredictedHeader02;
    /** The physical encoding of every length stream, each logical `None`. */
    lengths: Physical02;
}

/**
 * Writes the geometry section of a layer with a uniform geometry type and a layout without vertex dictionary or tessellation.
 * The offset levels in `geometry` are the ones `header.geometryLayout` stores.
 */
export function encodeGeometry02(
    geometry: Geometry02,
    header: LayerHeader02,
    { predicted, lengths: physical }: GeometryEncoding02,
): Uint8Array {
    const { featureCount, geometryLayout, uniformGeometryType } = header;
    if (uniformGeometryType === null || !isPlainLayout(geometryLayout)) {
        throw new Error(
            "Only v2 layers with a uniform geometry type and a layout without vertex dictionary or tessellation are supported so far",
        );
    }
    if (geometry.types.length !== featureCount || geometry.types.some((type) => type !== uniformGeometryType)) {
        throw new Error(`Every one of the ${featureCount} features must have the uniform geometry type`);
    }
    const stored: readonly TopologyLevel02[] = LAYOUT_LEVELS[geometryLayout];
    const offsets = topologyLevels02(geometry);
    if (LEVELS.some((level) => (offsets[level] !== undefined) !== stored.includes(level))) {
        throw new Error(`The offset levels given are not the ones the ${GeoLayout02[geometryLayout]} layout stores`);
    }

    const lengths = encodeTopology02(geometry.types, geometry);
    const deepest = geometry.ringOffsets ?? geometry.partOffsets ?? geometry.geometryOffsets;
    const vertexCount = deepest === undefined ? featureCount : deepest[deepest.length - 1];
    if (geometry.vertices.length !== 2 * vertexCount) {
        throw new Error(
            `The ${GeoLayout02[geometryLayout]} layout addresses ${vertexCount} vertices, which take ${2 * vertexCount} words, not ${geometry.vertices.length}`,
        );
    }

    const lengthStreams = stored.map((level) =>
        encodeStream02(
            encodeU32Stream02(lengths[level] ?? new Uint32Array(0), physical),
            StreamFamily02.Int32,
            featureCount,
        ),
    );
    const payload = encodePredicted02(
        geometry.vertices,
        vertexRuns02(geometry.types, geometry),
        predicted.runAligned ? pointFeatures02(geometry.types, geometry) : [],
        predicted,
    );
    const vertexStream = encodeStream02(
        { header: { logical: Logical02.Predicted, numValues: vertexCount, zAxis: null }, payload },
        StreamFamily02.Vertex,
        featureCount,
    );
    return concatenateBuffers(...lengthStreams, vertexStream);
}
