import type { Geometry, GeometryVector } from "./geometry/geometryVector.ts";
import type Vector from "./vector.ts";
import type { IdVector } from "./idVector.ts";
import { Int32FlatVector } from "./flat/int32FlatVector.ts";
import { DoubleFlatVector } from "./flat/doubleFlatVector.ts";
import { Int32SequenceVector } from "./sequence/int32SequenceVector.ts";
import { Int32ConstVector } from "./constant/int32ConstVector.ts";
import type { GpuVector } from "./geometry/gpuVector.ts";

export interface Feature {
    id: number | bigint | undefined;
    geometry: Geometry;
    properties: { [key: string]: unknown };
}

/**
 * Returns a value with every bigint in it turned into a number, however deeply it is nested in maps and lists.
 * Values beyond the safe integer range lose precision.
 */
function toNumbers(value: unknown): unknown {
    if (typeof value === "bigint") return Number(value);
    if (Array.isArray(value)) return value.map(toNumbers);
    if (value !== null && typeof value === "object") {
        return Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, toNumbers(entry)]));
    }
    return value;
}

export default class FeatureTable {
    private propertyVectorsMap?: Map<string, Vector>;

    constructor(
        private readonly _name: string,
        private readonly _geometryVector: GeometryVector | GpuVector,
        private readonly _idVector?: IdVector,
        private readonly _propertyVectors?: Vector[],
        private readonly _extent = 4096,
        /** Whether features give 64-bit integer property values, nested ones included, as numbers rather than bigints. */
        private readonly _integersAsNumbers = false,
    ) {
        if (_name.length === 0) {
            throw new Error("Missing layer name");
        }
    }

    get name(): string {
        return this._name;
    }

    get idVector(): IdVector | undefined {
        return this._idVector;
    }

    get geometryVector(): GeometryVector | GpuVector {
        return this._geometryVector;
    }

    get propertyVectors(): Vector[] {
        return this._propertyVectors ?? [];
    }

    getPropertyVector(name: string): Vector | undefined {
        if (!this.propertyVectorsMap) {
            this.propertyVectorsMap = new Map(this.propertyVectors.map((vector) => [vector.name, vector]));
        }

        return this.propertyVectorsMap.get(name);
    }

    get numFeatures(): number {
        return this.geometryVector.numGeometries;
    }

    get extent(): number {
        return this._extent;
    }

    /**
     * Returns all features as an array
     */
    getFeatures(): Feature[] {
        const geometries = this.geometryVector.getGeometries();
        const features: Feature[] = geometries.map((coordinates, index) => ({
            id: this.getId(index),
            geometry: { coordinates, type: this.geometryVector.geometryType(index) },
            properties: {},
        }));
        for (const propertyColumn of this.propertyVectors) {
            if (propertyColumn) this.addProperties(features, propertyColumn);
        }
        return features;
    }

    /** Sets one column's property on every feature, which is faster than switching column for every value. */
    private addProperties(features: Feature[], propertyColumn: Vector): void {
        const { name } = propertyColumn;
        for (let index = 0; index < features.length; index++) {
            const propertyValue = propertyColumn.getValue(index);
            if (propertyValue !== null) {
                features[index].properties[name] = this._integersAsNumbers ? toNumbers(propertyValue) : propertyValue;
            }
        }
    }

    /**
     * Returns the feature at `index`, building only its id, geometry and properties. Reading a few features of a large
     * layer this way skips building an object for every other one.
     *
     * @throws RangeError when the layer has no feature at `index`
     */
    getFeature(index: number): Feature {
        if (!Number.isInteger(index) || index < 0 || index >= this.numFeatures) {
            throw new RangeError(`Feature index ${index} is out of range for ${this.numFeatures} features`);
        }
        return {
            id: this.getId(index),
            geometry: {
                coordinates: this.geometryVector.getGeometry(index),
                type: this.geometryVector.geometryType(index),
            },
            properties: this.getProperties(index),
        };
    }

    private getId(index: number): number | bigint | undefined {
        const idValue = this.idVector?.getValue(index);
        if (idValue === null || idValue === undefined) return undefined;
        return this.containsMaxSafeIntegerValues(this.idVector) ? Number(idValue) : idValue;
    }

    private getProperties(index: number): Feature["properties"] {
        const properties: Feature["properties"] = {};
        for (const propertyColumn of this.propertyVectors) {
            if (!propertyColumn) continue;
            const propertyValue = propertyColumn.getValue(index);
            if (propertyValue !== null) {
                properties[propertyColumn.name] = this._integersAsNumbers ? toNumbers(propertyValue) : propertyValue;
            }
        }
        return properties;
    }

    private containsMaxSafeIntegerValues(idVector: IdVector) {
        return (
            idVector instanceof Int32FlatVector ||
            idVector instanceof Int32ConstVector ||
            idVector instanceof Int32SequenceVector ||
            idVector instanceof DoubleFlatVector
        );
    }
}
