import { createFlatGeometryVector } from "./flatGeometryVector.ts";
import type { CoordinatesArray, GeometryVector } from "./geometryVector.ts";
import type { TopologyVector } from "./topologyVector.ts";

export abstract class GpuVector implements Iterable<CoordinatesArray> {
    private flatGeometryVector?: GeometryVector;

    protected constructor(
        private readonly _triangleOffsets: Uint32Array,
        private readonly _indexBuffer: Uint32Array,
        private readonly _vertexBuffer: Int32Array | Uint32Array,
        private readonly _topologyVector?: TopologyVector,
    ) {}

    abstract geometryType(index: number): number;

    abstract get numGeometries(): number;

    abstract containsSingleGeometryType(): boolean;

    get triangleOffsets(): Uint32Array {
        return this._triangleOffsets;
    }

    get indexBuffer(): Uint32Array {
        return this._indexBuffer;
    }

    get vertexBuffer(): Int32Array | Uint32Array {
        return this._vertexBuffer;
    }

    get topologyVector(): TopologyVector | undefined {
        return this._topologyVector;
    }

    getGeometries(): CoordinatesArray[] {
        return this.toFlatGeometryVector().getGeometries();
    }

    /** Returns the geometry at `index` without building the others, as {@link GeometryVector.getGeometry} does. */
    getGeometry(index: number): CoordinatesArray {
        return this.toFlatGeometryVector().getGeometry(index);
    }

    /** Returns the vertices and topology of this column as a geometry column, built on first use and kept. */
    private toFlatGeometryVector(): GeometryVector {
        if (!this._topologyVector) {
            throw new Error("Cannot convert GpuVector to coordinates without topology information");
        }
        if (!this.flatGeometryVector) {
            const types = new Uint32Array(this.numGeometries);
            for (let i = 0; i < this.numGeometries; i++) {
                types[i] = this.geometryType(i);
            }
            this.flatGeometryVector = createFlatGeometryVector(
                types,
                this._topologyVector,
                undefined,
                this._vertexBuffer,
            );
        }
        return this.flatGeometryVector;
    }

    [Symbol.iterator](): Iterator<CoordinatesArray> {
        /*for(let i = 1; i < this.triangleOffsets.length; i++) {
           const numTriangles = this.triangleOffsets[i] - this.triangleOffsets[i-1];
           const startIndex = this.triangleOffsets[i-1] * 3;
           const endIndex = this.triangleOffsets[i] * 3;
       }

        while (index < this.numGeometries) {
            yield geometries[index++];
        }*/

        //throw new Error("Iterator on a GpuVector is not implemented yet.");
        return null;
    }
}
