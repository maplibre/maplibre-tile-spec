import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import decodeTile from "./mltDecoder.ts";

const MALFORMED_DIR = path.resolve(import.meta.dirname, "../../test/malformed/0x01");

/*
 * Tiles that each break one rule of the wire format, see test/malformed/README.md. Before the counts were checked,
 * the count overflow tiles allocated tens of millions of objects from a ~30-byte tile and killed the process with a
 * heap OOM that no try/catch could stop.
 */
describe("malformed tiles", () => {
    const files = readdirSync(MALFORMED_DIR).filter((file) => file.endsWith(".mlt"));

    it("finds the fixtures", () => {
        expect(files.length).toBeGreaterThan(0);
    });

    for (const file of files) {
        it(`rejects ${file}`, () => {
            const data = readFileSync(path.join(MALFORMED_DIR, file));
            // The same calls maplibre-gl makes
            expect(() => decodeTile(data).flatMap((table) => table.getFeatures())).toThrowErrorMatchingSnapshot();
        });
    }
});
