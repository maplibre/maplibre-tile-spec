import { checkGeometryIndex, type CoordinatesArray } from "./geometryVector.ts";
import { GeometryReader, type GeometryStreams } from "./geometryVectorConverter.ts";
import type { TopologyVector } from "./topologyVector.ts";
import { VertexBufferType } from "./vertexBufferType.ts";

export abstract class GpuVector {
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
        const reader = new GeometryReader(this.toGeometryStreams());
        return Array.from({ length: this.numGeometries }, (_, i) => reader.read(this.geometryType(i)));
    }

    /** Returns the geometry at `index` without building the others. */
    getGeometry(index: number): CoordinatesArray {
        checkGeometryIndex(index, this.numGeometries);
        return GeometryReader.at(this.toGeometryStreams(), index).read(this.geometryType(index));
    }

    /** Returns the vertices and topology of this column, which hold its geometries as they would for a geometry column. */
    private toGeometryStreams(): GeometryStreams {
        if (!this._topologyVector) {
            throw new Error("Cannot convert GpuVector to coordinates without topology information");
        }
        return {
            topologyVector: this._topologyVector,
            vertexBufferType: VertexBufferType.VEC_2,
            vertexBuffer: this._vertexBuffer,
        };
    }
}
