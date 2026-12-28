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
        private readonly decodedEntries: string[] = new Array(offsetBuffer.length - 1),
    ) {
        super(name, offsetBuffer, dictionaryBuffer, nullabilityBuffer ?? indexBuffer.length);
        this.indexBuffer = indexBuffer;
    }

    /** The entry of {@link dictionary} that each feature has. It means nothing for a feature without a value. */
    get codes(): Uint32Array {
        return this.indexBuffer;
    }

    /** Every string once, so that a reader of whole columns can map {@link codes} instead of a string per feature. */
    get dictionary(): readonly string[] {
        for (let entry = 0; entry < this.decodedEntries.length; entry++) {
            this.decodeEntry(entry);
        }
        return this.decodedEntries;
    }

    protected getValueFromBuffer(index: number): string {
        return this.decodeEntry(this.indexBuffer[index]);
    }

    private decodeEntry(entry: number): string {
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
