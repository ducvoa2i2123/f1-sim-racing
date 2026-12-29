/** The mesh simplifier that ships with three.js. Its own types come with the package it was copied from. */
declare module 'three/addons/libs/meshopt_simplifier.module.js' {
  type Flags = 'LockBorder' | 'Sparse' | 'ErrorAbsolute' | 'Prune' | 'Regularize' | 'Permissive';
  export const MeshoptSimplifier: {
    ready: Promise<void>;
    /** Returns the new triangles, and how far off the original they are. */
    simplifyWithAttributes(
      indices: Uint32Array, positions: Float32Array, positionStride: number, attributes: Float32Array, attributeStride: number,
      weights: number[], locked: Uint8Array | null, targetIndices: number, targetError: number, flags?: Flags[],
    ): [Uint32Array, number];
    simplifySloppy(
      indices: Uint32Array, positions: Float32Array, positionStride: number, locked: Uint8Array | null, targetIndices: number, targetError: number,
    ): [Uint32Array, number];
  };
}
