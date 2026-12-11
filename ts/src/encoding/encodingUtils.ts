export function encodeFloatsLE(values: Float32Array): Uint8Array {
    const buffer = new Uint8Array(values.length * 4);
    const view = new DataView(buffer.buffer);

    for (let i = 0; i < values.length; i++) {
        view.setFloat32(i * 4, values[i], true);
    }

    return buffer;
}

export function encodeDoubleLE(values: Float64Array): Uint8Array {
    const buffer = new Uint8Array(values.length * Float64Array.BYTES_PER_ELEMENT);
    const view = new DataView(buffer.buffer);

    for (let i = 0; i < values.length; i++) {
        view.setFloat64(i * Float64Array.BYTES_PER_ELEMENT, values[i], true);
    }

    return buffer;
}

export function encodeUint32sLE(values: Uint32Array): Uint8Array {
    const buffer = new Uint8Array(values.length * Uint32Array.BYTES_PER_ELEMENT);
    const view = new DataView(buffer.buffer);
    for (let i = 0; i < values.length; i++) {
        view.setUint32(i * Uint32Array.BYTES_PER_ELEMENT, values[i], true);
    }
    return buffer;
}

export function encodeUint64sLE(values: BigUint64Array): Uint8Array {
    const buffer = new Uint8Array(values.length * BigUint64Array.BYTES_PER_ELEMENT);
    const view = new DataView(buffer.buffer);
    for (let i = 0; i < values.length; i++) {
        view.setBigUint64(i * BigUint64Array.BYTES_PER_ELEMENT, values[i], true);
    }
    return buffer;
}

/** The encoder every string of the module goes through. */
const textEncoder = new TextEncoder();

/**
 * The UTF-8 bytes of the strings, one after the other, and the byte length of each, written in one pass. ASCII
 * code units are copied as they are, and a string with any other goes through the `TextEncoder`, so the bytes are
 * those `TextEncoder.encode` gives.
 */
export function encodeUtf8Strings(strings: readonly string[]): { bytes: Uint8Array; lengths: Uint32Array } {
    let capacity = 0;
    for (const string of strings) capacity += string.length * 3;
    const bytes = new Uint8Array(capacity);
    const lengths = new Uint32Array(strings.length);
    let offset = 0;
    for (let i = 0; i < strings.length; i++) {
        const string = strings[i];
        const start = offset;
        let code = 0;
        for (let c = 0; c < string.length && code < 0x80; c++) {
            code = string.charCodeAt(c);
            bytes[offset++] = code;
        }
        if (code >= 0x80) offset = start + textEncoder.encodeInto(string, bytes.subarray(start)).written;
        lengths[i] = offset - start;
    }
    return { bytes: bytes.slice(0, offset), lengths };
}

export function encodeStrings(strings: string[]): Uint8Array {
    return encodeUtf8Strings(strings).bytes;
}

export function concatenateBuffers(...buffers: Uint8Array[]): Uint8Array {
    const totalLength = buffers.reduce((sum, buf) => sum + buf.length, 0);
    const result = new Uint8Array(totalLength);
    let offset = 0;

    for (const buffer of buffers) {
        result.set(buffer, offset);
        offset += buffer.length;
    }

    return result;
}

/** Throws unless `value` is an integer in `0..max`, naming it `what`. */
export function assertUint(what: string, value: number, max: number): void {
    if (!Number.isInteger(value) || value < 0 || value > max) {
        throw new Error(`${what} ${value} is not an integer in 0..${max}`);
    }
}
