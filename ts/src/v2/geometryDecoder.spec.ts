import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { GeoLayout02, decodeGeometry02 } from "./geometryDecoder.ts";
import type { LayerHeader02 } from "./layerDecoder.ts";
import { Logical02, Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02 } from "./streamEncoder.ts";
import { encodeGeometry02 } from "./geometryEncoder.ts";
import { LineGuess02, StartGuess02 } from "./predictedDecoder.ts";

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
    it("round-trips one point and moves the offset past the vertex stream", () => {
        const geometry = { types: Uint8Array.of(GEOMETRY_TYPE.POINT), vertices: Int32Array.of(13, 42) };
        const predicted = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const vertexStream = encodeGeometry02(geometry, POINTS_HEADER, predicted);
        const data = concatenateBuffers(Uint8Array.of(0xff), vertexStream, Uint8Array.of(0xff));
        const offset = new IntWrapper(1);
        expect(decodeGeometry02(data, offset, POINTS_HEADER)).toEqual(geometry);
        expect(offset.get()).toBe(1 + vertexStream.length);
    });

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

    it("rejects the Points layout with a uniform LineString", () => {
        const header = { ...POINTS_HEADER, uniformGeometryType: GEOMETRY_TYPE.LINESTRING };
        expect(() => decodeGeometry02(new Uint8Array(0), new IntWrapper(0), header)).toThrow(
            "The Points layout holds only Point features, not the uniform type LINESTRING",
        );
    });

    it("rejects Morton vertices in the Points layout", () => {
        const data = encodeStream02(
            {
                header: {
                    logical: Logical02.Morton,
                    physical: Physical02.VarInt,
                    numValues: 1,
                    morton: { bits: 4, shift: 0 },
                },
                payload: UNREAD_PAYLOAD,
            },
            StreamFamily02.Vertex,
            1,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), POINTS_HEADER)).toThrow(
            "The vertex stream of the Points layout must be Predicted, not Morton",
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

    it("rejects a feature count the vertex payload cannot hold before allocating for it", () => {
        const header = { ...POINTS_HEADER, featureCount: 100_000_000 };
        const data = encodeStream02(
            {
                header: { logical: Logical02.Predicted, numValues: 100_000_000, zAxis: null },
                payload: Uint8Array.of(0x00),
            },
            StreamFamily02.Vertex,
            100_000_000,
        );
        expect(() => decodeGeometry02(data, new IntWrapper(0), header)).toThrow(
            "A Predicted payload of 1 bytes cannot hold 100000000 vertices",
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
