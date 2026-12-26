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

/** A level of the geometry topology, each stored as one length stream. */
export enum TopologyLevel02 {
    Geometries,
    Parts,
    Rings,
}

const { Geometries, Parts, Rings } = TopologyLevel02;

/**
 * The length streams each layout stores, in the order it writes them.
 * The tessellated and mesh layouts write their triangle streams after these.
 */
export const LAYOUT_LEVELS = {
    [GeoLayout02.Points]: [],
    [GeoLayout02.PointsDict]: [],
    [GeoLayout02.MultiPoints]: [Geometries],
    [GeoLayout02.MultiPointsDict]: [Geometries],
    [GeoLayout02.Lines]: [Parts],
    [GeoLayout02.LinesDict]: [Parts],
    [GeoLayout02.MultiLines]: [Geometries, Parts],
    [GeoLayout02.MultiLinesDict]: [Geometries, Parts],
    [GeoLayout02.Polygons]: [Parts, Rings],
    [GeoLayout02.PolygonsDict]: [Parts, Rings],
    [GeoLayout02.MultiPolygons]: [Geometries, Parts, Rings],
    [GeoLayout02.MultiPolygonsDict]: [Geometries, Parts, Rings],
    [GeoLayout02.TessPolygons]: [],
    [GeoLayout02.TessPolygonsWithOutlines]: [Geometries, Parts, Rings],
    [GeoLayout02.Meshes]: [Geometries],
} as const satisfies Record<GeoLayout02, readonly TopologyLevel02[]>;

/** Whether a layout stores only length streams and every vertex, with no vertex dictionary or tessellation. */
export function isPlainLayout(layout: GeoLayout02): boolean {
    return layout <= GeoLayout02.MultiPolygonsDict && (layout & 1) === 0;
}

/** Whether a layout stores the triangles its polygons are cut into. */
export function isTessellatedLayout(layout: GeoLayout02): boolean {
    return layout === GeoLayout02.TessPolygons || layout === GeoLayout02.TessPolygonsWithOutlines;
}
