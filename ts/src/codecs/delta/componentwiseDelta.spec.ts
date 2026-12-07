import { describe, it, expect } from "vitest";
import {
    decodeComponentwiseDeltaVec2,
    decodeComponentwiseDeltaVec2Scaled,
    encodeComponentwiseDeltaVec2,
    encodeComponentwiseDeltaVec2Scaled,
} from "./componentwiseDelta.ts";

describe("Componentwise Delta Vec2", () => {
    it("should decode empty array", () => {
        const data = new Int32Array([]);
        const expected = new Int32Array(data);
        const encoded = encodeComponentwiseDeltaVec2(data);
        const decoded = decodeComponentwiseDeltaVec2(encoded);
        expect(Array.from(decoded)).toEqual(Array.from(expected));
    });

    it("should decode single vertex", () => {
        const data = new Int32Array([10, 20]);
        const expected = new Int32Array(data);
        const encoded = encodeComponentwiseDeltaVec2(data);
        const decoded = decodeComponentwiseDeltaVec2(encoded);
        expect(Array.from(decoded)).toEqual(Array.from(expected));
    });

    it("should decode many vertices (unrolled loop test)", () => {
        const data = new Int32Array([0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8, 9, 9]);
        const expected = new Int32Array(data);
        const encoded = encodeComponentwiseDeltaVec2(data);
        const decoded = decodeComponentwiseDeltaVec2(encoded);
        expect(Array.from(decoded)).toEqual(Array.from(expected));
    });
});

describe("Componentwise Delta Vec2 Scaled", () => {
    const scale = 2.0;
    const min = 0;
    const max = 4096;

    it("should decode empty array", () => {
        const data = new Int32Array([]);
        const expected = new Int32Array(data);
        const encoded = encodeComponentwiseDeltaVec2Scaled(data, scale);
        const decoded = decodeComponentwiseDeltaVec2Scaled(encoded, scale, min, max);
        expect(Array.from(decoded)).toEqual(Array.from(expected));
    });

    it("should decode single vertex", () => {
        const data = new Int32Array([100, 200]);
        const expected = new Int32Array(data);
        const encoded = encodeComponentwiseDeltaVec2Scaled(data, scale);
        const decoded = decodeComponentwiseDeltaVec2Scaled(encoded, scale, min, max);
        expect(Array.from(decoded)).toEqual(Array.from(expected));
    });

    it("should decode with different scale", () => {
        const testScale = 10.0;
        const data = new Int32Array([1000, 2000, 1100, 2200]);
        const expected = new Int32Array(data);
        const encoded = encodeComponentwiseDeltaVec2Scaled(data, testScale);
        const decoded = decodeComponentwiseDeltaVec2Scaled(encoded, testScale, min, max);
        expect(Array.from(decoded)).toEqual(Array.from(expected));
    });

    it("should decode many vertices (unrolled loop test)", () => {
        const numbers: number[] = [];
        for (let i = 0; i < 100; i++) {
            numbers.push(i * 10, i * 10);
        }
        const data = new Int32Array(numbers);
        const expected = new Int32Array(data);
        const encoded = encodeComponentwiseDeltaVec2Scaled(data, scale);
        const decoded = decodeComponentwiseDeltaVec2Scaled(encoded, scale, min, max);
        expect(Array.from(decoded)).toEqual(Array.from(expected));
    });
});
