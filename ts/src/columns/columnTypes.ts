interface MltColumnValuesByType {
    bool: Uint8Array;
    i8: Int8Array;
    u8: Uint8Array;
    i32: Int32Array;
    u32: Uint32Array;
    i64: Float64Array;
    u64: Float64Array;
    f32: Float32Array;
    f64: Float64Array;
    string: string[];
}

export type MltColumnType = keyof MltColumnValuesByType;

export type MltColumnValues = MltColumnValuesByType[MltColumnType];

/** `present`: one bit per feature, LSB-first, left out when every feature has a value. */
export interface MltColumn<V extends MltColumnValues = MltColumnValues> {
    readonly values: V;
    readonly present?: Uint8Array;
}

export type MltValueColumn = {
    [T in MltColumnType]: MltColumn<MltColumnValuesByType[T]> & {
        readonly name: string;
        readonly type: T;
    };
}[MltColumnType];

export interface MltStringCodesColumn {
    readonly name: string;
    readonly type: "string";
    readonly codes: Uint32Array;
    readonly dictionary: readonly string[];
    readonly present?: Uint8Array;
}

export type MltNamedColumn = MltValueColumn | MltStringCodesColumn;

export type MltGeometryLayout = MltGeometryColumns["layout"];

/**
 * Offset arrays are cumulative; each level indexes into the next, the last one into the vertices.
 * Checking `layout` narrows to the arrays that layout has.
 */
export type MltGeometryColumns = MltGeometryColumns2D;

export type MltGeometryColumns2D = (MltOutlines | MltTessPolygons | MltTessPolygonsWithOutlines) & {
    readonly dimension: 2;
    readonly zStep?: undefined;
    readonly heightMode?: undefined;
};

interface MltGeometryColumnsBase {
    readonly types: Uint8Array;
    /** `dimension` values per vertex; a polygon ring's closing vertex is not stored. */
    readonly vertices: Int32Array;
}

interface MltOffsets {
    readonly geometryOffsets?: Uint32Array;
    readonly partOffsets?: Uint32Array;
    readonly ringOffsets?: Uint32Array;
}

interface MltTriangles {
    /** One entry per feature, plus one. */
    readonly triangleOffsets: Uint32Array;
    /** Counted from the layer's first vertex. */
    readonly indexBuffer: Uint32Array;
}

interface MltOutlines extends MltGeometryColumnsBase, MltOffsets {
    readonly layout: "outlines";
    readonly triangleOffsets?: undefined;
    readonly indexBuffer?: undefined;
}

interface MltTessPolygons extends MltGeometryColumnsBase, MltTriangles {
    readonly layout: "tessPolygons";
    readonly geometryOffsets?: undefined;
    readonly partOffsets?: undefined;
    readonly ringOffsets?: undefined;
}

interface MltTessPolygonsWithOutlines extends MltGeometryColumnsBase, MltOffsets, MltTriangles {
    readonly layout: "tessPolygonsWithOutlines";
}

export interface MltColumnLayer {
    readonly name: string;
    readonly extent: number;
    readonly version: 1;
    readonly featureCount: number;
    readonly geometry: MltGeometryColumns;
    readonly ids?: MltColumn<Float64Array>;
    readonly properties: readonly MltNamedColumn[];
}

export interface MltColumnTile {
    readonly layers: readonly MltColumnLayer[];
}

export interface DecodeTileColumnsOptions {
    readonly layers?: readonly string[];
    readonly properties?: readonly string[];
    readonly stringCodes?: boolean;
}
