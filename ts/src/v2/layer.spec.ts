import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { decodeVarintInt32 } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { decodeLayer02, GEOMETRY_TYPE_MESH, GeoLayout02, type LayerHeader02, SHARED_ENCODED_BIT } from "./layer.ts";
import { encodeLayerHeader02 } from "./layerHeaderEncoder.ts";

const V2_SYNTHETICS = path.resolve(__dirname, "../../../test/synthetic/0x02");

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

function withLayoutByte(header: LayerHeader02, layoutByte: number, rest: number[] = []): Uint8Array {
    const body = withRest(header, rest);
    body[body.length - rest.length - 1] = layoutByte;
    return body;
}

describe("v2 layer header", () => {
    it("round-trips a uniform point layer and leaves the bytes after the layout byte", () => {
        const rest = [0xde, 0xad, 0xbe, 0xef];
        expect(decodeLayer02(withRest(POINTS_HEADER, rest))).toEqual({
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
        expect(decodeLayer02(withRest(header, []))).toEqual({ header, sharedPresence: [], rest: new Uint8Array() });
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
        expect(decodeLayer02(withRest(header, rest))).toEqual({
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
        expect(decodeLayer02(withRest(header, rest))).toEqual({
            header,
            sharedPresence: [],
            rest: new Uint8Array(rest),
        });
    });

    it("rejects the unassigned geometry layout 0xF", () => {
        const body = withLayoutByte(POINTS_HEADER, 0x0f);
        expect(() => decodeLayer02(body)).toThrow("Geometry layout 0xf is unassigned");
    });

    it("rejects a shared encoding flag without shared presence fields", () => {
        const body = withLayoutByte(POINTS_HEADER, 0x80 | GeoLayout02.Points);
        expect(() => decodeLayer02(body)).toThrow(
            "Layer layout byte 0x80 flags shared presence encodings but declares no shared presence field",
        );
    });

    it("rejects m-values in the Points layout", () => {
        const body = encodeLayerHeader02({ ...POINTS_HEADER, hasMValues: true, geometryLayout: GeoLayout02.Points });
        expect(() => decodeLayer02(body)).toThrow("M-values need a geometry layout with vertex counts, not Points");
    });

    it("rejects m-values in the PointsDict layout", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            hasMValues: true,
            geometryLayout: GeoLayout02.PointsDict,
        });
        expect(() => decodeLayer02(body)).toThrow("M-values need a geometry layout with vertex counts, not PointsDict");
    });

    it("rejects m-values in the TessPolygons layout", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            hasMValues: true,
            uniformGeometryType: GEOMETRY_TYPE.POLYGON,
            geometryLayout: GeoLayout02.TessPolygons,
        });
        expect(() => decodeLayer02(body)).toThrow(
            "M-values need a geometry layout with vertex counts, not TessPolygons",
        );
    });

    it("rejects a uniform Mesh outside the Meshes layout", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE_MESH,
            geometryLayout: GeoLayout02.Lines,
        });
        expect(() => decodeLayer02(body)).toThrow(
            "Uniform geometry type nibble 7 and geometry layout Lines disagree: a uniform Mesh goes with the Meshes layout and nothing else",
        );
    });

    it("rejects the Meshes layout without a uniform Mesh", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE.POLYGON,
            geometryLayout: GeoLayout02.Meshes,
        });
        expect(() => decodeLayer02(body)).toThrow(
            "Uniform geometry type nibble 3 and geometry layout Meshes disagree: a uniform Mesh goes with the Meshes layout and nothing else",
        );
    });

    it("rejects the Meshes layout with a types stream", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: null,
            geometryLayout: GeoLayout02.Meshes,
        });
        expect(() => decodeLayer02(body)).toThrow(
            "Uniform geometry type nibble 0 and geometry layout Meshes disagree: a uniform Mesh goes with the Meshes layout and nothing else",
        );
    });

    describe("matches the name, extent and feature count of every synthetic", () => {
        const fixtures = readdirSync(V2_SYNTHETICS).filter((file) => file.endsWith(".mlt"));
        it.each(fixtures)("%s", (file) => {
            const tile = readSynthetic(file);
            const { features } = JSON.parse(
                readFileSync(path.join(V2_SYNTHETICS, file.replace(/\.mlt$/, ".json")), "utf-8"),
            ) as { features: { properties: { _layer: string; _extent: number } }[] };

            const [body] = v2LayerBodies(tile);
            const { name, extent, featureCount } = decodeLayer02(body).header;

            expect({ name, extent, featureCount }).toEqual({
                name: features[0].properties._layer,
                extent: features[0].properties._extent,
                featureCount: features.length,
            });
        });
    });
});

