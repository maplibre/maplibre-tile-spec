import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig, type Plugin, type RolldownOptions } from "rolldown";
import { dts } from "rolldown-plugin-dts";
import packageJSON from "./package.json" with { type: "json" };

const typesOnly = process.env.BUILD === "types";
const input = { index: "src/index.ts" };
// Matches `target` in tsconfig.json and in maplibre-gl-js. tsconfig.json keeps class fields out of the bundles: bundlers
// with an older target turn them into helper functions, which are missing in the worker of maplibre-gl-js 5
const target = "es2022";

/**
 * Writes `dist/index.d.cts` from the bundled `dist/index.d.ts`, so that a `require` of the package gets
 * CommonJS typings instead of ESM ones under `moduleResolution: node16`. The dependencies are ESM-only
 * (`@mapbox/point-geometry` has no `require` entry), so their types are imported with
 * `resolution-mode: "import"`: a CommonJS declaration file may not `require` them (TS1479).
 */
const writeCjsTypes: Plugin = {
    name: "write-cjs-types",
    writeBundle() {
        const esmTypes = readFileSync("dist/index.d.ts", "utf8");
        const cjsTypes = esmTypes.replace(
            /^import (\w+) from "([^"]+)";$/gm,
            (statement: string, binding: string, specifier: string) =>
                specifier in packageJSON.dependencies
                    ? `import type ${binding} from "${specifier}" with { "resolution-mode": "import" };`
                    : statement,
        );
        writeFileSync("dist/index.d.cts", cjsTypes);
    },
};

const types: RolldownOptions = {
    input,
    output: { dir: "dist", format: "es" },
    external: Object.keys(packageJSON.dependencies),
    plugins: [dts({ dtsOnly: true, generator: "tsc" }), writeCjsTypes],
};

const bundles: RolldownOptions[] = [
    {
        // ESM for bundlers, Node and browsers that load modules: dependencies stay external so they are deduplicated
        input,
        platform: "neutral",
        external: Object.keys(packageJSON.dependencies),
        transform: { target },
        output: {
            dir: "dist",
            format: "es",
            entryFileNames: "[name].mjs",
            sourcemap: true,
        },
    },
    {
        // CommonJS for `require`, with the ESM-only dependencies inlined so that it works on Node versions
        // that cannot `require` an ES module
        input,
        platform: "neutral",
        transform: { target },
        output: {
            dir: "dist",
            format: "cjs",
            entryFileNames: "[name].cjs",
            sourcemap: true,
        },
    },
];

export default defineConfig(typesOnly ? [types] : [...bundles, types]);
