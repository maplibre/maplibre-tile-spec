import { GeometryVector } from "../vector/geometry/geometryVector.ts";
import type { GpuVector } from "../vector/geometry/gpuVector.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { VertexBufferType } from "../vector/geometry/vertexBufferType.ts";
import { decodeZOrderCurve } from "../codecs/zOrderCurve.ts";
import type { TopologyVector } from "../vector/geometry/topologyVector.ts";
import type { MltGeometryColumns } from "./columnTypes.ts";

type OffsetColumns = Pick<
    MltGeometryColumns & { layout: "outlines" },
    "geometryOffsets" | "partOffsets" | "ringOffsets"
>;

function asInt32(buffer: Int32Array | Uint32Array): Int32Array {
    return buffer instanceof Int32Array ? buffer : new Int32Array(buffer.buffer, buffer.byteOffset, buffer.length);
}

function topologyColumns(topology: TopologyVector | undefined): OffsetColumns {
    if (!topology) return {};
    return {
        ...(topology.geometryOffsets && { geometryOffsets: topology.geometryOffsets }),
        ...(topology.partOffsets && { partOffsets: topology.partOffsets }),
        ...(topology.ringOffsets && { ringOffsets: topology.ringOffsets }),
    };
}

function geometryTypes(geometry: GeometryVector | GpuVector): Uint8Array {
    const types = new Uint8Array(geometry.numGeometries);
    for (let i = 0; i < types.length; i++) types[i] = geometry.geometryType(i);
    return types;
}

/** The vertices as `x, y` pairs, with a vertex dictionary and Morton codes expanded. */
function flatVertices(geometry: GeometryVector): Int32Array {
    const { vertexBuffer, vertexOffsets, mortonSettings } = geometry;
    if (!vertexOffsets || vertexOffsets.length === 0) return asInt32(vertexBuffer);

    const vertices = new Int32Array(vertexOffsets.length * 2);
    if (geometry.vertexBufferType === VertexBufferType.MORTON && mortonSettings) {
        for (let i = 0; i < vertexOffsets.length; i++) {
            const vertex = decodeZOrderCurve(
                vertexBuffer[vertexOffsets[i]],
                mortonSettings.numBits,
                mortonSettings.coordinateShift,
            );
            vertices[2 * i] = vertex.x;
            vertices[2 * i + 1] = vertex.y;
        }
        return vertices;
    }
    for (let i = 0; i < vertexOffsets.length; i++) {
        const offset = vertexOffsets[i] * 2;
        vertices[2 * i] = vertexBuffer[offset];
        vertices[2 * i + 1] = vertexBuffer[offset + 1];
    }
    return vertices;
}

function offsetAt(level: Uint32Array | undefined, i: number): number {
    return level === undefined ? i : level[i];
}

function featureTriangleOffsets(types: Uint8Array, triangleOffsets: Uint32Array): Uint32Array {
    const offsets = new Uint32Array(types.length + 1);
    let polygon = 0;
    for (let feature = 0; feature < types.length; feature++) {
        if (types[feature] === GEOMETRY_TYPE.POLYGON || types[feature] === GEOMETRY_TYPE.MULTIPOLYGON) {
            offsets[feature + 1] = offsets[feature] + (triangleOffsets[polygon + 1] - triangleOffsets[polygon]);
            polygon++;
        } else {
            offsets[feature + 1] = offsets[feature];
        }
    }
    if (polygon !== triangleOffsets.length - 1) {
        throw new Error("triangle runs do not match polygon features");
    }
    return offsets;
}

/** Triangle indices rebased to the layer's first vertex. A v1 tile counts from each polygon's own first vertex. */
function indicesFromLayerStart(
    types: Uint8Array,
    topology: TopologyVector,
    triangleOffsets: Uint32Array,
    indexBuffer: Uint32Array,
): Uint32Array {
    const rebased = new Uint32Array(indexBuffer);
    let polygon = 0;
    for (let feature = 0; feature < types.length; feature++) {
        if (types[feature] !== GEOMETRY_TYPE.POLYGON && types[feature] !== GEOMETRY_TYPE.MULTIPOLYGON) continue;

        const firstVertex = offsetAt(
            topology.ringOffsets,
            offsetAt(topology.partOffsets, offsetAt(topology.geometryOffsets, feature)),
        );
        const end = triangleOffsets[polygon + 1] * 3;
        for (let i = triangleOffsets[polygon] * 3; i < end; i++) rebased[i] += firstVertex;
        polygon++;
    }
    return rebased;
}

export function geometryColumns(geometry: GeometryVector | GpuVector): MltGeometryColumns {
    const types = geometryTypes(geometry);
    if (geometry instanceof GeometryVector) {
        return {
            types,
            layout: "outlines",
            dimension: 2,
            vertices: flatVertices(geometry),
            ...topologyColumns(geometry.topologyVector),
        };
    }

    const topology = geometry.topologyVector;
    if (!topology?.partOffsets) {
        throw new Error("A pre-tessellated layer without outline topology is not supported");
    }
    return {
        types,
        layout: "tessPolygonsWithOutlines",
        dimension: 2,
        vertices: asInt32(geometry.vertexBuffer),
        ...topologyColumns(topology),
        triangleOffsets: featureTriangleOffsets(types, geometry.triangleOffsets),
        indexBuffer: indicesFromLayerStart(types, topology, geometry.triangleOffsets, geometry.indexBuffer),
    };
}
