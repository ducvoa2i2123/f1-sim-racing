/**
 * The camera that took the reference picture, recovered from the picture itself.
 *
 * World axes, in metres: +X is the car's left, +Y is up, +Z is forward.
 * The origin is on the ground, midway between the axles.
 *
 * Fixing the wheelbase at 3.6 m gives the near-side scale. The size of the far
 * wheels against the near ones gives the distance to the camera. With both known,
 * `trace` turns any pixel into a point on the car, once you say how far out
 * from the centreline (x) that point is.
 */
export type V2 = [number, number];
export type V3 = [number, number, number];

export const WHEELBASE = 3.6;
export const FRONT_AXLE = WHEELBASE / 2;
export const REAR_AXLE = -WHEELBASE / 2;

export const REF_WIDTH = 1672;
export const REF_HEIGHT = 941;
/** Focal length in reference pixels. */
export const REF_FOCAL = 3115;
export const REF_EYE: V3 = [10.9, 0.87, 0];

/** The pixel that looks straight across the car. */
const ACROSS: V2 = [892, 388];

const norm = ([x, y, z]: V3): V3 => {
  const l = Math.hypot(x, y, z);
  return [x / l, y / l, z / l];
};
const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const REF_FORWARD: V3 = norm([
  -1,
  -(REF_HEIGHT / 2 - ACROSS[1]) / REF_FOCAL,
  (ACROSS[0] - REF_WIDTH / 2) / REF_FOCAL,
]);
const RIGHT = norm(cross(REF_FORWARD, [0, 1, 0]));
const UP = cross(RIGHT, REF_FORWARD);

/** Reference pixel to `[z, y]` on the plane at lateral offset `x`. */
export function trace(px: number, py: number, x = 0): V2 {
  const u = px - REF_WIDTH / 2;
  const v = REF_HEIGHT / 2 - py;
  const d = [0, 1, 2].map((i) => REF_FORWARD[i] * REF_FOCAL + RIGHT[i] * u + UP[i] * v);
  const t = (x - REF_EYE[0]) / d[0];
  return [REF_EYE[2] + d[2] * t, REF_EYE[1] + d[1] * t];
}

/** Same as `trace`, returned as a full `[x, y, z]` point. */
export function trace3(px: number, py: number, x = 0): V3 {
  const [z, y] = trace(px, py, x);
  return [x, y, z];
}

export const traceAll = (points: V2[], x = 0): V2[] => points.map(([px, py]) => trace(px, py, x));
export const traceAll3 = (points: V2[], x = 0): V3[] => points.map(([px, py]) => trace3(px, py, x));
