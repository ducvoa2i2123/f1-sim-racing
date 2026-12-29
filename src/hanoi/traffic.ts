import * as THREE from 'three';
import type { Land, Parked } from './land';
import type { Layout } from './layout';
import { dice, PLACE_SHADOW, Shape, type Flat, type V3 } from './shapes';

type Kind = Parked['kind'];
const DARK: V3 = [0.02, 0.024, 0.03];
const PAINT = ['#d9d9d6', '#c9c9c6', '#17181b', '#5a5d62', '#8d1a16', '#1d3a6e', '#8e8a7d', '#e6e4de', '#2f5d4a', '#b7a15f'];

/** Parked vehicles, and slow traffic on the streets that stay open. Returns a job that moves the traffic. */
export function addTraffic(parent: THREE.Object3D, land: Land) {
  const shapes: Record<Kind | 'rider', THREE.BufferGeometry> = { car: car(1), van: van(), bus: bus(), scooter: scooter(false), rider: scooter(true) };
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.12 });
  const random = dice(88);
  const colour = new THREE.Color();
  const [at, turn, size, place, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  const tint = (kind: Kind | 'rider') => colour.set(kind === 'bus' ? ['#c9a227', '#d8d6d0', '#b3261e'][Math.floor(random() * 3)] : PAINT[Math.floor(random() * PAINT.length)]);

  const squares = new Map<string, Parked[]>();
  for (const p of land.parked) {
    const key = `${p.kind},${Math.floor(p.x / 420)},${Math.floor(p.z / 420)}`;
    const list = squares.get(key);
    if (list) list.push(p);
    else squares.set(key, [p]);
  }
  for (const list of squares.values()) {
    const mesh = new THREE.InstancedMesh(shapes[list[0].kind], paint, list.length);
    list.forEach((p, i) => {
      mesh.setMatrixAt(i, at.compose(place.set(p.x, 0, p.z), turn.setFromAxisAngle(up, p.heading), size));
      mesh.setColorAt(i, tint(p.kind));
    });
    mesh.castShadow = mesh.receiveShadow = true;
    mesh.layers.enable(PLACE_SHADOW);
    mesh.matrixAutoUpdate = false;
    mesh.userData.far = list[0].kind === 'scooter' ? 420 : 800;
    parent.add(mesh);
  }

  const movers = drive(land.layout, random);
  const fleets = (['car', 'rider', 'bus', 'van'] as const).map((kind) => {
    const list = movers.filter((m) => m.kind === kind);
    const mesh = new THREE.InstancedMesh(shapes[kind], paint, Math.max(1, list.length));
    mesh.count = list.length;
    list.forEach((_, i) => mesh.setColorAt(i, tint(kind)));
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.receiveShadow = true;
    mesh.frustumCulled = false;
    parent.add(mesh);
    return { mesh, list };
  });
  return (time: number) => {
    for (const { mesh, list } of fleets) {
      const to = mesh.instanceMatrix.array;
      for (let i = 0; i < list.length; i++) {
        const m = list[i];
        const { route } = m;
        const d = (m.start + time * m.speed) % route.long;
        // The clock runs forward, so the search only ever has to go on from the last piece, or start again.
        if (route.at[m.piece] > d) m.piece = 0;
        while (route.at[m.piece + 1] < d) m.piece++;
        const k = m.piece;
        const [ax, az, bx, bz] = [route.x[k], route.z[k], route.x[k + 1], route.z[k + 1]];
        const long = route.at[k + 1] - route.at[k];
        const t = (d - route.at[k]) / long;
        const [dx, dz] = [(bx - ax) / long, (bz - az) / long];
        // Grows in at the start of its street and shrinks away at the end, out of the cameras' way.
        const s = Math.min(1, d / 5, (route.long - d) / 5);
        const o = i * 16;
        to[o] = dz * s;
        to[o + 2] = -dx * s;
        to[o + 5] = s;
        to[o + 8] = dx * s;
        to[o + 10] = dz * s;
        // Keep to the right, as everyone in Vietnam does (more or less), or to the left where that is the rule.
        to[o + 12] = ax + (bx - ax) * t - dz * m.lane;
        to[o + 14] = az + (bz - az) * t + dx * m.lane;
        to[o + 15] = 1;
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  };
}

interface Route {
  x: number[];
  z: number[];
  at: number[];
  long: number;
  width: number;
  /** Metres from its middle to the circuit. */
  away: number;
}
interface Mover {
  route: Route;
  kind: 'car' | 'rider' | 'bus' | 'van';
  start: number;
  speed: number;
  lane: number;
  piece: number;
}

/** Joins the map's short pieces of street into long routes that keep clear of the circuit, and puts traffic on them. */
function drive(layout: Layout, random: () => number) {
  const roads = layout.city.roads.filter((r) => r.width > 6.5 && !r.race);
  const { left } = layout.circuit.look;
  const name = ([x, z]: Flat) => `${Math.round(x)},${Math.round(z)}`;
  const starts = new Map<string, number[]>();
  roads.forEach((r, k) => {
    const key = name(r.points[0]);
    starts.set(key, [...(starts.get(key) ?? []), k]);
  });
  const used = new Set<number>();
  const routes: Route[] = [];
  const finish = (points: Flat[], width: number) => {
    if (points.length < 2) return;
    const at = [0];
    for (let i = 1; i < points.length; i++) at.push(at[i - 1] + Math.max(0.01, Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1])));
    const long = at[at.length - 1];
    if (long < 90) return;
    const mid = points[points.length >> 1];
    const near = layout.nearest(...mid);
    routes.push({ x: points.map((p) => p[0]), z: points.map((p) => p[1]), at, long, width, away: near.i < 0 ? Math.hypot(mid[0], mid[1]) : near.away });
  };
  roads.forEach((_, first) => {
    if (used.has(first)) return;
    let k: number | undefined = first;
    let path: Flat[] = [];
    let width = roads[first].width;
    while (k !== undefined && !used.has(k)) {
      used.add(k);
      const { points } = roads[k];
      width = Math.min(width, roads[k].width);
      for (let i = path.length ? 1 : 0; i < points.length; i++) {
        // Step along long pieces, so a street that dips on to the circuit is cut there and not further on.
        const from = path[path.length - 1] ?? points[i];
        const n = Math.max(1, Math.ceil(Math.hypot(points[i][0] - from[0], points[i][1] - from[1]) / 12));
        for (let j = 1; j <= n; j++) {
          const p: Flat = [from[0] + ((points[i][0] - from[0]) * j) / n, from[1] + ((points[i][1] - from[1]) * j) / n];
          if (layout.onCourse(p[0], p[1], 7 + width / 2) || layout.heights.at(p[0], p[1])) {
            finish(path, width);
            path = [];
          } else path.push(p);
        }
      }
      // Go on along whichever street leads straightest on.
      const end = points[points.length - 1];
      const before = points[points.length - 2];
      const heading = Math.atan2(end[0] - before[0], end[1] - before[1]);
      let best: number | undefined;
      let least = 0.7;
      for (const next of starts.get(name(end)) ?? []) {
        if (used.has(next)) continue;
        const [p, q] = roads[next].points;
        const bend = Math.atan2(q[0] - p[0], q[1] - p[1]) - heading;
        const off = Math.abs(Math.atan2(Math.sin(bend), Math.cos(bend)));
        if (off < least) [least, best] = [off, next];
      }
      k = best;
    }
    finish(path, width);
  });

  routes.sort((a, b) => a.away - b.away);
  const movers: Mover[] = [];
  for (const route of routes) {
    if (movers.length > 520) break;
    const lanes = route.width > 10 ? [route.width / 2 - 1.8, route.width / 2 - 5] : [route.width / 4];
    for (const lane of lanes) {
      const speed = 8.5 + random() * 3;
      for (let d = random() * 20; d < route.long; d += 11 + random() * 34) {
        const roll = random();
        const kind = roll < (layout.home ? 0.6 : 0.05) ? 'rider' : roll < 0.9 ? 'car' : roll < 0.95 ? 'van' : 'bus';
        // Everyone in a lane goes at one speed, so nobody runs into anyone.
        movers.push({ route, kind, start: d, speed, lane: (lane + (kind === 'rider' ? (random() - 0.2) * 1.6 : 0)) * (left ? -1 : 1), piece: 0 });
      }
    }
  }
  return movers;
}

