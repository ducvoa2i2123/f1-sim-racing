import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from '../car/frame';

/**
 * A gloved right hand on the steering wheel, held as racing drivers hold it, in
 * the wheel's own space: x to the driver's right, y up, z towards the driver, metres.
 * The index and middle fingers rest on the gear paddle behind the wheel, the other
 * two wrap round the grip, and the thumb lies across the front near the buttons.
 *
 * The hand is described as rounded bars that melt into each other, and the skin
 * is then found where that description reaches zero. That gives one smooth
 * surface, with no joints showing where the fingers meet the palm.
 */

/** Where the wrist is. */
export const WRIST: V3 = [0.1615, -0.038, 0.062];
/** The glove ends in a ball of this size, so a sleeve can meet it from any direction as the wheel turns. */
export const WRIST_SIZE = 0.0262;

/** Start, direction, one over the length squared, first radius and change of radius. Plain numbers, because these are read a few million times. */
type Bar = [number, number, number, number, number, number, number, number, number];
const rod = (a: V3, b: V3, ra: number, rb: number): Bar => {
  const [dx, dy, dz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  return [...a, dx, dy, dz, 1 / (dx * dx + dy * dy + dz * dz), ra, rb - ra];
};
const chain = (points: V3[], radii: number[]): Bar[] => points.slice(1).map((b, i) => rod(points[i], b, radii[i], radii[i + 1]));

/** Index to little finger, each from the knuckle to the tip. */
const JOINTS: V3[][] = [
  [[0.1495, 0.0335, -0.001], [0.1385, 0.0345, -0.0335], [0.112, 0.032, -0.0405], [0.0885, 0.0285, -0.0388]],
  [[0.1502, 0.014, -0.002], [0.1395, 0.0145, -0.0345], [0.1125, 0.0135, -0.0412], [0.0865, 0.0125, -0.0388]],
  [[0.1495, -0.0065, -0.001], [0.139, -0.012, -0.0335], [0.1135, -0.0215, -0.0325], [0.1035, -0.0265, -0.0165]],
  [[0.1478, -0.0265, 0], [0.1375, -0.0325, -0.0315], [0.1135, -0.0395, -0.0315], [0.1038, -0.0435, -0.0155]],
];
const THICK = [0.0112, 0.0105, 0.0098, 0.0088];
const FINGERS = JOINTS.map((points, k) => chain(points, THICK.map((r) => r * (k === 3 ? 0.9 : 1))));
const THUMB_JOINTS: V3[] = [[0.1525, -0.012, 0.032], [0.146, 0.0045, 0.0275], [0.121, 0.0225, 0.0165], [0.0955, 0.0275, 0.0115]];
const THUMB = chain(THUMB_JOINTS, [0.0165, 0.0138, 0.0118, 0.0098]);
const HEEL = rod([0.1555, -0.026, 0.043], WRIST, 0.0262, WRIST_SIZE);

/** Distance to a bar that tapers from one end to the other. */
function bar(x: number, y: number, z: number, b: Bar) {
  const px = x - b[0], py = y - b[1], pz = z - b[2];
  let t = (px * b[3] + py * b[4] + pz * b[5]) * b[6];
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const qx = px - b[3] * t, qy = py - b[4] * t, qz = pz - b[5] * t;
  return Math.sqrt(qx * qx + qy * qy + qz * qz) - b[7] - b[8] * t;
}
/** The nearer of two distances, blended where they are within `k` of each other. */
const melt = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};

