import * as THREE from 'three';
import type { V2, V3 } from './frame';

const vec = (p: V3) => new THREE.Vector3(...p);

/** Smooth curve through points, sampled `per` times between each pair. */
export function smooth(points: V3[], per = 8, closed = false): V3[] {
  const curve = new THREE.CatmullRomCurve3(points.map(vec), closed, 'centripetal');
  const n = (closed ? points.length : points.length - 1) * per;
  const out: V3[] = [];
  for (let i = 0; i < n + (closed ? 0 : 1); i++) out.push(curve.getPoint(i / n).toArray() as V3);
  return out;
}

export const smooth2 = (points: V2[], per = 8, closed = false): V2[] =>
  smooth(points.map(([a, b]) => [a, b, 0]), per, closed).map(([a, b]) => [a, b]);

/**
 * A full cross-section from its left half, listed from the top centre outwards
 * and down to the bottom centre. The right half is the mirror image.
 */
export function ring(z: number, half: V2[], per = 5): V3[] {
  const side = smooth2(half, per);
  const mirrored = side.slice(1, -1).reverse().map(([x, y]): V2 => [-x, y]);
  return [...side, ...mirrored].map(([x, y]) => [x, y, z]);
}

/** Like `ring`, but open at the top: the half starts at a rim instead of the centreline. */
export function openRing(z: number, half: V2[], per = 5): V3[] {
  const side = smooth2(half, per);
  const mirrored = side.slice(0, -1).reverse().map(([x, y]): V2 => [-x, y]);
  return [...side, ...mirrored].map(([x, y]) => [x, y, z]);
}

/** A closed cross-section for a body that sits on one side of the car only. */
export const loop = (z: number, points: V2[], per = 5): V3[] =>
  smooth2(points, per, true).map(([x, y]) => [x, y, z]);

interface LoftOptions {
  closed?: boolean;
  caps?: boolean | 'start' | 'end';
  /** Extra rings between each pair of sections. */
  per?: number;
}

/** Skins a surface over cross-sections that all have the same number of points. */
export function loft(sections: V3[][], { closed = true, caps = false, per = 6 }: LoftOptions = {}) {
  const m = sections[0].length;
  const columns = Array.from({ length: m }, (_, j) => smooth(sections.map((s) => s[j]), per));
  const n = columns[0].length;
  const pos: number[] = [];
  // Distance round the section so far, and all the way round. Liveries use it to lay the surface flat.
  const uv: number[] = [];
  for (let i = 0; i < n; i++) {
    const walked = [0];
    for (let j = 1; j <= m; j++) walked[j] = walked[j - 1] + vec(columns[j % m][i]).distanceTo(vec(columns[j - 1][i]));
    const total = walked[closed ? m : m - 1];
    for (let j = 0; j < m; j++) {
      pos.push(...columns[j][i]);
      uv.push(walked[j], total);
    }
  }

  const idx: number[] = [];
  const last = closed ? m : m - 1;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < last; j++) {
      const a = i * m + j;
      const b = i * m + ((j + 1) % m);
      idx.push(a, b, a + m, b, b + m, a + m);
    }
  }
  if (facesInward(pos, idx, m, n)) flip(idx);

  const capAt = (row: number, atEnd: boolean) => {
    const base = pos.length / 3;
    const c = [0, 0, 0];
    for (let j = 0; j < m; j++) {
      const p = columns[j][row];
      pos.push(...p);
      uv.push(...uv.slice((row * m + j) * 2, (row * m + j) * 2 + 2));
      p.forEach((v, k) => (c[k] += v / m));
    }
    pos.push(...c);
    uv.push(0, uv[row * m * 2 + 1]);
    // Work out which way the cap should face from the next ring in.
    const inner = columns[0][atEnd ? n - 2 : 1];
    const [p0, p1] = [columns[0][row], columns[1][row]];
    const nrm = vec(p0).sub(vec(c as V3)).cross(vec(p1).sub(vec(c as V3)));
    const outward = nrm.dot(vec(p0).sub(vec(inner))) > 0;
    for (let j = 0; j < m; j++) {
      const a = base + j;
      const b = base + ((j + 1) % m);
      idx.push(base + m, ...(outward ? [a, b] : [b, a]));
    }
  };
  if (caps === true || caps === 'start') capAt(0, false);
  if (caps === true || caps === 'end') capAt(n - 1, true);
  return finish(pos, idx).setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
}

