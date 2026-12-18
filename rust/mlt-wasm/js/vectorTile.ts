import Point from "@mapbox/point-geometry";
import type {
  VectorTileFeatureLike,
  VectorTileLayerLike,
  VectorTileLike,
} from "@maplibre/vt-pbf";
import {
  columnValue,
  decodeTileColumns,
  type HeightMode,
  type MltColumnLayer,
  type MltColumnValues,
  type MltGeometryLayout,
  type MltGeometryType,
  type MltMValueColumn,
  type MltNamedColumn,
  mValueSlice,
} from "./columns";
import {
  geometryStart,
  lineStart,
  meshTriangles,
  polygonLevels,
  runLength,
} from "./featureGeometry";

// ---------------------------------------------------------------------------
// Geometry type enums
// ---------------------------------------------------------------------------

// MVT geometry types (VectorTileFeatureLike.type)
const POINT = 1;
const LINESTRING = 2;
const POLYGON = 3;

/**
 * A vertex in 3D, as stored: `x` and `y` in tile coordinates, then `z` on the layer's
 * `zStep` grid, which `toElevation` converts to metres.
 */
export type Position3D = [x: number, y: number, z: number];

// ---------------------------------------------------------------------------
// Geometry
// ---------------------------------------------------------------------------

/** Builds the value a geometry holds for the vertex at index `i`. */
type VertexOf<T> = (i: number) => T;

/**
 * Reads vertices `start..end`. With `close`, the first is appended again, as
 * @mapbox/vector-tile closes rings; it is built anew, so callers that mutate vertices in
 * place don't move it twice.
 */
function readRun<T>(
  vertex: VertexOf<T>,
  start: number,
  end: number,
  close: boolean,
): T[] {
  const count = runLength(start, end);
  if (count === 0) return [];
  const run = new Array(close ? count + 1 : count) as T[];
  for (let k = 0; k < count; k++) run[k] = vertex(start + k);
  if (close) run[count] = vertex(start);
  return run;
}

/** Rings `r0..r1`, each closed. */
function closedRings<T>(
  rings: Uint32Array,
  r0: number,
  r1: number,
  vertex: VertexOf<T>,
): T[][] {
  const out = new Array(r1 - r0) as T[][];
  for (let r = r0; r < r1; r++)
    out[r - r0] = readRun(vertex, rings[r], rings[r + 1], true);
  return out;
}

// ---------------------------------------------------------------------------
// Shared per-layer state
// ---------------------------------------------------------------------------

/** MVT type (1/2/3) of each `MltGeometryType`; MVT has none for a mesh. */
const MVT_TYPES = [
  POINT,
  LINESTRING,
  POLYGON,
  POINT,
  LINESTRING,
  POLYGON,
  0,
] as const;

/** A layer's decoded columns, and what its features read off them once per layer. */
interface LayerData {
  readonly layer: MltColumnLayer;
  readonly layout: MltGeometryLayout;
  readonly vertexValues: ReadonlyMap<string, MltMValueColumn>;
  readonly triangleValues: ReadonlyMap<string, MltMValueColumn>;
}

const NO_COLUMNS: ReadonlyMap<string, MltMValueColumn> = new Map();

/** `columns` by name; the first of two that share one. */
function byName(
  columns: readonly MltMValueColumn[],
): ReadonlyMap<string, MltMValueColumn> {
  if (columns.length === 0) return NO_COLUMNS;
  const map = new Map<string, MltMValueColumn>();
  for (const column of columns) {
    if (!map.has(column.name)) map.set(column.name, column);
  }
  return map;
}

/** Reads `column` at `index` as the value a feature's `properties` holds. */
function propertyValue(
  column: MltNamedColumn,
  index: number,
): number | string | boolean | undefined {
  const value = columnValue(column, index);
  return column.type === "bool" && value !== undefined ? value === 1 : value;
}

// ---------------------------------------------------------------------------
// Features
// ---------------------------------------------------------------------------

/** What a feature is regardless of its vertices' dimension. */
abstract class FeatureBase<V> {
  readonly extent: number;

  constructor(
    protected readonly _featureIdx: number,
    protected readonly _layer: LayerData,
  ) {
    this.extent = _layer.layer.extent;
  }

  get mltType(): MltGeometryType {
    return this._layer.layer.geometry.types[
      this._featureIdx
    ] as MltGeometryType;
  }

