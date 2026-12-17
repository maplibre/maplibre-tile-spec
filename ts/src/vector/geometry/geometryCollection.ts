import type { CoordinatesArray } from "./geometryVector.ts";

/** A geometry column, implemented by GeometryVector and GpuVector. */
export interface GeometryCollection {
    readonly numGeometries: number;
    geometryType(index: number): number;
    containsSingleGeometryType(): boolean;
    getGeometries(): CoordinatesArray[];
    /**
     * Returns the geometry at `index` without building the others.
     *
     * @throws RangeError when the column has no geometry at `index`
     */
    getGeometry(index: number): CoordinatesArray;
}
