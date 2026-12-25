import { describe, expect, it } from "vitest";
import { decodeTriangleTrees, encodeTriangleTrees, type TriangleTrees } from "./triangleTrees.ts";

function trees(symbols: number[], cycles: number[]): TriangleTrees {
    return { symbols: Uint32Array.from(symbols), cycles: Uint32Array.from(cycles) };
}

/** The triangles of each feature, sorted, each starting at its smallest rotation. */
function canonical(triangles: Uint32Array, triangleLengths: number[]): string[][] {
    let next = 0;
    return triangleLengths.map((length) =>
        Array.from({ length }, () => {
            const [a, b, c] = triangles.subarray(next, next + 3);
            next += 3;
            return [`${a} ${b} ${c}`, `${b} ${c} ${a}`, `${c} ${a} ${b}`].sort()[0];
        }).sort(),
    );
}

describe("decodeTriangleTrees", () => {
    it("decodes the example of the spec, a triangle, a polygon with a hole and another triangle", () => {
        const encoded = trees([0, 2, 1, 1, 2, 1, 0, 0], [0, 2, 1, 3, 6, 8, 7, 6, 3, 5, 4, 9, 11, 10]);

        const decoded = decodeTriangleTrees(encoded);

        // biome-ignore format: one triangle per line
        expect(decoded).toEqual(Uint32Array.of(
            0, 2, 1,
            3, 6, 8,
            3, 8, 4,
            4, 8, 5,
            5, 8, 7,
            5, 7, 3,
            3, 7, 6,
            9, 11, 10,
        ));
        expect(encodeTriangleTrees(decoded, [1, 7])).toEqual(encoded);
    });

    it("decodes no symbols to no triangles", () => {
        expect(decodeTriangleTrees(trees([], []))).toEqual(new Uint32Array(0));
    });

    it("rejects a symbol above 3", () => {
        expect(() => decodeTriangleTrees(trees([0, 4], [0, 1, 2, 3, 4, 5]))).toThrow(
            new Error("Triangle tree symbol 4 is above 3"),
        );
    });

    it("rejects a symbol that sets only the sign bit", () => {
        expect(() => decodeTriangleTrees(trees([0x80000000], [0, 1, 2]))).toThrow(
            new Error("Triangle tree symbol 2147483648 is above 3"),
        );
    });

    it("rejects symbols that end before a left child", () => {
        expect(() => decodeTriangleTrees(trees([1], [0, 1, 2, 3]))).toThrow(
            new Error("The triangle tree symbols end inside a tree"),
        );
    });

    it("rejects symbols that end before a right child", () => {
        expect(() => decodeTriangleTrees(trees([3, 0], [0, 1, 2, 3, 4]))).toThrow(
            new Error("The triangle tree symbols end inside a tree"),
        );
    });

    it("rejects cycles that end inside a tree", () => {
        expect(() => decodeTriangleTrees(trees([0], [0, 1]))).toThrow(
            new Error("The triangle tree cycles end inside a tree: 3 > 2"),
        );
    });

    it("rejects cycles with more entries than the trees take", () => {
        expect(() => decodeTriangleTrees(trees([0], [0, 1, 2, 3]))).toThrow(
            new Error("The triangle trees take 3 cycle entries, not 4"),
        );
    });
});

describe("encodeTriangleTrees", () => {
    it("writes the example of the spec, whatever corner each triangle starts at", () => {
        // biome-ignore format: one triangle per line
        const triangles = Uint32Array.of(
            1, 0, 2,
            3, 6, 8,
            7, 6, 3,
            4, 3, 8,
            7, 3, 5,
            5, 4, 8,
            8, 7, 5,
            10, 9, 11,
        );

        expect(encodeTriangleTrees(triangles, [1, 7])).toEqual(
            trees([0, 2, 1, 1, 2, 1, 0, 0], [0, 2, 1, 3, 6, 8, 7, 6, 3, 5, 4, 9, 11, 10]),
        );
    });

    it("does not join triangles of two features", () => {
        const triangles = Uint32Array.of(0, 1, 2, 0, 2, 3);

        expect(encodeTriangleTrees(triangles, [1, 0, 1])).toEqual(trees([0, 0], [0, 1, 2, 0, 2, 3]));
    });

    it("starts a cycle that passes its smallest vertex twice where it steps by one", () => {
        const triangles = Uint32Array.of(0, 3, 2, 0, 1, 3, 1, 2, 3);

        const { cycles } = encodeTriangleTrees(triangles, [3]);

        expect(cycles).toEqual(Uint32Array.of(0, 1, 2, 0, 3));
    });

    it("round-trips a tree of 100 nested left children", () => {
        const comb = trees([...Array(100).fill(3), ...Array(101).fill(0)], [...Array(203).keys()]);

        expect(encodeTriangleTrees(decodeTriangleTrees(comb), [201])).toEqual(comb);
    });

    it("round-trips repeated and degenerate triangles", () => {
        const triangles = Uint32Array.of(0, 1, 2, 2, 1, 0, 0, 1, 2, 2, 1, 0, 5, 5, 5, 5, 5, 5);

        const decoded = decodeTriangleTrees(encodeTriangleTrees(triangles, [4, 2]));

        expect(canonical(decoded, [4, 2])).toEqual(canonical(triangles, [4, 2]));
    });

    it("rejects triangle lengths past the last triangle", () => {
        expect(() => encodeTriangleTrees(Uint32Array.of(0, 1, 2), [2])).toThrow(
            new Error("The triangle lengths take 6 vertex indices, but there are 3"),
        );
    });

    it("rejects a triangle length that is not an integer", () => {
        expect(() => encodeTriangleTrees(Uint32Array.of(0, 1, 2), [1 / 4, 3 / 4])).toThrow(
            new Error("Triangle length 0.25 is not an integer in 0..4294967295"),
        );
    });

    it("round-trips the largest vertex index", () => {
        const encoded = trees([0], [0, 1, 2 ** 26 - 1]);

        expect(encodeTriangleTrees(decodeTriangleTrees(encoded), [1])).toEqual(encoded);
    });

    it("rejects a vertex index above the largest", () => {
        expect(() => encodeTriangleTrees(Uint32Array.of(0, 1, 2 ** 26), [1])).toThrow(
            new Error("Triangle vertex index 67108864 is not an integer in 0..67108863"),
        );
    });

    it("rejects triangle lengths that leave triangles over", () => {
        expect(() => encodeTriangleTrees(Uint32Array.of(0, 1, 2), [0])).toThrow(
            new Error("The triangle lengths take 0 vertex indices, but there are 3"),
        );
    });
});
