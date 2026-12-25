import { VariableSizeVector } from "../variableSizeVector.ts";
import type BitVector from "../flat/bitVector.ts";
import { decodeString } from "../../decoding/decodingUtils.ts";

export class StringDictionaryVector extends VariableSizeVector<Uint8Array, string> {
    constructor(
        name: string,
        private readonly indexBuffer: Uint32Array,
        offsetBuffer: Uint32Array,
        dictionaryBuffer: Uint8Array,
        nullabilityBuffer?: BitVector,
        /** The entries decoded so far, since many features and the columns of a SharedDict tend to share one. */
        private readonly decodedEntries: string[] = new Array(offsetBuffer.length),
    ) {
        super(name, offsetBuffer, dictionaryBuffer, nullabilityBuffer ?? indexBuffer.length);
        this.indexBuffer = indexBuffer;
    }

    protected getValueFromBuffer(index: number): string {
        const entry = this.indexBuffer[index];
        const decoded = this.decodedEntries[entry];
        if (decoded !== undefined) return decoded;

        const value = decodeString(this.getDictionary(), this.offsetBuffer[entry], this.offsetBuffer[entry + 1]);
        this.decodedEntries[entry] = value;
        return value;
    }

    protected getDictionary(): Uint8Array {
        return this.dataBuffer;
    }
}
