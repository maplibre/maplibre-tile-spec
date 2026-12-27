import type GeometryScaling from "../decoding/geometryScaling.ts";
import FeatureTable from "../vector/featureTable.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { createConstGeometryVector, createFlatGeometryVector } from "../vector/geometry/geometryVector.ts";
import type { IdVector } from "../vector/idVector.ts";
import type Vector from "../vector/vector.ts";
import { createIdVector, createPropertyVector } from "./columnToVector.ts";
import { type ColumnPresence02, DataType02 } from "./columns.ts";
import type { Layer02 } from "./layerDecoder.ts";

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
    const { uniformGeometryType, featureCount } = header;
    if (geometryScaling) {
        geometryScaling.scale = geometryScaling.extent / header.extent;
        scaleVertices(geometry.vertices, geometryScaling);
    }
    const geometryVector =
        uniformGeometryType === null
            ? createFlatGeometryVector(new Uint32Array(geometry.types), geometry, undefined, geometry.vertices)
            : createConstGeometryVector(featureCount, uniformGeometryType, geometry, undefined, geometry.vertices);
    let ids: IdVector | undefined;
    const properties: Vector[] = [];
    for (const column of columns) {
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
