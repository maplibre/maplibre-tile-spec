import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { decodeGeometry02 } from "./geometryDecoder.ts";
import { GeoLayout02 } from "./geometryLayout.ts";
import type { LayerHeader02 } from "./layerDecoder.ts";
import { Logical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02 } from "./streamEncoder.ts";

const POINTS_HEADER: LayerHeader02 = {
    name: "layer1",
    extent: 4096,
    uniformGeometryType: GEOMETRY_TYPE.POINT,
    hasMValues: false,
    featureCount: 1,
    geometryLayout: GeoLayout02.Points,
};

const UNREAD_PAYLOAD = new Uint8Array(0);

describe("decodeGeometry02", () => {
    it("rejects a types stream as not supported yet", () => {
        const header = { ...POINTS_HEADER, uniformGeometryType: null };
        expect(() => decodeGeometry02(new Uint8Array(0), new IntWrapper(0), header)).toThrow(
            "A v2 types stream is not supported yet",
        );
    });

    it("rejects the Lines layout as not supported yet", () => {
        const header = {
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE.LINESTRING,
            geometryLayout: GeoLayout02.Lines,
        };
        expect(() => decodeGeometry02(new Uint8Array(0), new IntWrapper(0), header)).toThrow(
            "The v2 Lines geometry layout is not supported yet",
        );
    });

    it("rejects (x, y, z) vertices as not supported yet", () => {
        const data = encodeStream02(
            {
                header: { logical: Logical02.Predicted, numValues: 1, zAxis: { zStep: 0, ground: false } },
                payload: UNREAD_PAYLOAD,
            },
            StreamFamily02.Vertex,
            1,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), POINTS_HEADER)).toThrow(
            "Predicted (x, y, z) vertices are not supported yet",
        );
    });

    it("rejects vertex copies as not supported yet, before a vertex count only copies can hold", () => {
        const header = { ...POINTS_HEADER, featureCount: 128 };
        const copiesBit = 0x08;
        const data = encodeStream02(
            {
                header: { logical: Logical02.Predicted, numValues: 128, zAxis: null },
                payload: Uint8Array.of(copiesBit, 0x00),
            },
            StreamFamily02.Vertex,
            128,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), header)).toThrow(
            "Predicted vertex copies are not supported yet",
        );
    });

    it("rejects a vertex count other than the feature count", () => {
        const data = encodeStream02(
            { header: { logical: Logical02.Predicted, numValues: 2, zAxis: null }, payload: UNREAD_PAYLOAD },
            StreamFamily02.Vertex,
            1,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), POINTS_HEADER)).toThrow(
            "The Points layout needs one vertex per feature, but its vertex stream holds 2 for 1 features",
        );
    });
});
