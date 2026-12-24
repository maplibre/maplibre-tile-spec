import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { decodeGeometry02 } from "./geometryDecoder.ts";
import { GeoLayout02 } from "./geometryLayout.ts";
import type { LayerHeader02 } from "./layerDecoder.ts";
import { Logical02, Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";
import { FIXED_GUESSES } from "./v2TestUtils.ts";

const POINTS_HEADER: LayerHeader02 = {
    name: "layer1",
    extent: 4096,
    uniformGeometryType: GEOMETRY_TYPE.POINT,
    hasMValues: false,
    featureCount: 1,
    geometryLayout: GeoLayout02.Points,
};

const LINES_HEADER: LayerHeader02 = {
    ...POINTS_HEADER,
    uniformGeometryType: GEOMETRY_TYPE.LINESTRING,
    geometryLayout: GeoLayout02.Lines,
};

const UNREAD_PAYLOAD = new Uint8Array(0);

describe("decodeGeometry02", () => {
    it("rejects a types stream with fewer types than features", () => {
        const header = { ...POINTS_HEADER, uniformGeometryType: null, featureCount: 2 };
        const types = encodeStream02(
            encodeU32Stream02(Uint32Array.of(GEOMETRY_TYPE.POINT), Physical02.VarInt),
            StreamFamily02.Int32,
            2,
        );
        expect(() => decodeGeometry02(types, new IntWrapper(0), header)).toThrow(
            "The types stream has a count of 1, not the feature count 2",
        );
    });

    it("rejects the PointsDict layout as not supported yet", () => {
        const header = { ...POINTS_HEADER, geometryLayout: GeoLayout02.PointsDict };
        expect(() => decodeGeometry02(new Uint8Array(0), new IntWrapper(0), header)).toThrow(
            "The v2 PointsDict geometry layout is not supported yet",
        );
    });

    it("rejects (x, y, z) vertices as not supported yet", () => {
        const data = encodeStream02(
            {
                header: {
                    logical: Logical02.Predicted,
                    numValues: 1,
                    predicted: FIXED_GUESSES,
                    zAxis: { zStep: 0, ground: false },
                },
                payload: UNREAD_PAYLOAD,
            },
            StreamFamily02.Predicted,
            1,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), POINTS_HEADER)).toThrow(
            "Predicted (x, y, z) vertices are not supported yet",
        );
    });

    it("rejects more vertices than a layer with copies may hold, before allocating them", () => {
        const header = { ...POINTS_HEADER, featureCount: 8_388_609 };
        const data = encodeStream02(
            {
                header: {
                    logical: Logical02.Predicted,
                    numValues: 8_388_609,
                    predicted: { ...FIXED_GUESSES, copies: true },
                    zAxis: null,
                },
                payload: Uint8Array.of(0x00),
            },
            StreamFamily02.Predicted,
            8_388_609,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), header)).toThrow(
            "A layer with vertex copies holds 8388609 vertices, more than the 8388608 supported",
        );
    });

    it("rejects a vertex count other than the feature count", () => {
        const data = encodeStream02(
            {
                header: { logical: Logical02.Predicted, numValues: 2, predicted: FIXED_GUESSES, zAxis: null },
                payload: UNREAD_PAYLOAD,
            },
            StreamFamily02.Predicted,
            1,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), POINTS_HEADER)).toThrow(
            "The Points layout needs one vertex per feature, but its vertex stream holds 2 for 1 features",
        );
    });

    it("rejects more features than the stored lengths and vertices can hold, before allocating them", () => {
        const header = { ...LINES_HEADER, featureCount: 2_000_000_000 };
        const partLengths = encodeStream02(
            encodeU32Stream02(Uint32Array.of(3), Physical02.VarInt),
            StreamFamily02.Int32,
            2_000_000_000,
        );
        const threeVertices = encodeStream02(
            {
                header: { logical: Logical02.Predicted, numValues: 3, predicted: FIXED_GUESSES, zAxis: null },
                payload: Uint8Array.of(0x00),
            },
            StreamFamily02.Predicted,
            2_000_000_000,
        );
        const data = concatenateBuffers(partLengths, threeVertices);
        expect(() => decodeGeometry02(data, new IntWrapper(0), header)).toThrow(
            "2000000000 features are more than the 4 lengths and vertices stored",
        );
    });
});
