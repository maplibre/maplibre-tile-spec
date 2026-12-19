import { describe, expect, it } from "vitest";
import { encodePresence, PresenceCoding } from "../codecs/presence.ts";
import { encodeVarintInt32 } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { DataType02 } from "./columns.ts";
import { Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";
import { bitsOf } from "./v2TestUtils.ts";

type Bytes = Uint8Array | readonly number[];

function varint(value: number): Uint8Array {
    return encodeVarintInt32(Uint32Array.of(value));
}

/** A name field: its UTF-8 byte length, then the bytes. */
function nameField(name: string): Uint8Array {
    const utf8 = new TextEncoder().encode(name);
    return concatenateBuffers(varint(utf8.length), utf8);
}

/** A logical `None` data stream of `words`, with an explicit count only where it differs from `implied`. */
function dataStream(words: readonly number[], physical = Physical02.VarInt, implied: number | null = words.length) {
    return encodeStream02(encodeU32Stream02(Uint32Array.from(words), physical), StreamFamily02.Int32, implied);
}

function column(typeByte: number, ...fields: Bytes[]): Uint8Array {
    return concatenateBuffers(Uint8Array.of(typeByte), ...fields.map((field) => Uint8Array.from(field)));
}

function section(...columns: Uint8Array[]): Uint8Array {
    return concatenateBuffers(varint(columns.length), ...columns);
}

function decode(data: Uint8Array, featureCount: number, sharedPresence: BitVector[] = []) {
    return decodeColumns02(data, new IntWrapper(0), featureCount, sharedPresence);
}

const typeByte = (presenceNibble: number, type: DataType02) => (presenceNibble << 4) | type;

describe("decodeColumns02", () => {
    describe("presence", () => {
        const bits = [true, false, true, true, false, false, false, false, false, true];

        it.each([
            ["Bitmap", PresenceCoding.Bitmap],
            ["Boolean RLE", PresenceCoding.ByteRle],
        ])("reads an inline %s presence field and counts its values", (_, coding) => {
            const presenceField = encodePresence(bits, coding);
            const data = section(
                column(
                    typeByte(coding + 1, DataType02.UInt32),
                    nameField("v"),
                    presenceField,
                    dataStream([1, 2, 3, 4]),
                ),
            );
            const [{ presence, values }] = decode(data, bits.length).columns;
            expect(presence.kind === "inline" ? bitsOf(presence.bits) : presence).toEqual(bits);
            expect(values).toEqual(Uint32Array.of(1, 2, 3, 4));
        });

        it("reads a shared presence field by its index", () => {
            const shared = [
                new BitVector(encodePresence(Array(10).fill(true), PresenceCoding.Bitmap), 10),
                new BitVector(encodePresence(bits, PresenceCoding.Bitmap), 10),
            ];
            const data = section(column(typeByte(5, DataType02.UInt32), nameField("v"), dataStream([1, 2, 3, 4])));
            const [col] = decode(data, bits.length, shared).columns;
            expect(col.presence).toEqual({ kind: "shared", index: 1 });
            expect(col.values).toEqual(Uint32Array.of(1, 2, 3, 4));
        });
    });

    describe("rejects", () => {
        it("type byte 0x32, for its reserved presence nibble before its Bool data type", () => {
            const data = section(column(0x32, nameField("v"), dataStream([1])));
            expect(() => decode(data, 1)).toThrow("The v2 type byte 0x32 of column 0 has reserved presence nibble 3");
        });

        it.each([
            ["42", 0],
            ["a6", 1],
        ])("type byte 0x%s, naming a shared field past the %i declared", (hex, sharedCount) => {
            const byte = parseInt(hex, 16);
            const shared = Array.from({ length: sharedCount }, () => new BitVector(Uint8Array.of(1), 1));
            const data = section(column(byte, nameField("v"), dataStream([1])));
            expect(() => decode(data, 1, shared)).toThrow(
                `names shared presence field ${(byte >> 4) - 4}, but the layer has only ${sharedCount}`,
            );
        });
    });

    describe("throws not supported yet for", () => {
        it.each(["0f", "3f", "bf"])(
            "a shared dictionary, type byte 0x%s, without reading its kind as presence",
            (hex) => {
                const byte = parseInt(hex, 16);
                const data = section(column(byte, nameField("v"), dataStream([1])));
                expect(() => decode(data, 1)).toThrow("The v2 shared dictionary column type is not supported yet");
            },
        );
    });
});
