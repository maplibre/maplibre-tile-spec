import type { CoordinatesArray } from "./geometryVector.ts";
import { GeometryReader } from "./geometryReader.ts";
import type { TopologyVector } from "./topologyVector.ts";
import { VertexBufferType } from "./vertexBufferType.ts";

export abstract class GpuVector {
    /** Reads the geometries from the vertices and topology, which a column without topology cannot. */
    private readonly reader?: GeometryReader;

    protected constructor(
        private readonly _triangleOffsets: Uint32Array,
        private readonly _indexBuffer: Uint32Array,
        private readonly _vertexBuffer: Int32Array | Uint32Array,
        private readonly _topologyVector?: TopologyVector,
    ) {
        if (_topologyVector) {
            this.reader = new GeometryReader({
                topologyVector: _topologyVector,
                vertexBufferType: VertexBufferType.VEC_2,
                vertexBuffer: _vertexBuffer,
            });
        }
    }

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
        const reader = this.getReader();
        reader.rewind();
        return Array.from({ length: this.numGeometries }, (_, i) => reader.read(this.geometryType(i)));
    }

    /**
     * Returns the geometry at `index` without building the others.
     *
     * @throws when the column has no geometry at `index`
     */
    getGeometry(index: number): CoordinatesArray {
        const reader = this.getReader();
        reader.seek(index);
        return reader.read(this.geometryType(index));
    }

    private getReader(): GeometryReader {
        if (!this.reader) {
            throw new Error("Cannot convert GpuVector to coordinates without topology information");
        }
        return this.reader;
    }
}
