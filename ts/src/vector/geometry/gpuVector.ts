import type { CoordinatesArray } from "./geometryVector.ts";
import type { GeometryCollection } from "./geometryCollection.ts";
import { GeometryReader } from "./geometryReader.ts";
import type { TopologyVector } from "./topologyVector.ts";
import { VertexBufferType } from "./vertexBufferType.ts";
import { ConstGeometryTypeVector, FlatGeometryTypeVector, type GeometryTypeVector } from "./geometryTypeVector.ts";

export class GpuVector implements GeometryCollection {
    /** Reads the geometries from the vertices and topology, which a column without topology cannot. */
    private readonly reader?: GeometryReader;

    constructor(
        private readonly _geometryTypeVector: GeometryTypeVector,
        private readonly _triangleOffsets: Uint32Array,
        private readonly _indexBuffer: Uint32Array,
        private readonly _vertexBuffer: Int32Array | Uint32Array,
        private readonly _topologyVector?: TopologyVector,
        /** The vertex at each position the topology counts, where the vertex buffer does not hold them in order. */
        vertexOffsets?: Uint32Array,
    ) {
        if (_topologyVector) {
            this.reader = new GeometryReader({
                topologyVector: _topologyVector,
                vertexBufferType: VertexBufferType.VEC_2,
                vertexOffsets,
                vertexBuffer: _vertexBuffer,
                geometryTypeVector: _geometryTypeVector,
            });
        }
    }

    geometryType(index: number): number {
        return this._geometryTypeVector.geometryType(index);
    }

    get numGeometries(): number {
        return this._geometryTypeVector.numGeometries;
    }

    containsSingleGeometryType(): boolean {
        return this._geometryTypeVector.containsSingleGeometryType();
    }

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
        return this.getReader().readAll();
    }

    getGeometry(index: number): CoordinatesArray {
        return this.getReader().readAt(index);
    }

    private getReader(): GeometryReader {
        if (!this.reader) {
            throw new Error("Cannot convert GpuVector to coordinates without topology information");
        }
        return this.reader;
    }
}

export function createConstGpuVector(
    numGeometries: number,
    geometryType: number,
    triangleOffsets: Uint32Array,
    indexBuffer: Uint32Array,
    vertexBuffer: Int32Array | Uint32Array,
    topologyVector?: TopologyVector,
): GpuVector {
    return new GpuVector(
        new ConstGeometryTypeVector(geometryType, numGeometries),
        triangleOffsets,
        indexBuffer,
        vertexBuffer,
        topologyVector,
    );
}

export function createFlatGpuVector(
    geometryTypes: Uint32Array,
    triangleOffsets: Uint32Array,
    indexBuffer: Uint32Array,
    vertexBuffer: Int32Array | Uint32Array,
    topologyVector?: TopologyVector,
    vertexOffsets?: Uint32Array,
): GpuVector {
    return new GpuVector(
        new FlatGeometryTypeVector(geometryTypes),
        triangleOffsets,
        indexBuffer,
        vertexBuffer,
        topologyVector,
        vertexOffsets,
    );
}
