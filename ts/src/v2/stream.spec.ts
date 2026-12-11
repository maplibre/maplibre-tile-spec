import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { encodePresence, PresenceCoding } from "../codecs/presence.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { encodeUint32sLE } from "../encoding/encodingUtils.ts";
import {
    decodeStream02,
    decodeStrStream02,
    decodeU32Stream02,
    Logical02,
    Physical02,
    type StreamHeader02,
    StrLayout02,
    StreamFamily02,
} from "./streamDecoder.ts";
import { encodeStream02, encodeStrStream02, encodeU32Stream02 } from "./streamEncoder.ts";

const V2_SYNTHETICS = path.resolve(__dirname, "../../../test/synthetic/0x02");

function readSynthetic(name: string): Uint8Array {
    return new Uint8Array(readFileSync(path.join(V2_SYNTHETICS, name)));
}

function decodeAll(
    bytes: Uint8Array | number[],
    family: StreamFamily02,
    impliedCount: number | null,
): ReturnType<typeof decodeStream02> {
    const data = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
    const offset = new IntWrapper(0);
    const stream = decodeStream02(data, offset, family, impliedCount);
    expect(offset.get()).toBe(data.length);
    return stream;
}

describe("v2 32-bit integer streams", () => {
    it("round-trips VarInt values under the implied count without writing it", () => {
        const values = Uint32Array.of(0, 300, 0xffffffff);
        const bytes = encodeStream02(encodeU32Stream02(values, Physical02.VarInt), StreamFamily02.Int32, 3);
        expect(bytes[0]).toBe(0x08);
        const stream = decodeAll(bytes, StreamFamily02.Int32, 3);
        expect(stream.header).toEqual({ logical: Logical02.None, physical: Physical02.VarInt, numValues: 3 });
        expect(decodeU32Stream02(stream)).toEqual(values);
    });

    it("writes an explicit count that differs from the implied one", () => {
        const bytes = encodeStream02(encodeU32Stream02(Uint32Array.of(7), Physical02.VarInt), StreamFamily02.Int32, 2);
        expect(bytes).toEqual(Uint8Array.of(0x88, 0x01, 0x01, 0x07));
        expect(decodeU32Stream02(decodeAll(bytes, StreamFamily02.Int32, 2))).toEqual(Uint32Array.of(7));
    });

    it("writes an explicit count where the position implies none", () => {
        const bytes = encodeStream02(
            encodeU32Stream02(Uint32Array.of(7), Physical02.VarInt),
            StreamFamily02.Int32,
            null,
        );
        expect(bytes).toEqual(Uint8Array.of(0x88, 0x01, 0x01, 0x07));
        expect(decodeU32Stream02(decodeAll(bytes, StreamFamily02.Int32, null))).toEqual(Uint32Array.of(7));
    });

    it("writes raw words as physical 00 without a byte length", () => {
        const words = Uint32Array.of(0x12345678, 1);
        const bytes = encodeStream02(encodeU32Stream02(words, Physical02.None), StreamFamily02.Int32, 2);
        expect(bytes[0]).toBe(0x00);
        expect(bytes.subarray(1)).toEqual(encodeUint32sLE(words));
        expect(decodeU32Stream02(decodeAll(bytes, StreamFamily02.Int32, 2))).toEqual(words);
    });

    it("reads raw words of physical 01, which write their byte length", () => {
        const stream = decodeAll([0x04, 0x04, 0x78, 0x56, 0x34, 0x12], StreamFamily02.Int32, 1);
        expect(stream.header).toEqual({ logical: Logical02.None, physical: Physical02.None, numValues: 1 });
        expect(decodeU32Stream02(stream)).toEqual(Uint32Array.of(0x12345678));
    });

    it("round-trips 300 values through FastPFOR", () => {
        const values = Uint32Array.from({ length: 300 }, (_, i) => (i * 2654435761) >>> 20);
        const bytes = encodeStream02(encodeU32Stream02(values, Physical02.FastPfor128), StreamFamily02.Int32, 300);
        expect(bytes[0]).toBe(0x0c);
        expect(decodeU32Stream02(decodeAll(bytes, StreamFamily02.Int32, 300))).toEqual(values);
    });

    it("reads the raw u32 column of prop_u32_plain_np.mlt", () => {
        const stream = decodeStream02(
            readSynthetic("prop_u32_plain_np.mlt"),
            new IntWrapper(0x18),
            StreamFamily02.Int32,
            1,
        );
        expect(decodeU32Stream02(stream)).toEqual(Uint32Array.of(305419896));
    });

    it("rejects raw words of physical 01 whose byte length is not four per value", () => {
        const stream = decodeAll([0x04, 0x03, 0x01, 0x02, 0x03], StreamFamily02.Int32, 1);
        expect(() => decodeU32Stream02(stream)).toThrow("A raw 32-bit payload with count 1 takes 4 bytes, not 3");
    });

    it("rejects a VarInt count above the payload's byte length before allocating", () => {
        const stream = decodeAll([0x88, 0xff, 0xff, 0xff, 0xff, 0x0f, 0x00], StreamFamily02.Int32, 0);
        expect(() => decodeU32Stream02(stream)).toThrow("4294967295 varints need at least 4294967295 bytes, not 0");
    });

    it("rejects a VarInt payload that ends inside a value", () => {
        const stream = decodeAll([0x08, 0x02, 0x01, 0x80], StreamFamily02.Int32, 2);
        expect(() => decodeU32Stream02(stream)).toThrow("The v2 stream ends inside its payload");
    });

    it("refuses to decode a Delta payload yet", () => {
        const stream = decodeAll([0x18, 0x01, 0x02], StreamFamily02.Int32, 1);
        expect(() => decodeU32Stream02(stream)).toThrow("Decoding a Delta stream is not supported yet");
    });
});

