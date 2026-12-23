import { describe, expect, it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { decodePresence, encodePresence, encodeSmallestPresence, PresenceCoding, skipPresence } from "./presence.ts";

function toBooleans(vector: BitVector): boolean[] {
    return Array.from({ length: vector.size() }, (_, i) => vector.get(i));
}

describe("decodePresence", () => {
    it("reads a bitmap LSB-first", () => {
        const bits = decodePresence(new Uint8Array([0x2d]), new IntWrapper(0), 6, PresenceCoding.Bitmap);

        expect(toBooleans(bits)).toEqual([true, false, true, true, false, true]);
    });

    it("ignores bitmap bits past the count", () => {
        const bits = decodePresence(new Uint8Array([0xff]), new IntWrapper(0), 3, PresenceCoding.Bitmap);

        expect(toBooleans(bits)).toEqual([true, true, true]);
    });

    it("moves the offset to the byte after the bitmap", () => {
        const offset = new IntWrapper(1);

        decodePresence(new Uint8Array([0xaa, 0x2d, 0xff, 0xbb]), offset, 9, PresenceCoding.Bitmap);

        expect(offset.get()).toBe(3);
    });

    it("rejects a bitmap shorter than its count needs", () => {
        expect(() => decodePresence(new Uint8Array([0x00]), new IntWrapper(0), 9, PresenceCoding.Bitmap)).toThrow(
            "A bitmap of 9 bits needs 2 bytes, but only 1 are left",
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

        expect([toBooleans(bits), offset.get()]).toEqual([[true, false, true, true, false, true], 3]);
    });

    it("ignores Boolean RLE bits past the count", () => {
        const bits = decodePresence(new Uint8Array([0x00, 0xff]), new IntWrapper(0), 20, PresenceCoding.ByteRle);

        expect(toBooleans(bits)).toEqual(new Array(20).fill(true));
    });

    it("consumes nothing for a count of zero", () => {
        const offset = new IntWrapper(0);

        const bits = decodePresence(new Uint8Array([0xaa]), offset, 0, PresenceCoding.ByteRle);

        expect([bits.size(), offset.get()]).toEqual([0, 0]);
    });

    it("rejects a repeated run past the bytes the count needs", () => {
        expect(() =>
            decodePresence(new Uint8Array([0x00, 0xff]), new IntWrapper(0), 16, PresenceCoding.ByteRle),
        ).toThrow("Boolean RLE has a run past the 2 bytes of its 16 bits");
    });

    it("rejects a literal run past the bytes the count needs", () => {
        expect(() =>
            decodePresence(new Uint8Array([0xfd, 1, 2, 3]), new IntWrapper(0), 16, PresenceCoding.ByteRle),
        ).toThrow("Boolean RLE has a run past the 2 bytes of its 16 bits");
    });

    it("rejects a second run past the bytes the count needs", () => {
        expect(() =>
            decodePresence(new Uint8Array([0xff, 7, 0x00, 0xff]), new IntWrapper(0), 16, PresenceCoding.ByteRle),
        ).toThrow("Boolean RLE has a run past the 2 bytes of its 16 bits");
    });

    it("rejects Boolean RLE with no input", () => {
        expect(() => decodePresence(new Uint8Array([]), new IntWrapper(0), 8, PresenceCoding.ByteRle)).toThrow(
            "Boolean RLE of 8 bits ends before all 1 bytes are produced",
        );
    });

    it("rejects a repeated run without its value", () => {
        expect(() => decodePresence(new Uint8Array([0x00]), new IntWrapper(0), 24, PresenceCoding.ByteRle)).toThrow(
            "Boolean RLE of 24 bits ends before the value of a repeated run",
        );
    });

    it("rejects a literal run short of its bytes", () => {
        expect(() => decodePresence(new Uint8Array([0xfe, 1]), new IntWrapper(0), 16, PresenceCoding.ByteRle)).toThrow(
            "Boolean RLE of 16 bits ends inside a literal run of 2 bytes",
        );
    });

    it("rejects Boolean RLE that ends before every byte is made", () => {
        expect(() => decodePresence(new Uint8Array([0xff, 7]), new IntWrapper(0), 16, PresenceCoding.ByteRle)).toThrow(
            "Boolean RLE of 16 bits ends after 1 of 2 bytes",
        );
    });

    it("rejects a count far larger than the Boolean RLE input can make", () => {
        expect(() =>
            decodePresence(new Uint8Array([0x7f, 0x00]), new IntWrapper(0), 0xffffffff, PresenceCoding.ByteRle),
        ).toThrow("Boolean RLE of 4294967295 bits ends before all 536870912 bytes are produced");
    });
});

describe("skipPresence", () => {
    it("moves the offset to the byte after the bitmap", () => {
        const offset = new IntWrapper(1);

        skipPresence(new Uint8Array([0xaa, 0x2d, 0xff, 0xbb]), offset, 9, PresenceCoding.Bitmap);

        expect(offset.get()).toBe(3);
    });

    it("moves the offset to the byte after the last Boolean RLE run", () => {
        const offset = new IntWrapper(1);

        skipPresence(new Uint8Array([0xaa, 0x02, 0xff, 0xff, 0x2d, 0xbb]), offset, 48, PresenceCoding.ByteRle);

        expect(offset.get()).toBe(5);
    });

    it("rejects a bitmap shorter than its count needs", () => {
        expect(() => skipPresence(new Uint8Array([0x00]), new IntWrapper(0), 9, PresenceCoding.Bitmap)).toThrow(
            "A bitmap of 9 bits needs 2 bytes, but only 1 are left",
        );
    });

    it("rejects Boolean RLE that ends before every byte is made", () => {
        expect(() => skipPresence(new Uint8Array([0xff, 7]), new IntWrapper(0), 16, PresenceCoding.ByteRle)).toThrow(
            "Boolean RLE of 16 bits ends after 1 of 2 bytes",
        );
    });

    it("rejects a count far larger than the Boolean RLE input can make", () => {
        expect(() =>
            skipPresence(new Uint8Array([0x7f, 0x00]), new IntWrapper(0), 0xffffffff, PresenceCoding.ByteRle),
        ).toThrow("Boolean RLE of 4294967295 bits ends before all 536870912 bytes are produced");
    });
});

describe("encodePresence", () => {
    it("writes a bitmap LSB-first", () => {
        const bytes = encodePresence([true, false, true, true, false, true], PresenceCoding.Bitmap);

        expect(bytes).toEqual(new Uint8Array([0x2d]));
    });

    it("writes Boolean RLE as runs over the bitmap bytes", () => {
        const bits = [...new Array(40).fill(true), true, false, true, true, false, true];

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
    it("round trips a bitmap whose count is not a multiple of eight", () => {
        const bits = [true, false, false, true, true, false, true, false, false, false, true];

        const encoded = encodePresence(bits, PresenceCoding.Bitmap);
        const decoded = decodePresence(encoded, new IntWrapper(0), 11, PresenceCoding.Bitmap);

        expect(encoded).toEqual(new Uint8Array([0x59, 0x04]));
        expect(toBooleans(decoded)).toEqual(bits);
    });

    it("round trips Boolean RLE whose count is not a multiple of eight", () => {
        const bits = [true, false, false, true, true, false, true, false, false, false, true];

        const encoded = encodePresence(bits, PresenceCoding.ByteRle);
        const decoded = decodePresence(encoded, new IntWrapper(0), 11, PresenceCoding.ByteRle);

        expect(encoded).toEqual(new Uint8Array([0xfe, 0x59, 0x04]));
        expect(toBooleans(decoded)).toEqual(bits);
    });

    it("round trips absent bits longer than one repeated run holds", () => {
        const bits = new Array(2003).fill(false);

        const encoded = encodePresence(bits, PresenceCoding.ByteRle);
        const decoded = decodePresence(encoded, new IntWrapper(0), 2003, PresenceCoding.ByteRle);

        expect(encoded).toEqual(new Uint8Array([0x7f, 0x00, 0x76, 0x00]));
        expect(toBooleans(decoded)).toEqual(bits);
    });

    it("round trips present bits longer than one repeated run holds", () => {
        const bits = new Array(2003).fill(true);

        const encoded = encodePresence(bits, PresenceCoding.ByteRle);
        const decoded = decodePresence(encoded, new IntWrapper(0), 2003, PresenceCoding.ByteRle);

        expect(encoded).toEqual(new Uint8Array([0x7f, 0xff, 0x75, 0xff, 0xff, 0x07]));
        expect(toBooleans(decoded)).toEqual(bits);
    });
});

describe("encodeSmallestPresence", () => {
    it("picks Boolean RLE for all absent bits", () => {
        expect(encodeSmallestPresence(new Array(4096).fill(false))).toEqual({
            coding: PresenceCoding.ByteRle,
            bytes: new Uint8Array([0x7f, 0x00, 0x7f, 0x00, 0x7f, 0x00, 0x77, 0x00]),
        });
    });

    it("picks Boolean RLE for long blocks of absent and present bits", () => {
        const bits = [...new Array(40).fill(false), ...new Array(40).fill(true)];

        expect(encodeSmallestPresence(bits)).toEqual({
            coding: PresenceCoding.ByteRle,
            bytes: new Uint8Array([0x02, 0x00, 0x02, 0xff]),
        });
    });

    it("picks the bitmap for bits without long runs", () => {
        const bits = [true, false, false, true, true, false, true, false, false, false, true];

        expect(encodeSmallestPresence(bits)).toEqual({
            coding: PresenceCoding.Bitmap,
            bytes: new Uint8Array([0x59, 0x04]),
        });
    });

    it("picks the bitmap for a single bit", () => {
        expect(encodeSmallestPresence([true])).toEqual({
            coding: PresenceCoding.Bitmap,
            bytes: new Uint8Array([0x01]),
        });
    });

    it("picks the bitmap when both codings take the same bytes", () => {
        const bits = [...new Array(24).fill(true), ...new Array(8).fill(false)];

        expect(encodePresence(bits, PresenceCoding.ByteRle)).toHaveLength(4);
        expect(encodeSmallestPresence(bits)).toEqual({
            coding: PresenceCoding.Bitmap,
            bytes: new Uint8Array([0xff, 0xff, 0xff, 0x00]),
        });
    });

    it("picks the bitmap for no bits", () => {
        expect(encodeSmallestPresence([])).toEqual({ coding: PresenceCoding.Bitmap, bytes: new Uint8Array([]) });
    });
});
