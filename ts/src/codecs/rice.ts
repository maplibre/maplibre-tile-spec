import { assertUint } from "../encoding/encodingUtils.ts";

/** The quotient from which a codeword escapes to an explicit bit width. */
export const RICE_ESCAPE_Q = 16;
export const MAX_RICE_PARAMETER = 15;
const ESCAPE_WIDTH_BITS = 6;
const MAX_ESCAPE_WIDTH = 32;
const MAX_UINT32 = 0xffffffff;
/** The last bit position {@link RiceReader.readDeltaPairs} inlines a read at, where `>>> 3` still finds its byte. */
const MAX_FAST_BIT_POS = MAX_UINT32 - 32;
/** The bits a 32-bit read holds from any bit offset in its first byte. */
const WINDOW_BITS = 25;

/**
 * Reads Rice codewords, filling each byte from its least significant bit.
 * See https://maplibre.org/maplibre-tile-spec/encodings/#rice-layout.
 */
export class RiceReader {
    private bitPos = 0;
    private readonly view: DataView;

    constructor(private readonly data: Uint8Array) {
        this.view = new DataView(data.buffer, data.byteOffset, data.byteLength);
    }

    /** Reads the next codeword, written with parameter `k`. */
    read(k: number): number {
        const { data, bitPos } = this;
        const byteIndex = bitPos >>> 3;
        if (bitPos <= MAX_UINT32 && byteIndex + 4 <= data.length) {
            const window = this.view.getUint32(byteIndex, true) >>> (bitPos & 7);
            const zeros = 31 - Math.clz32(window & -window);
            const length = zeros + 1 + k;
            if (window !== 0 && zeros < RICE_ESCAPE_Q && length <= WINDOW_BITS) {
                this.bitPos = bitPos + length;
                return (zeros << k) | ((window >>> (zeros + 1)) & ((1 << k) - 1));
            }
        }
        const q = this.quotient();
        if (q < RICE_ESCAPE_Q) {
            return (q << k) + this.bits(k);
        }
        const width = this.bits(ESCAPE_WIDTH_BITS);
        if (width > MAX_ESCAPE_WIDTH) {
            throw new Error(`A Rice escape is ${width} bits wide, more than ${MAX_ESCAPE_WIDTH}`);
        }
        const value = (RICE_ESCAPE_Q << k) + this.bits(width);
        if (value > MAX_UINT32) {
            throw new Error(`A Rice escape decodes to ${value}, past 32 bits`);
        }
        return value;
    }

    /**
     * Reads `to - from` pairs of codewords, with parameters `kx` and `ky`, and stores pair `i` in `vertices` as the pair
     * before it plus the two zigzag-decoded codewords, wrapped to 32 bits. The pair before `from` is read from
     * `vertices`, and is `(0, 0)` for the first.
     *
     * Does what {@link read} does for each codeword, with the common case inlined: across a long stretch of vertices
     * the call per codeword costs more than the decoding.
     */
    readDeltaPairs(vertices: Int32Array, from: number, to: number, kx: number, ky: number): void {
        const { data, view } = this;
        const lastWindow = data.length - 4;
        const maskX = (1 << kx) - 1;
        const maskY = (1 << ky) - 1;
        let bitPos = this.bitPos;
        let x = from > 0 ? vertices[2 * from - 2] : 0;
        let y = from > 0 ? vertices[2 * from - 1] : 0;
        for (let i = from; i < to; i++) {
            let wordX = -1;
            let wordY = -1;
            if (bitPos <= MAX_FAST_BIT_POS && bitPos >>> 3 <= lastWindow) {
                const windowX = view.getUint32(bitPos >>> 3, true) >>> (bitPos & 7);
                const zerosX = 31 - Math.clz32(windowX & -windowX);
                const lengthX = zerosX + 1 + kx;
                const posY = bitPos + lengthX;
                if (windowX !== 0 && zerosX < RICE_ESCAPE_Q && lengthX <= WINDOW_BITS && posY >>> 3 <= lastWindow) {
                    const windowY = view.getUint32(posY >>> 3, true) >>> (posY & 7);
                    const zerosY = 31 - Math.clz32(windowY & -windowY);
                    const lengthY = zerosY + 1 + ky;
                    if (windowY !== 0 && zerosY < RICE_ESCAPE_Q && lengthY <= WINDOW_BITS) {
                        wordX = (zerosX << kx) | ((windowX >>> (zerosX + 1)) & maskX);
                        wordY = (zerosY << ky) | ((windowY >>> (zerosY + 1)) & maskY);
                        bitPos = posY + lengthY;
                    }
                }
            }
            if (wordX < 0) {
                this.bitPos = bitPos;
                wordX = this.read(kx);
                wordY = this.read(ky);
                bitPos = this.bitPos;
            }
            x = (x + ((wordX >>> 1) ^ -(wordX & 1))) | 0;
            y = (y + ((wordY >>> 1) ^ -(wordY & 1))) | 0;
            vertices[2 * i] = x;
            vertices[2 * i + 1] = y;
        }
        this.bitPos = bitPos;
    }

