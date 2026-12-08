import type IntWrapper from "../../decoding/intWrapper.ts";
import {
    createFastPforWireDecodeWorkspace,
    decodeFastPforInt32,
    ensureFastPforWireEncodedWordsCapacity,
    type FastPforWireDecodeWorkspace,
} from "./fastPforDecoder.ts";
import { decodeBigEndianInt32sInto } from "./bigEndianDecode.ts";
import { createFastPforEncoderWorkspace, encodeFastPforInt32WithWorkspace } from "./fastPforEncoder.ts";
import { encodeBigEndianInt32s } from "./bigEndianEncode.ts";

export function decodeFastPfor(
    encodedBytes: Uint8Array,
    expectedValueCount: number,
    encodedByteLength: number,
    offset: IntWrapper,
): Uint32Array {
    const workspace = createFastPforWireDecodeWorkspace(encodedByteLength >>> 2);
    return decodeFastPforWithWorkspace(encodedBytes, expectedValueCount, encodedByteLength, offset, workspace);
}

export function decodeFastPforWithWorkspace(
    encodedBytes: Uint8Array,
    expectedValueCount: number,
    encodedByteLength: number,
    offset: IntWrapper,
    workspace: FastPforWireDecodeWorkspace,
): Uint32Array {
    const inputByteOffset = offset.get();
    if ((encodedByteLength & 3) !== 0) {
        throw new Error(
            `FastPFOR: invalid encodedByteLength=${encodedByteLength} at offset=${inputByteOffset} (encodedBytes.length=${encodedBytes.length}; expected a multiple of 4 bytes for an int32 big-endian word stream)`,
        );
    }

    // The encoders write no values as an empty payload, so any bytes here are corrupt.
    if (expectedValueCount === 0 && encodedByteLength !== 0) {
        throw new Error(
            `FastPFOR: expected no values, but encodedByteLength=${encodedByteLength} at offset=${inputByteOffset}`,
        );
    }

    const encodedWordCount = encodedByteLength >>> 2;
    const encodedWordBuffer = ensureFastPforWireEncodedWordsCapacity(workspace, encodedWordCount);
    decodeBigEndianInt32sInto(encodedBytes, inputByteOffset, encodedByteLength, encodedWordBuffer);

    const decodedValues = decodeFastPforInt32(
        encodedWordBuffer.subarray(0, encodedWordCount),
        expectedValueCount,
        workspace.decoderWorkspace,
    );
    offset.add(encodedByteLength);
    return decodedValues;
}

export function encodeFastPfor(values: Uint32Array): Uint8Array {
    // The stream metadata already says there are no values, so the payload is empty. The word encoder
    // would write a lone alignedLength word of 0.
    if (values.length === 0) return new Uint8Array(0);
    const encoderWorkspace = createFastPforEncoderWorkspace();
    const encodedWords = encodeFastPforInt32WithWorkspace(values, encoderWorkspace);
    return encodeBigEndianInt32s(encodedWords);
}
