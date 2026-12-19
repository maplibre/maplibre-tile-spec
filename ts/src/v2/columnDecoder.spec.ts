import { describe, expect, it } from "vitest";
import { encodeVarintInt32 } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import { concatenateBuffers } from "../encoding/encodingUtils.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { Physical02, StreamFamily02 } from "./streamDecoder.ts";
import { encodeStream02, encodeU32Stream02 } from "./streamEncoder.ts";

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

function decode(data: Uint8Array, featureCount: number) {
    return decodeColumns02(data, new IntWrapper(0), featureCount);
}

describe("decodeColumns02", () => {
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
