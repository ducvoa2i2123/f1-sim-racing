import * as THREE from 'three';
import { raise } from './city';
import { LEFT, RIGHT, type Layout, type Side } from './layout';
import { addGarages } from './pits/building';
import { START_LINE } from './road';
import { dice, inside, Shape, still, type Flat, type V3 } from './shapes';
import { picture, star } from './textures';

const WHITE: V3 = [0.58, 0.58, 0.57];
const TILE: V3 = [0.33, 0.085, 0.05];
const TIMBER: V3 = [0.24, 0.11, 0.055];
const BAMBOO: V3 = [0.27, 0.165, 0.075];

/** The two front corners of the pit building, from its real outline. */
export const PIT_FRONT = { from: [-569.8, 335.5] as Flat, to: [-351.6, 170.5] as Flat };

/** The buildings people would know the place by, and the city on the skyline. */
export function addLandmarks(parent: THREE.Object3D, layout: Layout, facade: THREE.Material) {
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const glass = new THREE.MeshStandardMaterial({ color: 0x6d8794, roughness: 0.12, metalness: 0.75, envMapIntensity: 0.8 });
  addGantry(parent, layout, plain);
  if (!layout.home) return addGarages(parent, layout, plain, glass);
  addStadium(parent, layout, plain);
  addPits(parent, plain, glass);
  addPalace(parent, layout, plain, glass);
  addSkyline(parent, facade);
}

