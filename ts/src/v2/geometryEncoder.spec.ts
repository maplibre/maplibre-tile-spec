import { describe, expect, it } from "vitest";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { GeoLayout02 } from "./geometryLayout.ts";
import { encodeGeometry02 } from "./geometryEncoder.ts";
import { GEOMETRY_TYPE_MESH, type LayerHeader02 } from "./layerDecoder.ts";
import { LineGuess02, StartGuess02 } from "./predictedDecoder.ts";
import { Physical02 } from "./streamDecoder.ts";

const TWO_POINTS_HEADER: LayerHeader02 = {
    name: "layer1",
    extent: 4096,
    uniformGeometryType: GEOMETRY_TYPE.POINT,
    hasMValues: false,
    featureCount: 2,
    geometryLayout: GeoLayout02.Points,
};

const VARINT_STREAMS_PREVIOUS_GUESSES = {
    predicted: {
        startGuess: StartGuess02.Previous,
        lineGuess: LineGuess02.Previous,
        copies: false,
        lineReferences: false,
        runAligned: false,
    },
    types: Physical02.VarInt,
    lengths: Physical02.VarInt,
};

describe("encodeGeometry02", () => {
    it("rejects fewer pairs than features", () => {
        const geometry = {
            types: Uint8Array.of(GEOMETRY_TYPE.POINT, GEOMETRY_TYPE.POINT),
            vertices: Int32Array.of(13, 42),
        };
        expect(() => encodeGeometry02(geometry, TWO_POINTS_HEADER, VARINT_STREAMS_PREVIOUS_GUESSES)).toThrow(
            "The Points layout addresses 2 vertices, which take 4 words, not 2",
        );
    });

    it("rejects more pairs than features", () => {
        const geometry = {
            types: Uint8Array.of(GEOMETRY_TYPE.POINT, GEOMETRY_TYPE.POINT),
            vertices: Int32Array.of(13, 42, 11, 52, 71, 72),
        };
        expect(() => encodeGeometry02(geometry, TWO_POINTS_HEADER, VARINT_STREAMS_PREVIOUS_GUESSES)).toThrow(
            "The Points layout addresses 2 vertices, which take 4 words, not 6",
        );
    });

    it("rejects a feature of another type than the uniform one", () => {
        const geometry = {
            types: Uint8Array.of(GEOMETRY_TYPE.POINT, GEOMETRY_TYPE.LINESTRING),
            vertices: Int32Array.of(13, 42, 11, 52),
        };
        expect(() => encodeGeometry02(geometry, TWO_POINTS_HEADER, VARINT_STREAMS_PREVIOUS_GUESSES)).toThrow(
            "Every one of the 2 features must have the uniform geometry type",
        );
    });

    it("rejects fewer types than features", () => {
        const geometry = { types: Uint8Array.of(GEOMETRY_TYPE.POINT), vertices: Int32Array.of(13, 42) };
        expect(() => encodeGeometry02(geometry, TWO_POINTS_HEADER, VARINT_STREAMS_PREVIOUS_GUESSES)).toThrow(
            "2 features need 2 types, not 1",
        );
    });

    it("rejects a Mesh feature in a types stream", () => {
        const header = { ...TWO_POINTS_HEADER, uniformGeometryType: null };
        const geometry = {
            types: Uint8Array.of(GEOMETRY_TYPE.POINT, GEOMETRY_TYPE_MESH),
            vertices: Int32Array.of(13, 42, 11, 52),
        };
        expect(() => encodeGeometry02(geometry, header, VARINT_STREAMS_PREVIOUS_GUESSES)).toThrow(
            "Feature 1 has geometry type 6, but a layout without meshes holds only types 0 to 5",
        );
    });

    it("rejects geometry without the part offsets the Lines layout stores", () => {
        const header = {
            ...TWO_POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE.LINESTRING,
            featureCount: 1,
            geometryLayout: GeoLayout02.Lines,
        };
        const geometry = { types: Uint8Array.of(GEOMETRY_TYPE.LINESTRING), vertices: Int32Array.of(13, 42, 11, 52) };
        expect(() => encodeGeometry02(geometry, header, VARINT_STREAMS_PREVIOUS_GUESSES)).toThrow(
            "The offset levels given are not the ones the Lines layout stores",
        );
    });

    it("rejects empty part offsets by their entry count, before counting vertices", () => {
        const header = {
            ...TWO_POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE.LINESTRING,
            featureCount: 1,
            geometryLayout: GeoLayout02.Lines,
        };
        const geometry = {
            types: Uint8Array.of(GEOMETRY_TYPE.LINESTRING),
            partOffsets: new Uint32Array(0),
            vertices: Int32Array.of(13, 42, 11, 52),
        };
        expect(() => encodeGeometry02(geometry, header, VARINT_STREAMS_PREVIOUS_GUESSES)).toThrow(
            "The part offsets hold 0 entries, but the features reach 1 items, so they need 2",
        );
    });
});