function palm(x: number, y: number, z: number) {
  // A rounded slab standing on edge, leaning a little so the heel of the hand sits lower and nearer the driver.
  const qx = Math.abs(x - 0.1515) - 0.003, qy = Math.abs(y - 0.003 + (z - 0.018) * 0.42) - 0.026, qz = Math.abs(z - 0.018) - 0.017;
  const ox = Math.max(qx, 0), oy = Math.max(qy, 0), oz = Math.max(qz, 0);
  return Math.sqrt(ox * ox + oy * oy + oz * oz) + Math.min(Math.max(qx, qy, qz), 0) - 0.0122;
}
const digit = (x: number, y: number, z: number, bars: Bar[]) => Math.min(bar(x, y, z, bars[0]), bar(x, y, z, bars[1]), bar(x, y, z, bars[2]));
function hand(x: number, y: number, z: number) {
  let fingers = Infinity;
  for (const finger of FINGERS) fingers = melt(fingers, digit(x, y, z, finger), 0.0022);
  let d = melt(palm(x, y, z), fingers, 0.007);
  d = melt(d, digit(x, y, z, THUMB), 0.009);
  d = melt(d, bar(x, y, z, HEEL), 0.012);
  // Creases in the leather, across the fingers and round the wrist.
  return d + 0.0004 * Math.sin(z * 430 + Math.sin(y * 170 + x * 90) * 1.8);
}

const STEP = 0.0027;
const LOW: V3 = [0.0725, -0.07, -0.0565];
const SIZE = [45, 46, 56];

/** The twelve edges of a cell, four along each axis, as pairs of corners. */
const EDGES = Array.from({ length: 12 }, (_, e) => {
  const axis = e >> 2;
  const [u, v] = [e & 1, (e >> 1) & 1];
  const from = [[0, u, v], [u, 0, v], [u, v, 0]][axis];
  return [from, from.map((c, m) => (m === axis ? 1 : c))];
});

/** How far a fingertip moves when it pulls the paddle. */
const PULL = 0.0038;
/** Adds the pulling movement to a shape. Only the two fingers on the paddle move, and more towards their tips. */
function pullable(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position');
  const move = new Float32Array(p.count * 3);
  const { smoothstep } = THREE.MathUtils;
  for (let i = 0; i < p.count; i++) {
    const [x, y, z] = [p.getX(i), p.getY(i), p.getZ(i)];
    const paddle = Math.min(digit(x, y, z, FINGERS[0]), digit(x, y, z, FINGERS[1]));
    const rest = Math.min(digit(x, y, z, FINGERS[2]), digit(x, y, z, FINGERS[3]), digit(x, y, z, THUMB), palm(x, y, z));
    move[i * 3 + 2] = PULL * smoothstep(0.138 - x, 0, 0.048) * smoothstep(rest - paddle, -0.001, 0.004);
  }
  g.morphAttributes.position = [new THREE.BufferAttribute(move, 3)];
  g.morphTargetsRelative = true;
  return g;
}

/** Raised seams along the edges of the fingers and thumb. Racing gloves have them on the outside, so they do not press on the skin. */
export function seams() {
  const lines = [...JOINTS, THUMB_JOINTS].flatMap((points) => [1, -1].map((edge) => {
    const path = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
    const along = Array.from({ length: 26 }, (_, i) => {
      // The thumb's seams start past its base, where the skin folds into the palm.
      const start = points === THUMB_JOINTS ? 0.5 : 0.1;
      const t = start + (i / 25) * (1 - start);
      const c = path.getPoint(t);
      const run = path.getTangent(t);
      // Away from the grip, then towards one edge of the finger.
      const back = c.clone().sub(new THREE.Vector3(0.1227, c.y, -0.009));
      back.addScaledVector(run, -back.dot(run)).normalize();
      const p = c.addScaledVector(back.add(run.clone().cross(back).multiplyScalar(edge * 1.3)).normalize(), 0.0095);
      // Settle onto the skin.
      for (let k = 0; k < 4; k++) p.addScaledVector(facing(p.x, p.y, p.z), 0.0002 - hand(p.x, p.y, p.z));
      return p;
    });
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(along), 40, 0.00065, 5);
  }));
  return pullable(mergeGeometries(lines));
}

/** Which way the skin faces near a point. */
function facing(x: number, y: number, z: number, e = 0.0009) {
  return new THREE.Vector3(hand(x + e, y, z) - hand(x - e, y, z), hand(x, y + e, z) - hand(x, y - e, z), hand(x, y, z + e) - hand(x, y, z - e)).normalize();
}