/** Mỹ Đình National Stadium. The outline is the real one; the bowl, arches and roofs are built from it by eye. */
function addStadium(parent: THREE.Object3D, layout: Layout, plain: THREE.Material) {
  const ring = layout.city.buildings.find((b) => b.kind === 'stadium')!.points;
  const xs = ring.map((p) => p[0]);
  const zs = ring.map((p) => p[1]);
  const [cx, cz] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  const N = 128;
  /** Distance from the middle to the outline in one direction. */
  const reach = (a: number) => {
    let r = 40;
    while (r < 200 && inside(ring, cx + Math.cos(a) * r, cz + Math.sin(a) * r)) r += 0.5;
    return r;
  };
  const outer = Array.from({ length: N }, (_, i) => reach((i / N) * Math.PI * 2) - 1);
  /** The tall stands are on the east and west sides, and have the roofs. */
  const tall = (i: number) => {
    const c = Math.abs(Math.cos((i / N) * Math.PI * 2));
    return THREE.MathUtils.smoothstep(c, 0.6, 0.74);
  };
  const shape = new Shape();
  const at = (i: number, t: number, y: number): V3 => {
    const a = (i / N) * Math.PI * 2;
    const inner = 1 / (Math.abs(Math.cos(a) / 51) ** 2.6 + Math.abs(Math.sin(a) / 94) ** 2.6) ** (1 / 2.6);
    const r = inner + (outer[i % N] - inner) * t;
    return [cx + Math.cos(a) * r, y, cz + Math.sin(a) * r];
  };
  const seats: V3[] = [[0.5, 0.07, 0.05], [0.52, 0.4, 0.06], [0.07, 0.17, 0.4]];
  for (let i = 0; i < N; i++) {
    const [h, g] = [15 + 11 * tall(i), 15 + 11 * tall((i + 1) % N)];
    const strip = (t0: number, y0: number, t1: number, y1: number, z1: number) =>
      shape.quad(at(i, t0, y0), at(i, t1, y1), at(i + 1, t1, z1), at(i + 1, t0, y0));
    shape.tint = [0.5, 0.5, 0.48];
    shape.quad(at(i, 0, 0), at(i, 0, 1.6), at(i + 1, 0, 1.6), at(i + 1, 0, 0));
    shape.tint = seats[Math.floor(i / 4) % 3];
    strip(0, 1.6, 0.46, 8.5, 8.5);
    shape.tint = [0.55, 0.55, 0.53];
    shape.quad(at(i, 0.46, 8.5), at(i, 0.46, 10.6), at(i + 1, 0.46, 10.6), at(i + 1, 0.46, 8.5));
    shape.tint = seats[(Math.floor(i / 4) + 1) % 3];
    shape.quad(at(i, 0.46, 10.6), at(i, 0.94, h), at(i + 1, 0.94, g), at(i + 1, 0.46, 10.6));
    // Outside: open concrete floors with a deep shadow between them.
    for (const [y0, y1, dark] of [[0, 4.4, 1], [4.4, 5.6, 0], [5.6, 9.4, 1], [9.4, 10.6, 0], [10.6, h - 1.6, 1], [h - 1.6, h, 0]]) {
      if (y1 <= y0) continue;
      const t = dark ? 0.965 : 1;
      shape.tint = dark ? [0.1, 0.105, 0.11] : [0.6, 0.6, 0.57];
      const end = y1 === h ? g : y1 === h - 1.6 ? g - 1.6 : y1;
      const start = y0 === h - 1.6 ? g - 1.6 : y0;
      shape.quad(at(i + 1, t, start), at(i, t, y0), at(i, t, y1), at(i + 1, t, end));
      if (!dark) {
        shape.quad(at(i, 0.965, y1), at(i + 1, 0.965, end), at(i + 1, 1, end), at(i, 1, y1));
        shape.quad(at(i + 1, 0.965, start), at(i, 0.965, y0), at(i, 1, y0), at(i + 1, 1, start));
      }
    }
    shape.tint = [0.62, 0.62, 0.59];
    if (i % 2 === 0) shape.bar(at(i, 0.995, 0), at(i, 0.995, h), 1.1);
  }
  // Running track and field.
  shape.tint = [0.42, 0.11, 0.07];
  const loop = (k: number) => Array.from({ length: 48 }, (_, i): Flat => {
    const a = (i / 48) * Math.PI * 2;
    const r = k / (Math.abs(Math.cos(a) / 48) ** 2.8 + Math.abs(Math.sin(a) / 90) ** 2.8) ** (1 / 2.8);
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  });
  shape.flat(loop(1), 0.12);
  shape.tint = [0.06, 0.17, 0.03];
  shape.flat(loop(0.8), 0.2);

  // Two roofs. Each hangs from a great arch that runs the length of its stand.
  const ribs = 26;
  for (const side of [-1, 1]) {
    const row = Array.from({ length: ribs + 1 }, (_, k) => {
      const v = (k / ribs) * 2 - 1;
      const z = v * 90;
      const arch = 25 + 19 * (1 - v * v);
      const front: V3 = [cx + side * (66 - 6 * (1 - v * v)), arch, cz + z];
      const a = Math.atan2(z, side * 118);
      const r = reach(a) + 3;
      const back: V3 = [cx + Math.cos(a) * r, 26.5 + 3 * (1 - v * v), cz + Math.sin(a) * r];
      return { front, back };
    });
    const mid = (p: V3, q: V3, t: number): V3 => [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t + 5 * Math.sin(Math.PI * t), p[2] + (q[2] - p[2]) * t];
    for (let k = 0; k < ribs; k++) {
      for (let j = 0; j < 6; j++) {
        const [p, q] = [row[k], row[k + 1]];
        const [t, u] = [j / 6, (j + 1) / 6];
        shape.tint = k % 2 ? [0.52, 0.55, 0.57] : [0.57, 0.59, 0.6];
        shape.quad(mid(p.front, p.back, t), mid(p.front, p.back, u), mid(q.front, q.back, u), mid(q.front, q.back, t));
      }
      shape.tint = [0.6, 0.61, 0.62];
      const lift = (p: V3, y: number): V3 => [p[0], p[1] + y, p[2]];
      shape.bar(lift(row[k].front, 0.6), lift(row[k + 1].front, 0.6), 1.5);
      shape.bar(lift(row[k].front, 4), lift(row[k + 1].front, 4), 1);
      shape.bar(lift(row[k].front, 0.6), lift(row[k + 1].front, 4), 0.45);
      shape.bar(lift(row[k].front, 4), lift(row[k + 1].front, 0.6), 0.45);
    }
    for (const end of [row[0], row[ribs]]) shape.bar([end.front[0], 0, end.front[2]], end.front, 2.6);
  }
  parent.add(still(new THREE.Mesh(shape.geometry(), plain), { cast: true }));
}

