import { PresenceCoding } from "../codecs/presence.ts";

/** Bits 6-4 of a v2 encoding byte: the logical encoding, numbered within the stream's family. */
const LOGICAL_SHIFT = 4;

/** The encoding byte of a `Bool` stream with an implied value count: every bit but the logical field is `0`. */
export function encodeBoolEncodingByte(coding: PresenceCoding): number {
    return coding << LOGICAL_SHIFT;
}

/** The coding a byte from {@link encodeBoolEncodingByte} names: `0x00` or `0x10`. Any other byte gives `null`. */
export function decodeBoolEncodingByte(byte: number): PresenceCoding | null {
    const coding = byte >> LOGICAL_SHIFT;
    const isBool = coding === PresenceCoding.Bitmap || coding === PresenceCoding.ByteRle;
    return isBool && byte === encodeBoolEncodingByte(coding) ? coding : null;
}