    /** Skips the padding up to the next byte boundary, rejecting a set bit. */
    align(): void {
        const padding = -this.bitPos & 7;
        if (padding > 0 && this.bits(padding) !== 0) {
            throw new Error("A Rice padding bit is set");
        }
    }

    /** Checks that only zero padding follows the last codeword. */
    finish(): void {
        const used = Math.ceil(this.bitPos / 8);
        if (this.data.length > used) {
            throw new Error("A whole byte of Rice bit data follows the last codeword");
        }
        this.align();
    }

    /** Counts the zero bits up to a `1`, which it skips, or up to {@link RICE_ESCAPE_Q} zeros. */
    private quotient(): number {
        let q = 0;
        for (;;) {
            const byteIndex = Math.floor(this.bitPos / 8);
            if (byteIndex >= this.data.length) {
                throw new Error("The Rice bit data ends inside a codeword");
            }
            const shift = this.bitPos & 7;
            const rest = this.data[byteIndex] >>> shift;
            const zeros = rest === 0 ? 8 - shift : 31 - Math.clz32(rest & -rest);
            if (q + zeros >= RICE_ESCAPE_Q) {
                this.bitPos += RICE_ESCAPE_Q - q;
                return RICE_ESCAPE_Q;
            }
            q += zeros;
            if (rest !== 0) {
                this.bitPos += zeros + 1;
                return q;
            }
            this.bitPos += zeros;
        }
    }

    /** Reads `count` bits, at most 32, the first read landing in the lowest bit. */
    private bits(count: number): number {
        let value = 0;
        let got = 0;
        while (got < count) {
            const byteIndex = Math.floor(this.bitPos / 8);
            if (byteIndex >= this.data.length) {
                throw new Error("The Rice bit data ends inside a codeword");
            }
            const shift = this.bitPos & 7;
            const take = Math.min(8 - shift, count - got);
            value |= ((this.data[byteIndex] >>> shift) & ((1 << take) - 1)) << got;
            got += take;
            this.bitPos += take;
        }
        return value >>> 0;
    }
}

/** The most bits {@link RiceWriter} appends at once, which with the 7 it may hold still fit in 32. */
const MAX_PUT_BITS = 25;

/**
 * Writes Rice codewords in the bit order {@link RiceReader} reads.
 * See https://maplibre.org/maplibre-tile-spec/encodings/#rice-layout.
 */
export class RiceWriter {
    private bytes: Uint8Array;
    private length = 0;
    /** Bits not yet written out as a byte, the earliest lowest. Fewer than 8 between calls. */
    private acc = 0;
    private held = 0;

    /** Starts with room for `capacity` bytes, and grows past them as needed. */
    constructor(capacity = 256) {
        this.bytes = new Uint8Array(Math.max(capacity, 16));
    }

    /** Appends the codeword of `value`, an unsigned 32-bit integer, with parameter `k` from 0 to 15. */
    write(value: number, k: number): void {
        if (value >>> 0 !== value || k >>> 0 !== k || k > MAX_RICE_PARAMETER) {
            assertUint("Rice value", value, MAX_UINT32);
            assertUint("Rice parameter", k, MAX_RICE_PARAMETER);
        }
        const q = value >>> k;
        if (q < RICE_ESCAPE_Q) {
            const low = value & ((1 << k) - 1);
            if (q + k < MAX_PUT_BITS) {
                this.putSmall((1 << q) | (low << (q + 1)), q + 1 + k);
            } else {
                this.putSmall(1 << q, q + 1);
                this.putSmall(low, k);
            }
            return;
        }
        const excess = value - (RICE_ESCAPE_Q << k);
        const width = 32 - Math.clz32(excess);
        this.putSmall(0, RICE_ESCAPE_Q);
        this.putSmall(width, ESCAPE_WIDTH_BITS);
        if (width > 16) {
            this.putSmall(excess & 0xffff, 16);
            this.putSmall(excess >>> 16, width - 16);
        } else {
            this.putSmall(excess, width);
        }
    }

