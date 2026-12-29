import * as THREE from 'three';
import { textured } from './city';
import { PIT_FRONT } from './landmarks';
import { along, boxed, LEFT, PIT_DEEP, RIGHT, SIDES, sign, within, type Layout } from './layout';
import { dice, Shape, still, type Flat, type V3 } from './shapes';

/** Paving, trucks and tents behind the pits, stalls behind the stands, and lamps along the road. All of it is made up. */
export function addPaddock(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture) {
  const paint = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const [ground, things] = [new Shape(), new Shape()];
  if (layout.home) addYard(ground, things, layout);
  else addBackYard(ground, things, layout);
  addForecourts(ground, layout);
  addStalls(things, layout);
  const paving = textured(new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 0.2, polygonOffsetUnits: 1 }), grain, /* glsl */ `
    float a = texture2D(grain, place * 0.045).g, b = texture2D(grain, place * 0.013).r, c = texture2D(grain, place * 0.85).b;
    vec2 slab = abs(fract(place * 0.25) - 0.5);
    float seam = smoothstep(0.488, 0.497, max(slab.x, slab.y)) * (1.0 - smoothstep(0.2, 0.9, fwidth(place.x) + fwidth(place.y)));
    diffuseColor.rgb = vec3(0.225, 0.22, 0.208) * (0.6 + 0.35 * a + 0.3 * b + 0.22 * c) * (1.0 - 0.25 * seam);`);
  parent.add(still(new THREE.Mesh(ground.geometry(), paving), { order: -2.7 }));
  parent.add(still(new THREE.Mesh(things.geometry(), paint), { cast: true }));
  if (!layout.park) parent.add(still(new THREE.Mesh(lamps(layout).geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.3 })), { cast: true }));
}

