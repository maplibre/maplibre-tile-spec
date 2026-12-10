import { PresenceCoding } from "../codecs/presence.ts";

/** Bit 7 of an encoding byte: an explicit value count follows. */
const HAS_EXPLICIT_COUNT = 0b1000_0000;
/** Bits 6-4 of an encoding byte: the logical encoding, numbered within the stream's family. */
const LOGICAL_MASK = 0b0111_0000;
const LOGICAL_SHIFT = 4;

/** The byte a shared presence field leads with: a `Bool` encoding byte, which needs no count. */
export function sharedCodingByte(coding: PresenceCoding): number {
    return coding << LOGICAL_SHIFT;
}

/** The coding a shared presence field's leading byte names, or `null` if it names none. */
export function sharedCoding(byte: number): PresenceCoding | null {
    if ((byte & HAS_EXPLICIT_COUNT) !== 0) {
        return null;
    }
    return boolCoding(byte);
}

/**
 * The coding a `Bool` encoding byte names, or `null` if it names none. Its physical and extension bits must be `0`.
 * Bit 7 says whether a count follows, which is the stream's business, not the coding's.
 */
function boolCoding(encodingByte: number): PresenceCoding | null {
    if ((encodingByte & ~(HAS_EXPLICIT_COUNT | LOGICAL_MASK)) !== 0) {
        return null;
    }
    const code = (encodingByte & LOGICAL_MASK) >> LOGICAL_SHIFT;
    return code === PresenceCoding.Bitmap || code === PresenceCoding.ByteRle ? code : null;
}