  get type(): 0 | 1 | 2 | 3 {
    return MVT_TYPES[this.mltType] ?? 0;
  }

  get id(): number | undefined {
    const { ids } = this._layer.layer;
    return ids && columnValue(ids, this._featureIdx);
  }

  get properties(): Record<string, number | string | boolean> {
    const result: Record<string, number | string | boolean> = {};
    for (const column of this._layer.layer.properties) {
      const value = propertyValue(column, this._featureIdx);
      if (value !== undefined) result[column.name] = value;
    }
    return result;
  }

  /**
   * A mesh's triangles, three indices per triangle into the one ring `loadGeometry()` returns.
   * Throws for a feature that is not a mesh.
   */
  loadTriangles(): Uint32Array {
    if (this._layer.layout !== "meshes") {
      throw new Error(
        `feature ${this._featureIdx} of layer "${this._layer.layer.name}" is not a mesh`,
      );
    }
    return meshTriangles(this._layer.layer.geometry, this._featureIdx);
  }

  /**
   * This feature's values of vertex m-value column `name`, one per stored vertex, or `undefined` when the layer has no such column or it is null here.
   * A polygon ring's closing point is not stored, so it has no value, as in `MltFeature.loadZ`.
   */
  loadVertexValues(name: string): MltColumnValues | undefined {
    return this.slice(this._layer.vertexValues, name);
  }

  /**
   * This feature's values of triangle m-value column `name`, one per triangle of `loadTriangles()`, or `undefined` when the layer has no such column or it is null here.
   * Only a `Meshes` layer has triangle m-value columns.
   */
  loadTriangleValues(name: string): MltColumnValues | undefined {
    return this.slice(this._layer.triangleValues, name);
  }

  private slice(
    columns: ReadonlyMap<string, MltMValueColumn>,
    name: string,
  ): MltColumnValues | undefined {
    const column = columns.get(name);
    return column && mValueSlice(column, this._featureIdx);
  }

  /** Builds the value this feature's geometry holds for vertex `i`. */
  protected abstract vertex(): VertexOf<V>;

  /**
   * The run of geometries (points, lines or polygons) this feature is. Throws for a
   * `TessPolygons` feature, whose outlines are not stored.
   */
  protected geometries(): [start: number, end: number] {
    if (this._layer.layout === "tessPolygons") {
      throw new Error(
        `layer "${this._layer.layer.name}" is a TessPolygons layer, which stores triangles, not outlines`,
      );
    }
    const { geometry } = this._layer.layer;
    return [
      geometryStart(geometry, this._featureIdx),
      geometryStart(geometry, this._featureIdx + 1),
    ];
  }

  /**
   * A ring of one per point, one per line, and every polygon ring closed, as @mapbox/vector-tile.
   * A mesh is one ring of its vertices.
   */
  protected rings(): V[][] {
    const { geometry } = this._layer.layer;
    const vertex = this.vertex();
    const [g0, g1] = this.geometries();
    if (this._layer.layout === "meshes") {
      return [readRun(vertex, g0, g1, false)];
    }
    switch (this.type) {
      case POINT: {
        const [v0, v1] = [lineStart(geometry, g0), lineStart(geometry, g1)];
        const points = new Array(runLength(v0, v1)) as V[][];
        for (let v = v0; v < v1; v++) points[v - v0] = [vertex(v)];
        return points;
      }
      case LINESTRING: {
        const lines = new Array(g1 - g0) as V[][];
        for (let line = g0; line < g1; line++) {
          lines[line - g0] = readRun(
            vertex,
            lineStart(geometry, line),
            lineStart(geometry, line + 1),
            false,
          );
        }
        return lines;
      }
      case POLYGON: {
        // An empty MultiPolygon has no rings, and its layer may store no part or ring offsets.
        if (g0 === g1) return [];
        // Flat ring list matching MVT convention - use loadPolygons() for grouped output.
        const [parts, rings] = polygonLevels(geometry);
        return closedRings(rings, parts[g0], parts[g1], vertex);
      }
      default:
        return [];
    }
  }

