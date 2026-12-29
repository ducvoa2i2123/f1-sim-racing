import * as THREE from 'three';
import type { V2, V3 } from '../../car/frame';
import { smooth, smooth2 } from '../../car/geo';
import { TETHER_POST } from '../fit';

/**
 * The outside of the helmet, in head space: +X is the driver's left, +Z is
 * forward, and the origin is the middle of the head. Only the left half is
 * described. The right half is its mirror image.
 */

/** Half the width of the shell. A little less than the contract allows, which leaves room for the visor and the posts. */
const SIDE = 0.1235;

/** The outline seen from the side, as `[z, y]`, from the front, over the top and round. Below the neck it only guides the shape. */
const OUTLINE: V2[] = [
  [0.151, 0.0], [0.1455, 0.032], [0.1335, 0.064], [0.111, 0.094], [0.078, 0.1175], [0.038, 0.1312], [-0.006, 0.1345], [-0.05, 0.1285], [-0.09, 0.1115],
  [-0.123, 0.083], [-0.1435, 0.046], [-0.151, 0.004], [-0.1495, -0.04], [-0.1415, -0.082], [-0.128, -0.12], [-0.09, -0.155], [-0.01, -0.172],
  [0.075, -0.162], [0.128, -0.139], [0.1515, -0.112], [0.1605, -0.083], [0.158, -0.052], [0.1545, -0.025],
];
/** How square the shell is from side to side: 2 is an ellipse, more is boxier. By angle in degrees round the outline, from the front. */
const SQUARE: V2[] = [[0, 2.12], [40, 2.15], [90, 2.3], [140, 2.35], [180, 2.4], [225, 2.5], [270, 2.6], [310, 2.2], [335, 2.0], [360, 2.12]];

const TURN = Math.PI * 2;
const STEPS = 720;
/** Distance to the outline, and squareness, at every half degree. */
const table = (() => {
  const line = smooth(OUTLINE.map(([z, y]): V3 => [z, y, 0]), 12, true).map(([z, y]) => [(Math.atan2(y, z) + TURN) % TURN, Math.hypot(y, z)]);
  line.sort((a, b) => a[0] - b[0]);
  const around = [[line[line.length - 1][0] - TURN, line[line.length - 1][1]], ...line, [line[0][0] + TURN, line[0][1]]];
  const square = smooth2(SQUARE, 12);
  let [i, j] = [1, 1];
  return Array.from({ length: STEPS + 1 }, (_, k) => {
    const a = (k / STEPS) * TURN;
    const deg = (k / STEPS) * 360;
    while (around[i][0] < a) i++;
    while (j < square.length - 1 && square[j][0] < deg) j++;
    const [[a0, r0], [a1, r1]] = [around[i - 1], around[i]];
    const [[d0, n0], [d1, n1]] = [square[j - 1], square[j]];
    return [r0 + ((a - a0) / (a1 - a0)) * (r1 - r0), n0 + ((deg - d0) / (d1 - d0)) * (n1 - n0)];
  });
})();

/** A shallow dish round the tether post, so its head stays close to the shell. */
const DISH = { radius: 0.03, depth: 0.0035 };

/** The point on the shell in a direction from the middle of the head. */
export function onShell(dir: THREE.Vector3) {
  const d = dir.clone().normalize();
  const flat = Math.hypot(d.y, d.z);
  const at = (((Math.atan2(d.y, d.z) + TURN) % TURN) / TURN) * STEPS;
  const k = Math.min(STEPS - 1, Math.floor(at));
  const [r, n] = [0, 1].map((c) => table[k][c] + (at - k) * (table[k + 1][c] - table[k][c]));
  d.multiplyScalar(((flat / r) ** n + (Math.abs(d.x) / SIDE) ** n) ** (-1 / n));
  const near = Math.hypot(d.y - TETHER_POST[1], d.z - TETHER_POST[2]) / DISH.radius;
  if (near < 1) d.x -= Math.sign(d.x) * DISH.depth * (1 - near * near) ** 2;
  return d;
}

