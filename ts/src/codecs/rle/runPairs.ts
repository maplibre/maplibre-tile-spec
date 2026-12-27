import IntWrapper from "../../decoding/intWrapper.ts";
import {
    encodeVarintInt32,
    encodeVarintInt32Value,
    encodeVarintInt64,
    readBigVarint02,
    readVarint02,
} from "../varint.ts";

/** The most bytes to expand runs into, since a few bytes can claim any count: what the Rust decoder allows a tile by default. */
const MAX_EXPANDED_BYTES = 2 ** 26;

/** The length from which a call to `fill` pays off. Half the runs in real tiles hold one value. */
const MIN_FILL_LENGTH = 32;

type Words = Uint8Array | Uint32Array | BigUint64Array;

/** Expands `(run length, value)` pairs of varints into `numValues` 32-bit words. */
export function decodeRunPairsU32(payload: Uint8Array, numValues: number): Uint32Array {
    checkRuns(payload, numValues, 4);
    const words = new Uint32Array(numValues);
    const offset = new IntWrapper(0);
    let end = 0;
    while (offset.get() < payload.length) {
        const start = end;
        end = start + readVarint02(payload, offset, "run length");
        const value = readVarint02(payload, offset, "run value");
        if (end - start < MIN_FILL_LENGTH) {
            for (let i = start; i < end; i++) {
                words[i] = value;
            }
        } else {
            words.fill(value, start, end);
        }
    }
    return words;
}

/** {@link decodeRunPairsU32} for 64-bit words. */
export function decodeRunPairsU64(payload: Uint8Array, numValues: number): BigUint64Array {
    checkRuns(payload, numValues, 8);
    const words = new BigUint64Array(numValues);
    const offset = new IntWrapper(0);
    let end = 0;
    while (offset.get() < payload.length) {
        const start = end;
        end = start + readVarint02(payload, offset, "run length");
        words.fill(readBigVarint02(payload, offset, "run value"), start, end);
    }
    return words;
}

/** {@link decodeRunPairsU32} for 8-bit words, whose values are one byte each instead of a varint. */
export function decodeRunPairsU8(payload: Uint8Array, numValues: number): Uint8Array {
    checkRuns(payload, numValues, 1);
    const words = new Uint8Array(numValues);
    const offset = new IntWrapper(0);
    let end = 0;
    while (offset.get() < payload.length) {
        const start = end;
        end = start + readVarint02(payload, offset, "run length");
        const valuePos = offset.get();
        if (valuePos >= payload.length) {
            throw new Error("The v2 stream ends before its run value");
        }
        words.fill(payload[valuePos], start, end);
        offset.set(valuePos + 1);
    }
    return words;
}

/** Checks that the runs add up to `numValues`, in a pass of its own since the spec wants that before the values are allocated. */
function checkRuns(payload: Uint8Array, numValues: number, wordBytes: number): void {
    if (numValues * wordBytes > MAX_EXPANDED_BYTES) {
        throw new Error(`RLE of ${numValues} ${8 * wordBytes}-bit values expands past ${MAX_EXPANDED_BYTES} bytes`);
    }
    const offset = new IntWrapper(0);
    let end = 0;
    let pos = 0;
    while (pos < payload.length) {
        // Most run lengths take one byte, and a call for each would slow this pass down.
        if (payload[pos] < 0x80) {
            end += payload[pos++];
        } else {
            offset.set(pos);
            end += readVarint02(payload, offset, "run length");
            pos = offset.get();
        }
        if (end > numValues) {
            throw new Error(`RLE has a run that ends at value ${end}, past its count of ${numValues}`);
        }
        while (wordBytes > 1 && payload[pos] >= 0x80) {
            pos++;
        }
        pos++;
    }
    if (end !== numValues) {
        throw new Error(`The RLE run lengths add up to ${end}, not the count of ${numValues}`);
    }
}

/** The inverse of {@link decodeRunPairsU32}, with each run as long as it can be. */
export function encodeRunPairsU32(words: Uint32Array): Uint8Array {
    const { lengths, values } = splitRuns(words);
    return encodeVarintInt32(
        Uint32Array.from({ length: 2 * lengths.length }, (_, i) => (i % 2 ? values : lengths)[i >> 1]),
    );
}

/** The inverse of {@link decodeRunPairsU64}, with each run as long as it can be. */
export function encodeRunPairsU64(words: BigUint64Array): Uint8Array {
    const { lengths, values } = splitRuns(words);
    const pairs = new BigUint64Array(2 * lengths.length);
    lengths.forEach((length, i) => {
        pairs[2 * i] = BigInt(length);
        pairs[2 * i + 1] = values[i];
    });
    return encodeVarintInt64(pairs);
}

/** The inverse of {@link decodeRunPairsU8}, with each run as long as it can be. */
export function encodeRunPairsU8(words: Uint8Array): Uint8Array {
    const { lengths, values } = splitRuns(words);
    const pairs = new Uint8Array(6 * lengths.length);
    const offset = new IntWrapper(0);
    lengths.forEach((length, i) => {
        encodeVarintInt32Value(length, pairs, offset);
        pairs[offset.get()] = values[i];
        offset.increment();
    });
    return pairs.slice(0, offset.get());
}

function splitRuns<T extends Words>(words: T): { lengths: number[]; values: T[number][] } {
    const lengths: number[] = [];
    const values: T[number][] = [];
    for (let start = 0, end = 0; start < words.length; start = end) {
        while (end < words.length && words[end] === words[start]) {
            end++;
        }
        lengths.push(end - start);
        values.push(words[start]);
    }
    return { lengths, values };
}