/** A small saloon: an outline seen from the side, narrower at the roof, with dark glass and wheels. */
function car(long: number) {
  const s = new Shape();
  const side: [number, number][] = [[-2.12, 0.32], [-2.16, 0.78], [-1.72, 0.96], [-1.05, 1.42], [0.4, 1.44], [1.15, 0.98], [2.02, 0.82], [2.16, 0.55], [2.1, 0.3]];
  const half = (y: number) => (y > 1.2 ? 0.64 : 0.87);
  const p = (k: number, m: number): V3 => [m * half(side[k][1]), side[k][1], side[k][0] * long];
  for (let k = 0; k < side.length - 1; k++) {
    s.tint = k === 2 || k === 4 ? DARK : [1, 1, 1];
    s.quad(p(k, 1), p(k, -1), p(k + 1, -1), p(k + 1, 1));
  }
  for (const m of [-1, 1]) {
    const face = (a: V3, b: V3, c: V3, d: V3) => (m > 0 ? s.quad(a, b, c, d) : s.quad(d, c, b, a));
    s.tint = [1, 1, 1];
    face(p(8, m), p(0, m), p(1, m), p(7, m));
    face(p(7, m), p(1, m), p(2, m), p(6, m));
    s.tint = DARK;
    face(p(5, m), p(2, m), p(3, m), p(4, m));
  }
  wheels(s, 0.9, [-1.32 * long, 1.36 * long], 0.33);
  return s.geometry();
}

