import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { decodeColumns02 } from "./columnDecoder.ts";
import { DataType02 } from "./columns.ts";

const NONE_OVER_VARINT = 0b0_000_10_00;

describe("decodeColumns02", () => {
    it("reads an inline Boolean RLE presence field and counts its values", () => {
        const booleanRleUInt32 = 0x26;
        const literalRunOf2 = 0xfe;
        const bitmap = [0b0000_1101, 0b10];
        const stream1To4 = [NONE_OVER_VARINT, 4, 1, 2, 3, 4];
        const data = Uint8Array.of(1, booleanRleUInt32, 1, 0x76, literalRunOf2, ...bitmap, ...stream1To4);
        expect(decodeColumns02(data, new IntWrapper(0), 10).columns).toEqual([
            {
                type: DataType02.UInt32,
                name: "v",
                presence: { kind: "inline", bits: new BitVector(Uint8Array.of(...bitmap), 10) },
                values: Uint32Array.of(1, 2, 3, 4),
            },
        ]);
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
