import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { decodePresence, encodePresence, PresenceCoding, smallestPresenceCoding } from "./presence.ts";

function bitsOf(vector: BitVector): boolean[] {
    return Array.from({ length: vector.size() }, (_, i) => vector.get(i));
}

describe("decodePresence", () => {
    it("reads a bitmap LSB-first", () => {
        const bits = decodePresence(new Uint8Array([0x2d]), new IntWrapper(0), 6, PresenceCoding.Bitmap);

        expect(bitsOf(bits)).toEqual([true, false, true, true, false, true]);
    });

    it("ignores bitmap bits past the count", () => {
        const bits = decodePresence(new Uint8Array([0xff]), new IntWrapper(0), 3, PresenceCoding.Bitmap);

        expect(bitsOf(bits)).toEqual([true, true, true]);
    });

    it("moves the offset to the byte after the bitmap", () => {
        const offset = new IntWrapper(1);

        decodePresence(new Uint8Array([0xaa, 0x2d, 0xff, 0xbb]), offset, 9, PresenceCoding.Bitmap);

        expect(offset.get()).toBe(3);
    });

    it("rejects a bitmap shorter than its count needs", () => {
        expect(() => decodePresence(new Uint8Array([0x00]), new IntWrapper(0), 9, PresenceCoding.Bitmap)).toThrow(
            /needs 2 bytes/,
        );
    });

    it("expands Boolean RLE runs into the bitmap bytes", () => {
        const bits = decodePresence(
            new Uint8Array([0x02, 0xff, 0xff, 0x2d]),
            new IntWrapper(0),
            48,
            PresenceCoding.ByteRle,
        );

        expect(bits.getBuffer()).toEqual(new Uint8Array([0xff, 0xff, 0xff, 0xff, 0xff, 0x2d]));
    });

    it("moves the offset to the byte after the last Boolean RLE run", () => {
        const offset = new IntWrapper(0);

        decodePresence(new Uint8Array([0x00, 0xff, 0xaa, 0xbb]), offset, 24, PresenceCoding.ByteRle);

        expect(offset.get()).toBe(2);
    });

    it("reads Boolean RLE that starts partway into the buffer", () => {
        const offset = new IntWrapper(1);

        const bits = decodePresence(new Uint8Array([0xaa, 0xff, 0x2d, 0xbb]), offset, 6, PresenceCoding.ByteRle);

        expect([bitsOf(bits), offset.get()]).toEqual([[true, false, true, true, false, true], 3]);
    });

    it("ignores Boolean RLE bits past the count", () => {
        const bits = decodePresence(new Uint8Array([0x00, 0xff]), new IntWrapper(0), 20, PresenceCoding.ByteRle);

        expect(bitsOf(bits)).toEqual(Array.from({ length: 20 }, () => true));
    });

    it("consumes nothing for a count of zero", () => {
        const offset = new IntWrapper(0);

        const bits = decodePresence(new Uint8Array([0xaa]), offset, 0, PresenceCoding.ByteRle);

        expect([bits.size(), offset.get()]).toEqual([0, 0]);
    });

    it("rejects a repeated run past the bytes the count needs", () => {
        expect(() =>
            decodePresence(new Uint8Array([0x00, 0xff]), new IntWrapper(0), 16, PresenceCoding.ByteRle),
        ).toThrow(/past the 2 bytes/);
    });

    it("rejects a literal run past the bytes the count needs", () => {
        expect(() =>
            decodePresence(new Uint8Array([0xfd, 1, 2, 3]), new IntWrapper(0), 16, PresenceCoding.ByteRle),
        ).toThrow(/past the 2 bytes/);
    });

    it("rejects a second run past the bytes the count needs", () => {
        expect(() =>
            decodePresence(new Uint8Array([0xff, 7, 0x00, 0xff]), new IntWrapper(0), 16, PresenceCoding.ByteRle),
        ).toThrow(/past the 2 bytes/);
    });

    it("rejects Boolean RLE with no input", () => {
        expect(() => decodePresence(new Uint8Array([]), new IntWrapper(0), 8, PresenceCoding.ByteRle)).toThrow(/ends/);
    });

    it("rejects a repeated run without its value", () => {
        expect(() => decodePresence(new Uint8Array([0x00]), new IntWrapper(0), 24, PresenceCoding.ByteRle)).toThrow(
            /ends/,
        );
    });

    it("rejects a literal run short of its bytes", () => {
        expect(() => decodePresence(new Uint8Array([0xfe, 1]), new IntWrapper(0), 16, PresenceCoding.ByteRle)).toThrow(
            /ends/,
        );
    });

    it("rejects Boolean RLE that ends before every byte is made", () => {
        expect(() => decodePresence(new Uint8Array([0xff, 7]), new IntWrapper(0), 16, PresenceCoding.ByteRle)).toThrow(
            /ends/,
        );
    });

    it("rejects a count far larger than the Boolean RLE input can make", () => {
        expect(() =>
            decodePresence(new Uint8Array([0x7f, 0x00]), new IntWrapper(0), 0xffffffff, PresenceCoding.ByteRle),
        ).toThrow(/ends before all/);
    });
});

