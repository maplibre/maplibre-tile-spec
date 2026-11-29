import Vector from "./vector.ts";

export abstract class FixedSizeVector<T extends ArrayBufferView, K> extends Vector<T, K> {}
