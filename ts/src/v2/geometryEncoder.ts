import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import type { Geometry02, GeometryEncoding02 } from "./geometryDecoder.ts";
import { GeoLayout02, isPlainLayout, LAYOUT_LEVELS, type TopologyLevel02 } from "./geometryLayout.ts";
import { GEOMETRY_TYPE_MESH, type LayerHeader02 } from "./layerDecoder.ts";
import { encodePredicted02 } from "./predictedEncoder.ts";
import { Logical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";
import { encodeTopology02, LEVELS, pointFeatures02, topologyLevels02, vertexRuns02 } from "./topology.ts";
import { createNextPhysical02 } from "./valuesEncoder.ts";

/**
 * Writes the geometry section of a layer with a layout without vertex dictionary or tessellation.
 * The offset levels in `geometry` are the ones `header.geometryLayout` stores.
 * A types stream leads the section where `header` names no uniform geometry type.
 */
export function encodeGeometry02(
    geometry: Geometry02,
    header: LayerHeader02,
    { predicted, copies, physicals }: GeometryEncoding02,
): Uint8Array {
    const { featureCount, geometryLayout, uniformGeometryType } = header;
    if (!isPlainLayout(geometryLayout)) {
        throw new Error("Only v2 layouts without vertex dictionary or tessellation are supported so far");
    }
    const { types } = geometry;
    if (types.length !== featureCount) {
        throw new Error(`${featureCount} features need ${featureCount} types, not ${types.length}`);
    }
    if (uniformGeometryType !== null && types.some((type) => type !== uniformGeometryType)) {
        throw new Error(`Every one of the ${featureCount} features must have the uniform geometry type`);
    }
    const meshOrUnassigned = types.findIndex((type) => type >= GEOMETRY_TYPE_MESH);
    if (meshOrUnassigned >= 0) {
        throw new Error(
            `Feature ${meshOrUnassigned} has geometry type ${types[meshOrUnassigned]}, but a layout without meshes holds only types 0 to 5`,
        );
    }
    const stored: readonly TopologyLevel02[] = LAYOUT_LEVELS[geometryLayout];
    const offsets = topologyLevels02(geometry);
    if (LEVELS.some((level) => (offsets[level] !== undefined) !== stored.includes(level))) {
        throw new Error(`The offset levels given are not the ones the ${GeoLayout02[geometryLayout]} layout stores`);
    }

    const lengths = encodeTopology02(types, geometry);
    const deepest = geometry.ringOffsets ?? geometry.partOffsets ?? geometry.geometryOffsets;
    const vertexCount = deepest === undefined ? featureCount : deepest[deepest.length - 1];
    if (geometry.vertices.length !== 2 * vertexCount) {
        throw new Error(
            `The ${GeoLayout02[geometryLayout]} layout addresses ${vertexCount} vertices, which take ${2 * vertexCount} words, not ${geometry.vertices.length}`,
        );
    }

    const nextPhysical = createNextPhysical02(physicals);
    const typesStream =
        uniformGeometryType === null
            ? [
                  encodeStream02(
                      encodeU32Stream02(Uint32Array.from(types), nextPhysical()),
                      StreamFamily02.Int32,
                      featureCount,
                  ),
              ]
            : [];
    const lengthStreams = stored.map((level) =>
        encodeStream02(
            encodeU32Stream02(lengths[level] ?? new Uint32Array(0), nextPhysical()),
            StreamFamily02.Int32,
            featureCount,
        ),
    );
    const payload = encodePredicted02(
        geometry.vertices,
        vertexRuns02(types, geometry),
        predicted.runAligned ? pointFeatures02(types, geometry) : [],
        predicted,
        copies,
    );
    const vertexStream = encodeStream02(
        { header: { logical: Logical02.Predicted, numValues: vertexCount, predicted, zAxis: null }, payload },
        StreamFamily02.Predicted,
        featureCount,
    );
    return concatenateBuffers(...typesStream, ...lengthStreams, vertexStream);
}