/** The yard behind the pit building: team trucks, then rows of hospitality units. */
function addYard(ground: Shape, things: Shape, layout: Layout) {
  const [a, b] = [PIT_FRONT.from, PIT_FRONT.to];
  const long = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [ux, uz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
  const heading = Math.atan2(ux, uz);
  const at = (u: number, v: number): Flat => [a[0] + ux * u + uz * v, a[1] + uz * u - ux * v];
  ground.flat([at(-6, 20), at(long + 34, 20), at(long + 34, 92), at(18, 92), at(-6, 70)], 0);
  const random = dice(44);
  const free = (u: number, v: number, w: number, d: number) => {
    const ring = [at(u - d / 2, v - w / 2), at(u + d / 2, v - w / 2), at(u + d / 2, v + w / 2), at(u - d / 2, v + w / 2)];
    if (ring.some(([x, z]) => layout.onCourse(x, z, 5) || layout.heights.at(x, z))) return false;
    layout.heights.fill(ring, 7);
    return true;
  };
  const colours: V3[] = [[0.55, 0.56, 0.56], [0.06, 0.065, 0.075], [0.34, 0.04, 0.035], [0.05, 0.09, 0.2], [0.42, 0.43, 0.44], [0.08, 0.2, 0.17]];
  for (let u = 6; u < long; u += 6.1) {
    if (!free(u, 54, 15, 3)) continue;
    const [x, z] = at(u, 54);
    things.tint = colours[Math.floor(u / 12.2) % colours.length];
    things.box(x, 1.1, z, 13.4, 2.9, 2.55, heading);
    things.tint = [0.05, 0.05, 0.055];
    things.box(x, 0.35, z, 13, 0.8, 2.2, heading);
    const [cx, cz] = at(u, 62.4);
    things.tint = [0.5, 0.5, 0.5];
    things.box(cx, 0.5, cz, 2.3, 2.9, 2.5, heading);
  }
  for (const v of [76, 87]) {
    for (let u = 22; u < long + 20; u += 21) {
      if (!free(u, v, 8, 17)) continue;
      const [x, z] = at(u, v);
      things.tint = random() < 0.5 ? [0.52, 0.53, 0.53] : [0.11, 0.12, 0.14];
      things.box(x, 0, z, 8, 3.2, 17, heading);
      things.tint = [0.06, 0.09, 0.11];
      things.box(x, 3.2, z, 7.4, 2.6, 16.4, heading);
      things.tint = [0.55, 0.55, 0.54];
      things.box(x, 5.8, z, 8.6, 0.3, 17.6, heading);
    }
  }
}

/** The same behind the pits of every other circuit, as far back as there is room. */
function addBackYard(ground: Shape, things: Shape, layout: Layout) {
  const { pit, track } = layout;
  const front = track.half + 14.6 + PIT_DEEP;
  const [step, most] = [8, 58];
  const n = Math.floor((pit.frontTo - pit.frontFrom) / step);
  const water = layout.city.water.map(boxed);
  const at = (k: number, v: number): Flat => layout.beside(pit.frontFrom + k * step, pit.side, front + v);
  const deep = Array.from({ length: n + 1 }, (_, k) => {
    let v = 1;
    for (; v < most; v += 2) {
      const [x, z] = at(k, v + 2);
      if (layout.onCourse(x, z, 5) || (v > 2 && layout.heights.at(x, z)) || within(water, x, z)) break;
    }
    return v;
  });
  const random = dice(44);
  const colours: V3[] = [[0.55, 0.56, 0.56], [0.06, 0.065, 0.075], [0.34, 0.04, 0.035], [0.05, 0.09, 0.2], [0.42, 0.43, 0.44], [0.08, 0.2, 0.17]];
  for (let k = 0; k < n; k++) {
    const room = Math.min(deep[k], deep[k + 1]);
    if (room < 4) continue;
    ground.flat([at(k, 0), at(k + 1, 0), at(k + 1, room), at(k, room)], 0);
    const heading = track.at(pit.frontFrom + (k + 0.5) * step).heading;
    // Trucks stand with their backs to the garages, then hospitality units behind them.
    if (room > 24) {
      const [x, z] = layout.beside(pit.frontFrom + (k + 0.5) * step, pit.side, front + 15);
      things.tint = colours[Math.floor(k / 2) % colours.length];
      things.box(x, 1.1, z, 13.4, 2.9, 2.55, heading);
      things.tint = [0.05, 0.05, 0.055];
      things.box(x, 0.35, z, 13, 0.8, 2.2, heading);
    }
    if (room > 44 && k % 3 === 1) {
      const [x, z] = layout.beside(pit.frontFrom + (k + 0.5) * step, pit.side, front + 36);
      things.tint = random() < 0.5 ? [0.52, 0.53, 0.53] : [0.11, 0.12, 0.14];
      things.box(x, 0, z, 8, 3.2, 17, heading);
      things.tint = [0.06, 0.09, 0.11];
      things.box(x, 3.2, z, 7.4, 2.6, 16.4, heading);
      things.tint = [0.55, 0.55, 0.54];
      things.box(x, 5.8, z, 8.6, 0.3, 17.6, heading);
    }
    layout.heights.fill([at(k, 6), at(k + 1, 6), at(k + 1, room), at(k, room)], 5);
  }
}

/** Paves the ground between each stand and the wall, where people walk in. */
function addForecourts(ground: Shape, layout: Layout) {
  for (const stand of layout.stands) {
    const n = 24;
    const deep = stand.rows ? stand.rows * 0.82 + 7 : 30;
    let last: { near: Flat; far: Flat } | null = null;
    for (let k = 0; k <= n; k++) {
      const front = along(stand.front, k / n);
      const back = along(stand.back, k / n);
      const l = Math.hypot(back[0] - front[0], back[1] - front[1]);
      const [dx, dz] = [(back[0] - front[0]) / l, (back[1] - front[1]) / l];
      const { i, left } = layout.nearest(front[0], front[1]);
      const side = left > 0 ? LEFT : RIGHT;
      const wall = i >= 0 ? layout.reach[side][i] + 0.4 : 0;
      const room = i >= 0 ? Math.min(24, Math.abs(left) - wall) : 6;
      const here = { near: [front[0] - dx * room, front[1] - dz * room] as Flat, far: [front[0] + dx * deep, front[1] + dz * deep] as Flat };
      if (last) ground.flat([last.near, here.near, here.far, last.far], 0);
      last = here;
    }
  }
}

/** White tents with pointed roofs, in rows behind the stands. */
function addStalls(things: Shape, layout: Layout) {
  const random = dice(8);
  const water = layout.city.water.map(boxed);
  layout.stands.forEach((stand, k) => {
    const long = Math.hypot(stand.front[0][0] - stand.front[stand.front.length - 1][0], stand.front[0][1] - stand.front[stand.front.length - 1][1]);
    const count = Math.floor(long / 9);
    for (let j = 0; j < count; j++) {
      if (random() < 0.25) continue;
      const t = (j + 0.5) / count;
      const [f, b] = [along(stand.front, t), along(stand.back, t)];
      const l = Math.hypot(b[0] - f[0], b[1] - f[1]);
      const [dx, dz] = [(b[0] - f[0]) / l, (b[1] - f[1]) / l];
      const [x, z] = [f[0] + dx * 27.5, f[1] + dz * 27.5];
      if (layout.onCourse(x, z, 6) || layout.heights.busy(x + dx * 9, z + dz * 9, 3)) continue;
      const [cx, cz] = [x + dx * 9, z + dz * 9];
      if (within(water, cx, cz)) continue;
      tent(things, cx, cz, Math.atan2(dx, dz), (j + k) % 5 === 0 ? [0.5, 0.05, 0.04] : [0.6, 0.6, 0.58]);
      layout.heights.fill([[cx - 3, cz - 3], [cx + 3, cz - 3], [cx + 3, cz + 3], [cx - 3, cz + 3]], 5);
    }
  });
}

function tent(shape: Shape, x: number, z: number, heading: number, colour: V3) {
  const [c, s] = [Math.cos(heading) * 2.6, Math.sin(heading) * 2.6];
  const corner = (a: number, b: number, y: number, k = 1): V3 => [x + (c * a + s * b) * k, y, z + (c * b - s * a) * k];
  const ring = [[-1, -1], [-1, 1], [1, 1], [1, -1]];
  ring.forEach(([a, b], i) => {
    const [d, e] = ring[(i + 1) % 4];
    shape.tint = colour;
    shape.quad(corner(a, b, 2.5), corner(d, e, 2.5), corner(d, e, 3.3, 0.38), corner(a, b, 3.3, 0.38));
    shape.quad(corner(a, b, 3.3, 0.38), corner(d, e, 3.3, 0.38), corner(d, e, 5, 0.02), corner(a, b, 5, 0.02));
    shape.quad(corner(a, b, 2.2), corner(d, e, 2.2), corner(d, e, 2.5), corner(a, b, 2.5));
    shape.tint = [0.4, 0.4, 0.4];
    shape.bar(corner(a, b, 0), corner(a, b, 2.3), 0.09);
  });
}

/** Street lamps: a tapering mast with an arm out over the road. */
function lamps(layout: Layout) {
  const shape = new Shape();
  shape.tint = [0.34, 0.36, 0.38];
  if (layout.park) return shape;
  for (const side of SIDES) {
    for (let i = side === LEFT ? 0 : 9; i < layout.n; i += 18) {
      if (layout.home ? side === LEFT && (layout.atGarages(i, side) || layout.pit.wallFrom < i * layout.step) : layout.atGarages(i, side) || layout.atPits(i, side)) continue;
      const base = layout.reach[side][i] + 1.15;
      const at = (out: number, y: number): V3 => {
        const [x, z] = layout.point(i, out * sign(side));
        return [x, y, z];
      };
      if (layout.heights.at(...layout.point(i, (base + 1.6) * sign(side))) > 6) continue;
      layout.heights.mark(...layout.point(i, base * sign(side)), 10);
      shape.bar(at(base, 0), at(base, 5), 0.2);
      shape.bar(at(base, 5), at(base, 9.2), 0.14);
      shape.bar(at(base, 9.1), at(base - 2.6, 9.9), 0.1);
      shape.bar(at(base - 2.2, 9.82), at(base - 3.1, 9.98), 0.24);
      for (const out of [1, 2.6]) {
        const [x, y, z] = at(base - out, 9.6);
        layout.snags.push({ x, y, z, r: 1 });
      }
    }
  }
  return shape;
}
