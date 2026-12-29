import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V2, V3 } from '../car/frame';
import { smooth2 } from '../car/geo';

/**
 * The wheel is traced from `docs/reference/steering-wheel.webp`, scaled to 2000
 * pixels wide. Outlines are written in those pixels. Shapes are built in the same
 * unit, with x to the driver's right, y up and z towards the driver, and the
 * finished wheel is shrunk to metres in one go.
 */
export const MIDDLE: V2 = [1010, 660];
export const at = ([px, py]: V2): V2 => [px - MIDDLE[0], MIDDLE[1] - py];
/** Picture pixels in one millimetre. */
export const MM = 6.2;

/** The outline's left half, from the top centre to the bottom centre, made whole. */
export const whole = (left: V2[]): V2[] => [...left, ...left.slice(1, -1).reverse().map(([x, y]): V2 => [2 * MIDDLE[0] - x, y])];
export const mirrorPoint = ([x, y]: V2): V2 => [2 * MIDDLE[0] - x, y];
export const rounded = (points: V2[], per = 4) => smooth2(points, per, true);

/** A rectangle with round corners. Every one has the same number of points, so two can be joined by a surface. */
export function roundRect(x0: number, y0: number, x1: number, y1: number, r: number, per = 6): V2[] {
  const corners: [number, number, number][] = [[x1 - r, y0 + r, -90], [x1 - r, y1 - r, 0], [x0 + r, y1 - r, 90], [x0 + r, y0 + r, 180]];
  return corners.flatMap(([cx, cy, from]) =>
    Array.from({ length: per + 1 }, (_, i): V2 => {
      const a = THREE.MathUtils.degToRad(from + (i / per) * 90);
      return [cx + Math.cos(a) * r, cy + Math.sin(a) * r];
    }));
}

/** Holes have to run the opposite way round from the shape they are cut in. */
function path(points: V2[], clockwise: boolean) {
  const p = points.map((q) => new THREE.Vector2(...at(q)));
  return THREE.ShapeUtils.isClockWise(p) === clockwise ? p : p.reverse();
}

/** A flat-faced slab between two depths, with its edges rounded off. */
export function slab(points: V2[], z0: number, z1: number, bevel = 0, holes: V2[][] = []) {
  const shape = new THREE.Shape(path(points, false));
  shape.holes.push(...holes.map((h) => new THREE.Path(path(h, true))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: z1 - z0 - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 4, curveSegments: 1,
  });
  g.translate(0, 0, z0 + bevel);
  return toCreasedNormals(g, 0.6);
}

/** The surface between two loops that have the same number of points. */
export function band(a: V2[], za: number, b: V2[], zb: number) {
  const n = a.length;
  const pos = [...a.map((p) => [...at(p), za]), ...b.map((p) => [...at(p), zb])].flat();
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    idx.push(i, j, i + n, j, j + n, i + n);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return toCreasedNormals(g, 0.6);
}

interface Moulding {
  /** Depth of the outline itself, and how far the surface rises above it. */
  z: number;
  rise: number;
  /** How far in from the edge the surface is still curving. */
  round: number;
  /** Openings in the front, whose own edges are only slightly rounded. */
  holes?: V2[][];
  /** Curves away behind as well, for something you can hold. */
  back?: number;
  step?: number;
}

interface Edge {
  /** Distance to the nearest point of a loop (negative on the wrong side of it), that point, and the way into the shape. */
  d: number;
  q: V2;
  inward: V2;
}

/** Evenly spaced points round a loop, each with the direction into the shape. */
function rim(loop: V2[], step: number, hole: boolean) {
  const lengths = loop.map((p, i) => Math.hypot(loop[(i + 1) % loop.length][0] - p[0], loop[(i + 1) % loop.length][1] - p[1]));
  const total = lengths.reduce((x, y) => x + y, 0);
  const n = Math.round(total / step);
  const points: V2[] = [];
  for (let k = 0, i = 0, walked = 0; k < n; k++) {
    while (walked + lengths[i] < (k / n) * total) walked += lengths[i++];
    const t = ((k / n) * total - walked) / lengths[i];
    const [p, q] = [loop[i], loop[(i + 1) % loop.length]];
    points.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
  }
  const area = points.reduce((sum, [x, y], i) => sum + x * points[(i + 1) % n][1] - points[(i + 1) % n][0] * y, 0);
  const turn = area > 0 !== hole ? 1 : -1;
  return points.map((p, i) => {
    const [before, after] = [points[(i + n - 1) % n], points[(i + 1) % n]];
    const [dx, dy] = [after[0] - before[0], after[1] - before[1]];
    const l = Math.hypot(dx, dy) || 1;
    return { p, inward: [(-dy / l) * turn, (dx / l) * turn] as V2 };
  });
}

/**
 * A moulded shape: an outline that swells up from its edge and levels off, like
 * a cushion. Rings follow the edge where the surface is steep, and a plain grid
 * fills the rest. The height comes from the distance to the nearest edge.
 */