/** A tiled roof with a concave slope and corners that turn up, as on Hanoi's old gates and temples. */
function eaves(shape: Shape, centre: V3, w: number, d: number, rise: number, heading: number, lift = 1) {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const [nx, nz] = [16, 12];
  const ridge = Math.max(0, w - d) / 2;
  const at = (i: number, j: number): V3 => {
    const [x, z] = [((i / nx) * 2 - 1) * (w / 2), ((j / nz) * 2 - 1) * (d / 2)];
    const t = Math.min(1, Math.max(Math.max(0, Math.abs(x) - ridge) / (w / 2 - ridge), Math.abs(z) / (d / 2)));
    const corner = (Math.abs(x) / (w / 2)) ** 6 * (Math.abs(z) / (d / 2)) ** 6;
    return [centre[0] + c * x + s * z, centre[1] + rise * (1 - t) ** 1.35 + lift * corner, centre[2] - s * x + c * z];
  };
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      shape.tint = (i + j) % 2 ? TILE : [TILE[0] * 0.86, TILE[1] * 0.86, TILE[2] * 0.86];
      shape.quad(at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j));
    }
  }
  shape.tint = [0.5, 0.36, 0.2];
  for (let i = 0; i < nx; i++) for (const j of [0, nz]) shape.bar(at(i, j), at(i + 1, j), 0.28);
  for (let j = 0; j < nz; j++) for (const i of [0, nx]) shape.bar(at(i, j), at(i, j + 1), 0.28);
}

export const garageTexture = () => picture(512, 256, (g, w, h) => {
  g.fillStyle = '#e4e5e4';
  g.fillRect(0, 0, w, h);
  for (let i = 0; i < 2; i++) {
    const x = i * 256;
    const back = g.createLinearGradient(0, 40, 0, h);
    back.addColorStop(0, '#0e1013');
    back.addColorStop(0.65, '#2a2e34');
    back.addColorStop(1, '#4b4f55');
    g.fillStyle = back;
    g.fillRect(x + 16, 42, 224, h);
    // Strip lights inside, and tool cabinets along the back.
    g.fillStyle = '#f7fbff';
    for (const y of [58, 74]) g.fillRect(x + 48, y, 160, 4);
    g.fillStyle = '#6b727a';
    g.fillRect(x + 40, 150, 64, 58);
    g.fillRect(x + 150, 142, 74, 66);
    g.fillStyle = '#a32019';
    g.fillRect(x + 40, 150, 64, 8);
    g.fillRect(x + 150, 142, 74, 8);
    g.fillStyle = '#2b2f35';
    g.font = "700 26px Bahnschrift, 'DIN Alternate', Barlow, sans-serif";
    g.textAlign = 'center';
  }
  g.fillStyle = '#b01f1a';
  g.fillRect(0, 0, w, 10);
});

/**
 * The pit building stands on its real outline: three floors, almost 300 m long. Its look is ours.
 * The architects took theirs from the Thăng Long citadel and Khuê Văn Các, so this has their
 * upturned tiled roofs, red timber and round window.
 */
