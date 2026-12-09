import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeVarintInt32 } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { decodeLayer02, GEOMETRY_TYPE_MESH, GeoLayout02, type LayerHeader02 } from "./layer.ts";
import { encodeLayerHeader02 } from "./layerHeaderEncoder.ts";

const V2_SYNTHETICS = path.resolve(__dirname, "../../../test/synthetic/0x02");

const POINTS_HEADER: LayerHeader02 = {
    name: "layer1",
    extent: 4096,
    uniformGeometryType: GEOMETRY_TYPE.POINT,
    hasMValues: false,
    featureCount: 1,
    sharedPresenceCount: 0,
    sharedPresenceEncoded: false,
    geometryLayout: GeoLayout02.Points,
};

function withRest(header: LayerHeader02, rest: number[]): Uint8Array {
    return concatenateBuffers(encodeLayerHeader02(header), new Uint8Array(rest));
}

/** Encodes a header, then overwrites its last byte, the layout byte. */
function withLayoutByte(header: LayerHeader02, layoutByte: number): Uint8Array {
    const body = encodeLayerHeader02(header);
    body[body.length - 1] = layoutByte;
    return body;
}

describe("v2 layer header", () => {
    // Round trips cover the edge values the synthetics lack. The synthetics test below checks the spec.
    // The appended bytes are filler: the decoder must stop right after the layout byte.
    it("round-trips a uniform point layer", () => {
        const rest = [0xde, 0xad, 0xbe, 0xef];
        expect(decodeLayer02(withRest(POINTS_HEADER, rest))).toEqual({
            header: POINTS_HEADER,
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
        expect(decodeLayer02(withRest(header, []))).toEqual({ header, rest: new Uint8Array() });
    });

    it("round-trips a line layer with m-values, encoded shared presence and the largest extent and feature count", () => {
        const header: LayerHeader02 = {
            name: "道路",
            extent: 2097152,
            uniformGeometryType: GEOMETRY_TYPE.LINESTRING,
            hasMValues: true,
            featureCount: 0xffffffff,
            sharedPresenceCount: 7,
            sharedPresenceEncoded: true,
            geometryLayout: GeoLayout02.Lines,
        };
        const rest = [0x01];
        expect(decodeLayer02(withRest(header, rest))).toEqual({ header, rest: new Uint8Array(rest) });
    });

    it("round-trips a mesh layer", () => {
        const header: LayerHeader02 = {
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE_MESH,
            hasMValues: true,
            sharedPresenceCount: 1,
            geometryLayout: GeoLayout02.Meshes,
        };
        const rest = [0x00, 0x10];
        expect(decodeLayer02(withRest(header, rest))).toEqual({ header, rest: new Uint8Array(rest) });
    });

    it("rejects the unassigned geometry layout 0xF", () => {
        const body = withLayoutByte(POINTS_HEADER, 0x0f);
        expect(() => decodeLayer02(body)).toThrow(/unassigned/);
    });

    it("rejects a shared encoding flag without shared presence fields", () => {
        const body = withLayoutByte(POINTS_HEADER, 0x80 | GeoLayout02.Points);
        expect(() => decodeLayer02(body)).toThrow(/shared presence/);
    });

    it("rejects m-values in the Points layout", () => {
        const body = encodeLayerHeader02({ ...POINTS_HEADER, hasMValues: true, geometryLayout: GeoLayout02.Points });
        expect(() => decodeLayer02(body)).toThrow(/m-values/i);
    });

    it("rejects m-values in the PointsDict layout", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            hasMValues: true,
            geometryLayout: GeoLayout02.PointsDict,
        });
        expect(() => decodeLayer02(body)).toThrow(/m-values/i);
    });

    it("rejects m-values in the TessPolygons layout", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            hasMValues: true,
            uniformGeometryType: GEOMETRY_TYPE.POLYGON,
            geometryLayout: GeoLayout02.TessPolygons,
        });
        expect(() => decodeLayer02(body)).toThrow(/m-values/i);
    });

    it("rejects a uniform Mesh outside the Meshes layout", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE_MESH,
            geometryLayout: GeoLayout02.Lines,
        });
        expect(() => decodeLayer02(body)).toThrow(/mesh/i);
    });

    it("rejects the Meshes layout without a uniform Mesh", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE.POLYGON,
            geometryLayout: GeoLayout02.Meshes,
        });
        expect(() => decodeLayer02(body)).toThrow(/mesh/i);
    });

    it("rejects the Meshes layout with a types stream", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: null,
            geometryLayout: GeoLayout02.Meshes,
        });
        expect(() => decodeLayer02(body)).toThrow(/mesh/i);
    });

    describe("matches the name, extent and feature count of every synthetic", () => {
        const fixtures = readdirSync(V2_SYNTHETICS).filter((file) => file.endsWith(".mlt"));
        it.each(fixtures)("%s", (file) => {
            const tile = readFileSync(path.join(V2_SYNTHETICS, file));
            const expected = JSON.parse(
                readFileSync(path.join(V2_SYNTHETICS, file.replace(/\.mlt$/, ".json")), "utf-8"),
            ) as { features: { properties: { _layer: string; _extent: number } }[] };

            const expectedLayers = new Map<string, { extent: number; featureCount: number }>();
            for (const { properties } of expected.features) {
                const layer = expectedLayers.get(properties._layer);
                if (layer) {
                    expect(properties._extent).toBe(layer.extent);
                    layer.featureCount++;
                } else {
                    expectedLayers.set(properties._layer, { extent: properties._extent, featureCount: 1 });
                }
            }

            const headers = v2LayerBodies(tile).map((body) => decodeLayer02(body).header);
            for (const [name, { extent }] of expectedLayers) {
                expect(headers.find((header) => header.name === name)?.extent).toBe(extent);
            }
            for (const { name, featureCount } of headers) {
                expect(featureCount).toBe(expectedLayers.get(name)?.featureCount ?? 0);
            }
        });
    });
});

/** The bodies of a tile's `0x02` frames, each after its tag. */
function v2LayerBodies(tile: Uint8Array): Uint8Array[] {
    const bodies: Uint8Array[] = [];
    const offset = new IntWrapper(0);
    while (offset.get() < tile.length) {
        const size = decodeVarintInt32(tile, offset, 1)[0];
        const end = offset.get() + size;
        const tag = decodeVarintInt32(tile, offset, 1)[0];
        if (tag === 2) {
            bodies.push(tile.subarray(offset.get(), end));
        }
        offset.set(end);
    }
    return bodies;
}
