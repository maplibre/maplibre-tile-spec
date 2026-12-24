import { describe, expect, it } from "vitest";
import { RiceReader, RiceWriter } from "./rice.ts";

describe("Rice codewords", () => {
    it("round-trips the bit data of the spec's example through its codewords", () => {
        const bits = Uint8Array.of(0x88, 0x20, 0x04, 0x39, 0x08, 0x84, 0x57, 0x2a, 0xc8, 0x09);
        const parameters = [6, 7, 4, 5, 4, 5, 0, 0, 6, 7, 3, 0, 0, 1];
        const reader = new RiceReader(bits);
        const values = parameters.map((k) => reader.read(k));
        reader.finish();

        const writer = new RiceWriter();
        for (const [i, k] of parameters.entries()) {
            writer.write(values[i], k);
        }
        expect(writer.finish()).toEqual(bits);
    });

    it("round-trips a quotient of 15 as 15 zeros, a one and the remainder", () => {
        const writer = new RiceWriter();
        writer.write(63, 2);
        const bits = writer.finish();
        expect(bits).toEqual(Uint8Array.of(0x00, 0x80, 0x03));

        const reader = new RiceReader(bits);
        expect(reader.read(2)).toBe(63);
        reader.finish();
    });

    it("round-trips a quotient of 16 as an escape with a width of 0", () => {
        const writer = new RiceWriter();
        writer.write(64, 2);
        const bits = writer.finish();
        expect(bits).toEqual(Uint8Array.of(0x00, 0x00, 0x00));

        const reader = new RiceReader(bits);
        expect(reader.read(2)).toBe(64);
        reader.finish();
    });

    it("round-trips the largest value through a 32-bit escape with parameter 0", () => {
        const writer = new RiceWriter();
        writer.write(0xffffffff, 0);
        const reader = new RiceReader(writer.finish());
        expect(reader.read(0)).toBe(0xffffffff);
        reader.finish();
    });

    it("round-trips the largest value and the top bit with parameter 15", () => {
        const writer = new RiceWriter();
        writer.write(0xffffffff, 15);
        writer.write(0x80000000, 15);
        const reader = new RiceReader(writer.finish());
        expect([reader.read(15), reader.read(15)]).toEqual([0xffffffff, 0x80000000]);
        reader.finish();
    });

    it("round-trips codewords of every length at every bit offset", () => {
        const codewords: { offset: number; k: number; value: number }[] = [];
        for (let offset = 0; offset < 8; offset++) {
            for (let k = 0; k <= 15; k++) {
                for (let q = 0; q < 16; q++) {
                    codewords.push({ offset, k, value: ((q + 1) << k) - 1 });
                }
            }
        }
        const writer = new RiceWriter();
        for (const { offset, k, value } of codewords) {
            writer.pad();
            for (let bit = 0; bit < offset; bit++) {
                writer.write(0, 0);
            }
            writer.write(value, k);
        }

        const reader = new RiceReader(writer.finish());
        const values = codewords.map(({ offset, k }) => {
            reader.align();
            for (let bit = 0; bit < offset; bit++) {
                reader.read(0);
            }
            return reader.read(k);
        });
        reader.finish();
        expect(values).toEqual(codewords.map(({ value }) => value));
    });

    it("round-trips padding only where the bit data is not on a byte boundary", () => {
        const writer = new RiceWriter();
        writer.pad();
        writer.write(0, 0);
        writer.pad();
        writer.pad();
        writer.write(1, 1);
        const bits = writer.finish();
        expect(bits).toEqual(Uint8Array.of(0x01, 0x03));

        const reader = new RiceReader(bits);
        reader.align();
        expect(reader.read(0)).toBe(0);
        reader.align();
        reader.align();
        expect(reader.read(1)).toBe(1);
        reader.finish();
    });
});

describe("RiceWriter", () => {
    it("rejects a value past 32 bits", () => {
        expect(() => new RiceWriter().write(2 ** 32, 0)).toThrow(
            "Rice value 4294967296 is not an integer in 0..4294967295",
        );
    });

    it("rejects a parameter above 15", () => {
        expect(() => new RiceWriter().write(0, 16)).toThrow("Rice parameter 16 is not an integer in 0..15");
    });
});

describe("RiceReader", () => {
    it("rejects an escape wider than 32 bits", () => {
        const reader = new RiceReader(Uint8Array.of(0x00, 0x00, 0x21));
        expect(() => reader.read(0)).toThrow("A Rice escape is 33 bits wide, more than 32");
    });

    it("rejects an escape past 32 bits", () => {
        const reader = new RiceReader(Uint8Array.of(0x00, 0x00, 0xe0, 0xff, 0xff, 0xff, 0x3f));
        expect(() => reader.read(15)).toThrow("A Rice escape decodes to 4295491583, past 32 bits");
    });

    it("rejects bit data that ends inside a unary quotient", () => {
        const reader = new RiceReader(Uint8Array.of(0x00));
        expect(() => reader.read(0)).toThrow("The Rice bit data ends inside a codeword");
    });

    it("rejects bit data that ends inside a remainder", () => {
        const reader = new RiceReader(Uint8Array.of(0x01));
        expect(() => reader.read(8)).toThrow("The Rice bit data ends inside a codeword");
    });

    it("rejects bit data that ends inside an escape's width", () => {
        const reader = new RiceReader(Uint8Array.of(0x00, 0x00));
        expect(() => reader.read(0)).toThrow("The Rice bit data ends inside a codeword");
    });

    it("rejects bit data that ends inside an escape's value", () => {
        const reader = new RiceReader(Uint8Array.of(0x00, 0x00, 0x08));
        expect(() => reader.read(0)).toThrow("The Rice bit data ends inside a codeword");
    });

    it("rejects a set padding bit after the last codeword", () => {
        const reader = new RiceReader(Uint8Array.of(0x03));
        reader.read(0);
        expect(() => reader.finish()).toThrow("A Rice padding bit is set");
    });

    it("rejects a set padding bit before a byte boundary", () => {
        const reader = new RiceReader(Uint8Array.of(0x81, 0x01));
        reader.read(0);
        expect(() => reader.align()).toThrow("A Rice padding bit is set");
    });

    it("rejects a whole byte after the last codeword", () => {
        const reader = new RiceReader(Uint8Array.of(0x01, 0x00));
        reader.read(0);
        expect(() => reader.finish()).toThrow("A whole byte of Rice bit data follows the last codeword");
    });
});