function addPits(parent: THREE.Object3D, plain: THREE.Material, glass: THREE.Material) {
  const { from: a, to: b } = PIT_FRONT;
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  // Backwards, away from the track, is to the left of driving along the straight.
  const [vx, vz] = [uz, -ux];
  const heading = Math.atan2(ux, uz);
  const DEEP = 36;
  const at = (u: number, v: number, y: number): V3 => [a[0] + ux * u + vx * v, y, a[1] + uz * u + vz * v];
  const [shape, panes] = [new Shape(), new Shape()];
  /** A box from `u0` to `u1` along the building, `v0` to `v1` back from its front, and `y0` to `y1` up. */
  const block = (s: Shape, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number) =>
    s.box(...at((u0 + u1) / 2, (v0 + v1) / 2, y0), v1 - v0, y1 - y0, u1 - u0, heading);

  const doors = new Shape();
  const bays = 38;
  for (let k = 0; k < bays; k += 2) {
    const [p, q] = [(k / bays) * long, ((k + 2) / bays) * long];
    doors.quad(at(p, 0.9, 0), at(q, 0.9, 0), at(q, 0.9, 5), at(p, 0.9, 5));
  }
  parent.add(still(new THREE.Mesh(doors.geometry(), new THREE.MeshLambertMaterial({ map: garageTexture() }))));
  shape.tint = WHITE;
  for (let k = 0; k <= bays; k += 2) block(shape, (k / bays) * long - 0.35, (k / bays) * long + 0.35, 0, 1.2, 0, 5);
  shape.tint = [0.6, 0.6, 0.58];
  block(shape, 0, long, 1, DEEP, 0, 5);
  shape.tint = WHITE;
  for (const y of [5, 9.7]) block(shape, -0.6, long + 0.6, -1.4, DEEP + 0.6, y, y + 0.55);
  block(shape, -2, long + 2, -3.4, DEEP + 2, 14.3, 14.95);
  // A tiled edge all round a plain flat roof, with plant for the air conditioning.
  shape.tint = TILE;
  block(shape, -2.2, long + 2.2, -3.7, -2.2, 14.95, 15.45);
  block(shape, -2.2, long + 2.2, DEEP + 0.8, DEEP + 2.2, 14.95, 15.45);
  block(shape, -2.2, -0.7, -3.7, DEEP + 2.2, 14.95, 15.45);
  block(shape, long + 0.7, long + 2.2, -3.7, DEEP + 2.2, 14.95, 15.45);
  shape.tint = [0.36, 0.355, 0.34];
  block(shape, -1, long + 1, -2.4, DEEP + 1, 14.95, 15.1);
  shape.tint = [0.42, 0.43, 0.44];
  for (let u = 34; u < long - 30; u += 9) if (Math.abs(u - long / 2) > 24) block(shape, u, u + 4 + (u % 3), 20, 24, 15.1, 16.9);
  for (const y of [5.55, 10.25]) {
    block(panes, 0.6, long - 0.6, 2.4, DEEP - 0.8, y, y + 4.15);
    shape.tint = [0.75, 0.76, 0.77];
    for (let u = 0; u <= long; u += 3.6) {
      const [x, , z] = at(u, -1.25, 0);
      shape.box(x, y, z, 0.07, 1.05, 0.07, heading);
    }
    shape.bar(at(-0.4, -1.25, y + 1.05), at(long + 0.4, -1.25, y + 1.05), 0.09);
    shape.bar(at(-0.4, -1.25, y + 0.55), at(long + 0.4, -1.25, y + 0.55), 0.04);
    // Slats of bamboo colour in front of the glass, in groups.
    shape.tint = BAMBOO;
    for (let u = 1; u < long; u += 0.62) if (Math.sin(u * 0.11 + y) > -0.15) block(shape, u, u + 0.16, 1.9, 2.15, y, y + 4.15);
  }
  shape.tint = WHITE;
  for (let u = 0; u <= long; u += long / 19) block(shape, u - 0.22, u + 0.22, -1.3, -0.9, 5.4, 14.4);

  // A pavilion at each end and a larger one in the middle.
  for (const [u, w, big] of [[13, 22, 0], [long / 2, 34, 1], [long - 13, 22, 0]]) {
    const y = 15.3;
    const mid = at(u, 9, y);
    const body = big ? 6.4 : 3.6;
    shape.tint = TIMBER;
    shape.box(...mid, 13, body, w - 7, heading);
    const turn = heading + Math.PI / 2;
    eaves(shape, [mid[0], y + body - 0.2, mid[2]], w, 20, 4.4, turn, 1.5);
    if (!big) continue;
    shape.tint = TIMBER;
    shape.box(mid[0], y + body + 1.6, mid[2], 8, 4.2, 13, heading);
    eaves(shape, [mid[0], y + body + 5.6, mid[2]], 21, 14, 4.2, turn, 1.4);
    roundWindow(shape, (d, up) => at(u + d, 2.42, y + 3.1 + up), 2.3);
    for (const d of [-9, 9]) roundWindow(shape, (e, up) => at(u + d + e, 2.42, y + 3.1 + up), 1.5);
  }
  parent.add(still(new THREE.Mesh(shape.geometry(), plain), { cast: true }));
  parent.add(still(new THREE.Mesh(panes.geometry(), glass), { cast: true }));
}