describe("v2 shared presence fields", () => {
    it("reads the field of presence_shared_bitmap.mlt as the features that have a", () => {
        const { features } = JSON.parse(
            readFileSync(path.join(V2_SYNTHETICS, "presence_shared_bitmap.json"), "utf-8"),
        ) as {
            features: { properties: Record<string, unknown> }[];
        };
        const [body] = v2LayerBodies(readSynthetic("presence_shared_bitmap.mlt"));

        const { sharedPresence } = decodeLayer02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([features.map((feature) => "a" in feature.properties)]);
    });

    it("reads the field of presence_shared_rle.mlt as the features that have a", () => {
        const { features } = JSON.parse(
            readFileSync(path.join(V2_SYNTHETICS, "presence_shared_rle.json"), "utf-8"),
        ) as {
            features: { properties: Record<string, unknown> }[];
        };
        const [body] = v2LayerBodies(readSynthetic("presence_shared_rle.mlt"));

        const { sharedPresence } = decodeLayer02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([features.map((feature) => "a" in feature.properties)]);
    });

    it("reads the Bitmap and Boolean RLE fields of presence_shared_mixed.mlt as the features that have bitmap1 and rle1", () => {
        const { features } = JSON.parse(
            readFileSync(path.join(V2_SYNTHETICS, "presence_shared_mixed.json"), "utf-8"),
        ) as {
            features: { properties: Record<string, unknown> }[];
        };
        const [body] = v2LayerBodies(readSynthetic("presence_shared_mixed.mlt"));

        const { sharedPresence } = decodeLayer02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([
            features.map((feature) => "bitmap1" in feature.properties),
            features.map((feature) => "rle1" in feature.properties),
        ]);
    });

    it("rejects the encoding byte 0x20, an unassigned Bool code", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [0x20, 0xff]);

        expect(() => decodeLayer02(body)).toThrow(
            "Shared presence field 0 has encoding byte 0x20, not 0x00 (Bitmap) or 0x10 (Boolean RLE)",
        );
    });

    it("rejects the encoding byte 0x14, with a physical field", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [0x14, 0xff]);

        expect(() => decodeLayer02(body)).toThrow(
            "Shared presence field 0 has encoding byte 0x14, not 0x00 (Bitmap) or 0x10 (Boolean RLE)",
        );
    });

    it("rejects the encoding byte 0x11, with an extension", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [0x11, 0xff]);

        expect(() => decodeLayer02(body)).toThrow(
            "Shared presence field 0 has encoding byte 0x11, not 0x00 (Bitmap) or 0x10 (Boolean RLE)",
        );
    });

    it("rejects the encoding byte 0x90, with an explicit count", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [0x90, 0xff]);

        expect(() => decodeLayer02(body)).toThrow(
            "Shared presence field 0 has encoding byte 0x90, not 0x00 (Bitmap) or 0x10 (Boolean RLE)",
        );
    });

    it("rejects a body that ends before a field's encoding byte", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte(POINTS_HEADER, oneEncodedField);

        expect(() => decodeLayer02(body)).toThrow(
            "The v2 layer body ends before its shared presence field 0 encoding byte",
        );
    });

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
        const fixtures = readdirSync(V2_SYNTHETICS).filter((file) => file.endsWith(".mlt"));
        it.each(fixtures)("%s", (file) => {
            const [body] = v2LayerBodies(readSynthetic(file));
            const { header, sharedPresence, rest } = decodeLayer02(body);

            expect(encodeLayerHeader02(header, sharedPresence.map(bitsOf))).toEqual(
                body.subarray(0, body.length - rest.length),
            );
        });
    });
});

function bitsOf(vector: BitVector): boolean[] {
    return Array.from({ length: vector.size() }, (_, i) => vector.get(i));
}

function readSynthetic(file: string): Uint8Array {
    return new Uint8Array(readFileSync(path.join(V2_SYNTHETICS, file)));
}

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
