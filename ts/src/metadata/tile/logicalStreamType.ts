import type { DictionaryType } from "./dictionaryType.ts";
import type { OffsetType } from "./offsetType.ts";
import type { LengthType } from "./lengthType.ts";

export type LogicalStreamType = {
    readonly dictionaryType?: DictionaryType;
    readonly offsetType?: OffsetType;
    readonly lengthType?: LengthType;
};