/** Khuê Văn Các's window: a circle with bars running out from it like rays. */
function roundWindow(shape: Shape, at: (along: number, up: number) => V3, r: number) {
  const n = 28;
  shape.tint = [0.78, 0.6, 0.2];
  const spot = (k: number, d: number) => at(Math.cos((k / n) * Math.PI * 2) * d, Math.sin((k / n) * Math.PI * 2) * d);
  for (let k = 0; k < n; k++) shape.bar(spot(k, r), spot(k + 1, r), 0.2);
  for (let k = 0; k < n; k++) shape.bar(spot(k, 0.42 * r), spot(k + 1, 0.42 * r), 0.1);
  for (let k = 0; k < n; k += 2) shape.bar(spot(k, 0.42 * r), spot(k, r), 0.09);
}

/** The Vietnam-China Friendship Palace, a great round hall beside the long straight. Its outline and height are real. */
function addPalace(parent: THREE.Object3D, layout: Layout, plain: THREE.Material, glass: THREE.Material) {
  const b = layout.city.buildings.find((o) => o.name === 'Cung hữu nghị Việt Trung');
  if (!b || !layout.buildings.includes(b)) return;
  const xs = b.points.map((p) => p[0]);
  const zs = b.points.map((p) => p[1]);
  const [cx, cz] = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2];
  const R = (Math.max(...xs) - Math.min(...xs)) / 2;
  const [shape, panes] = [new Shape(), new Shape()];
  const n = 72;
  const at = (i: number, r: number, y: number): V3 => [cx + Math.cos((i / n) * Math.PI * 2) * r, y, cz + Math.sin((i / n) * Math.PI * 2) * r];
  const drum = (s: Shape, r0: number, y0: number, r1: number, y1: number) => {
    for (let i = 0; i < n; i++) s.quad(at(i + 1, r0, y0), at(i, r0, y0), at(i, r1, y1), at(i + 1, r1, y1));
  };
  shape.tint = [0.62, 0.6, 0.55];
  drum(shape, R, 0, R, 1.6);
  drum(shape, R, 1.6, R * 0.86, 1.65);
  drum(panes, R * 0.86, 1.6, R * 0.86, 13);
  shape.tint = [0.58, 0.565, 0.52];
  drum(shape, R * 0.96, 13, R * 1.02, 15.6);
  drum(shape, R * 1.02, 15.6, R * 0.76, 16.4);
  drum(shape, R * 0.76, 16.4, R * 0.76, 19);
  // Petals round the top, like an open lotus, then a shallow dome.
  for (let i = 0; i < n; i += 3) {
    shape.quad(at(i + 3, R * 0.98, 15.6), at(i, R * 0.98, 15.6), at(i + 1.5, R * 1.05, 18), at(i + 1.5, R * 1.05, 18));
  }
  shape.tint = [0.52, 0.55, 0.57];
  const dome: [number, number][] = [[0.76, 19], [0.62, 21.4], [0.42, 23.4], [0.2, 24.6], [0.001, 25]];
  for (let k = 0; k < dome.length - 1; k++) drum(shape, R * dome[k][0], dome[k][1], R * dome[k + 1][0], dome[k + 1][1]);
  shape.tint = [0.58, 0.565, 0.52];
  drum(shape, R * 0.96, 13, R * 0.86, 13.01);
  for (let i = 0; i < n; i += 3) shape.bar(at(i, R * 0.94, 1.6), at(i, R * 0.94, 13.2), 1);
  parent.add(still(new THREE.Mesh(shape.geometry(), plain), { cast: true }));
  parent.add(still(new THREE.Mesh(panes.geometry(), glass)));
}