function facesInward(pos: number[], idx: number[], m: number, n: number): boolean {
  const centre = Array.from({ length: n }, (_, i) => {
    const c = new THREE.Vector3();
    for (let j = 0; j < m; j++) c.add(new THREE.Vector3().fromArray(pos, (i * m + j) * 3));
    return c.divideScalar(m);
  });
  let sum = 0;
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < idx.length; i += 3) {
    a.fromArray(pos, idx[i] * 3);
    b.fromArray(pos, idx[i + 1] * 3);
    c.fromArray(pos, idx[i + 2] * 3);
    const out = a.clone().sub(centre[Math.floor(idx[i] / m)]);
    sum += b.sub(a).cross(c.sub(a)).dot(out);
  }
  return sum < 0;
}

function flip(idx: number[]) {
  for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
}

function finish(pos: number[], idx: number[]) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Mirror image across the centreline, with the winding corrected. */
export function mirrorX(geo: THREE.BufferGeometry) {
  const g = geo.index ? geo.clone() : indexed(geo.clone());
  for (const name of ['position', 'normal']) {
    const a = g.getAttribute(name);
    for (let i = 0; i < a.count; i++) a.setX(i, -a.getX(i));
  }
  const idx = Array.from(g.index!.array);
  flip(idx);
  g.setIndex(idx);
  g.boundingSphere = null;
  g.boundingBox = null;
  return g;
}

export function indexed(g: THREE.BufferGeometry) {
  if (!g.index) g.setIndex(Array.from({ length: g.getAttribute('position').count }, (_, i) => i));
  return g;
}

export interface WingStation {
  x: number;
  /** Leading edge. */
  z: number;
  y: number;
  chord: number;
  /** Degrees. Positive lifts the trailing edge, which is what makes downforce. */
  angle: number;
  thick?: number;
  camber?: number;
}

/** A wing element: an inverted aerofoil skinned across span stations. */
export function wing(stations: WingStation[], per = 6) {
  const N = 14;
  const sections = stations.map(({ x, z, y, chord, angle, thick = 0.1, camber = 0.08 }) => {
    const a = THREE.MathUtils.degToRad(angle);
    const upper: V2[] = [];
    const lower: V2[] = [];
    for (let i = 0; i <= N; i++) {
      const c = 0.5 - 0.5 * Math.cos((Math.PI * i) / N);
      const t = 5 * thick * (0.2969 * Math.sqrt(c) - 0.126 * c - 0.3516 * c * c + 0.2843 * c ** 3 - 0.1036 * c ** 4);
      const mid = -camber * 4 * c * (1 - c);
      upper.push([c, mid + t]);
      lower.push([c, mid - t]);
    }
    return [...upper, ...lower.slice(1, -1).reverse()].map(([c, t]): V3 => [
      x,
      y + chord * (c * Math.sin(a) + t * Math.cos(a)),
      z - chord * (c * Math.cos(a) - t * Math.sin(a)),
    ]);
  });
  return loft(sections, { caps: true, per });
}