    /** Appends zero bits up to the next byte boundary. */
    pad(): void {
        if (this.held > 0) {
            this.push(this.acc);
            this.acc = 0;
            this.held = 0;
        }
    }

    finish(): Uint8Array {
        this.pad();
        return this.bytes.slice(0, this.length);
    }

    /**
     * Appends the low `count` bits of `value`, at most {@link MAX_PUT_BITS}.
     * All four bytes of the accumulator are stored past the end every time, and the end then moves over the whole ones,
     * so how many bytes a codeword completes never decides a branch.
     */
    private putSmall(value: number, count: number): void {
        const acc = this.acc | (value << this.held);
        const held = this.held + count;
        if (this.length + 4 > this.bytes.length) {
            this.grow();
        }
        const bytes = this.bytes;
        const at = this.length;
        bytes[at] = acc;
        bytes[at + 1] = acc >>> 8;
        bytes[at + 2] = acc >>> 16;
        bytes[at + 3] = acc >>> 24;
        const whole = held >>> 3;
        this.length = at + whole;
        this.acc = whole < 4 ? acc >>> (whole << 3) : 0;
        this.held = held & 7;
    }

    private grow(): void {
        const grown = new Uint8Array(this.bytes.length * 2);
        grown.set(this.bytes);
        this.bytes = grown;
    }

    private push(byte: number): void {
        if (this.length === this.bytes.length) {
            this.grow();
        }
        this.bytes[this.length++] = byte;
    }
}

function riceCodewordBits(value: number, k: number): number {
    const q = value >>> k;
    if (q < RICE_ESCAPE_Q) {
        return q + 1 + k;
    }
    return RICE_ESCAPE_Q + ESCAPE_WIDTH_BITS + 32 - Math.clz32(value - (RICE_ESCAPE_Q << k));
}

function riceBits(values: ArrayLike<number>, k: number): number {
    let bits = 0;
    for (let i = 0; i < values.length; i++) {
        bits += riceCodewordBits(values[i], k);
    }
    return bits;
}

/** The most values {@link bestRiceParameter} tries every parameter on. */
const MAX_EXHAUSTIVE_RICE_VALUES = 64;

/**
 * A parameter from 0 to 15 that writes `values` in the fewest bits, the lowest on a tie.
 *
 * Up to {@link MAX_EXHAUSTIVE_RICE_VALUES} values every parameter is tried. Past that the search walks downhill from the
 * parameter the mean suggests, which finds the best one wherever the cost falls and then rises as the parameter grows.
 * An escape can make the cost dip a second time, so on a long stream with a few huge values the parameter may not be
 * the very best.
 */
export function bestRiceParameter(values: ArrayLike<number>): number {
    if (values.length <= MAX_EXHAUSTIVE_RICE_VALUES) {
        let best = 0;
        let bestBits = Number.POSITIVE_INFINITY;
        for (let k = 0; k <= MAX_RICE_PARAMETER; k++) {
            const bits = riceBits(values, k);
            if (bits < bestBits) {
                best = k;
                bestBits = bits;
            }
        }
        return best;
    }
    let sum = 0;
    for (let i = 0; i < values.length; i++) {
        sum += values[i];
    }
    const mean = sum / values.length;
    let best = mean < 1 ? 0 : Math.min(MAX_RICE_PARAMETER, Math.max(0, Math.round(Math.log2(mean * Math.LN2))));
    let bestBits = riceBits(values, best);
    while (best > 0) {
        const bits = riceBits(values, best - 1);
        if (bits > bestBits) {
            break;
        }
        best--;
        bestBits = bits;
    }
    while (best < MAX_RICE_PARAMETER) {
        const bits = riceBits(values, best + 1);
        if (bits >= bestBits) {
            break;
        }
        best++;
        bestBits = bits;
    }
    return best;
}