function wheels(s: Shape, x: number, along: number[], r: number) {
  s.tint = DARK;
  const n = 8;
  for (const z of along) {
    for (const m of [-1, 1]) {
      const at = (k: number, out: number): V3 => [m * (x - out), r + Math.sin((k / n) * 6.2832) * r, z + Math.cos((k / n) * 6.2832) * r];
      for (let k = 0; k < n; k += 2) (m > 0 ? s.quad(at(0, 0), at(k, 0), at(k + 1, 0), at(k + 2, 0)) : s.quad(at(k + 2, 0), at(k + 1, 0), at(k, 0), at(0, 0)));
      for (let k = 0; k < n; k++) (m > 0 ? s.quad(at(k + 1, 0), at(k, 0), at(k, 0.2), at(k + 1, 0.2)) : s.quad(at(k, 0), at(k + 1, 0), at(k + 1, 0.2), at(k, 0.2)));
    }
  }
}

function van() {
  const s = new Shape();
  s.tint = [1, 1, 1];
  s.box(0, 0.35, -0.5, 1.9, 2, 4);
  s.box(0, 0.35, 2, 1.86, 0.95, 1.2);
  s.tint = DARK;
  s.box(0, 1.3, 1.85, 1.78, 0.75, 0.8);
  s.box(0, 1.35, 0.4, 1.93, 0.6, 1.4);
  wheels(s, 0.97, [-1.7, 1.75], 0.36);
  return s.geometry();
}

function bus() {
  const s = new Shape();
  s.tint = [1, 1, 1];
  s.box(0, 0.4, 0, 2.5, 2.7, 10.4);
  s.tint = DARK;
  s.box(0, 1.45, 0.1, 2.54, 1, 9.8);
  s.box(0, 1.2, 0.1, 2.2, 1.45, 10.46);
  wheels(s, 1.27, [-3.3, 3.5], 0.48);
  return s.geometry();
}

/** A scooter, with or without someone on it. */
function scooter(ridden: boolean) {
  const s = new Shape();
  wheels(s, 0.06, [-0.62, 0.62], 0.27);
  s.tint = [1, 1, 1];
  s.box(0, 0.32, -0.36, 0.3, 0.42, 0.78);
  s.box(0, 0.28, 0.16, 0.26, 0.1, 0.42);
  s.box(0, 0.34, 0.46, 0.34, 0.62, 0.14);
  s.tint = DARK;
  s.box(0, 0.74, -0.34, 0.27, 0.09, 0.74);
  s.box(0, 0.98, 0.42, 0.62, 0.06, 0.06);
  if (ridden) {
    s.tint = [0.16, 0.17, 0.2];
    s.box(0, 0.5, 0.02, 0.4, 0.36, 0.46);
    s.tint = [0.85, 0.85, 0.85];
    s.box(0, 0.82, -0.2, 0.42, 0.58, 0.26);
    s.box(0, 1.16, 0.1, 0.5, 0.1, 0.5);
    s.tint = [1, 0.95, 0.9];
    s.box(0, 1.42, -0.14, 0.24, 0.27, 0.26);
  }
  return s.geometry();
}
