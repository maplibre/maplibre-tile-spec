import { describe, expect, it } from "vitest";
import { GEOMETRY_TYPE } from "../vector/geometry/geometryType.ts";
import { GeoLayout02 } from "./geometryDecoder.ts";
import { encodeGeometry02 } from "./geometryEncoder.ts";
import type { LayerHeader02 } from "./layerDecoder.ts";
import { LineGuess02, StartGuess02 } from "./predictedDecoder.ts";

const TWO_POINTS_HEADER: LayerHeader02 = {
    name: "layer1",
    extent: 4096,
    uniformGeometryType: GEOMETRY_TYPE.POINT,
    hasMValues: false,
    featureCount: 2,
    geometryLayout: GeoLayout02.Points,
};

const PREVIOUS_GUESSES = {
    startGuess: StartGuess02.Previous,
    lineGuess: LineGuess02.Previous,
    copies: false,
    lineReferences: false,
    runAligned: false,
};

describe("encodeGeometry02", () => {
    it("rejects fewer pairs than features", () => {
        const geometry = { types: Uint8Array.of(GEOMETRY_TYPE.POINT), vertices: Int32Array.of(13, 42) };
        expect(() => encodeGeometry02(geometry, TWO_POINTS_HEADER, PREVIOUS_GUESSES)).toThrow(
            "The Points layout needs one (x, y) pair per feature, but 2 words are given for 2 features",
        );
    });

    it("rejects more pairs than features", () => {
        const geometry = {
            types: Uint8Array.of(GEOMETRY_TYPE.POINT, GEOMETRY_TYPE.POINT),
            vertices: Int32Array.of(13, 42, 11, 52, 71, 72),
        };
        expect(() => encodeGeometry02(geometry, TWO_POINTS_HEADER, PREVIOUS_GUESSES)).toThrow(
            "The Points layout needs one (x, y) pair per feature, but 6 words are given for 2 features",
        );
    });
});
