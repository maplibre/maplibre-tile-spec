import { assertUint } from "../encoding/encodingUtils.ts";

/** The quotient from which a codeword escapes to an explicit bit width. */
export const RICE_ESCAPE_Q = 16;
export const MAX_RICE_PARAMETER = 15;
const ESCAPE_WIDTH_BITS = 6;
const MAX_ESCAPE_WIDTH = 32;
const MAX_UINT32 = 0xffffffff;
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

/**
 * Writes Rice codewords in the bit order {@link RiceReader} reads.
 * See https://maplibre.org/maplibre-tile-spec/encodings/#rice-layout.
 */
export class RiceWriter {
    private readonly bytes: number[] = [];
    private acc = 0;
    private held = 0;

    /** Appends the codeword of `value`, an unsigned 32-bit integer, with parameter `k` from 0 to 15. */
    write(value: number, k: number): void {
        assertUint("Rice value", value, MAX_UINT32);
        assertUint("Rice parameter", k, MAX_RICE_PARAMETER);
        const q = value >>> k;
        if (q < RICE_ESCAPE_Q) {
            this.put(0, q);
            this.put(1, 1);
            this.put(value, k);
            return;
        }
        const excess = value - (RICE_ESCAPE_Q << k);
        const width = 32 - Math.clz32(excess);
        this.put(0, RICE_ESCAPE_Q);
        this.put(width, ESCAPE_WIDTH_BITS);
        this.put(excess, width);
    }

    /** Appends zero bits up to the next byte boundary. */
    pad(): void {
        if (this.held > 0) {
            this.bytes.push(this.acc);
            this.acc = 0;
            this.held = 0;
        }
    }

    finish(): Uint8Array {
        this.pad();
        return Uint8Array.from(this.bytes);
    }

    /** Appends the low `count` bits of `value`, at most 32. */
    private put(value: number, count: number): void {
        let rest = value;
        let left = count;
        while (left > 0) {
            const take = Math.min(8 - this.held, left);
            this.acc |= (rest & ((1 << take) - 1)) << this.held;
            rest >>>= take;
            left -= take;
            this.held += take;
            if (this.held === 8) {
                this.bytes.push(this.acc);
                this.acc = 0;
                this.held = 0;
            }
        }
    }
}

function riceCodewordBits(value: number, k: number): number {
    const q = value >>> k;
    if (q < RICE_ESCAPE_Q) {
        return q + 1 + k;
    }
    return RICE_ESCAPE_Q + ESCAPE_WIDTH_BITS + 32 - Math.clz32(value - (RICE_ESCAPE_Q << k));
}

/** The parameter from 0 to 15 that writes `values` in the fewest bits, the lowest on a tie. */
export function bestRiceParameter(values: ArrayLike<number>): number {
    let best = 0;
    let bestBits = Number.POSITIVE_INFINITY;
    for (let k = 0; k <= MAX_RICE_PARAMETER; k++) {
        let bits = 0;
        for (let i = 0; i < values.length; i++) {
            bits += riceCodewordBits(values[i], k);
        }
        if (bits < bestBits) {
            best = k;
            bestBits = bits;
        }
    }
    return best;
}
