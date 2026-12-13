import { readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { GeoLayout02 } from "./geometryDecoder.ts";
import { decodeLayer02, decodeLayerHeader02, GEOMETRY_TYPE_MESH, type LayerHeader02 } from "./layerDecoder.ts";
import { encodeLayer02, encodeLayerHeader02 } from "./layerEncoder.ts";
import { LineGuess02, StartGuess02 } from "./predictedDecoder.ts";
import { bitsOf, readSynthetic, V2_SYNTHETICS, v2LayerBodies } from "./v2TestUtils.ts";

const PRESENCE_THE_ENCODER_NEVER_WRITES = new Set([
    "shared_presence_flag_all_bitmap.mlt",
    "shared_presence_padding_bits_set.mlt",
    "shared_presence_rle_where_bitmap_smaller.mlt",
]);

const POINTS_HEADER: LayerHeader02 = {
    name: "layer1",
    extent: 4096,
    uniformGeometryType: GEOMETRY_TYPE.POINT,
    hasMValues: false,
    featureCount: 1,
    geometryLayout: GeoLayout02.Points,
};

function withRest(header: LayerHeader02, rest: number[]): Uint8Array {
    return concatenateBuffers(encodeLayerHeader02(header), new Uint8Array(rest));
}

describe("v2 layer header", () => {
    it("round-trips a uniform point layer and leaves the bytes after the layout byte", () => {
        const rest = [0xde, 0xad, 0xbe, 0xef];
        expect(decodeLayerHeader02(withRest(POINTS_HEADER, rest))).toEqual({
            header: POINTS_HEADER,
            sharedPresence: [],
            rest: new Uint8Array(rest),
        });
    });

    it("round-trips a layer with a types stream and the smallest extent", () => {
        const header: LayerHeader02 = {
            ...POINTS_HEADER,
            extent: 64,
            uniformGeometryType: null,
            featureCount: 0,
            geometryLayout: GeoLayout02.MultiPolygons,
        };
        expect(decodeLayerHeader02(withRest(header, []))).toEqual({
            header,
            sharedPresence: [],
            rest: new Uint8Array(),
        });
    });

    it("round-trips a line layer with m-values and the largest extent and feature count", () => {
        const header: LayerHeader02 = {
            name: "道路",
            extent: 2097152,
            uniformGeometryType: GEOMETRY_TYPE.LINESTRING,
            hasMValues: true,
            featureCount: 0xffffffff,
            geometryLayout: GeoLayout02.Lines,
        };
        const rest = [0x01];
        expect(decodeLayerHeader02(withRest(header, rest))).toEqual({
            header,
            sharedPresence: [],
            rest: new Uint8Array(rest),
        });
    });

    it("round-trips a mesh layer", () => {
        const header: LayerHeader02 = {
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE_MESH,
            hasMValues: true,
            geometryLayout: GeoLayout02.Meshes,
        };
        const rest = [0x00, 0x10];
        expect(decodeLayerHeader02(withRest(header, rest))).toEqual({
            header,
            sharedPresence: [],
            rest: new Uint8Array(rest),
        });
    });
});

describe("v2 shared presence fields", () => {
    it("refuses to write a field without one bit per feature", () => {
        expect(() => encodeLayerHeader02({ ...POINTS_HEADER, featureCount: 4 }, [[true, false, true]])).toThrow(
            "A shared presence field holds one bit per feature, 4, not 3",
        );
    });

    it("refuses to write eight fields", () => {
        const eightFields = Array.from({ length: 8 }, () => [true]);

        expect(() => encodeLayerHeader02({ ...POINTS_HEADER, featureCount: 1 }, eightFields)).toThrow(
            "Shared presence count 8 is not an integer in 0..7",
        );
    });

    describe("writes the same bytes as every synthetic up to its geometry section", () => {
        const fixtures = readdirSync(V2_SYNTHETICS).filter(
            (file) => file.endsWith(".mlt") && !PRESENCE_THE_ENCODER_NEVER_WRITES.has(file),
        );
        it.each(fixtures)("%s", (file) => {
            const [body] = v2LayerBodies(readSynthetic(file));
            const { header, sharedPresence, rest } = decodeLayerHeader02(body);

            expect(encodeLayerHeader02(header, sharedPresence.map(bitsOf))).toEqual(
                body.subarray(0, body.length - rest.length),
            );
        });
    });
});

describe("encodeLayer02", () => {
    it("round-trips the body of point.mlt", () => {
        const header: LayerHeader02 = { ...POINTS_HEADER, extent: 64 };
        const geometry = { types: Uint8Array.of(GEOMETRY_TYPE.POINT), vertices: Int32Array.of(13, 42) };
        const predicted = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: false,
        };
        const body = encodeLayer02(header, geometry, predicted);
        expect(body).toEqual(v2LayerBodies(readSynthetic("point.mlt"))[0]);
        expect(decodeLayer02(body)).toEqual({ header, sharedPresence: [], geometry });
    });

    it("round-trips the body of points_run_aligned.mlt", () => {
        const header: LayerHeader02 = { ...POINTS_HEADER, extent: 64, featureCount: 4 };
        const geometry = {
            types: new Uint8Array(4).fill(GEOMETRY_TYPE.POINT),
            vertices: Int32Array.of(13, 42, 11, 52, 71, 72, 61, 22),
        };
        const predicted = {
            startGuess: StartGuess02.Previous,
            lineGuess: LineGuess02.Previous,
            copies: false,
            lineReferences: false,
            runAligned: true,
        };
        const body = encodeLayer02(header, geometry, predicted);
        expect(body).toEqual(v2LayerBodies(readSynthetic("points_run_aligned.mlt"))[0]);
        expect(decodeLayer02(body)).toEqual({ header, sharedPresence: [], geometry });
    });
});
