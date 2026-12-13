/** The geometry layout, the low nibble of the layer layout byte. `0xF` is unassigned. */
export enum GeoLayout02 {
    Points = 0x0,
    PointsDict = 0x1,
    MultiPoints = 0x2,
    MultiPointsDict = 0x3,
    Lines = 0x4,
    LinesDict = 0x5,
    MultiLines = 0x6,
    MultiLinesDict = 0x7,
    Polygons = 0x8,
    PolygonsDict = 0x9,
    MultiPolygons = 0xa,
    MultiPolygonsDict = 0xb,
    TessPolygons = 0xc,
    TessPolygonsWithOutlines = 0xd,
    Meshes = 0xe,
}
