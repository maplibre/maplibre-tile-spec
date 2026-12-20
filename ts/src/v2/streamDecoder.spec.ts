import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import {
    decodeStream02,
    decodeStrStream02,
    decodeU32Stream02,
    decodeU8Stream02,
    Logical02,
    Physical02,
    StrLayout02,
    StreamFamily02,
} from "./streamDecoder.ts";

const V2_SYNTHETICS = path.resolve(__dirname, "../../../test/synthetic/0x02");

function readSynthetic(name: string): Uint8Array {
    return new Uint8Array(readFileSync(path.join(V2_SYNTHETICS, name)));
}

describe("decodeStream02", () => {
    it("reads the five streams of the props_str_fsst_dict.mlt string column", () => {
        const data = readSynthetic("props_str_fsst_dict.mlt");
        const codesStreamStart = 0x1b;
        const offset = new IntWrapper(codesStreamStart);
        expect(decodeStrStream02(data, offset, 2)).toEqual({
            layout: StrLayout02.FsstDict,
            header: { logical: Logical02.Rle, numValues: 2 },
            payload: Uint8Array.of(0x02, 0x00),
        });
        expect(decodeStream02(data, offset, StreamFamily02.Int32, 2)).toEqual({
            header: { logical: Logical02.None, physical: Physical02.VarInt, numValues: 1 },
            payload: Uint8Array.of(0x1e),
        });
        expect(decodeStream02(data, offset, StreamFamily02.Int32, 2)).toEqual({
            header: { logical: Logical02.None, physical: Physical02.VarInt, numValues: 3 },
            payload: Uint8Array.of(0x02, 0x08, 0x01),
        });
        expect(decodeStream02(data, offset, StreamFamily02.Bytes, null)).toEqual({
            header: { logical: Logical02.None, physical: Physical02.None, numValues: 11 },
            payload: new Uint8Array(11).fill(0x41),
        });
        expect(decodeStream02(data, offset, StreamFamily02.Bytes, null)).toEqual({
            header: { logical: Logical02.None, physical: Physical02.None, numValues: 6 },
            payload: Uint8Array.of(0x01, 0x01, 0x01, 0x00, 0x00, 0x00),
        });
        expect(offset.get()).toBe(data.length);
    });

    it("reads the ALP scale and base of prop_f32_alp.mlt", () => {
        const columnDataStart = 0x1e;
        const stream = decodeStream02(
            readSynthetic("prop_f32_alp.mlt"),
            new IntWrapper(columnDataStart),
            StreamFamily02.Float32,
            4,
        );
        expect(stream).toEqual({
            header: {
                logical: Logical02.Alp,
                physical: Physical02.VarInt,
                numValues: 4,
                alp: { e: 2, f: 0, base: -225n },
            },
            payload: Uint8Array.of(0x96, 0x01, 0xfa, 0x01, 0xf7, 0x02, 0x00),
        });
    });

    it("reads the Morton grid and vertex offsets of point_morton_dictionary.mlt", () => {
        const data = readSynthetic("point_morton_dictionary.mlt");
        const geometryStart = 0x0c;
        const offset = new IntWrapper(geometryStart);
        expect(decodeStream02(data, offset, StreamFamily02.Vertex, 16)).toEqual({
            header: {
                logical: Logical02.Morton,
                physical: Physical02.VarInt,
                numValues: 16,
                morton: { bits: 5, shift: 0 },
            },
            payload: Uint8Array.of(0x00, ...new Array(15).fill(0x40)),
        });
        expect(decodeStream02(data, offset, StreamFamily02.Int32, 16)).toEqual({
            header: { logical: Logical02.DeltaRle, numValues: 16 },
            payload: Uint8Array.of(0x01, 0x00, 0x0f, 0x02),
        });
    });

    it("reads the z axis of z_point.mlt", () => {
        const geometryStart = 0x0c;
        const stream = decodeStream02(
            readSynthetic("z_point.mlt"),
            new IntWrapper(geometryStart),
            StreamFamily02.Vertex,
            1,
        );
        expect(stream).toEqual({
            header: {
                logical: Logical02.Predicted,
                numValues: 1,
                zAxis: { zStep: -1, ground: false },
            },
            payload: Uint8Array.of(0x00, 0x54, 0x07, 0x2a, 0xa9, 0x70),
        });
    });

    it("reads the bitmap of prop_bool.mlt without a byte length", () => {
        const columnDataStart = 0x19;
        const stream = decodeStream02(
            readSynthetic("prop_bool.mlt"),
            new IntWrapper(columnDataStart),
            StreamFamily02.Bool,
            1,
        );
        expect(stream).toEqual({
            header: { logical: Logical02.Bitmap, numValues: 1 },
            payload: Uint8Array.of(0x01),
        });
    });

    it("rejects logical code 6 in the Int32 family", () => {
        expect(() => decodeStream02(Uint8Array.of(0x68, 0x00), new IntWrapper(0), StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x68 has logical code 6, which the Int32 family does not assign",
        );
    });

    it("rejects logical code 2 in the Bool family", () => {
        expect(() => decodeStream02(Uint8Array.of(0x20), new IntWrapper(0), StreamFamily02.Bool, 0)).toThrow(
            "Encoding byte 0x20 has logical code 2, which the Bool family does not assign",
        );
    });

    it("rejects extension bits on an Int32 stream", () => {
        expect(() => decodeStream02(Uint8Array.of(0x09, 0x00), new IntWrapper(0), StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x09 has extension bits 0b01, which the Int32 family does not assign",
        );
    });

    it("rejects Morton vertices marked as triples", () => {
        expect(() =>
            decodeStream02(Uint8Array.of(0x09, 0x00, 0x00, 0x00), new IntWrapper(0), StreamFamily02.Vertex, 0),
        ).toThrow(
            "Encoding byte 0x09 marks Morton vertices as (x, y, z) triples, but a Morton code spans only x and y",
        );
    });

    it("rejects an explicit count on a byte blob", () => {
        expect(() =>
            decodeStream02(Uint8Array.of(0x84, 0x01, 0x01, 0x61), new IntWrapper(0), StreamFamily02.Bytes, null),
        ).toThrow("Encoding byte 0x84 sets the explicit count bit on a byte blob, whose count is its byte length");
    });

    it("rejects a byte blob without a byte length", () => {
        expect(() => decodeStream02(Uint8Array.of(0x00), new IntWrapper(0), StreamFamily02.Bytes, null)).toThrow(
            "Encoding byte 0x00 has physical field 0b00, but a byte blob always has 0b01",
        );
    });

    it("rejects Delta over physical 00", () => {
        expect(() => decodeStream02(Uint8Array.of(0x10, 0x00), new IntWrapper(0), StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x10 has physical field 0b00, which only logical None may use",
        );
    });

    it("rejects RLE with a physical field", () => {
        expect(() => decodeStream02(Uint8Array.of(0x28, 0x00), new IntWrapper(0), StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x28 has physical field 0b10, but Rle defines its own payload layout",
        );
    });

    it("rejects a Bitmap with a physical field", () => {
        expect(() => decodeStream02(Uint8Array.of(0x04), new IntWrapper(0), StreamFamily02.Bool, 0)).toThrow(
            "Encoding byte 0x04 has physical field 0b01, but Bitmap defines its own payload layout",
        );
    });

    it("rejects a stream without a count where its position implies none", () => {
        expect(() => decodeStream02(Uint8Array.of(0x08, 0x00), new IntWrapper(0), StreamFamily02.Int32, null)).toThrow(
            "Encoding byte 0x08 has no explicit count, and the stream's position implies none",
        );
    });

    it("rejects an ALP scale byte above 189", () => {
        expect(() =>
            decodeStream02(Uint8Array.of(0x18, 0x00, 190, 0x00), new IntWrapper(0), StreamFamily02.Float32, 0),
        ).toThrow("ALP scale byte 190 is above 189");
    });

    it("rejects Morton codes of 17 bits per axis", () => {
        expect(() =>
            decodeStream02(Uint8Array.of(0x08, 0x00, 17, 0x00), new IntWrapper(0), StreamFamily02.Vertex, 0),
        ).toThrow("Morton codes of 17 bits per axis exceed the 16 allowed");
    });

    it("rejects a byte length with a redundant zero byte", () => {
        expect(() =>
            decodeStream02(Uint8Array.of(0x08, 0x80, 0x00), new IntWrapper(0), StreamFamily02.Int32, 0),
        ).toThrow("The byte length varint ends in a redundant zero byte");
    });

    it("rejects a count above 32 bits", () => {
        expect(() =>
            decodeStream02(
                Uint8Array.of(0x88, 0xff, 0xff, 0xff, 0xff, 0x10, 0x00),
                new IntWrapper(0),
                StreamFamily02.Int32,
                0,
            ),
        ).toThrow("The value count varint exceeds 32 bits");
    });

    it("rejects an ALP base above 64 bits", () => {
        const base = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x02];
        expect(() =>
            decodeStream02(Uint8Array.of(0x18, 0x00, 0x00, ...base), new IntWrapper(0), StreamFamily02.Float32, 0),
        ).toThrow("The ALP base varint exceeds 64 bits");
    });

    it("rejects an empty stream", () => {
        expect(() => decodeStream02(Uint8Array.of(), new IntWrapper(0), StreamFamily02.Int32, 0)).toThrow(
            "The v2 stream ends before its encoding byte",
        );
    });

    it("rejects a header that ends inside its count", () => {
        expect(() => decodeStream02(Uint8Array.of(0x88), new IntWrapper(0), StreamFamily02.Int32, 0)).toThrow(
            "The v2 stream ends inside its value count",
        );
    });

    it("rejects raw words that overrun the buffer", () => {
        expect(() =>
            decodeStream02(Uint8Array.of(0x00, 0x01, 0x02), new IntWrapper(0), StreamFamily02.Int64, 1),
        ).toThrow("The 8-byte payload of a v2 stream overruns the buffer: 9 > 3");
    });

    it("rejects a byte blob in VarInt", () => {
        expect(() => decodeStream02(Uint8Array.of(0x08, 0x00), new IntWrapper(0), StreamFamily02.Bytes, null)).toThrow(
            "Encoding byte 0x08 has physical field 0b10, but a byte blob always has 0b01",
        );
    });

    it("rejects raw Float32 values in VarInt", () => {
        expect(() => decodeStream02(Uint8Array.of(0x08, 0x00), new IntWrapper(0), StreamFamily02.Float32, 0)).toThrow(
            "Encoding byte 0x08 has physical field 0b10, which is unassigned for raw Float32 values",
        );
    });
});

describe("decodeU32Stream02", () => {
    it("reads raw words of physical 01, which write their byte length", () => {
        const stream = decodeStream02(
            Uint8Array.of(0x04, 0x04, 0x78, 0x56, 0x34, 0x12),
            new IntWrapper(0),
            StreamFamily02.Int32,
            1,
        );
        expect(stream.header).toEqual({ logical: Logical02.None, physical: Physical02.None, numValues: 1 });
        expect(decodeU32Stream02(stream)).toEqual(Uint32Array.of(0x12345678));
    });

    it("reads the raw u32 column of prop_u32_plain_np.mlt", () => {
        const columnDataStart = 0x18;
        const stream = decodeStream02(
            readSynthetic("prop_u32_plain_np.mlt"),
            new IntWrapper(columnDataStart),
            StreamFamily02.Int32,
            1,
        );
        expect(decodeU32Stream02(stream)).toEqual(Uint32Array.of(305419896));
    });

    it("rejects raw words of physical 01 whose byte length is not four per value", () => {
        const stream = decodeStream02(
            Uint8Array.of(0x04, 0x03, 0x01, 0x02, 0x03),
            new IntWrapper(0),
            StreamFamily02.Int32,
            1,
        );
        expect(() => decodeU32Stream02(stream)).toThrow("A raw 32-bit payload with count 1 takes 4 bytes, not 3");
    });

    it("rejects a VarInt count above the payload's byte length before allocating", () => {
        const stream = decodeStream02(
            Uint8Array.of(0x88, 0xff, 0xff, 0xff, 0xff, 0x0f, 0x00),
            new IntWrapper(0),
            StreamFamily02.Int32,
            0,
        );
        expect(() => decodeU32Stream02(stream)).toThrow("4294967295 varints need at least 4294967295 bytes, not 0");
    });

    it("rejects a VarInt payload that ends inside a value", () => {
        const stream = decodeStream02(
            Uint8Array.of(0x08, 0x02, 0x01, 0x80),
            new IntWrapper(0),
            StreamFamily02.Int32,
            2,
        );
        expect(() => decodeU32Stream02(stream)).toThrow("The v2 stream ends inside its payload");
    });

    it("refuses to decode a Delta payload yet", () => {
        const stream = decodeStream02(Uint8Array.of(0x18, 0x01, 0x02), new IntWrapper(0), StreamFamily02.Int32, 1);
        expect(() => decodeU32Stream02(stream)).toThrow("Decoding a Delta stream is not supported yet");
    });
});

describe("decodeU8Stream02", () => {
    it("reads one byte per value from physical 00, which leaves the byte length out", () => {
        const stream = decodeStream02(Uint8Array.of(0x00, 0x2a, 0xff), new IntWrapper(0), StreamFamily02.Int8, 2);
        expect(decodeU8Stream02(stream)).toEqual(Uint8Array.of(0x2a, 0xff));
    });

    it("rejects raw bytes of physical 01 whose byte length is not the value count", () => {
        const stream = decodeStream02(
            Uint8Array.of(0x04, 0x03, 0x01, 0x02, 0x03),
            new IntWrapper(0),
            StreamFamily02.Int8,
            2,
        );
        expect(() => decodeU8Stream02(stream)).toThrow("A raw 8-bit payload with count 2 takes 2 bytes, not 3");
    });

    it.each([
        [0x08, "0b10"],
        [0x0c, "0b11"],
    ])("rejects the header of an 8-bit stream with encoding byte %i, physical %s", (encodingByte, physical) => {
        expect(() =>
            decodeStream02(Uint8Array.of(encodingByte, 0x01, 0x2a), new IntWrapper(0), StreamFamily02.Int8, 1),
        ).toThrow(`has physical field ${physical}, which an 8-bit stream does not allow`);
    });

    it("refuses to decode a Delta payload yet", () => {
        const stream = decodeStream02(Uint8Array.of(0x14, 0x01, 0x02), new IntWrapper(0), StreamFamily02.Int8, 1);
        expect(() => decodeU8Stream02(stream)).toThrow("Decoding a Delta stream is not supported yet");
    });
});
