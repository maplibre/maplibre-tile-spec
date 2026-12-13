import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import decodeTile from "./mltDecoder.ts";

const MALFORMED_DIR = path.resolve(import.meta.dirname, "../../test/malformed/0x01");

const KNOWN_ACCEPTED = new Set<string>();

const KNOWN_CRASHES = new Set<string>();

/** Decode every feature of a tile, with the same calls maplibre-gl makes. */
function decode(file: string) {
    return decodeTile(readFileSync(path.join(MALFORMED_DIR, file))).flatMap((table) => table.getFeatures());
}

/*
 * Tiles that each break one rule of the wire format, see test/malformed/README.md. Before the counts were checked,
 * the count overflow tiles allocated tens of millions of objects from a ~30-byte tile and killed the process with a
 * heap OOM that no try/catch could stop.
 */
describe("malformed tiles", () => {
    const files = readdirSync(MALFORMED_DIR).filter((file) => file.endsWith(".mlt"));
    const rejected = files.filter((file) => !KNOWN_ACCEPTED.has(file) && !KNOWN_CRASHES.has(file));

    it("finds the fixtures", () => {
        expect(files.length).toBeGreaterThan(0);
    });

    it("lists only existing tiles as known gaps", () => {
        expect([...KNOWN_ACCEPTED, ...KNOWN_CRASHES].filter((file) => !files.includes(file))).toEqual([]);
    });

    it.each(rejected)("rejects %s", (file) => {
        expect(() => decode(file)).toThrowErrorMatchingSnapshot();
    });

    it.each([...KNOWN_ACCEPTED])("still accepts %s", (file) => {
        expect(() => decode(file)).not.toThrow();
    });

    it.skip.each([...KNOWN_CRASHES])("rejects %s", (file) => {
        decode(file);
    });
});
