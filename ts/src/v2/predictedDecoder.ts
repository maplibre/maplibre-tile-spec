/** The guess for the first vertex of a run, bit 0 of the header byte. */
export enum StartGuess02 {
    /** The vertex before it. */
    Previous,
    /** The first vertex of the run before, or the origin for the first run. */
    RunStart,
}

/** The guess for a line part vertex from the third on, bits 1-2 of the header byte. `3` is reserved. */
export enum LineGuess02 {
    /** The vertex before it. */
    Previous,
    /** The last edge continued in line parts of six or more vertices, the vertex before it in shorter ones. */
    ContinuedFromSix,
    /** The last edge continued. */
    ContinuedFromThree,
}

/** The header byte of a Predicted vertex payload. */
export interface PredictedHeader02 {
    startGuess: StartGuess02;
    lineGuess: LineGuess02;
    /** The payload holds vertex copies. */
    copies: boolean;
    /** The payload holds line endpoint references. */
    lineReferences: boolean;
    /** The bit data pads to a byte before the first vertex of every run and of every point feature. */
    runAligned: boolean;
}

export const START_GUESS_BIT = 0x01;
export const LINE_GUESS_SHIFT = 1;
export const COPIES_BIT = 0x08;
export const LINE_REFERENCES_BIT = 0x10;
export const RUN_ALIGNED_BIT = 0x20;
const LINE_GUESS_MASK = 0x3;
const RESERVED_BITS = 0xc0;

export function decodePredictedHeader02(byte: number): PredictedHeader02 {
    if ((byte & RESERVED_BITS) !== 0) {
        throw new Error(`Predicted header byte 0x${hexByte(byte)} sets the reserved bits 7-6`);
    }
    const lineGuess = (byte >> LINE_GUESS_SHIFT) & LINE_GUESS_MASK;
    if (lineGuess > LineGuess02.ContinuedFromThree) {
        throw new Error(`Predicted header byte 0x${hexByte(byte)} has the reserved line guess 3`);
    }
    return {
        startGuess: byte & START_GUESS_BIT,
        lineGuess,
        copies: (byte & COPIES_BIT) !== 0,
        lineReferences: (byte & LINE_REFERENCES_BIT) !== 0,
        runAligned: (byte & RUN_ALIGNED_BIT) !== 0,
    };
}

function hexByte(byte: number): string {
    return byte.toString(16).padStart(2, "0");
}