/** A flat panel in the side plane. `x` may bend it across its surface. */
export function plate(outline: V2[], x: number | ((z: number, y: number) => number), thick = 0.006) {
  const at = typeof x === 'number' ? () => x : x;
  const pts = outline.map(([z, y]) => new THREE.Vector2(z, y));
  const faces = THREE.ShapeUtils.triangulateShape(pts, []);
  const ccw = THREE.ShapeUtils.area(pts) > 0;
  const pos: number[] = [];
  const idx: number[] = [];
  const n = outline.length;
  for (const s of [1, -1]) for (const [z, y] of outline) pos.push(at(z, y) + (s * thick) / 2, y, z);
  for (const [a, b, c] of faces) {
    // In the (z, y) plane a counter-clockwise face points towards -X.
    idx.push(...(ccw ? [a, c, b] : [a, b, c]), ...(ccw ? [a + n, b + n, c + n] : [a + n, c + n, b + n]));
  }
  // Side walls get their own vertices so the edge stays crisp.
  const base = pos.length / 3;
  for (const s of [1, -1]) for (const [z, y] of outline) pos.push(at(z, y) + (s * thick) / 2, y, z);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const q = [base + i, base + j, base + i + n, base + j, base + j + n, base + i + n];
    idx.push(...(ccw ? q : [q[0], q[2], q[1], q[3], q[5], q[4]]));
  }
  return finish(pos, idx);
}

/** A pipe through points. The radius may change along its length. */
export function tube(points: V3[], radius: number | ((t: number) => number), seg = 40, sides = 14) {
  const curve = new THREE.CatmullRomCurve3(points.map(vec), false, 'centripetal');
  const g = new THREE.TubeGeometry(curve, seg, 1, sides, false);
  const at = typeof radius === 'number' ? () => radius : radius;
  const p = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  for (let i = 0; i <= seg; i++) {
    const c = curve.getPointAt(i / seg);
    const r = at(i / seg);
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j;
      p.setXYZ(k, c.x + nrm.getX(k) * r, c.y + nrm.getY(k) * r, c.z + nrm.getZ(k) * r);
    }
  }
  return g;
}

/** A suspension arm: a streamlined bar between two points, its long axis along the car. */
export function strut(a: V3, b: V3, chord = 0.05, thick = 0.018) {
  const dir = vec(b).sub(vec(a)).normalize();
  const along = new THREE.Vector3(0, 0, 1).addScaledVector(dir, -dir.z).normalize();
  const across = dir.clone().cross(along);
  const section = (p: V3): V3[] =>
    Array.from({ length: 16 }, (_, i) => {
      const t = (i / 16) * Math.PI * 2;
      return vec(p)
        .addScaledVector(along, (Math.cos(t) * chord) / 2)
        .addScaledVector(across, (Math.sin(t) * thick) / 2)
        .toArray() as V3;
    });
  return loft([section(a), section(b)], { caps: true, per: 4 });
}

/** A body of revolution about an axis parallel to X. Profile points are `[radius, x]`. */
export function turned(profile: V2[], centre: V3, seg = 72) {
  const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(r, 1e-4), h)), seg);
  g.rotateZ(-Math.PI / 2);
  g.translate(...centre);
  return g;
}

/** A body of revolution about an axis along the car. Profile points are `[radius, z]`. */
export function turnedZ(profile: V2[], centre: V3, seg = 48) {
  const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(r, 1e-4), h)), seg);
  g.rotateX(Math.PI / 2);
  g.translate(...centre);
  return g;
}

export function box(size: V3, at: V3, rot: V3 = [0, 0, 0]) {
  const g = new THREE.BoxGeometry(...size);
  g.rotateX(rot[0]).rotateY(rot[1]).rotateZ(rot[2]);
  g.translate(...at);
  return g;
}

export function cyl(r: number, length: number, at: V3, axis: 'x' | 'y' | 'z' = 'y', sides = 20, r2 = r) {
  const g = new THREE.CylinderGeometry(r2, r, length, sides);
  if (axis === 'x') g.rotateZ(-Math.PI / 2);
  if (axis === 'z') g.rotateX(Math.PI / 2);
  g.translate(...at);
  return g;
}

/** Repeatable random numbers, so the car is identical every time it is built. */
export function seeded(seed: number) {
  let s = seed >>> 0;
  return (lo = 0, hi = 1) => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return lo + (((t ^ (t >>> 14)) >>> 0) / 4294967296) * (hi - lo);
  };
}