/** The place and the country, in the flag's colours. */
const bannerTexture = ({ entry, look: { flag } }: Layout['circuit'], home: boolean) => picture(1024, 128, (g, w, h) => {
  if (!home) {
    const pale = (c: string) => new THREE.Color(c).getHSL({ h: 0, s: 0, l: 0 }).l > 0.8;
    const paper = flag.colours.find((c) => !pale(c)) ?? flag.tint ?? '#15151e';
    g.fillStyle = paper;
    g.fillRect(0, 0, w, h);
    g.fillStyle = new THREE.Color(paper).getHSL({ h: 0, s: 0, l: 0 }).l > 0.6 ? '#15151e' : '#ffffff';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const words = entry.place === entry.country ? entry.place : `${entry.place}  ·  ${entry.country}`;
    g.font = "700 84px Bahnschrift, 'Segoe UI', Barlow, sans-serif";
    const size = Math.min(84, (84 * (w - 80)) / g.measureText(words.toUpperCase()).width);
    g.font = `700 ${size}px Bahnschrift, 'Segoe UI', Barlow, sans-serif`;
    g.fillText(words.toUpperCase(), w / 2, h * 0.54);
    return;
  }
  g.fillStyle = '#c51f1a';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#ffdd1a';
  g.font = "700 84px Bahnschrift, 'Segoe UI', Barlow, sans-serif";
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('HÀ NỘI', w * 0.27, h * 0.54);
  g.fillText('VIỆT NAM', w * 0.73, h * 0.54);
  star(g, w / 2, h / 2 + 3, 44);
});

/** How many of the five start lights are lit, from the left as the drivers see them. Set by `rivals.ts` every frame. */
export const startLamps = { value: 0 };

/** Four round lamps in each of the five boxes. `aMore` is which box. */
function addLamps(at: (left: number, y: number, on?: number) => V3) {
  const lamps = new Shape(1);
  // Each picture is larger than its lamp, to leave room for the glow round it.
  const r = 0.42;
  for (let k = 0; k < 5; k++) for (const y of [5.75, 6.35]) for (const side of [-0.15, 0.15]) {
    const c = 2.6 - k * 1.3 + side;
    lamps.quad(at(c + r, y - r, -0.78), at(c - r, y - r, -0.78), at(c - r, y + r, -0.78), at(c + r, y + r, -0.78), [-1, -1, 1, 1], [k]);
  }
  return lamps;
}

