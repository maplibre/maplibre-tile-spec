import decodeTile, { scanLayerBlocks } from "../mltDecoder.ts";
import type FeatureTable from "../vector/featureTable.ts";
import type { DecodeTileColumnsOptions, MltColumnLayer, MltColumnTile } from "./columnTypes.ts";
import { geometryColumns } from "./geometryColumns.ts";
import { idColumn } from "./idColumn.ts";
import { propertyColumns } from "./propertyColumns.ts";

/** Decodes the layers of a tile into the column contract, see {@link MltColumnTile}. */
export function decodeTileColumns(data: Uint8Array, options: DecodeTileColumnsOptions = {}): MltColumnTile {
    const layerNames = options.layers;
    const tables =
        layerNames === undefined
            ? decodeTile(data)
            : scanLayerBlocks(data)
                  .filter((block) => layerNames.includes(block.name))
                  .flatMap((block) => decodeTile(block.bytes));
    return { layers: tables.map((table) => layerColumns(table, options)) };
}

/** Builds the column contract of one already decoded layer, for callers that hold the table anyway. */
export function layerColumns(table: FeatureTable, options: DecodeTileColumnsOptions = {}): MltColumnLayer {
    const layer: MltColumnLayer = {
        name: table.name,
        extent: table.extent,
        version: 1,
        featureCount: table.numFeatures,
        geometry: geometryColumns(table.geometryVector),
        properties: propertyColumns(table, options),
        ...(table.idVector && { ids: idColumn(table.idVector) }),
    };
    return layer;
}
