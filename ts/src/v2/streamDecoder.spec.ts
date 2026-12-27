import { readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import { LineGuess02, StartGuess02 } from "./predictedDecoder.ts";
import {
    decodeBoolValues02,
    decodeF64Stream02,
    decodeStream02,
    decodeStreamHeader02,
    decodeStrStream02,
    decodeU32Stream02,
    decodeU8Stream02,
    Logical02,
    Physical02,
    StrLayout02,
    StreamFamily02,
} from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";
import { FIXED_GUESSES } from "./v2TestUtils.ts";

const V2_SYNTHETICS = path.resolve(__dirname, "../../../test/synthetic/0x02");

function readSynthetic(name: string): Uint8Array {
    return new Uint8Array(readFileSync(path.join(V2_SYNTHETICS, name)));
}

describe("decodeStream02", () => {
    it("reads the five streams of the props_str_fsst_dict.mlt string column", () => {
        const data = readSynthetic("props_str_fsst_dict.mlt");
        const codesStreamStart = 0x1a;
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
        const columnDataStart = 0x1d;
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
                morton: { shift: 0 },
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
            StreamFamily02.Predicted,
            1,
        );
        expect(stream).toEqual({
            header: {
                logical: Logical02.Predicted,
                numValues: 1,
                predicted: FIXED_GUESSES,
                zAxis: { zStep: -1, ground: false },
            },
            payload: Uint8Array.of(0x54, 0x07, 0x2a, 0xa9, 0x70),
        });
    });

    it("reads the predicted header of the spec's example from bits 6-1 of the encoding byte 0x8a", () => {
        const bytes = Uint8Array.of(0x8a, 7, 2, 0xaa, 0xbb);
        const stream = decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Predicted, 2);
        expect(stream).toEqual({
            header: {
                logical: Logical02.Predicted,
                numValues: 7,
                predicted: {
                    ...FIXED_GUESSES,
                    startGuess: StartGuess02.RunStart,
                    lineGuess: LineGuess02.ContinuedFromThree,
                },
                zAxis: null,
            },
            payload: Uint8Array.of(0xaa, 0xbb),
        });
        expect(encodeStream02(stream, StreamFamily02.Predicted, 2)).toEqual(bytes);
    });

    it("rejects logical code 1 in the Vertex family, which holds only Morton", () => {
        expect(() => decodeStream02(Uint8Array.of(0x10, 0x00), new IntWrapper(0), StreamFamily02.Vertex, 0)).toThrow(
            "Encoding byte 0x10 has logical code 1, which the Vertex family does not assign",
        );
    });

    it("rejects logical code 6 in the Int32 family", () => {
        expect(() => decodeStream02(Uint8Array.of(0x68, 0x00), new IntWrapper(0), StreamFamily02.Int32, 0)).toThrow(
            "Encoding byte 0x68 has logical code 6, which the Int32 family does not assign",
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
        const columnDataStart = 0x17;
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

    it("adds up the zigzag-encoded differences of a Delta payload", () => {
        // Delta over VarInt with an explicit count of 3: the differences 100, 0 and -3.
        const data = Uint8Array.of(0x98, 0x03, 0x04, 0xc8, 0x01, 0x00, 0x05);
        const stream = decodeStream02(data, new IntWrapper(0), StreamFamily02.Int32, null);
        const values = decodeU32Stream02(stream);
        expect(values).toEqual(Uint32Array.of(100, 100, 97));

        const encoded = encodeU32Stream02(values, { logical: Logical02.Delta, physical: Physical02.VarInt });
        expect(encodeStream02(encoded, StreamFamily02.Int32, null)).toEqual(data);
    });

    it("adds up the zigzag-encoded differences of a Delta-RLE payload", () => {
        // An explicit count of 4: the difference 103 once, then 0 three times.
        const data = Uint8Array.of(0xb0, 0x04, 0x05, 0x01, 0xce, 0x01, 0x03, 0x00);
        const stream = decodeStream02(data, new IntWrapper(0), StreamFamily02.Int32, null);
        const values = decodeU32Stream02(stream);
        expect(values).toEqual(Uint32Array.of(103, 103, 103, 103));
        const encoded = encodeU32Stream02(values, { logical: Logical02.DeltaRle });
        expect(encodeStream02(encoded, StreamFamily02.Int32, null)).toEqual(data);
    });

    it("refuses to decode a bit-packed payload yet", () => {
        const stream = decodeStream02(
            Uint8Array.of(0x40, 0x02, 0x01, 0x00),
            new IntWrapper(0),
            StreamFamily02.Int32,
            1,
        );
        expect(() => decodeU32Stream02(stream)).toThrow("Decoding a BitPacked stream is not supported yet");
    });
});

describe("decodeU8Stream02", () => {
    it("rejects raw bytes of physical 01 whose byte length is not the value count", () => {
        const stream = decodeStream02(
            Uint8Array.of(0x04, 0x03, 0x01, 0x02, 0x03),
            new IntWrapper(0),
            StreamFamily02.Int8,
            2,
        );
        expect(() => decodeU8Stream02(stream)).toThrow("A raw 8-bit payload with count 2 takes 2 bytes, not 3");
    });

    it("refuses to decode a Delta payload yet", () => {
        const stream = decodeStream02(Uint8Array.of(0x14, 0x01, 0x02), new IntWrapper(0), StreamFamily02.Int8, 1);
        expect(() => decodeU8Stream02(stream)).toThrow("Decoding a Delta stream is not supported yet");
    });
});

describe("decodeF64Stream02", () => {
    it("rejects a raw stream whose byte length is not 8 per value", () => {
        const stream = decodeStream02(Uint8Array.of(0x04, 0x01, 0x02), new IntWrapper(0), StreamFamily02.Float64, 1);
        expect(() => decodeF64Stream02(stream)).toThrow("A raw 64-bit payload with count 1 takes 8 bytes, not 1");
    });
});

describe("decodeBoolValues02", () => {
    it("ignores the padding bits of a bitmap", () => {
        const bitmap = 0b0_000_00_00;
        const values101ThenPadding = 0b1111_1101;
        const data = Uint8Array.of(bitmap, values101ThenPadding);
        const offset = new IntWrapper(0);
        const pending = decodeStreamHeader02(data, offset, StreamFamily02.Bool, 3);
        const bits = decodeBoolValues02(data, offset, pending);
        expect(Array.from({ length: bits.size() }, (_, i) => bits.get(i))).toEqual([true, false, true]);
    });
});
