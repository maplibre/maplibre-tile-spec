import { GEOMETRY_TYPE } from "./geometryType.ts";

/** The geometry type of each geometry of a column. */
export interface GeometryTypeVector {
    readonly numGeometries: number;
    geometryType(index: number): number;
    containsSingleGeometryType(): boolean;
    containsPolygonGeometry(): boolean;
}

function isPolygonType(geometryType: number): boolean {
    return geometryType === GEOMETRY_TYPE.POLYGON || geometryType === GEOMETRY_TYPE.MULTIPOLYGON;
}

/** The types of a column whose geometries all have the same type. */
export class ConstGeometryTypeVector implements GeometryTypeVector {
    constructor(
        private readonly _geometryType: number,
        readonly numGeometries: number,
    ) {}

    geometryType(_index: number): number {
        return this._geometryType;
    }

    containsSingleGeometryType(): boolean {
        return true;
    }

    containsPolygonGeometry(): boolean {
        return isPolygonType(this._geometryType);
    }
}

/** The types of a column that stores the type of each geometry. */
export class FlatGeometryTypeVector implements GeometryTypeVector {
    constructor(private readonly _geometryTypes: Uint32Array) {}

    get numGeometries(): number {
        return this._geometryTypes.length;
    }

    geometryType(index: number): number {
        return this._geometryTypes[index];
    }

    containsSingleGeometryType(): boolean {
        return false;
    }

    containsPolygonGeometry(): boolean {
        return this._geometryTypes.some(isPolygonType);
    }
}
