import { describe, expect, it } from "vitest";
import { encodePresence, PresenceCoding } from "../codecs/presence.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { encodeUint32sLE } from "../encoding/encodingUtils.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { LineGuess02, StartGuess02 } from "./predictedDecoder.ts";
import {
    decodeBoolValues02,
    decodeF32Stream02,
    decodeF64Stream02,
    decodeStream02,
    decodeStreamHeader02,
    decodeStrStream02,
    decodeU32Stream02,
    Logical02,
    Physical02,
    type StreamHeader02,
    StrLayout02,
    StreamFamily02,
} from "./streamDecoder.ts";
import {
    encodeBoolStream02,
    encodeF32Stream02,
    encodeF64Stream02,
    encodeStream02,
    encodeStrStream02,
    encodeU32Stream02,
} from "./streamEncoder.ts";
import { FIXED_GUESSES } from "./v2TestUtils.ts";

describe("encodeStream02", () => {
    it("round-trips VarInt values under the implied count without writing it", () => {
        const values = Uint32Array.of(0, 300, 0xffffffff);
        const bytes = encodeStream02(encodeU32Stream02(values, Physical02.VarInt), StreamFamily02.Int32, 3);
        const noCountNoneOverVarInt = 0b0_000_10_00;
        expect(bytes[0]).toBe(noCountNoneOverVarInt);
        const stream = decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Int32, 3);
        expect(stream.header).toEqual({ logical: Logical02.None, physical: Physical02.VarInt, numValues: 3 });
        expect(decodeU32Stream02(stream)).toEqual(values);
    });

    it("writes an explicit count that differs from the implied one", () => {
        const bytes = encodeStream02(encodeU32Stream02(Uint32Array.of(7), Physical02.VarInt), StreamFamily02.Int32, 2);
        const explicitCountNoneOverVarInt = 0b1_000_10_00;
        const count = 1;
        const byteLength = 1;
        expect(bytes).toEqual(Uint8Array.of(explicitCountNoneOverVarInt, count, byteLength, 7));
        const stream = decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Int32, 2);
        expect(decodeU32Stream02(stream)).toEqual(Uint32Array.of(7));
    });

    it("writes an explicit count where the position implies none", () => {
        const bytes = encodeStream02(
            encodeU32Stream02(Uint32Array.of(7), Physical02.VarInt),
            StreamFamily02.Int32,
            null,
        );
        const explicitCountNoneOverVarInt = 0b1_000_10_00;
        const count = 1;
        const byteLength = 1;
        expect(bytes).toEqual(Uint8Array.of(explicitCountNoneOverVarInt, count, byteLength, 7));
        const stream = decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Int32, null);
        expect(decodeU32Stream02(stream)).toEqual(Uint32Array.of(7));
    });

    it("writes raw words as physical 00 without a byte length", () => {
        const words = Uint32Array.of(0x12345678, 1);
        const bytes = encodeStream02(encodeU32Stream02(words, Physical02.None), StreamFamily02.Int32, 2);
        const noCountNoneWithoutLength = 0b0_000_00_00;
        expect(bytes[0]).toBe(noCountNoneWithoutLength);
        expect(bytes.subarray(1)).toEqual(encodeUint32sLE(words));
        const stream = decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Int32, 2);
        expect(decodeU32Stream02(stream)).toEqual(words);
    });

    it("round-trips 300 values through FastPFOR", () => {
        const scrambledValues = Uint32Array.from({ length: 300 }, (_, i) => (i * 2654435761) >>> 20);
        const bytes = encodeStream02(
            encodeU32Stream02(scrambledValues, Physical02.FastPfor128),
            StreamFamily02.Int32,
            300,
        );
        const noCountNoneOverFastPfor = 0b0_000_11_00;
        expect(bytes[0]).toBe(noCountNoneOverFastPfor);
        const stream = decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Int32, 300);
        expect(decodeU32Stream02(stream)).toEqual(scrambledValues);
    });

    it("round-trips a string column's leading stream with its layout", () => {
        const stream = { layout: StrLayout02.Dict, ...encodeU32Stream02(Uint32Array.of(3, 1), Physical02.VarInt) };
        const bytes = encodeStrStream02(stream, 2);
        const noCountNoneOverVarIntDictLayout = 0b0_000_10_01;
        expect(bytes[0]).toBe(noCountNoneOverVarIntDictLayout);
        expect(decodeStrStream02(bytes, new IntWrapper(0), 2)).toEqual(stream);
    });

    it("round-trips Boolean RLE with an explicit count", () => {
        const payload = encodePresence(new Array(100).fill(true), PresenceCoding.ByteRle);
        const header: StreamHeader02 = { logical: Logical02.BooleanRle, numValues: 100 };
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Bool, 3);
        const explicitCountBooleanRle = 0b1_001_00_00;
        expect(bytes[0]).toBe(explicitCountBooleanRle);
        expect(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Bool, 3)).toEqual({ header, payload });
    });

    it("round-trips a predicted header in bits 6-1 and a ground z axis", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Predicted,
            numValues: 2,
            predicted: {
                ...FIXED_GUESSES,
                startGuess: StartGuess02.RunStart,
                lineGuess: LineGuess02.ContinuedFromThree,
            },
            zAxis: { zStep: 4, ground: true },
        };
        const payload = Uint8Array.of(0xaa, 0xbb, 0xcc);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Predicted, 2);
        const noCountHeader05Xyz = 0b0_000101_1;
        const groundAtStep4 = 0b1_111;
        expect(bytes).toEqual(Uint8Array.of(noCountHeader05Xyz, payload.length, groundAtStep4, ...payload));
        expect(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Predicted, 2)).toEqual({ header, payload });
    });

    it("round-trips Morton vertices through FastPFOR", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Morton,
            physical: Physical02.FastPfor128,
            numValues: 1,
            morton: { shift: 300 },
        };
        const payload = Uint8Array.of(0x01, 0x02, 0x03, 0x04);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Vertex, 1);
        const noCountMortonOverFastPfor = 0b0_000_11_00;
        const shift300AsVarint = [0xac, 0x02];
        expect(bytes).toEqual(
            Uint8Array.of(noCountMortonOverFastPfor, payload.length, ...shift300AsVarint, ...payload),
        );
        expect(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Vertex, 1)).toEqual({ header, payload });
    });

    it("round-trips the largest ALP scale and the smallest base", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Alp,
            physical: Physical02.None,
            numValues: 0,
            alp: { e: 18, f: 18, base: -(2n ** 63n) },
        };
        const payload = new Uint8Array();
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Float64, 0);
        const noCountAlpOverNone = 0b0_001_01_00;
        const largestScale = 189;
        const smallestBaseAsZigZagVarint = [...new Array(9).fill(0xff), 0x01];
        expect(bytes).toEqual(
            Uint8Array.of(noCountAlpOverNone, payload.length, largestScale, ...smallestBaseAsZigZagVarint),
        );
        expect(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Float64, 0)).toEqual({ header, payload });
    });

    it("round-trips raw Float64 values without a byte length", () => {
        const header: StreamHeader02 = { logical: Logical02.None, physical: Physical02.None, numValues: 1 };
        const payload = new Uint8Array(8).fill(0x3f);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Float64, 1);
        const noCountNoneWithoutLength = 0b0_000_00_00;
        expect(bytes).toEqual(Uint8Array.of(noCountNoneWithoutLength, ...payload));
        expect(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Float64, 1)).toEqual({ header, payload });
    });

    it("round-trips a front-coded byte blob, whose count is its byte length", () => {
        const header: StreamHeader02 = { logical: Logical02.FrontCoded, numValues: 3 };
        const payload = Uint8Array.of(0x61, 0x62, 0x63);
        const bytes = encodeStream02({ header, payload }, StreamFamily02.Bytes, null);
        const frontCodedBlob = 0b0_001_01_00;
        expect(bytes).toEqual(Uint8Array.of(frontCodedBlob, payload.length, ...payload));
        expect(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Bytes, null)).toEqual({ header, payload });
    });

    it("refuses to write Predicted vertices as a vertex dictionary", () => {
        const header: StreamHeader02 = {
            logical: Logical02.Predicted,
            numValues: 0,
            predicted: FIXED_GUESSES,
            zAxis: null,
        };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Vertex, 0)).toThrow(
            "The Vertex family has no Predicted encoding",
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
            morton: { shift: 2 ** 32 },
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
            predicted: FIXED_GUESSES,
            zAxis: { zStep: 5, ground: false },
        };
        expect(() => encodeStream02({ header, payload: new Uint8Array() }, StreamFamily02.Predicted, 0)).toThrow(
            "A z axis cannot encode the step 10^5 m: it holds -3..4",
        );
    });
});

