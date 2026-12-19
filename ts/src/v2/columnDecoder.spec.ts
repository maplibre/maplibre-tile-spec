import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { bitsOf } from "./v2TestUtils.ts";

const NONE_OVER_VARINT = 0b0_000_10_00;

describe("decodeColumns02", () => {
    describe("presence", () => {
        it("reads an inline Bitmap presence field and counts its values", () => {
            const present = [true, false, true, true, false, false, false, false, false, true];
            const bitmapUInt32 = 0x16;
            const bitmap = [0b0000_1101, 0b10];
            const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
            const data = Uint8Array.of(1, bitmapUInt32, 1, 0x76, ...bitmap, ...stream1To4);
            const [{ presence, values }] = decodeColumns02(data, new IntWrapper(0), present.length).columns;
            expect(presence.kind === "inline" ? bitsOf(presence.bits) : presence).toEqual(present);
            expect(values).toEqual(Uint32Array.of(1, 2, 3, 4));
        });

        it("reads an inline Boolean RLE presence field and counts its values", () => {
            const present = [true, false, true, true, false, false, false, false, false, true];
            const booleanRleUInt32 = 0x26;
            const literalRunOf2 = 0xfe;
            const runs = [literalRunOf2, 0b0000_1101, 0b10];
            const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
            const data = Uint8Array.of(1, booleanRleUInt32, 1, 0x76, ...runs, ...stream1To4);
            const [{ presence, values }] = decodeColumns02(data, new IntWrapper(0), present.length).columns;
            expect(presence.kind === "inline" ? bitsOf(presence.bits) : presence).toEqual(present);
            expect(values).toEqual(Uint32Array.of(1, 2, 3, 4));
        });
    });

    describe("throws not supported yet for a shared dictionary", () => {
        it("of the Plain kind, type byte 0x0f", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0x0f), new IntWrapper(0), 1)).toThrow(
                "The v2 shared dictionary column type is not supported yet",
            );
        });

        it("of type byte 0x3f, whose 3 is a dictionary kind and not the reserved presence nibble", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0x3f), new IntWrapper(0), 1)).toThrow(
                "The v2 shared dictionary column type is not supported yet",
            );
        });

        it("of type byte 0xbf, whose 11 is a dictionary kind and not a presence nibble past the shared fields", () => {
            expect(() => decodeColumns02(Uint8Array.of(1, 0xbf), new IntWrapper(0), 1)).toThrow(
                "The v2 shared dictionary column type is not supported yet",
            );
        });
    });
});
