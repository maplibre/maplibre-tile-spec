import {
    createFastPforEncoderWorkspace,
    encodeFastPforInt32WithWorkspace,
} from "../codecs/fastpfor/fastPforEncoder.ts";
import { encodeBigEndianInt32s } from "../codecs/fastpfor/bigEndianEncode.ts";

export function encodeFastPfor(values: Uint32Array): Uint8Array {
    const encoderWorkspace = createFastPforEncoderWorkspace();
    const encodedWords = encodeFastPforInt32WithWorkspace(values, encoderWorkspace);
    return encodeBigEndianInt32s(encodedWords);
}