describe("raw float streams", () => {
    it("round-trips a signalling Float32 NaN without changing its bits", () => {
        const words = Uint32Array.of(0x7f800001);
        const bytes = encodeStream02(encodeF32Stream02(new Float32Array(words.buffer)), StreamFamily02.Float32, 1);
        const values = decodeF32Stream02(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Float32, 1));
        expect(new Uint32Array(values.buffer)).toEqual(words);
    });

    it("round-trips signalling Float64 NaNs without changing their bits", () => {
        // V8 only loses the bits of a double in optimized code, so the values must be enough to reach it.
        const count = 100_000;
        const signallingNan = 0x7ff0000000000001n;
        const words = new BigUint64Array(count).fill(signallingNan);
        const bytes = encodeStream02(encodeF64Stream02(new Float64Array(words.buffer)), StreamFamily02.Float64, count);
        const values = decodeF64Stream02(decodeStream02(bytes, new IntWrapper(0), StreamFamily02.Float64, count));
        expect(new Set(new BigUint64Array(values.buffer))).toEqual(new Set([signallingNan]));
    });
});

describe("encodeBoolStream02", () => {
    it("round-trips values as Boolean RLE where it is smaller than the bitmap", () => {
        // The bitmap ff ff ff 00 00 00 00 00 takes 8 bytes, and its runs take 4.
        const values = new BitVector(Uint8Array.of(0xff, 0xff, 0xff, 0, 0, 0, 0, 0), 64);
        const bytes = encodeStream02(encodeBoolStream02(values), StreamFamily02.Bool, 64);
        const booleanRle = 0b0_001_00_00;
        const threeFf = [0x00, 0xff];
        const fiveZeros = [0x02, 0x00];
        expect(bytes).toEqual(Uint8Array.of(booleanRle, ...threeFf, ...fiveZeros));
        const offset = new IntWrapper(0);
        const pending = decodeStreamHeader02(bytes, offset, StreamFamily02.Bool, 64);
        expect(decodeBoolValues02(bytes, offset, pending)).toEqual(values);
    });
});
