import { readFileSync } from "node:fs";
import { it } from "vitest";
import IntWrapper from "../decoding/intWrapper.ts";
import { decodeLayerHeader02 } from "../v2/layerDecoder.ts";
import { decodeStream02, StreamFamily02 } from "../v2/streamDecoder.ts";
import { v2LayerBodies } from "../v2/v2TestUtils.ts";
import { RiceReader } from "./rice.ts";

let checksum = 0;

it("reads the codewords of a point layer", async ({ bench }) => {
    const tile = readFileSync(new URL("../../../test/expected/0x02/omt/14_8299_10748.mlt", import.meta.url));
    const layer = v2LayerBodies(new Uint8Array(tile))
        .map(decodeLayerHeader02)
        .find(({ header }) => header.name === "poi");
    if (layer === undefined) {
        throw new Error("Rice benchmark layer poi not found");
    }
    const { featureCount } = layer.header;
    const { payload } = decodeStream02(layer.rest, new IntWrapper(0), StreamFamily02.Predicted, featureCount);
    // A layer of points has one vertex class, so one byte of parameters comes before the bit data.
    const kx = payload[0] & 0xf;
    const ky = payload[0] >> 4;
    const bits = payload.subarray(1);

    await bench(`${2 * featureCount} codewords in ${bits.length} bytes`, () => {
        const reader = new RiceReader(bits);
        for (let i = 0; i < featureCount; i++) {
            checksum = (checksum + reader.read(kx) + reader.read(ky)) | 0;
        }
        reader.finish();
    }).run();
});
