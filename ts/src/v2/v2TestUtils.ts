import { readFileSync } from "node:fs";
import path from "node:path";
import { decodeVarintInt32 } from "../codecs/varint.ts";
import IntWrapper from "../decoding/intWrapper.ts";
import type BitVector from "../vector/flat/bitVector.ts";
import { LineGuess02, type PredictedHeader02, StartGuess02 } from "./predictedDecoder.ts";

export const V2_SYNTHETICS = path.resolve(__dirname, "../../../test/synthetic/0x02");

export function readSynthetic(file: string): Uint8Array {
    return new Uint8Array(readFileSync(path.join(V2_SYNTHETICS, file)));
}

export function v2LayerBodies(tile: Uint8Array): Uint8Array[] {
    const bodies: Uint8Array[] = [];
    const offset = new IntWrapper(0);
    while (offset.get() < tile.length) {
        const size = decodeVarintInt32(tile, offset, 1)[0];
        const end = offset.get() + size;
        const tag = decodeVarintInt32(tile, offset, 1)[0];
        if (tag === 2) {
            bodies.push(tile.subarray(offset.get(), end));
        }
        offset.set(end);
    }
    return bodies;
}

/** A predicted header of the previous-vertex guesses, without copies, line references or run alignment. */
export const FIXED_GUESSES: PredictedHeader02 = {
    startGuess: StartGuess02.Previous,
    lineGuess: LineGuess02.Previous,
    copies: false,
    lineReferences: false,
    runAligned: false,
};

export function toBooleans(vector: BitVector): boolean[] {
    return Array.from({ length: vector.size() }, (_, i) => vector.get(i));
}