  /** Rings grouped by polygon. */
  protected polygons(): V[][][] {
    if (this._layer.layout === "meshes") {
      throw new Error(
        `feature ${this._featureIdx} of layer "${this._layer.layer.name}" is a mesh; use loadGeometry() and loadTriangles() instead of loadPolygons()`,
      );
    }
    if (this.type !== POLYGON) return [this.rings()];
    const { geometry } = this._layer.layer;
    const vertex = this.vertex();
    const [g0, g1] = this.geometries();
    // An empty MultiPolygon has no polygons, and its layer may store no part or ring offsets.
    if (g0 === g1) return [];
    const [parts, rings] = polygonLevels(geometry);
    const polygons = new Array(g1 - g0) as V[][][];
    for (let polygon = g0; polygon < g1; polygon++) {
      polygons[polygon - g0] = closedRings(
        rings,
        parts[polygon],
        parts[polygon + 1],
        vertex,
      );
    }
    return polygons;
  }
}

export class MltFeature
  extends FeatureBase<Point>
  implements VectorTileFeatureLike
{
  /** The z grid as the power of ten of its step in metres, or `undefined` when the layer has none. */
  readonly zStep: number | undefined = this._layer.layer.geometry.zStep;
  /** What a z of `0` stands for, or `undefined` when the layer has no z and sits on the ground. */
  readonly heightMode: HeightMode | undefined =
    this._layer.layer.geometry.heightMode;

  loadGeometry(): Point[][] {
    return this.rings();
  }

  /**
   * Returns one z per vertex in storage order, or an empty array when the layer has none.
   * A polygon ring's closing point is not stored, so it has no z: each ring from
   * loadGeometry() or loadPolygons() has one more point than it has z values here.
   */
  loadZ(): number[] {
    const { geometry } = this._layer.layer;
    if (geometry.dimension !== 3) return [];
    const z = (v: number) => geometry.vertices[v * 3 + 2];
    const [g0, g1] = this.geometries();
    return readRun(z, lineStart(geometry, g0), lineStart(geometry, g1), false);
  }

  /** Returns rings grouped by polygon - avoids the lossy winding-order heuristic in MVT's classifyRings. */
  loadPolygons(): Point[][][] {
    return this.polygons();
  }

  protected vertex(): VertexOf<Point> {
    const { vertices, dimension } = this._layer.layer.geometry;
    return (i) =>
      new Point(vertices[i * dimension], vertices[i * dimension + 1]);
  }
}

/** A feature of a layer with z coordinates, as `decodeTile3D` returns. */
export class MltFeature3D extends FeatureBase<Position3D> {
  constructor(
    featureIdx: number,
    layer: LayerData,
    readonly zStep: number,
    readonly heightMode: HeightMode = "absolute",
  ) {
    super(featureIdx, layer);
  }

  /** Like `MltFeature.loadGeometry`, each vertex `[x, y, z]` with `z` on the `zStep` grid. */
  loadGeometry(): Position3D[][] {
    return this.rings();
  }

  /** Like `MltFeature.loadPolygons`, each vertex `[x, y, z]` with `z` on the `zStep` grid. */
  loadPolygons(): Position3D[][][] {
    return this.polygons();
  }

  protected vertex(): VertexOf<Position3D> {
    const { vertices } = this._layer.layer.geometry;
    return (i) => [vertices[i * 3], vertices[i * 3 + 1], vertices[i * 3 + 2]];
  }
}

// ---------------------------------------------------------------------------
// Layers
// ---------------------------------------------------------------------------

abstract class LayerBase {
  readonly name: string;
  readonly extent: number;
  readonly length: number;
  /** The property columns as decoded, see `decodeTileColumns`. */
  readonly propertyColumns: readonly MltNamedColumn[];
  /** The property column names, parallel to `propertyColumns`. */
  readonly propertyKeys: readonly string[];
  /** The m-value columns over the vertices, see `decodeTileColumns`; empty for a v1 layer. */
  readonly vertexValues: readonly MltMValueColumn[];
  /** The m-value columns over the triangles; empty unless the layer is a `Meshes` layer. */
  readonly triangleValues: readonly MltMValueColumn[];
  protected readonly _data: LayerData;

  constructor(layer: MltColumnLayer) {
    this._data = {
      layer,
      layout: layer.geometry.layout,
      vertexValues: byName(layer.vertexValues),
      triangleValues: byName(layer.triangleValues),
    };
    this.name = layer.name;
    this.extent = layer.extent;
    this.length = layer.featureCount;
    this.propertyColumns = layer.properties;
    this.propertyKeys = layer.properties.map((column) => column.name);
    this.vertexValues = layer.vertexValues;
    this.triangleValues = layer.triangleValues;
  }

