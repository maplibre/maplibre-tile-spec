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
    it("reads Bitmap fields back to back when the encoding flag is clear", () => {
        const twoFields = (2 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 4 }, twoFields, [0x05, 0x0a, 0xde]);

        const layer = decodeLayer02(body);

        expect(layer.sharedPresence.map(bitsOf)).toEqual([
            [true, false, true, false],
            [false, true, false, true],
        ]);
        expect(layer.rest).toEqual(Uint8Array.of(0xde));
    });

    it("reads the byte naming each field's encoding when the encoding flag is set", () => {
        const twoEncodedFields = SHARED_ENCODED_BIT | (2 << 4) | GeoLayout02.Points;
        const body = withLayoutByte(
            { ...POINTS_HEADER, featureCount: 12 },
            twoEncodedFields,
            [0x10, 0xfe, 0xff, 0x00, 0x00, 0x0f, 0x08, 0xde],
        );

        const layer = decodeLayer02(body);

        expect(layer.sharedPresence.map(bitsOf)).toEqual([
            [true, true, true, true, true, true, true, true, false, false, false, false],
            [true, true, true, true, false, false, false, false, false, false, false, true],
        ]);
        expect(layer.rest).toEqual(Uint8Array.of(0xde));
    });

    it("reads all seven fields the layout byte allows, each with its encoding byte", () => {
        const sevenEncodedFields = SHARED_ENCODED_BIT | (7 << 4) | GeoLayout02.Points;
        const body = withLayoutByte(
            { ...POINTS_HEADER, featureCount: 1 },
            sevenEncodedFields,
            [0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0x00, 0x01, 0xde],
        );

        const layer = decodeLayer02(body);

        expect(layer.sharedPresence.map(bitsOf)).toEqual([[true], [true], [true], [true], [true], [true], [true]]);
        expect(layer.rest).toEqual(Uint8Array.of(0xde));
    });

    it.each([
        ["0x20, an unassigned Bool code", 0x20],
        ["0x14, with a physical field", 0x14],
        ["0x11, with an extension", 0x11],
        ["0x90, with an explicit count", 0x90],
    ])("rejects the encoding byte %s", (_, byte) => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 8 }, oneEncodedField, [byte, 0xff]);

        expect(() => decodeLayer02(body)).toThrow(/has encoding byte/);
    });

    it("rejects a body that ends before a field's encoding byte", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte(POINTS_HEADER, oneEncodedField);

        expect(() => decodeLayer02(body)).toThrow(/ends before/);
    });

    it("rejects a body that ends inside a Bitmap field", () => {
        const oneField = (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 9 }, oneField, [0xff]);

        expect(() => decodeLayer02(body)).toThrow(/needs 2 bytes/);
    });

    it("rejects a body that ends inside a Boolean RLE field", () => {
        const oneEncodedField = SHARED_ENCODED_BIT | (1 << 4) | GeoLayout02.Points;
        const body = withLayoutByte({ ...POINTS_HEADER, featureCount: 16 }, oneEncodedField, [0x10, 0xfe, 0xff]);

        expect(() => decodeLayer02(body)).toThrow(/ends inside a literal run/);
    });

    it("writes Bitmap fields without encoding bytes when no field is smaller in Boolean RLE", () => {
        const body = encodeLayerHeader02({ ...POINTS_HEADER, featureCount: 4 }, [
            [true, false, true, false],
            [false, true, false, true],
        ]);

        const twoFields = (2 << 4) | GeoLayout02.Points;
        expect(body.slice(-3)).toEqual(Uint8Array.of(twoFields, 0x05, 0x0a));
    });

    it("leads every field with its encoding byte when one field is smaller in Boolean RLE", () => {
        const allPresent = Array<boolean>(24).fill(true);
        const firstPresent = [true, ...Array<boolean>(23).fill(false)];

        const body = encodeLayerHeader02({ ...POINTS_HEADER, featureCount: 24 }, [allPresent, firstPresent]);

        const twoEncodedFields = SHARED_ENCODED_BIT | (2 << 4) | GeoLayout02.Points;
        expect(body.slice(-8)).toEqual(Uint8Array.of(twoEncodedFields, 0x10, 0x00, 0xff, 0x00, 0x01, 0x00, 0x00));
    });

    it("refuses to write a field without one bit per feature", () => {
        expect(() => encodeLayerHeader02({ ...POINTS_HEADER, featureCount: 4 }, [[true, false, true]])).toThrow(
            /one bit per feature/,
        );
    });

    it("refuses to write eight fields", () => {
        const eightFields = Array.from({ length: 8 }, () => [true]);

        expect(() => encodeLayerHeader02({ ...POINTS_HEADER, featureCount: 1 }, eightFields)).toThrow(
            /Shared presence count 8/,
        );
    });

    it("round-trips fields in both encodings", () => {
        const fields = [Array<boolean>(24).fill(false), [true, false, true, ...Array<boolean>(21).fill(false)]];
        const body = concatenateBuffers(
            encodeLayerHeader02({ ...POINTS_HEADER, featureCount: 24 }, fields),
            Uint8Array.of(0xde),
        );

        const layer = decodeLayer02(body);

        expect(layer.sharedPresence.map(bitsOf)).toEqual(fields);
        expect(layer.rest).toEqual(Uint8Array.of(0xde));
    });

    it("reads the Bitmap field of props_sp.mlt that columns a and b share", () => {
        const [body] = v2LayerBodies(readSynthetic("props_sp.mlt"));

        const { sharedPresence } = decodeLayer02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([[true, false, true, false]]);
    });

    it("reads the Boolean RLE field of presence_shared_rle.mlt as which features have a", () => {
        const { features } = JSON.parse(
            readFileSync(path.join(V2_SYNTHETICS, "presence_shared_rle.json"), "utf-8"),
        ) as { features: { properties: Record<string, unknown> }[] };
        const [body] = v2LayerBodies(readSynthetic("presence_shared_rle.mlt"));

        const { sharedPresence } = decodeLayer02(body);

        expect(sharedPresence.map(bitsOf)).toEqual([features.map((feature) => "a" in feature.properties)]);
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
