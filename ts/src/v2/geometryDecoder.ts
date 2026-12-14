import type IntWrapper from "../decoding/intWrapper.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import type { LayerHeader02 } from "./layerDecoder.ts";
import { decodePredicted02, readPredictedHeader02 } from "./predictedDecoder.ts";
import { decodeStream02, Logical02, StreamFamily02 } from "./streamDecoder.ts";

/** The geometry layout, the low nibble of the layer layout byte. `0xF` is unassigned. */
export enum GeoLayout02 {
    Points = 0x0,
    PointsDict = 0x1,
    MultiPoints = 0x2,
    MultiPointsDict = 0x3,
    Lines = 0x4,
    LinesDict = 0x5,
    MultiLines = 0x6,
    MultiLinesDict = 0x7,
    Polygons = 0x8,
    PolygonsDict = 0x9,
    MultiPolygons = 0xa,
    MultiPolygonsDict = 0xb,
    TessPolygons = 0xc,
    TessPolygonsWithOutlines = 0xd,
    Meshes = 0xe,
}

export interface Geometry02 {
    /** A `GeometryType02` per feature, filled in for a uniform layer too. */
    types: Uint8Array;
    /** Interleaved `(x, y)` pairs. */
    vertices: Int32Array;
}

/**
 * Reads the geometry section of a v2 layer at `offset` and moves `offset` past it.
 * Only the Points layout with a uniform geometry type and `(x, y)` vertices is supported so far.
 */
export function decodeGeometry02(data: Uint8Array, offset: IntWrapper, header: LayerHeader02): Geometry02 {
    const { featureCount, geometryLayout, uniformGeometryType } = header;
    if (uniformGeometryType === null) {
        throw new Error("A v2 types stream is not supported yet");
    }
    if (geometryLayout !== GeoLayout02.Points) {
        throw new Error(`The v2 ${GeoLayout02[geometryLayout]} geometry layout is not supported yet`);
    }

    const stream = decodeStream02(data, offset, StreamFamily02.Vertex, featureCount);
    const vertexHeader = stream.header;
    if (vertexHeader.logical !== Logical02.Predicted) {
        throw new Error(
            `The vertex stream of the Points layout must be Predicted, not ${Logical02[vertexHeader.logical]}`,
        );
    }
    if (vertexHeader.zAxis !== null) {
        throw new Error("Predicted (x, y, z) vertices are not supported yet");
    }
    if (vertexHeader.numValues !== featureCount) {
        throw new Error(
            `The Points layout needs one vertex per feature, but its vertex stream holds ${vertexHeader.numValues} for ${featureCount} features`,
        );
    }

    readPredictedHeader02(stream.payload, featureCount);
    const pointFeatures = Uint32Array.from({ length: featureCount }, (_, i) => i);
    return {
        types: new Uint8Array(featureCount).fill(GEOMETRY_TYPE.POINT),
        vertices: decodePredicted02(stream.payload, [], pointFeatures, featureCount),
    };
}

/** Which length streams a layout stores, in the order it writes them. */
export interface LayoutLengths02 {
    geometries: boolean;
    parts: boolean;
    rings: boolean;
}

/** The length streams of a layout up to {@link GeoLayout02.MultiPolygonsDict}, which a vertex dictionary does not change. */
export function layoutLengths02(layout: GeoLayout02): LayoutLengths02 {
    return {
        geometries: (layout & GeoLayout02.MultiPoints) !== 0,
        parts: layout >= GeoLayout02.Lines,
        rings: layout >= GeoLayout02.Polygons,
    };
}