/** Finds the surface with one point per cell it passes through, so triangles stay even. */
export function glove() {
  const [nx, ny, nz] = SIZE;
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz);
  const block = 5;
  for (let k0 = 0; k0 < nz; k0 += block) {
    for (let j0 = 0; j0 < ny; j0 += block) {
      for (let i0 = 0; i0 < nx; i0 += block) {
        // Most blocks are nowhere near the surface, and one look at the middle says so.
        const mid = hand(LOW[0] + (i0 + block / 2) * STEP, LOW[1] + (j0 + block / 2) * STEP, LOW[2] + (k0 + block / 2) * STEP);
        const far = Math.abs(mid) > block * STEP * 1.15;
        for (let k = k0; k < Math.min(nz, k0 + block); k++) {
          for (let j = j0; j < Math.min(ny, j0 + block); j++) {
            for (let i = i0; i < Math.min(nx, i0 + block); i++) field[at(i, j, k)] = far ? mid : hand(LOW[0] + i * STEP, LOW[1] + j * STEP, LOW[2] + k * STEP);
          }
        }
      }
    }
  }

  const point = new Int32Array(nx * ny * nz).fill(-1);
  const pos: number[] = [];
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        let [x, y, z, n] = [0, 0, 0, 0];
        for (const [from, to] of EDGES) {
          const a = field[at(i + from[0], j + from[1], k + from[2])];
          const b = field[at(i + to[0], j + to[1], k + to[2])];
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          x += from[0] + (to[0] - from[0]) * t;
          y += from[1] + (to[1] - from[1]) * t;
          z += from[2] + (to[2] - from[2]) * t;
          n++;
        }
        if (!n) continue;
        point[at(i, j, k)] = pos.length / 3;
        pos.push(LOW[0] + (i + x / n) * STEP, LOW[1] + (j + y / n) * STEP, LOW[2] + (k + z / n) * STEP);
      }
    }
  }
  const idx: number[] = [];
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const here = field[at(i, j, k)] < 0;
        const steps: [number, number, number, number, number][] = [
          [at(i + 1, j, k), at(i, j - 1, k - 1), at(i, j, k - 1), at(i, j, k), at(i, j - 1, k)],
          [at(i, j + 1, k), at(i - 1, j, k - 1), at(i - 1, j, k), at(i, j, k), at(i, j, k - 1)],
          [at(i, j, k + 1), at(i - 1, j - 1, k), at(i, j - 1, k), at(i, j, k), at(i - 1, j, k)],
        ];
        for (const [next, ...corners] of steps) {
          if (here === field[next] < 0) continue;
          const [a, b, c, d] = corners.map((q) => point[q]);
          if (a < 0 || b < 0 || c < 0 || d < 0) continue;
          idx.push(...(here ? [a, b, c, a, c, d] : [a, c, b, a, d, c]));
        }
      }
    }
  }

  // Shade from the description itself, which is smoother than the triangles.
  const nrm: number[] = [];
  for (let i = 0; i < pos.length; i += 3) {
    const n = facing(pos[i], pos[i + 1], pos[i + 2]);
    nrm.push(n.x, n.y, n.z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return pullable(g);
}

/** The coloured panel on the back of the hand: a thin, rounded piece laid on the skin, so its edge is crisp. */
export function panel() {
  const [rings, round] = [8, 48];
  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++) {
    for (let j = 0; j < round; j++) {
      const a = (j / round) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)].map((v) => Math.sign(v) * Math.abs(v) ** 0.55 * (i / rings));
      const z = 0.0185 + c * 0.0155;
      const p = new THREE.Vector3(0.172, 0.003 + s * 0.0195 - (z - 0.018) * 0.42, z);
      // Bring it in from the side until it meets the skin. The rim tucks under, which hides its thickness.
      const lift = i === rings ? -0.0004 : 0.0007;
      for (let k = 0; k < 14; k++) p.x -= hand(p.x, p.y, p.z) - lift;
      const n = facing(p.x, p.y, p.z);
      pos.push(p.x, p.y, p.z);
      nrm.push(n.x, n.y, n.z);
      if (i === rings) continue;
      const [q, r] = [i * round + j, i * round + ((j + 1) % round)];
      idx.push(q, q + round, r, r, q + round, r + round);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  return g;
}