  /** `i`, checked to be a feature of this layer, so that a bad index fails where it is given. */
  protected featureIndex(i: number): number {
    if (!Number.isInteger(i) || i < 0 || i >= this.length) {
      throw new RangeError(`layer "${this.name}" has no feature ${i}`);
    }
    return i;
  }
}

export class MltLayer extends LayerBase implements VectorTileLayerLike {
  readonly version = 1 as const;

  /** The z grid as the power of ten of its step in metres, or `undefined` when the layer has none. */
  readonly zStep: number | undefined = this._data.layer.geometry.zStep;

  /** What a z of `0` stands for, or `undefined` when the layer has no z and sits on the ground. */
  readonly heightMode: HeightMode | undefined =
    this._data.layer.geometry.heightMode;

  feature(i: number): MltFeature {
    return new MltFeature(this.featureIndex(i), this._data);
  }
}

/** A layer with z coordinates, as `decodeTile3D` returns. */
export class MltLayer3D extends LayerBase {
  /** The z grid as the power of ten of its step in metres; `toElevation` gives a z in metres. */
  readonly zStep: number;
  /** What a z of `0` stands for. */
  readonly heightMode: HeightMode;

  /**
   * Throws when the layer has no z coordinates, or uses the `TessPolygons`,
   * `TessPolygonsWithOutlines` or `Meshes` geometry layout, which `decodeTile3D` does not support.
   */
  constructor(layer: MltColumnLayer) {
    super(layer);
    const { zStep, heightMode } = layer.geometry;
    if (zStep === undefined || heightMode === undefined) {
      throw new Error(
        `layer "${layer.name}" has no z coordinates; decode the tile with decodeTile() instead`,
      );
    }
    const { layout } = this._data;
    if (layout === "tessPolygons" || layout === "tessPolygonsWithOutlines") {
      throw new Error(
        `layer "${layer.name}" uses the ${layout === "tessPolygons" ? "TessPolygons" : "TessPolygonsWithOutlines"} geometry layout, which decodeTile3D does not support`,
      );
    }
    this.zStep = zStep;
    this.heightMode = heightMode;
  }

  feature(i: number): MltFeature3D {
    return new MltFeature3D(
      this.featureIndex(i),
      this._data,
      this.zStep,
      this.heightMode,
    );
  }
}

// ---------------------------------------------------------------------------
// Entry points
// ---------------------------------------------------------------------------

/**
 * Decode `data` and wrap each of its layers in `Layer`, in tile order.
 *
 * Layer names need not be unique, so `layers` keys each name to the last layer of that name,
 * as MVT decoders do, and `layerList` keeps every layer.
 */
function decodeLayers<L extends { readonly name: string }>(
  data: Uint8Array,
  Layer: new (layer: MltColumnLayer) => L,
): { layers: Record<string, L>; layerList: L[] } {
  const layerList = decodeTileColumns(data).layers.map(
    (layer) => new Layer(layer),
  );
  const layers = Object.fromEntries(
    layerList.map((layer) => [layer.name, layer]),
  );
  return { layers, layerList };
}

export interface MltTile extends VectorTileLike {
  /** Each layer by name, the last one where several share a name. */
  readonly layers: Record<string, MltLayer>;
  /** Every layer in tile order, those that share a name included. */
  readonly layerList: readonly MltLayer[];
}

export function decodeTile(data: Uint8Array): MltTile {
  return decodeLayers(data, MltLayer);
}

export interface MltTile3D {
  /** Each layer by name, the last one where several share a name. */
  readonly layers: Record<string, MltLayer3D>;
  /** Every layer in tile order, those that share a name included. */
  readonly layerList: readonly MltLayer3D[];
}

/**
 * Decode a tile whose every layer has z coordinates, so every vertex is `[x, y, z]`, including
 * `Meshes` layers, whose features have `loadTriangles()`.
 *
 * Throws when any layer has none, for which `decodeTile` reads the tile in 2D, or when any
 * layer uses the `TessPolygons`, `TessPolygonsWithOutlines` or `Meshes` geometry layout.
 */
export function decodeTile3D(data: Uint8Array): MltTile3D {
  return decodeLayers(data, MltLayer3D);
}
