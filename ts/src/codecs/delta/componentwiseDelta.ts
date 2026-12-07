import { decodeZigZagInt32Value, encodeZigZagInt32Value } from "../zigZag.ts";

/*
 * In place decoding of the zigzag delta encoded Vec2.
 * Inspired by https://github.com/lemire/JavaFastPFOR/blob/master/src/main/java/me/lemire/integercompression/differential/Delta.java
 */
export function decodeComponentwiseDeltaVec2(data: Uint32Array): Int32Array {
    if (data.length < 2) return new Int32Array(data);
    const decodedData = new Int32Array(data.length);
    decodedData[0] = decodeZigZagInt32Value(data[0]);
    decodedData[1] = decodeZigZagInt32Value(data[1]);
    const sz0 = (data.length / 4) * 4;
    let i = 2;
    if (sz0 >= 4) {
        for (; i < sz0 - 4; i += 4) {
            const x1 = data[i];
            const y1 = data[i + 1];
            const x2 = data[i + 2];
            const y2 = data[i + 3];

            decodedData[i] = decodeZigZagInt32Value(x1) + decodedData[i - 2];
            decodedData[i + 1] = decodeZigZagInt32Value(y1) + decodedData[i - 1];
            decodedData[i + 2] = decodeZigZagInt32Value(x2) + decodedData[i];
            decodedData[i + 3] = decodeZigZagInt32Value(y2) + decodedData[i + 1];
        }
    }

    for (; i !== data.length; i += 2) {
        decodedData[i] = decodeZigZagInt32Value(data[i]) + decodedData[i - 2];
        decodedData[i + 1] = decodeZigZagInt32Value(data[i + 1]) + decodedData[i - 1];
    }
    return decodedData;
}

export function decodeComponentwiseDeltaVec2Scaled(
    data: Uint32Array,
    scale: number,
    min: number,
    max: number,
): Int32Array {
    if (data.length < 2) return new Int32Array(data);
    const decodedData = new Int32Array(data.length);
    let previousVertexX = decodeZigZagInt32Value(data[0]);
    let previousVertexY = decodeZigZagInt32Value(data[1]);
    decodedData[0] = clamp(Math.round(previousVertexX * scale), min, max);
    decodedData[1] = clamp(Math.round(previousVertexY * scale), min, max);
    const sz0 = data.length / 16;
    let i = 2;
    if (sz0 >= 4) {
        for (; i < sz0 - 4; i += 4) {
            const x1 = data[i];
            const y1 = data[i + 1];
            const currentVertexX = decodeZigZagInt32Value(x1) + previousVertexX;
            const currentVertexY = decodeZigZagInt32Value(y1) + previousVertexY;
            decodedData[i] = clamp(Math.round(currentVertexX * scale), min, max);
            decodedData[i + 1] = clamp(Math.round(currentVertexY * scale), min, max);

            const x2 = data[i + 2];
            const y2 = data[i + 3];
            previousVertexX = decodeZigZagInt32Value(x2) + currentVertexX;
            previousVertexY = decodeZigZagInt32Value(y2) + currentVertexY;
            decodedData[i + 2] = clamp(Math.round(previousVertexX * scale), min, max);
            decodedData[i + 3] = clamp(Math.round(previousVertexY * scale), min, max);
        }
    }

    for (; i !== data.length; i += 2) {
        previousVertexX += decodeZigZagInt32Value(data[i]);
        previousVertexY += decodeZigZagInt32Value(data[i + 1]);
        decodedData[i] = clamp(Math.round(previousVertexX * scale), min, max);
        decodedData[i + 1] = clamp(Math.round(previousVertexY * scale), min, max);
    }
    return decodedData;
}

function clamp(n: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, n));
}

export function decodeUnsignedComponentwiseDeltaVec2(data: Uint32Array): Uint32Array {
    if (data.length < 2) {
        return new Uint32Array(data);
    }

    const decodedData = new Uint32Array(data.length);
    decodedData[0] = decodeZigZagInt32Value(data[0]) >>> 0;
    decodedData[1] = decodeZigZagInt32Value(data[1]) >>> 0;
    for (let i = 2; i < data.length; i += 2) {
        decodedData[i] = (decodedData[i - 2] + decodeZigZagInt32Value(data[i])) >>> 0;
        decodedData[i + 1] = (decodedData[i - 1] + decodeZigZagInt32Value(data[i + 1])) >>> 0;
    }
    return decodedData;
}

export function decodeUnsignedComponentwiseDeltaVec2Scaled(
    data: Uint32Array,
    scale: number,
    min: number,
    max: number,
): Uint32Array {
    const scaledValues = decodeComponentwiseDeltaVec2Scaled(data, scale, min, max);
    return new Uint32Array(scaledValues);
}

export function encodeComponentwiseDeltaVec2(data: Int32Array): Uint32Array {
    if (data.length < 2) return new Uint32Array(data);

    const encoded = new Uint32Array(data.length);

    // Reverse iterate to avoid overwriting data needed for delta computation
    for (let i = data.length - 2; i >= 2; i -= 2) {
        const deltaX = data[i] - data[i - 2];
        const deltaY = data[i + 1] - data[i - 1];
        encoded[i] = encodeZigZagInt32Value(deltaX);
        encoded[i + 1] = encodeZigZagInt32Value(deltaY);
    }

    // Encode first vertex last (after computing all deltas)
    encoded[0] = encodeZigZagInt32Value(data[0]);
    encoded[1] = encodeZigZagInt32Value(data[1]);
    return encoded;
}

export function encodeComponentwiseDeltaVec2Scaled(data: Int32Array, scale: number): Uint32Array {
    if (data.length < 2) return new Uint32Array(data);
    const encoded = new Uint32Array(data.length);

    // First, inverse scale all values (tile space -> original space)
    for (let i = 0; i < data.length; i++) {
        encoded[i] = Math.round(data[i] / scale);
    }

    // Then apply componentwise delta encoding (same as non-scaled version)
    // Reverse iterate to avoid overwriting data needed for delta computation
    for (let i = encoded.length - 2; i >= 2; i -= 2) {
        const deltaX = encoded[i] - encoded[i - 2];
        const deltaY = encoded[i + 1] - encoded[i - 1];
        encoded[i] = encodeZigZagInt32Value(deltaX);
        encoded[i + 1] = encodeZigZagInt32Value(deltaY);
    }

    // Encode first vertex last (after computing all deltas)
    encoded[0] = encodeZigZagInt32Value(encoded[0]);
    encoded[1] = encodeZigZagInt32Value(encoded[1]);
    return encoded;
}
