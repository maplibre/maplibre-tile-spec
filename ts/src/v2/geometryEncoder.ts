import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { GeoLayout02, type Geometry02 } from "./geometryDecoder.ts";
import type { LayerHeader02 } from "./layerDecoder.ts";
import type { PredictedHeader02 } from "./predictedDecoder.ts";
import { encodePredicted02 } from "./predictedEncoder.ts";
import { Logical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02 } from "./streamEncoder.ts";

/**
 * Writes `geometry` as the geometry section of a v2 layer with `header`, its vertices as Predicted with the guesses and run alignment of `predicted`.
 * Only the Points layout is supported so far.
 */
export function encodeGeometry02(
    geometry: Geometry02,
    header: LayerHeader02,
    predicted: PredictedHeader02,
): Uint8Array {
    if (header.geometryLayout !== GeoLayout02.Points || header.uniformGeometryType !== GEOMETRY_TYPE.POINT) {
        throw new Error("Only the v2 Points layout of uniform Point features is supported so far");
    }
    const { featureCount } = header;
    if (geometry.vertices.length !== 2 * featureCount) {
        throw new Error(
            `The Points layout needs one (x, y) pair per feature, but ${geometry.vertices.length} words are given for ${featureCount} features`,
        );
    }
    const pointFeatures = Uint32Array.from({ length: featureCount }, (_, i) => i);
    const payload = encodePredicted02(geometry.vertices, [], pointFeatures, predicted);
    return encodeStream02(
        { header: { logical: Logical02.Predicted, numValues: featureCount, zAxis: null }, payload },
        StreamFamily02.Vertex,
        featureCount,
    );
}
