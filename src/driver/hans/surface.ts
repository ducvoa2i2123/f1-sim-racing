import * as THREE from 'three';
import type { V2, V3 } from '../../car/frame';
import { CHEST, HIPS, NECK, torso } from '../fit';

const neck = new THREE.Vector3(...NECK);
const down = new THREE.Vector3(...HIPS).sub(neck).normalize();
/** `torso` rounds its outline with a power of 0.8. This is the same curve written as an equation. */
const POWER = 2 / 0.8;
/** `POWER`, worked out the quick way. */
const raise = (v: number) => v * v * Math.sqrt(Math.abs(v));

/** A point inside the chest that the shoulders are measured from, as `[y, z]`. */
export const MIDDLE: V2 = [NECK[1] + down.y * 0.09, NECK[2] + down.z * 0.09];
/** The direction from `MIDDLE` to a point, seen from the side: 0 is forward, 90 is up, 180 is back. */
export const bearing = (y: number, z: number) => THREE.MathUtils.radToDeg(Math.atan2(y - MIDDLE[0], z - MIDDLE[1]));

export interface Trunk {
  /** The surface at `x`, in the direction `degrees` from `MIDDLE`, raised by `lift`. For the shoulders and chest. */
  over(x: number, degrees: number, lift?: number): THREE.Vector3;
  /** How far the surface is from `MIDDLE` in that direction, but never less than `least`. */
  reach(x: number, degrees: number, least?: number): number;
  /** The surface out from a point given as across, along the spine, and out of the chest. For the belly and hips. */
  round(x: number, along: number, out: number, lift?: number): THREE.Vector3;
  /** Which way the surface faces near a point. */
  facing(p: THREE.Vector3): THREE.Vector3;
}

/** The driver's body as something that can be asked where its surface is. Read off `torso`, so the two always agree. */
export function trunk(): Trunk {
  const [half, depth]: V2[][] = [[], []];
  const p = torso().getAttribute('position');
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).sub(neck);
    const [along, out] = [v.dot(down), v.dot(CHEST)];
    if (v.x > 1e-3 && Math.abs(out) < 1e-4) half.push([along, v.x]);
    if (Math.abs(v.x) < 1e-4 && out > 1e-3) depth.push([along, out]);
  }
  const width = table(half);
  const deep = table(depth);

  /** Below 1 inside the body, 1 on its surface, more outside. */
  const field = (x: number, along: number, out: number) => {
    const [w, d] = [width(along), deep(along)];
    return w === 0 ? 9 : raise(x / w) + raise(out / d);
  };
  const outward = (x: number, along: number, out: number) => {
    const e = 0.004;
    // The ends of the body are flat cuts. Next to them, look along the spine one way only.
    const [before, after] = [along - e, along + e].map((s) => (width(s) === 0 ? null : field(x, s, out)));
    const here = field(x, along, out);
    const slope = before !== null && after !== null ? after - before : 2 * (before !== null ? here - before : (after ?? here) - here);
    return new THREE.Vector3(field(x + e, along, out) - field(x - e, along, out), 0, 0)
      .addScaledVector(down, slope)
      .addScaledVector(CHEST, field(x, along, out + e) - field(x, along, out - e))
      .normalize();
  };
  const local = (x: number, y: number, z: number): V3 => {
    v.set(0, y, z).sub(neck).setX(0);
    return [x, v.dot(down), v.dot(CHEST)];
  };

  const from = local(0, ...MIDDLE);
  const reach = (x: number, degrees: number, least = 0) => {
    const a = THREE.MathUtils.degToRad(degrees);
    const [dy, dz] = [Math.sin(a), Math.cos(a)];
    const [along, out] = [dy * down.y + dz * down.z, dy * CHEST.y + dz * CHEST.z];
    // Close in on it from both sides, guessing each time from how far off they were.
    const off = (r: number) => field(x, from[1] + along * r, from[2] + out * r) ** 0.4 - 1;
    let [near, far] = [least, 0.4];
    let [inside, outside] = [off(near), off(far)];
    if (inside > 0) return least;
    let r = 0;
    for (let i = 0; i < 24; i++) {
      r = i % 3 === 2 ? (near + far) / 2 : near - (inside * (far - near)) / (outside - inside);
      const miss = off(r);
      if (Math.abs(miss) < 6e-4 || far - near < 2e-5) break;
      if (miss < 0) [near, inside] = [r, miss];
      else [far, outside] = [r, miss];
    }
    return r;
  };
  return {
    reach,
    facing: (p) => outward(...local(p.x, p.y, p.z)),
    over(x, degrees, lift = 0) {
      const a = THREE.MathUtils.degToRad(degrees);
      const r = reach(x, degrees);
      const at = new THREE.Vector3(x, MIDDLE[0] + Math.sin(a) * r, MIDDLE[1] + Math.cos(a) * r);
      return lift ? at.addScaledVector(outward(...local(x, at.y, at.z)), lift) : at;
    },
    round(x, along, out, lift = 0) {
      const k = field(x, along, out) ** (-1 / POWER);
      const at = neck.clone().addScaledVector(down, along).addScaledVector(CHEST, out * k);
      at.x = x * k;
      return at.addScaledVector(outward(x * k, along, out * k), lift);
    },
  };
}

/** Reads a line of `[from, value]` points, in order of `from`, at any place. Past its ends it stays level. */
export function read(line: V2[], at: number) {
  let [low, high] = [0, line.length - 1];
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (line[middle][0] < at) low = middle;
    else high = middle;
  }
  const [[a0, b0], [a1, b1]] = [line[low], line[high]];
  return b0 + (b1 - b0) * THREE.MathUtils.clamp((at - a0) / (a1 - a0 || 1), 0, 1);
}

/** Straight lines between measurements, on an even grid so that looking one up is quick. Zero past either end. */
function table(points: V2[]) {
  points.sort((a, b) => a[0] - b[0]);
  const [from, to] = [points[0][0], points[points.length - 1][0]];
  const n = 600;
  const values = new Float32Array(n + 1);
  for (let i = 0, k = 0; i <= n; i++) {
    const s = from + ((to - from) * i) / n;
    while (k < points.length - 2 && points[k + 1][0] < s) k++;
    const [[s0, v0], [s1, v1]] = [points[k], points[k + 1]];
    values[i] = v0 + (v1 - v0) * (s1 > s0 ? THREE.MathUtils.clamp((s - s0) / (s1 - s0), 0, 1) : 0);
  }
  return (s: number) => {
    const t = ((s - from) / (to - from)) * n;
    if (t < 0 || t > n) return 0;
    const i = Math.min(n - 1, Math.floor(t));
    return values[i] + (values[i + 1] - values[i]) * (t - i);
  };
}