export function moulded(outline: V2[], { z, rise, round, holes = [], back = 0, step = 6 }: Moulding) {
  const outer = outline.map(at);
  const openings = holes.map((h) => h.map(at));
  const lip = 8;

  const side = (loops: V2[][], h: number) => {
    const edges = ([x, y]: V2) => loops.map((loop, k): Edge => {
      let best = Infinity;
      // The shape is inside its outline, and outside its openings.
      let within = k > 0;
      let q: V2 = [0, 0];
      for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
        const [[ax, ay], [bx, by]] = [loop[j], loop[i]];
        if (by > y !== ay > y && x < ((ax - bx) * (y - by)) / (ay - by) + bx) within = !within;
        const [dx, dy] = [bx - ax, by - ay];
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
        const [cx, cy] = [ax + dx * t, ay + dy * t];
        const d = (x - cx) ** 2 + (y - cy) ** 2;
        if (d < best) [best, q] = [d, [cx, cy]];
      }
      const d = Math.max(Math.sqrt(best), 1e-6) * (within ? 1 : -1);
      return { d, q, inward: [(x - q[0]) / d, (y - q[1]) / d] };
    });
    /** Height, and the way the surface faces, from the distances to each edge. */
    const surface = (near: Edge[]) => {
      let low = { h: Infinity, n: [0, 0, 1] as V3 };
      near.forEach(({ d, inward }, k) => {
        const [r, drop] = k === 0 ? [round, h] : [lip, Math.min(lip, h)];
        const u = Math.min(1, Math.max(0, 1 - d / r));
        const height = h - drop + drop * Math.sqrt(1 - u * u);
        if (height >= low.h) return;
        const slope = u === 0 ? 0 : ((drop / r) * u) / Math.sqrt(1 - u * u + 1e-5);
        const n = new THREE.Vector3(-slope * inward[0], -slope * inward[1], 1).normalize();
        low = { h: height, n: [n.x, n.y, n.z] };
      });
      return low;
    };
    /** How far in the rings reach from each loop, where the grid takes over. */
    const reach = loops.map((_, k) => (k === 0 ? round * 0.3 : lip * 0.7));
    return { edges, surface, reach };
  };

  const pos: number[] = [];
  const nrm: number[] = [];
  const idx: number[] = [];
  const build = (loops: V2[][], h: number, dir: 1 | -1) => {
    const { edges, surface, reach } = side(loops, h);
    const put = (p: V2, near: Edge[]) => {
      const s = surface(near);
      pos.push(...p, z + dir * s.h);
      nrm.push(s.n[0], s.n[1], dir * s.n[2]);
      return pos.length / 3 - 1;
    };
    const face = (i: number, j: number, k: number) => idx.push(i, dir > 0 ? j : k, dir > 0 ? k : j);

    loops.forEach((loop, k) => {
      const r = k === 0 ? round : lip;
      const points = rim(loop, step * 0.8, k > 0);
      const full = Math.acos(1 - reach[k] / r);
      const rows = 7;
      const base = pos.length / 3;
      for (let j = 0; j < rows; j++) {
        const d = r * (1 - Math.cos((full * j) / (rows - 1)));
        for (const { p, inward } of points) {
          const near = loops.map((_, m): Edge => ({ d: m === k ? d : Infinity, q: p, inward }));
          put([p[0] + inward[0] * d, p[1] + inward[1] * d], near);
        }
      }
      const n = points.length;
      // Which way round the loop runs decides which way its faces look.
      const area = points.reduce((sum, { p: [x, y] }, i) => sum + x * points[(i + 1) % n].p[1] - points[(i + 1) % n].p[0] * y, 0);
      const flip = area > 0 === k > 0;
      for (let j = 0; j < rows - 1; j++) {
        for (let i = 0; i < n; i++) {
          const [p, q] = [base + j * n + i, base + j * n + ((i + 1) % n)];
          if (flip) face(p, p + n, q), face(q, p + n, q + n);
          else face(p, q, p + n), face(q, q + n, p + n);
        }
      }
    });

    const xs = loops[0].map((p) => p[0]);
    const ys = loops[0].map((p) => p[1]);
    const [x0, y0] = [Math.min(...xs) - step, Math.min(...ys) - step];
    const nx = Math.ceil((Math.max(...xs) + step - x0) / step) + 1;
    const ny = Math.ceil((Math.max(...ys) + step - y0) / step) + 1;
    const spots = Array.from({ length: nx * ny }, (_, i) => {
      const p: V2 = [x0 + (i % nx) * step, y0 + Math.floor(i / nx) * step];
      const near = edges(p);
      return { p, near, deep: near.every((e, k) => e.d > reach[k]) };
    });
    const used = new Map<number, number>();
    const vertex = (i: number) => {
      let v = used.get(i);
      if (v !== undefined) return v;
      const { p, near, deep } = spots[i];
      if (deep) v = put(p, near);
      else {
        // Pull stray corners onto the innermost ring of the edge they crossed.
        const k = near.reduce((a, e, m) => (e.d - reach[m] < near[a].d - reach[a] ? m : a), 0);
        const { q, inward } = near[k];
        // Overlap the rings a little, so no cracks show between them.
        const d = reach[k] * 0.8;
        v = put([q[0] + inward[0] * d, q[1] + inward[1] * d], near.map((e, m) => (m === k ? { ...e, d } : e)));
      }
      used.set(i, v);
      return v;
    };
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        const k = j * nx + i;
        const cell = [k, k + 1, k + nx + 1, k + nx];
        if (!cell.some((c) => spots[c].deep)) continue;
        const [p, q, r, s] = cell.map(vertex);
        face(p, q, r);
        face(p, r, s);
      }
    }
  };
  build([outer, ...openings], rise, 1);
  if (back) build([outer], back, -1);

  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setIndex(idx);
  const top = side([outer], rise);
  return { geometry: g, height: (p: V2) => z + top.surface(top.edges(at(p))).h };
}

