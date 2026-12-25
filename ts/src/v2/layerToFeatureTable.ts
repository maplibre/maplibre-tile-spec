import type GeometryScaling from "../decoding/geometryScaling.ts";
import FeatureTable from "../vector/featureTable.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import {
    createConstGeometryVector,
    createFlatGeometryVector,
    type GeometryVector,
} from "../vector/geometry/geometryVector.ts";
import { createConstGpuVector, createFlatGpuVector, type GpuVector } from "../vector/geometry/gpuVector.ts";
import type { IdVector } from "../vector/idVector.ts";
import type Vector from "../vector/vector.ts";
import { createIdVector, createPropertyVector, createSharedDictVectors } from "./columnToVector.ts";
import { type ColumnPresence02, DataType02 } from "./columns.ts";
import type { Geometry02 } from "./geometryDecoder.ts";
import type { Layer02, LayerHeader02 } from "./layerDecoder.ts";

/**
 * Turns a decoded v2 layer into the table that v1 layers decode to.
 * A column holds only the values present, and a vector has a slot for every feature, so nullable columns are expanded.
 */
export function toFeatureTable02(
    { header, sharedPresence, geometry, columns }: Layer02,
    geometryScaling?: GeometryScaling,
    idWithinMaxSafeInteger = true,
    integersAsNumbers = false,
): FeatureTable {
    const { featureCount } = header;
    if (geometryScaling) {
        geometryScaling.scale = geometryScaling.extent / header.extent;
        scaleVertices(geometry.vertices, geometryScaling);
    }
    const geometryVector = toGeometryVector(header, geometry);
    let ids: IdVector | undefined;
    const properties: Vector[] = [];
    for (const column of columns) {
        if (column.type === DataType02.SharedDict) {
            const presents = column.children.map(({ presence }) => findPresence(presence, sharedPresence));
            properties.push(...createSharedDictVectors(column, presents));
            continue;
        }
        const present = findPresence(column.presence, sharedPresence);
        if (column.type === DataType02.Id || column.type === DataType02.LongId) {
            ids = createIdVector(column, present, featureCount, idWithinMaxSafeInteger);
        } else {
            properties.push(createPropertyVector(column, present, featureCount));
        }
    }
    return new FeatureTable(header.name, geometryVector, ids, properties, header.extent, integersAsNumbers);
}

/** Scales `vertices` in place to the extent `scaling` asks for, rounding and clamping each coordinate as v1 does. */
function scaleVertices(vertices: Int32Array, { scale = 1, min, max }: GeometryScaling): void {
    for (let i = 0; i < vertices.length; i++) {
        vertices[i] = Math.min(max, Math.max(min, Math.round(vertices[i] * scale)));
    }
}

function toGeometryVector(
    { uniformGeometryType, featureCount }: LayerHeader02,
    geometry: Geometry02,
): GeometryVector | GpuVector {
    const { triangles, vertices } = geometry;
    if (triangles === undefined) {
        return uniformGeometryType === null
            ? createFlatGeometryVector(new Uint32Array(geometry.types), geometry, undefined, vertices)
            : createConstGeometryVector(featureCount, uniformGeometryType, geometry, undefined, vertices);
    }
    const { offsets, indices } = triangles;
    if (geometry.partOffsets !== undefined) {
        return uniformGeometryType === null
            ? createFlatGpuVector(new Uint32Array(geometry.types), offsets, indices, vertices, geometry)
            : createConstGpuVector(featureCount, uniformGeometryType, offsets, indices, vertices, geometry);
    }
    // Without outlines, the spec reads every feature as a MultiPolygon of its triangles.
    const partOffsets = new Uint32Array(indices.length / 3 + 1);
    const ringOffsets = new Uint32Array(partOffsets.length);
    for (let triangle = 1; triangle < partOffsets.length; triangle++) {
        partOffsets[triangle] = triangle;
        ringOffsets[triangle] = 3 * triangle;
    }
    const topology = { geometryOffsets: offsets, partOffsets, ringOffsets };
    return createConstGpuVector(
        featureCount,
        GEOMETRY_TYPE.MULTIPOLYGON,
        offsets,
        indices,
        vertices,
        topology,
        indices,
    );
}

/** Which features have a value, or `null` when every feature has one. */
function findPresence(presence: ColumnPresence02, sharedPresence: readonly BitVector[]): BitVector | null {
    switch (presence.kind) {
        case "all":
            return null;
        case "inline":
            return presence.bits;
        case "shared":
            return sharedPresence[presence.index];
    }
}
