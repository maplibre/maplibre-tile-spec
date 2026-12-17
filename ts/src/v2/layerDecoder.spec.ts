import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { GeoLayout02 } from "./geometryLayout.ts";
import { decodeLayer02, decodeLayerHeader02, type LayerHeader02, SHARED_ENCODED_BIT } from "./layerDecoder.ts";
import { encodeLayerHeader02 } from "./layerEncoder.ts";
import { encodeGeometry02 } from "./geometryEncoder.ts";
import { LineGuess02, StartGuess02 } from "./predictedDecoder.ts";
import { Physical02 } from "./streamDecoder.ts";
import { bitsOf, readSynthetic, V2_SYNTHETICS, v2LayerBodies } from "./v2TestUtils.ts";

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
    it("round trips a layer name that starts with U+FEFF", () => {
        const header = { ...POINTS_HEADER, name: "\uFEFFroads" };
        expect(decodeLayerHeader02(encodeLayerHeader02(header)).header).toEqual(header);
    });

    it("rejects m-values in the PointsDict layout", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            hasMValues: true,
            geometryLayout: GeoLayout02.PointsDict,
        });
        expect(() => decodeLayerHeader02(body)).toThrow(
            "M-values need a geometry layout with vertex counts, not PointsDict",
        );
    });

    it("rejects a uniform MultiPoint on the Lines layout, which stores no geometry lengths", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE.MULTIPOINT,
            geometryLayout: GeoLayout02.Lines,
        });
        expect(() => decodeLayerHeader02(body)).toThrow(
            "Uniform geometry type MULTIPOINT needs length streams the Lines layout does not store",
        );
    });

    it("rejects a uniform Polygon on the MultiLines layout, which stores no ring lengths", () => {
        const body = encodeLayerHeader02({
            ...POINTS_HEADER,
            uniformGeometryType: GEOMETRY_TYPE.POLYGON,
            geometryLayout: GeoLayout02.MultiLines,
        });
        expect(() => decodeLayerHeader02(body)).toThrow(
            "Uniform geometry type POLYGON needs length streams the MultiLines layout does not store",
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
            const { name, extent, featureCount } = decodeLayerHeader02(body).header;
            const layerFeatures = features.filter((feature) => feature.properties._layer === name);

            expect({ name, extent, featureCount }).toEqual({
                name: layerFeatures[0]?.properties._layer,
                extent: layerFeatures[0]?.properties._extent,
                featureCount: layerFeatures.length,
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

        const { sharedPresence } = decodeLayerHeader02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([features.map((feature) => "a" in feature.properties)]);
    });

    it("reads the field of presence_shared_rle.mlt as the features that have a", () => {
        const { features } = JSON.parse(
            readFileSync(path.join(V2_SYNTHETICS, "presence_shared_rle.json"), "utf-8"),
        ) as {
            features: { properties: Record<string, unknown> }[];
        };
        const [body] = v2LayerBodies(readSynthetic("presence_shared_rle.mlt"));

        const { sharedPresence } = decodeLayerHeader02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([features.map((feature) => "a" in feature.properties)]);
    });

    it("reads the Bitmap and Boolean RLE fields of presence_shared_mixed.mlt as the features that have bitmap1 and rle1", () => {
        const { features } = JSON.parse(
            readFileSync(path.join(V2_SYNTHETICS, "presence_shared_mixed.json"), "utf-8"),
        ) as {
            features: { properties: Record<string, unknown> }[];
        };
        const [body] = v2LayerBodies(readSynthetic("presence_shared_mixed.mlt"));

        const { sharedPresence } = decodeLayerHeader02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([
            features.map((feature) => "bitmap1" in feature.properties),
            features.map((feature) => "rle1" in feature.properties),
        ]);
    });

    it("rejects the encoding byte 0x20, an unassigned Bool code", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [0x20, 0xff]);

        expect(() => decodeLayerHeader02(body)).toThrow(
            "Shared presence field 0 has encoding byte 0x20, not 0x00 (Bitmap) or 0x10 (Boolean RLE)",
        );
    });

    it("rejects the encoding byte 0x14, with a physical field", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [0x14, 0xff]);

        expect(() => decodeLayerHeader02(body)).toThrow(
            "Shared presence field 0 has encoding byte 0x14, not 0x00 (Bitmap) or 0x10 (Boolean RLE)",
        );
    });

    it("rejects the encoding byte 0x90, with an explicit count", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [0x90, 0xff]);

        expect(() => decodeLayerHeader02(body)).toThrow(
            "Shared presence field 0 has encoding byte 0x90, not 0x00 (Bitmap) or 0x10 (Boolean RLE)",
        );
    });
});

describe("decodeLayer02", () => {
    const geometry = { types: Uint8Array.of(GEOMETRY_TYPE.POINT), vertices: Int32Array.of(13, 42) };
    const predicted = {
        startGuess: StartGuess02.Previous,
        lineGuess: LineGuess02.Previous,
        copies: false,
        lineReferences: false,
        runAligned: false,
    };

    it("rejects columns as not supported yet", () => {
        const columnCountOne = Uint8Array.of(1);
        const body = concatenateBuffers(
            encodeLayerHeader02(POINTS_HEADER),
            encodeGeometry02(geometry, POINTS_HEADER, {
                predicted,
                types: Physical02.VarInt,
                lengths: Physical02.VarInt,
            }),
            columnCountOne,
        );
        expect(() => decodeLayer02(body)).toThrow("v2 columns are not supported yet");
    });
});