describe("v2 stream headers", () => {
    it("reads the five streams of the props_str_fsst_dict.mlt string column", () => {
        const data = readSynthetic("props_str_fsst_dict.mlt");
        const offset = new IntWrapper(0x1b);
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

    it("round-trips a string column's leading stream with its layout", () => {
        const stream = { layout: StrLayout02.Dict, ...encodeU32Stream02(Uint32Array.of(3, 1), Physical02.VarInt) };
        const bytes = encodeStrStream02(stream, 2);
        expect(bytes[0]).toBe(0x09);
        const offset = new IntWrapper(0);
        expect(decodeStrStream02(bytes, offset, 2)).toEqual(stream);
        expect(offset.get()).toBe(bytes.length);
    });

    it("reads the ALP scale and base of prop_f32_alp.mlt", () => {
        const stream = decodeStream02(
            readSynthetic("prop_f32_alp.mlt"),
            new IntWrapper(0x1e),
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
        const offset = new IntWrapper(0x0c);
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
        const stream = decodeStream02(readSynthetic("z_point.mlt"), new IntWrapper(0x0c), StreamFamily02.Vertex, 1);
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
        const stream = decodeStream02(readSynthetic("prop_bool.mlt"), new IntWrapper(0x19), StreamFamily02.Bool, 1);
        expect(stream).toEqual({
            header: { logical: Logical02.Bitmap, numValues: 1 },
            payload: Uint8Array.of(0x01),
        });
    });

    it("round-trips Boolean RLE with an explicit count", () => {
        const payload = encodePresence(new Array(100).fill(true), PresenceCoding.ByteRle);
        const header: StreamHeader02 = { logical: Logical02.BooleanRle, numValues: 100 };
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Bool, 3);
        expect(bytes[0]).toBe(0x90);
        expect(decodeAll(bytes, StreamFamily02.Bool, 3)).toEqual({ header, payload });
    });

    it("round-trips Predicted vertices with a ground z axis", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Predicted,
            numValues: 2,
            zAxis: { zStep: 4, ground: true },
        };
        const payload = Uint8Array.of(0xaa, 0xbb, 0xcc);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Vertex, 2);
        expect(bytes).toEqual(Uint8Array.of(0x11, 0x03, 0x0f, 0xaa, 0xbb, 0xcc));
        expect(decodeAll(bytes, StreamFamily02.Vertex, 2)).toEqual({ header, payload });
    });

    it("round-trips Morton vertices through FastPFOR", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Morton,
            physical: Physical02.FastPfor128,
            numValues: 1,
            morton: { bits: 16, shift: 300 },
        };
        const payload = Uint8Array.of(0x01, 0x02, 0x03, 0x04);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Vertex, 1);
        expect(bytes).toEqual(Uint8Array.of(0x0c, 0x04, 0x10, 0xac, 0x02, 0x01, 0x02, 0x03, 0x04));
        expect(decodeAll(bytes, StreamFamily02.Vertex, 1)).toEqual({ header, payload });
    });

    it("round-trips the largest ALP scale and the smallest base", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Alp,
            physical: Physical02.None,
            numValues: 0,
            alp: { e: 18, f: 18, base: -(2n ** 63n) },
        };
        const bytes = encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Float64, 0);
        expect(bytes.subarray(0, 4)).toEqual(Uint8Array.of(0x14, 0x00, 189, 0xff));
        expect(decodeAll(bytes, StreamFamily02.Float64, 0)).toEqual({ header, payload: new Uint8Array() });
    });

    it("round-trips raw Float64 values without a byte length", () => {
        const header: StreamHeader02 = { logical: Logical02.None, physical: Physical02.None, numValues: 1 };
        const payload = new Uint8Array(8).fill(0x3f);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Float64, 1);
        expect(bytes[0]).toBe(0x00);
        expect(decodeAll(bytes, StreamFamily02.Float64, 1)).toEqual({ header, payload });
    });

    it("round-trips a front-coded byte blob, whose count is its byte length", () => {
        const header: StreamHeader02 = { logical: Logical02.FrontCoded, numValues: 3 };
        const payload = Uint8Array.of(0x61, 0x62, 0x63);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Bytes, null);
        expect(bytes).toEqual(Uint8Array.of(0x14, 0x03, 0x61, 0x62, 0x63));
        expect(decodeAll(bytes, StreamFamily02.Bytes, null)).toEqual({ header, payload });
    });

    it("rejects logical code 6 in the Int32 family", () => {
        expect(() => decodeAll([0x68, 0x00], StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x68 has logical code 6, which the Int32 family does not assign",
        );
    });

    it("rejects logical code 2 in the Bool family", () => {
        expect(() => decodeAll([0x20], StreamFamily02.Bool, 0)).toThrow(
            "Encoding byte 0x20 has logical code 2, which the Bool family does not assign",
        );
    });

    it("rejects extension bits on an Int32 stream", () => {
        expect(() => decodeAll([0x09, 0x00], StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x09 has extension bits 0b01, which the Int32 family does not assign",
        );
    });

    it("rejects extension bit 1 on a vertex stream", () => {
        expect(() => decodeAll([0x12, 0x00], StreamFamily02.Vertex, 0)).toThrow(
            "Encoding byte 0x12 has extension bits 0b10, which the Vertex family does not assign",
        );
    });

    it("rejects Morton vertices marked as triples", () => {
        expect(() => decodeAll([0x09, 0x00, 0x00, 0x00], StreamFamily02.Vertex, 0)).toThrow(
            "Encoding byte 0x09 marks Morton vertices as (x, y, z) triples, but a Morton code spans only x and y",
        );
    });

    it("rejects an explicit count on a byte blob", () => {
        expect(() => decodeAll([0x84, 0x01, 0x01, 0x61], StreamFamily02.Bytes, null)).toThrow(
            "Encoding byte 0x84 sets the explicit count bit on a byte blob, whose count is its byte length",
        );
    });

    it("rejects a byte blob without a byte length", () => {
        expect(() => decodeAll([0x00], StreamFamily02.Bytes, null)).toThrow(
            "Encoding byte 0x00 has physical field 0b00, but a byte blob always has 0b01",
        );
    });

    it("rejects a byte blob in VarInt", () => {
        expect(() => decodeAll([0x08, 0x00], StreamFamily02.Bytes, null)).toThrow(
            "Encoding byte 0x08 has physical field 0b10, but a byte blob always has 0b01",
        );
    });

    it("rejects Delta over physical 00", () => {
        expect(() => decodeAll([0x10, 0x00], StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x10 has physical field 0b00, which only logical None may use",
        );
    });

    it("rejects RLE with a physical field", () => {
        expect(() => decodeAll([0x28, 0x00], StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x28 has physical field 0b10, but Rle defines its own payload layout",
        );
    });

    it("rejects a Bitmap with a physical field", () => {
        expect(() => decodeAll([0x04], StreamFamily02.Bool, 0)).toThrow(
            "Encoding byte 0x04 has physical field 0b01, but Bitmap defines its own payload layout",
        );
    });

    it("rejects raw Float32 values in VarInt", () => {
        expect(() => decodeAll([0x08, 0x00], StreamFamily02.Float32, 0)).toThrow(
            "Encoding byte 0x08 has physical field 0b10, which is unassigned for raw Float32 values",
        );
    });

    it("rejects a stream without a count where its position implies none", () => {
        expect(() => decodeAll([0x08, 0x00], StreamFamily02.Int32, null)).toThrow(
            "Encoding byte 0x08 has no explicit count, and the stream's position implies none",
        );
    });

    it("rejects an ALP scale byte above 189", () => {
        expect(() => decodeAll([0x18, 0x00, 190, 0x00], StreamFamily02.Float32, 0)).toThrow(
            "ALP scale byte 190 is above 189",
        );
    });

    it("rejects Morton codes of 17 bits per axis", () => {
        expect(() => decodeAll([0x08, 0x00, 17, 0x00], StreamFamily02.Vertex, 0)).toThrow(
            "Morton codes of 17 bits per axis exceed the 16 allowed",
        );
    });

    it("rejects a z axis byte with a reserved bit", () => {
        expect(() => decodeAll([0x11, 0x00, 0x10], StreamFamily02.Vertex, 0)).toThrow(
            "Z axis byte 0x10 sets the reserved bits 7-4",
        );
    });

    it("rejects a byte length with a redundant zero byte", () => {
        expect(() => decodeAll([0x08, 0x80, 0x00], StreamFamily02.Int32, 0)).toThrow(
            "The byte length varint ends in a redundant zero byte",
        );
    });

    it("rejects a count above 32 bits", () => {
        expect(() => decodeAll([0x88, 0xff, 0xff, 0xff, 0xff, 0x10, 0x00], StreamFamily02.Int32, 0)).toThrow(
            "The value count varint exceeds 32 bits",
        );
    });

    it("rejects an ALP base above 64 bits", () => {
        const base = [0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0x02];
        expect(() => decodeAll([0x18, 0x00, 0x00, ...base], StreamFamily02.Float32, 0)).toThrow(
            "The ALP base varint exceeds 64 bits",
        );
    });

    it("rejects an empty stream", () => {
        expect(() => decodeAll([], StreamFamily02.Int32, 0)).toThrow("The v2 stream ends before its encoding byte");
    });

    it("rejects a header that ends inside its count", () => {
        expect(() => decodeAll([0x88], StreamFamily02.Int32, 0)).toThrow("The v2 stream ends inside its value count");
    });

    it("rejects a payload that overruns the buffer", () => {
        expect(() => decodeAll([0x08, 0x05, 0x01], StreamFamily02.Int32, 1)).toThrow(
            "The 5-byte payload of a v2 stream overruns the buffer: 7 > 3",
        );
    });

    it("rejects raw words that overrun the buffer", () => {
        expect(() => decodeAll([0x00, 0x01, 0x02], StreamFamily02.Int64, 1)).toThrow(
            "The 8-byte payload of a v2 stream overruns the buffer: 9 > 3",
        );
    });

    it("refuses to write an encoding the family does not have", () => {
        const header: StreamHeader02 = { logical: Logical02.None, physical: Physical02.VarInt, numValues: 0 };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Vertex, 0)).toThrow(
            "The Vertex family has no None encoding",
        );
    });

    it("refuses to write a byte blob whose count is not its byte length", () => {
        const header: StreamHeader02 = { logical: Logical02.None, physical: Physical02.None, numValues: 2 };
        expect(() => encodeStream02({ header, payload: Uint8Array.of(0x61) }, StreamFamily02.Bytes, null)).toThrow(
            "A byte blob counts its 1 bytes, not 2 values",
        );
    });

    it("refuses to write raw words whose payload does not match their count", () => {
        const header: StreamHeader02 = { logical: Logical02.None, physical: Physical02.None, numValues: 2 };
        expect(() => encodeStream02({ header, payload: new Uint8Array(8) }, StreamFamily02.Int64, 2)).toThrow(
            "2 raw values take 16 bytes, not 8",
        );
    });

    it("refuses to write an ALP f above e", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Alp,
            physical: Physical02.VarInt,
            numValues: 0,
            alp: { e: 1, f: 2, base: 0n },
        };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Float32, 0)).toThrow(
            "ALP f 2 is not an integer in 0..1",
        );
    });

    it("refuses to write a fractional ALP e", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Alp,
            physical: Physical02.VarInt,
            numValues: 0,
            alp: { e: 1.5, f: 0, base: 0n },
        };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Float32, 0)).toThrow(
            "ALP e 1.5 is not an integer in 0..18",
        );
    });

    it("refuses to write an ALP base of 2^63", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Alp,
            physical: Physical02.VarInt,
            numValues: 0,
            alp: { e: 0, f: 0, base: 2n ** 63n },
        };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Float32, 0)).toThrow(
            "ALP base 9223372036854775808 does not fit in 64 signed bits",
        );
    });

    it("refuses to write a Morton shift of 2^32", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Morton,
            physical: Physical02.VarInt,
            numValues: 0,
            morton: { bits: 16, shift: 2 ** 32 },
        };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Vertex, 0)).toThrow(
            "Morton shift 4294967296 is not an integer in 0..4294967295",
        );
    });

    it("refuses to write a count of 2^32", () => {
        const header: StreamHeader02 = { logical: Logical02.None, physical: Physical02.VarInt, numValues: 2 ** 32 };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Int32, null)).toThrow(
            "Value count 4294967296 is not an integer in 0..4294967295",
        );
    });

    it("refuses to write a z step of 10^5 m", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Predicted,
            numValues: 0,
            zAxis: { zStep: 5, ground: false },
        };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Vertex, 0)).toThrow(
            "A z axis cannot encode the step 10^5 m: it holds -3..4",
        );
    });
});
