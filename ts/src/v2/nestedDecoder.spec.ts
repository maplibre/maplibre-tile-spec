import { expect, it } from "vitest";
import { DataType02, type Values02 } from "./columns.ts";
import { toFeatureValues02 } from "./nestedDecoder.ts";

it("toFeatureValues02 keeps a field named __proto__ as a field instead of replacing the prototype", () => {
    const column: Values02<DataType02.Struct> = {
        type: DataType02.Struct,
        values: [
            {
                type: DataType02.Struct,
                name: "__proto__",
                presence: undefined,
                values: [{ type: DataType02.Int32, name: "a", presence: undefined, values: Int32Array.of(1) }],
            },
        ],
    };
    const [value] = toFeatureValues02(column, undefined);
    expect(Object.entries(value as object)).toEqual([["__proto__", { a: 1 }]]);
});
