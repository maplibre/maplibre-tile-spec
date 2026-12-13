import { describe, expect, it } from "vitest";
import { bestRiceParameter, RiceReader, RiceWriter, riceCodewordBits } from "./rice.ts";

const SPEC_EXAMPLE_BITS = Uint8Array.of(0x88, 0x20, 0x04, 0x39, 0x08, 0x84, 0x57, 0x2a, 0xc8, 0x09);

describe("RiceWriter", () => {
    it("writes the codewords of the spec's example as its bit data", () => {
        const writer = new RiceWriter();
        writer.write(200, 6);
        writer.write(400, 7);
        writer.write(60, 4);
        writer.write(0, 5);
        writer.write(0, 4);
        writer.write(80, 5);
        writer.write(0, 0);
        writer.write(0, 0);
        writer.write(10, 6);
        writer.write(10, 7);
        writer.write(20, 3);
        writer.write(0, 0);
        writer.write(0, 0);
        writer.write(4, 1);
        expect(writer.finish()).toEqual(SPEC_EXAMPLE_BITS);
    });

    it("writes a quotient of 15 as 15 zeros, a one and the remainder", () => {
        const writer = new RiceWriter();
        writer.write(63, 2);
        expect(writer.finish()).toEqual(Uint8Array.of(0x00, 0x80, 0x03));
    });

    it("escapes a quotient of 16 with a width of 0", () => {
        const writer = new RiceWriter();
        writer.write(64, 2);
        expect(writer.finish()).toEqual(Uint8Array.of(0x00, 0x00, 0x00));
    });

    it("pads to the next byte only where it is not on one", () => {
        const writer = new RiceWriter();
        writer.pad();
        writer.write(0, 0);
        writer.pad();
        writer.pad();
        writer.write(0, 0);
        expect(writer.finish()).toEqual(Uint8Array.of(0x01, 0x01));
    });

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
    it("reads the spec's example bit data as its codewords", () => {
        const reader = new RiceReader(SPEC_EXAMPLE_BITS);
        const values = [6, 7, 4, 5, 4, 5, 0, 0, 6, 7, 3, 0, 0, 1].map((k) => reader.read(k));
        reader.finish();
        expect(values).toEqual([200, 400, 60, 0, 0, 80, 0, 0, 10, 10, 20, 0, 0, 4]);
    });

    it("reads a quotient of 15 as a codeword without an escape", () => {
        const reader = new RiceReader(Uint8Array.of(0x00, 0x80, 0x03));
        expect(reader.read(2)).toBe(63);
        reader.finish();
    });

    it("reads 16 zeros as an escape", () => {
        const reader = new RiceReader(Uint8Array.of(0x00, 0x00, 0x00));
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

    it("skips zero padding to the next byte", () => {
        const reader = new RiceReader(Uint8Array.of(0x01, 0x03));
        expect(reader.read(0)).toBe(0);
        reader.align();
        expect(reader.read(1)).toBe(1);
        reader.finish();
    });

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

describe("riceCodewordBits", () => {
    it("counts the quotient, the terminating one and the remainder", () => {
        expect(riceCodewordBits(63, 2)).toBe(15 + 1 + 2);
    });

    it("counts an escape of value 0 as its width only", () => {
        expect(riceCodewordBits(64, 2)).toBe(16 + 6);
    });

    it("counts the escape, its width and its value", () => {
        expect(riceCodewordBits(64 + 5, 2)).toBe(16 + 6 + 3);
    });
});

describe("bestRiceParameter", () => {
    it("picks the parameter with the fewest bits", () => {
        expect(bestRiceParameter([200, 10])).toBe(6);
    });

    it("picks the lowest parameter on a tie", () => {
        expect(bestRiceParameter([1])).toBe(0);
    });

    it("picks 0 for no values", () => {
        expect(bestRiceParameter([])).toBe(0);
    });
});