describe("encodePresence", () => {
    it("writes a bitmap LSB-first", () => {
        const bytes = encodePresence([true, false, true, true, false, true], PresenceCoding.Bitmap);

        expect(bytes).toEqual(new Uint8Array([0x2d]));
    });

    it("writes Boolean RLE as runs over the bitmap bytes", () => {
        const bits = [...Array.from({ length: 40 }, () => true), true, false, true, true, false, true];

        const bytes = encodePresence(bits, PresenceCoding.ByteRle);

        expect(bytes).toEqual(new Uint8Array([0x02, 0xff, 0xff, 0x2d]));
    });

    it("writes no bytes for no bits as a bitmap", () => {
        expect(encodePresence([], PresenceCoding.Bitmap)).toEqual(new Uint8Array([]));
    });

    it("writes no bytes for no bits as Boolean RLE", () => {
        expect(encodePresence([], PresenceCoding.ByteRle)).toEqual(new Uint8Array([]));
    });
});

describe("presence round trip", () => {
    it("reads back a bitmap whose count is not a multiple of eight", () => {
        const bits = Array.from({ length: 1003 }, (_, i) => i % 13 === 0);

        const decoded = decodePresence(
            encodePresence(bits, PresenceCoding.Bitmap),
            new IntWrapper(0),
            1003,
            PresenceCoding.Bitmap,
        );

        expect(bitsOf(decoded)).toEqual(bits);
    });

    it("reads back Boolean RLE whose count is not a multiple of eight", () => {
        const bits = Array.from({ length: 1003 }, (_, i) => i % 13 === 0);

        const decoded = decodePresence(
            encodePresence(bits, PresenceCoding.ByteRle),
            new IntWrapper(0),
            1003,
            PresenceCoding.ByteRle,
        );

        expect(bitsOf(decoded)).toEqual(bits);
    });

    it("reads back Boolean RLE of absent bits longer than one repeated run holds", () => {
        const bits = Array.from({ length: 2003 }, () => false);

        const decoded = decodePresence(
            encodePresence(bits, PresenceCoding.ByteRle),
            new IntWrapper(0),
            2003,
            PresenceCoding.ByteRle,
        );

        expect(bitsOf(decoded)).toEqual(bits);
    });

    it("reads back Boolean RLE of present bits longer than one repeated run holds", () => {
        const bits = Array.from({ length: 2003 }, () => true);

        const decoded = decodePresence(
            encodePresence(bits, PresenceCoding.ByteRle),
            new IntWrapper(0),
            2003,
            PresenceCoding.ByteRle,
        );

        expect(bitsOf(decoded)).toEqual(bits);
    });

    it("reads back Boolean RLE with a literal longer than one literal run holds", () => {
        const bits = Array.from({ length: 1603 }, (_, i) => (i * 7 + Math.floor(i / 8)) % 5 < 2);

        const decoded = decodePresence(
            encodePresence(bits, PresenceCoding.ByteRle),
            new IntWrapper(0),
            1603,
            PresenceCoding.ByteRle,
        );

        expect(bitsOf(decoded)).toEqual(bits);
    });
});

describe("smallestPresenceCoding", () => {
    it("picks Boolean RLE for all absent bits", () => {
        expect(smallestPresenceCoding(Array.from({ length: 4096 }, () => false))).toBe(PresenceCoding.ByteRle);
    });

    it("picks Boolean RLE for one long block of present bits", () => {
        const bits = Array.from({ length: 4096 }, (_, i) => i >= 100 && i < 2000);

        expect(smallestPresenceCoding(bits)).toBe(PresenceCoding.ByteRle);
    });

    it("picks the bitmap for eight distinct bytes", () => {
        const bits = Array.from({ length: 64 }, (_, i) => i % 8 === Math.floor(i / 8));

        expect(smallestPresenceCoding(bits)).toBe(PresenceCoding.Bitmap);
    });

    it("picks the bitmap for a single bit", () => {
        expect(smallestPresenceCoding([true])).toBe(PresenceCoding.Bitmap);
    });

    it("picks the bitmap when both codings take the same bytes", () => {
        const bits = Array.from({ length: 32 }, (_, i) => i < 24);

        expect(encodePresence(bits, PresenceCoding.ByteRle)).toHaveLength(4);
        expect(smallestPresenceCoding(bits)).toBe(PresenceCoding.Bitmap);
    });

    it("picks the bitmap for no bits", () => {
        expect(smallestPresenceCoding([])).toBe(PresenceCoding.Bitmap);
    });
});