/** The way the shell faces at a point on it. */
export function outward(p: THREE.Vector3) {
  const side = Math.abs(p.x) > 0.9 * p.length() ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3(1, 0, 0);
  const [a, b] = [side.clone().cross(p).setLength(1e-3), new THREE.Vector3()];
  b.crossVectors(p, a).setLength(1e-3);
  const across = (d: THREE.Vector3) => onShell(p.clone().add(d)).sub(onShell(p.clone().sub(d)));
  return across(a).cross(across(b)).normalize();
}

/** The edge of the eye opening, from the middle of the brow, down the left side, to the middle of the chin bar. */
const OPENING: V3[] = [
  [0, 0.05, 0.1395], [0.032, 0.0513, 0.133], [0.062, 0.0525, 0.117], [0.087, 0.0505, 0.094], [0.104, 0.044, 0.07], [0.1135, 0.031, 0.053], [0.1175, 0.0115, 0.0475],
  [0.117, -0.007, 0.052], [0.111, -0.0185, 0.066], [0.098, -0.0245, 0.089], [0.076, -0.0268, 0.115], [0.042, -0.0278, 0.143], [0, -0.0278, 0.1565],
];
/** The bottom edge of the shell, from the middle of the back, round the left side, to the point of the chin. */
const RIM: V3[] = [
  [0, -0.116, -0.129], [0.046, -0.1155, -0.119], [0.083, -0.1135, -0.09], [0.103, -0.1115, -0.045], [0.107, -0.111, 0.005], [0.1, -0.1125, 0.052],
  [0.08, -0.117, 0.093], [0.045, -0.122, 0.127], [0, -0.1268, 0.1415],
];

/**
 * Lines from the eye opening back to the bottom edge cover the whole shell. To
 * find them, the shell is laid out on a plane as seen through the neck hole, where
 * the opening is a small loop inside a big one, and the lines are straight.
 */
const POLE = new THREE.Vector3(0, -1, -0.12).normalize();
const ACROSS = new THREE.Vector3(1, 0, 0);
const AHEAD = new THREE.Vector3().crossVectors(ACROSS, POLE);
export const toPlane = (p: THREE.Vector3): V2 => {
  const d = p.clone().normalize();
  const s = 1 / (1 - d.dot(POLE));
  return [d.dot(ACROSS) * s, d.dot(AHEAD) * s];
};
export const fromPlane = ([u, v]: V2) => {
  const s = u * u + v * v;
  return new THREE.Vector3().addScaledVector(ACROSS, 2 * u).addScaledVector(AHEAD, 2 * v).addScaledVector(POLE, s - 1);
};

/** Points spread evenly along a line, by length on the shell. */
function even(points: THREE.Vector3[], n: number) {
  const walked = [0];
  for (let i = 1; i < points.length; i++) walked.push(walked[i - 1] + points[i].distanceTo(points[i - 1]));
  const total = walked[walked.length - 1];
  let i = 1;
  return Array.from({ length: n + 1 }, (_, k) => {
    const want = (k / n) * total;
    while (i < points.length - 1 && walked[i] < want) i++;
    return points[i - 1].clone().lerp(points[i], (want - walked[i - 1]) / (walked[i] - walked[i - 1]));
  });
}

export const COLUMNS = 64;
export const ROWS = 48;

/** The left half as a grid: `grid[column][row]`. Columns run from the brow (0) to the chin, rows from the opening (0) to the bottom edge. */
export function shellGrid(columns = COLUMNS, rows = ROWS) {
  const loop = (points: V3[]) => {
    // One mirrored point beyond each end makes the edge run straight across the middle, without a kink.
    const [first, last] = [points[1], points[points.length - 2]].map(([x, y, z]): V3 => [-x, y, z]);
    const line = smooth([first, ...points, last], 10).slice(10, -10);
    return even(line.map((p) => onShell(new THREE.Vector3(...p))), columns).map(toPlane);
  };
  const [inner, outer] = [loop(OPENING), loop(RIM)];
  return inner.map(([u0, v0], c) => {
    const [u1, v1] = outer[c];
    const line = Array.from({ length: 97 }, (_, i) => {
      const t = i / 96;
      const p = onShell(fromPlane([u0 + (u1 - u0) * t, v0 + (v1 - v0) * t]));
      // Keep the first and last lines exactly in the middle, so the two halves meet.
      if (c === 0 || c === columns) p.x = 0;
      return p;
    });
    return even(line, rows);
  });
}
