import type IntWrapper from "../decoding/intWrapper.ts";
import BitVector from "../vector/flat/bitVector.ts";
import { encodeByteRle } from "./rle/byteRle.ts";

/** How a v2 one-bit-per-value field is stored, numbered as the `Bool` stream family numbers them. */
export enum PresenceCoding {
    /** `ceil(N/8)` bytes, LSB-first. Bits past `N` are padding and are ignored. */
    Bitmap = 0,
    /** The bitmap's `ceil(N/8)` bytes through ORC byte RLE, ending as soon as they are all produced. */
    ByteRle = 1,
}

/** The most bitmap bytes one payload byte can expand to: a 2-byte repeated run makes 130. */
const MAX_BYTES_PER_PAYLOAD_BYTE = 65;

/**
 * Read `count` bits stored in `coding` from `buffer` at `offset`, and move `offset` past them.
 *
 * A bitmap is a view into `buffer`, not a copy.
 */
export function decodePresence(
    buffer: Uint8Array,
    offset: IntWrapper,
    count: number,
    coding: PresenceCoding,
): BitVector {
    const start = offset.get();
    if (coding === PresenceCoding.Bitmap) {
        skipBitmap(buffer, offset, count);
        return new BitVector(buffer.subarray(start, offset.get()), count);
    }
    checkByteRleFits(buffer, offset.get(), count);
    const bytes = new Uint8Array(Math.ceil(count / 8));
    walkByteRle(buffer, offset, count, bytes);
    return new BitVector(bytes, count);
}

/** Move `offset` past `count` bits stored in `coding`, checking them as {@link decodePresence} does without expanding them. */
export function skipPresence(buffer: Uint8Array, offset: IntWrapper, count: number, coding: PresenceCoding): void {
    if (coding === PresenceCoding.Bitmap) {
        skipBitmap(buffer, offset, count);
    } else {
        checkByteRleFits(buffer, offset.get(), count);
        walkByteRle(buffer, offset, count, null);
    }
}

function skipBitmap(buffer: Uint8Array, offset: IntWrapper, count: number): void {
    const total = Math.ceil(count / 8);
    const start = offset.get();
    if (start + total > buffer.length) {
        throw new Error(`A bitmap of ${count} bits needs ${total} bytes, but only ${buffer.length - start} are left`);
    }
    offset.add(total);
}

/** Rejects a count the bytes left could not produce, before anything of that size is allocated. */
function checkByteRleFits(buffer: Uint8Array, start: number, count: number): void {
    const total = Math.ceil(count / 8);
    if (total > (buffer.length - start) * MAX_BYTES_PER_PAYLOAD_BYTE) {
        throw new Error(`Boolean RLE of ${count} bits ends before all ${total} bytes are produced`);
    }
}

/** Walks the Boolean RLE runs of `count` bits, writing the bitmap bytes into `out` unless it is `null`. */
function walkByteRle(buffer: Uint8Array, offset: IntWrapper, count: number, out: Uint8Array | null): void {
    const total = Math.ceil(count / 8);
    let pos = offset.get();
    let produced = 0;
    while (produced < total) {
        if (pos >= buffer.length) {
            throw new Error(`Boolean RLE of ${count} bits ends after ${produced} of ${total} bytes`);
        }
        const control = buffer[pos++];
        if (control < 128) {
            const copies = control + 3;
            if (pos >= buffer.length) {
                throw new Error(`Boolean RLE of ${count} bits ends before the value of a repeated run`);
            }
            if (produced + copies > total) {
                throw new Error(`Boolean RLE has a run past the ${total} bytes of its ${count} bits`);
            }
            out?.fill(buffer[pos], produced, produced + copies);
            pos++;
            produced += copies;
        } else {
            const length = 256 - control;
            if (pos + length > buffer.length) {
                throw new Error(`Boolean RLE of ${count} bits ends inside a literal run of ${length} bytes`);
            }
            if (produced + length > total) {
                throw new Error(`Boolean RLE has a run past the ${total} bytes of its ${count} bits`);
            }
            out?.set(buffer.subarray(pos, pos + length), produced);
            pos += length;
            produced += length;
        }
    }
    offset.set(pos);
}

/** `bits` stored in `coding`. */
export function encodePresence(bits: readonly boolean[], coding: PresenceCoding): Uint8Array {
    const bitmap = new Uint8Array(Math.ceil(bits.length / 8));
    for (let i = 0; i < bits.length; i++) {
        if (bits[i]) {
            bitmap[i >> 3] |= 1 << (i & 7);
        }
    }
    return coding === PresenceCoding.Bitmap ? bitmap : encodeByteRle(bitmap);
}

/**
 * `bits` in the coding that takes the fewest bytes. A tie goes to {@link PresenceCoding.Bitmap}, so the same bits
 * always give the same bytes.
 */
export function encodeSmallestPresence(bits: readonly boolean[]): { coding: PresenceCoding; bytes: Uint8Array } {
    const bitmap = encodePresence(bits, PresenceCoding.Bitmap);
    const rle = encodeByteRle(bitmap);
    return rle.length < bitmap.length
        ? { coding: PresenceCoding.ByteRle, bytes: rle }
        : { coding: PresenceCoding.Bitmap, bytes: bitmap };
}
