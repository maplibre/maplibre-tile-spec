import { GeometryReader } from "./geometryReader.ts";
import type { GeometryCollection } from "./geometryCollection.ts";
import { decodeZOrderCurve } from "../../codecs/zOrderCurve.ts";
import type Point from "@mapbox/point-geometry";
import type { GEOMETRY_TYPE } from "./geometryType.ts";
import { VertexBufferType } from "./vertexBufferType.ts";
import { ConstGeometryTypeVector, FlatGeometryTypeVector, type GeometryTypeVector } from "./geometryTypeVector.ts";
import type { TopologyVector } from "../../vector/geometry/topologyVector.ts";

export type CoordinatesArray = Array<Array<Point>>;

export type Geometry = {
    coordinates: CoordinatesArray;
    type: GEOMETRY_TYPE;
};

export interface MortonSettings {
    numBits: number;
    coordinateShift: number;
}

export class GeometryVector implements GeometryCollection {
    private readonly reader: GeometryReader;

    constructor(
        private readonly _geometryTypeVector: GeometryTypeVector,
        private readonly _vertexBufferType: VertexBufferType,
        private readonly _topologyVector: TopologyVector,
        private readonly _vertexOffsets: Uint32Array | undefined,
        private readonly _vertexBuffer: Int32Array | Uint32Array,
        private readonly _mortonSettings?: MortonSettings,
    ) {
        this.reader = new GeometryReader({
            topologyVector: _topologyVector,
            vertexBufferType: _vertexBufferType,
            vertexOffsets: _vertexOffsets,
            vertexBuffer: _vertexBuffer,
            mortonSettings: _mortonSettings,
        });
    }

    get vertexBufferType(): VertexBufferType {
        return this._vertexBufferType;
    }

    get topologyVector(): TopologyVector {
        return this._topologyVector;
    }

    get vertexOffsets(): Uint32Array | undefined {
        return this._vertexOffsets;
    }

    get vertexBuffer(): Int32Array | Uint32Array {
        return this._vertexBuffer;
    }

    /* Allows faster access to the vertices since morton encoding is currently not used in the POC. Morton encoding
       will be used after adapting the shader to decode the morton codes on the GPU. */
    getSimpleEncodedVertex(index: number): [number, number] {
        const offset = this.vertexOffsets ? this.vertexOffsets[index] * 2 : index * 2;
        const x = this.vertexBuffer[offset];
        const y = this.vertexBuffer[offset + 1];
        return [x, y];
    }

    //TODO: add scaling information to the constructor
    getVertex(index: number): [number, number] {
        if (this.vertexOffsets && this.mortonSettings) {
            //TODO: move decoding of the morton codes on the GPU in the vertex shader
            const vertexOffset = this.vertexOffsets[index];
            const mortonEncodedVertex = this.vertexBuffer[vertexOffset];
            //TODO: improve performance -> inline calculation and move to decoding of VertexBuffer
            const vertex = decodeZOrderCurve(
                mortonEncodedVertex,
                this.mortonSettings.numBits,
                this.mortonSettings.coordinateShift,
            );
            return [vertex.x, vertex.y];
        }

        const offset = this.vertexOffsets ? this.vertexOffsets[index] * 2 : index * 2;
        const x = this.vertexBuffer[offset];
        const y = this.vertexBuffer[offset + 1];
        return [x, y];
    }

    getGeometries(): CoordinatesArray[] {
        this.reader.rewind();
        return Array.from({ length: this.numGeometries }, (_, i) => this.reader.read(this.geometryType(i)));
    }

    getGeometry(index: number): CoordinatesArray {
        this.reader.seek(index);
        return this.reader.read(this.geometryType(index));
    }

    get mortonSettings(): MortonSettings | undefined {
        return this._mortonSettings;
    }

    containsPolygonGeometry(): boolean {
        return this._geometryTypeVector.containsPolygonGeometry();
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
}

export function createConstGeometryVector(
    numGeometries: number,
    geometryType: number,
    topologyVector: TopologyVector,
    vertexOffsets: Uint32Array | undefined,
    vertexBuffer: Int32Array | Uint32Array,
): GeometryVector {
    return new GeometryVector(
        new ConstGeometryTypeVector(geometryType, numGeometries),
        VertexBufferType.VEC_2,
        topologyVector,
        vertexOffsets,
        vertexBuffer,
    );
}

export function createMortonEncodedConstGeometryVector(
    numGeometries: number,
    geometryType: number,
    topologyVector: TopologyVector,
    vertexOffsets: Uint32Array | undefined,
    vertexBuffer: Int32Array | Uint32Array,
    mortonInfo: MortonSettings,
): GeometryVector {
    return new GeometryVector(
        new ConstGeometryTypeVector(geometryType, numGeometries),
        VertexBufferType.MORTON,
        topologyVector,
        vertexOffsets,
        vertexBuffer,
        mortonInfo,
    );
}

export function createFlatGeometryVector(
    geometryTypes: Uint32Array,
    topologyVector: TopologyVector,
    vertexOffsets: Uint32Array | undefined,
    vertexBuffer: Int32Array | Uint32Array,
): GeometryVector {
    return new GeometryVector(
        new FlatGeometryTypeVector(geometryTypes),
        VertexBufferType.VEC_2,
        topologyVector,
        vertexOffsets,
        vertexBuffer,
    );
}

export function createFlatGeometryVectorMortonEncoded(
    geometryTypes: Uint32Array,
    topologyVector: TopologyVector,
    vertexOffsets: Uint32Array | undefined,
    vertexBuffer: Int32Array | Uint32Array,
    mortonInfo: MortonSettings,
): GeometryVector {
    return new GeometryVector(
        new FlatGeometryTypeVector(geometryTypes),
        VertexBufferType.MORTON,
        topologyVector,
        vertexOffsets,
        vertexBuffer,
        mortonInfo,
    );
}