/** Dark red glass that glows when its light is on, with a halo that adds to whatever is behind it. */
function lampMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    premultipliedAlpha: true,
    toneMapped: false,
    uniforms: { lit: startLamps },
    vertexShader: 'attribute float aMore; varying vec3 vLamp; void main() { vLamp = vec3(uv, aMore); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: /* glsl */ `
      uniform float lit;
      varying vec3 vLamp;
      void main() {
        float r = length(vLamp.xy) / 0.3, w = max(fwidth(r), 0.02);
        float glass = 1.0 - smoothstep(1.0 - w, 1.0 + w, r);
        float on = step(vLamp.z + 0.5, lit);
        // Small round lenses across the lamp, as LEDs have.
        vec2 cell = fract(vLamp.xy * 16.0) - 0.5;
        float dots = mix(1.0 - smoothstep(0.2, 0.5, length(cell)), 0.6, smoothstep(0.2, 0.7, fwidth(vLamp.x) * 16.0));
        vec3 off = vec3(0.13, 0.02, 0.02) * (0.6 + 0.4 * dots);
        vec3 hot = mix(vec3(1.0, 0.08, 0.05), vec3(1.0, 0.5, 0.42), dots * 0.75);
        float halo = on * pow(max(0.0, 1.0 - length(vLamp.xy)), 2.2) * 0.75;
        gl_FragColor = vec4(mix(off, hot, on) * glass + vec3(1.0, 0.07, 0.04) * halo * (1.0 - glass), glass);
      }`,
  });
}

/** The frame over the start line, with its five boxes of lights. */
function addGantry(parent: THREE.Object3D, layout: Layout, plain: THREE.Material) {
  const i = Math.round((START_LINE + 11) / layout.step);
  const h = layout.heading[i];
  const end = (side: Side) => (side === layout.pit.side ? layout.pit.wall + 0.25 : layout.reach[side][i] + 0.8);
  const [l, r] = [end(LEFT), -end(RIGHT)];
  const at = (left: number, y: number, on = 0): V3 => {
    const [x, z] = layout.point(i, left);
    return [x + Math.sin(h) * on, y, z + Math.cos(h) * on];
  };
  const shape = new Shape();
  shape.tint = [0.16, 0.17, 0.19];
  for (const left of [l, r]) for (const on of [-0.45, 0.45]) shape.bar(at(left, 0, on), at(left, 8.6, on), 0.26);
  for (const y of [6.7, 8.5]) for (const on of [-0.45, 0.45]) shape.bar(at(l, y, on), at(r, y, on), 0.2);
  for (let k = 0; k < 10; k++) {
    const [p, q] = [l + ((r - l) * k) / 10, l + ((r - l) * (k + 1)) / 10];
    for (const on of [-0.45, 0.45]) shape.bar(at(p, k % 2 ? 8.5 : 6.7, on), at(q, k % 2 ? 6.7 : 8.5, on), 0.1);
  }
  shape.tint = [0.02, 0.02, 0.022];
  for (let k = 0; k < 5; k++) shape.box(...at(2.6 - k * 1.3, 5.45, -0.6), 0.7, 1.35, 0.3, h);
  parent.add(still(new THREE.Mesh(shape.geometry(), plain), { cast: true }));
  parent.add(still(new THREE.Mesh(addLamps(at).geometry(), lampMaterial()), { order: 2 }));
  const banner = new Shape();
  banner.quad(at(l - 0.3, 6.7, -0.58), at(r + 0.3, 6.7, -0.58), at(r + 0.3, 8.5, -0.58), at(l - 0.3, 8.5, -0.58));
  banner.quad(at(r + 0.3, 6.7, 0.58), at(l - 0.3, 6.7, 0.58), at(l - 0.3, 8.5, 0.58), at(r + 0.3, 8.5, 0.58));
  parent.add(still(new THREE.Mesh(banner.geometry(), new THREE.MeshLambertMaterial({ map: bannerTexture(layout.circuit, layout.home) }))));
}

/** The Keangnam towers, just past the edge of the map. Their place and heights are set from memory. */
function addSkyline(parent: THREE.Object3D, facade: THREE.Material) {
  const shape = new Shape(2);
  const tops = new Shape();
  const random = dice(72);
  const block = (x: number, z: number, w: number, d: number, h: number, turn: number, look: 'slab' | 'glass' | 'house') => {
    const [c, s] = [Math.cos(turn), Math.sin(turn)];
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]): Flat => [x + (c * a * w + s * b * d) / 2, z + (c * b * d - s * a * w) / 2]);
    raise(shape, ring, h, look, random);
    tops.tint = [0.45, 0.45, 0.43];
    tops.flat(ring, h);
  };
  // Keangnam Landmark 72 and its two shorter neighbours stand 1.8 km east of the start line.
  shape.tint = [0.75, 0.86, 0.95];
  const [x, z] = [1825, -61];
  block(x, z, 62, 44, 262, 0.5, 'glass');
  block(x - 4, z + 2, 50, 38, 318, 0.5, 'glass');
  block(x - 8, z + 4, 34, 30, 346, 0.5, 'glass');
  shape.tint = [0.8, 0.8, 0.78];
  block(x - 110, z + 95, 34, 34, 212, 0.5, 'slab');
  block(x - 30, z + 150, 34, 34, 212, 0.5, 'slab');
  parent.add(still(new THREE.Mesh(shape.geometry(), facade)));
  parent.add(still(new THREE.Mesh(tops.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true }))));
}