/**
 * Saws a shape along the line from `a` to `b`, keeping the side on the left as
 * you travel (in the picture), and closes the cut end down to depth `z`.
 */
export function saw(source: THREE.BufferGeometry, a: V2, b: V2, z: number) {
  const g = source.index ? source.toNonIndexed() : source;
  const [[ax, ay], [bx, by]] = [at(a), at(b)];
  const l = Math.hypot(bx - ax, by - ay);
  const [ox, oy] = [(by - ay) / l, (ax - bx) / l];
  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')];
  const pos: number[] = [];
  const nrm: number[] = [];
  type Corner = { p: THREE.Vector3; n: THREE.Vector3; d: number };
  for (let i = 0; i < p.count; i += 3) {
    const corners = [i, i + 1, i + 2].map((k): Corner => {
      const v = new THREE.Vector3().fromBufferAttribute(p, k);
      return { p: v, n: new THREE.Vector3().fromBufferAttribute(n, k), d: (v.x - ax) * ox + (v.y - ay) * oy };
    });
    const kept: THREE.Vector3[][] = [];
    const edge: THREE.Vector3[] = [];
    corners.forEach((c, k) => {
      const next = corners[(k + 1) % 3];
      if (c.d <= 0) kept.push([c.p, c.n]);
      if (c.d <= 0 === next.d <= 0) return;
      const t = c.d / (c.d - next.d);
      const spot = c.p.clone().lerp(next.p, t);
      kept.push([spot, c.n.clone().lerp(next.n, t).normalize()]);
      edge.push(spot);
    });
    for (let k = 1; k < kept.length - 1; k++) {
      for (const [v, m] of [kept[0], kept[k], kept[k + 1]]) pos.push(v.x, v.y, v.z), nrm.push(m.x, m.y, m.z);
    }
    if (edge.length === 2) {
      const [u, v] = edge;
      for (const [x, y, h] of [[u.x, u.y, u.z], [v.x, v.y, v.z], [v.x, v.y, z], [u.x, u.y, u.z], [v.x, v.y, z], [u.x, u.y, z]]) pos.push(x, y, h), nrm.push(ox, oy, 0);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  return out;
}

/** Part of a drawn picture: left, top, right and bottom, as shares of its size. */
export type Region = [number, number, number, number];

/** A printed label. `on` gives the depth of the surface below, so it follows curves. */
export function sticker(centre: V2, w: number, h: number, turn: number, [u0, v0, u1, v1]: Region, on: number | ((p: V2) => number), cells = 12) {
  const g = new THREE.PlaneGeometry(w, h, cells, cells);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  for (let i = 0; i < pos.count; i++) {
    const [x, y] = [pos.getX(i), -pos.getY(i)];
    const p: V2 = [centre[0] + x * cos - y * sin, centre[1] + x * sin + y * cos];
    pos.setXYZ(i, ...at(p), (typeof on === 'number' ? on : on(p)) + 0.8);
    uv.setXY(i, u0 + (u1 - u0) * uv.getX(i), 1 - (v0 + (v1 - v0) * (1 - uv.getY(i))));
  }
  g.computeVertexNormals();
  return g;
}

/** A round part facing the driver. Profile points are `[radius, z]`, from the middle outwards. */
export function round(profile: V2[], centre: V2, sides = 40) {
  // Listed from the edge inwards, a spun profile faces outwards. Then turn its axis from +Y to +Z.
  const g = new THREE.LatheGeometry([...profile].reverse().map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-3), z)), sides);
  const [x, y] = at(centre);
  return g.rotateX(Math.PI / 2).translate(x, y, 0);
}

/** A thin bead through points in the picture, at one depth. */
export function bead(points: V2[], z: number, r: number, closed = false) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...at(p), z)), closed, 'centripetal');
  return new THREE.TubeGeometry(curve, points.length * 6, r, 6, closed);
}
