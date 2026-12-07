export function decodeZigZagInt32Value(encoded: number): number {
    return (encoded >>> 1) ^ -(encoded & 1);
}

export function decodeZigZagInt64Value(encoded: bigint): bigint {
    return (encoded >> 1n) ^ -(encoded & 1n);
}

export function decodeZigZagFloat64Value(encoded: number): number {
    return encoded % 2 === 1 ? (encoded + 1) / -2 : encoded / 2;
}

export function decodeZigZagInt32(encodedData: Uint32Array): Int32Array {
    const decodedValues = new Int32Array(encodedData.length);
    for (let i = 0; i < encodedData.length; i++) {
        decodedValues[i] = decodeZigZagInt32Value(encodedData[i]);
    }
    return decodedValues;
}

export function decodeZigZagInt64(encodedData: BigUint64Array): BigInt64Array {
    const decodedValues = new BigInt64Array(encodedData.length);
    for (let i = 0; i < encodedData.length; i++) {
        decodedValues[i] = decodeZigZagInt64Value(encodedData[i]);
    }
    return decodedValues;
}

export function decodeZigZagFloat64(encodedData: Float64Array): void {
    for (let i = 0; i < encodedData.length; i++) {
        encodedData[i] = decodeZigZagFloat64Value(encodedData[i]);
    }
}

export function encodeZigZagInt32Value(value: number): number {
    return (value << 1) ^ (value >> 31);
}

export function encodeZigZagInt64Value(value: bigint): bigint {
    return (value << 1n) ^ (value >> 63n);
}

export function encodeZigZagFloat64Value(n: number): number {
    return n >= 0 ? n * 2 : n * -2 - 1;
}

export function encodeZigZagInt32(data: Int32Array): Uint32Array {
    const result = new Uint32Array(data.length);
    for (let i = 0; i < data.length; i++) {
        result[i] = encodeZigZagInt32Value(data[i]);
    }
    return result;
}

export function encodeZigZagInt64(data: BigInt64Array): BigUint64Array {
    const result = new BigUint64Array(data.length);
    for (let i = 0; i < data.length; i++) {
        result[i] = encodeZigZagInt64Value(data[i]);
    }
    return result;
}

export function encodeZigZagFloat64(data: Float64Array): void {
    for (let i = 0; i < data.length; i++) {
        data[i] = encodeZigZagFloat64Value(data[i]);
    }
}
