import * as THREE from 'three';
import type { House } from './houses';
import type { Land } from './land';
import { boxed, within, type Layout } from './layout';
import { dice, Shape, still, type V3 } from './shapes';
import { TOWN } from './towns';

/**
 * What lies past the edge of the map, for every circuit but Hanoi: more of the same town out to
 * three kilometres, thinner in the country, and hills behind it. None of it is real, but it keeps
 * to the kind of place, and to the land side of any coast.
 */
export function beyond(land: Land): House[] {
  const { layout } = land;
  const { look } = layout.circuit;
  const random = dice(1950);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const water = layout.city.water.map(boxed);
  const { walls, roofs } = TOWN[look.town];
  const houses: House[] = [];
  const HEADING = 0.4;
  const [c, s] = [Math.cos(HEADING), Math.sin(HEADING)];
  const [w, d] = [74, 58];
  const steps = Math.ceil(3400 / d);
  for (let u = -steps; u <= steps; u++) {
    for (let v = -steps; v <= steps; v++) {
      const [x, z] = [c * u * w + s * v * d, -s * u * w + c * v * d];
      const far = Math.hypot(x, z);
      if (far > 3400 || (Math.abs(x) < layout.edge && Math.abs(z) < layout.edge)) continue;
      // Built-up places gather in patches, with open ground between.
      const patch = 0.5 + 0.5 * Math.sin(x * 0.0037 + 1.3) * Math.sin(z * 0.0046 + x * 0.0012);
      if (random() > look.built * (0.45 + 0.75 * patch) || within(water, x, z)) continue;
      if (look.built > 0.6 && random() < 0.035) {
        const h = 40 + random() ** 2 * 110;
        houses.push({ x, z, w: 24 + random() * 16, d: 20 + random() * 12, h, heading: HEADING, wall: pick(walls), roof: '#8f8b83', look: random() < 0.5 ? 'glass' : 'slab' });
        continue;
      }
      for (const row of [-1, 1]) {
        const off = row * 14 + (random() - 0.5) * 4;
        houses.push({ x: x + s * off, z: z + c * off, w: 30 + random() * 30, d: 10 + random() * 6, h: 5.5 + random() ** 2 * (look.built > 0.6 ? 17 : 6), heading: HEADING, wall: pick(walls), roof: pick(roofs), look: 'slab' });
      }
    }
  }
  return houses;
}

/** Hills on the horizon, lower or missing towards the sea. */
export function addHills(parent: THREE.Object3D, layout: Layout) {
  const { look } = layout.circuit;
  if (!look.hills) return;
  const water = layout.city.water.map(boxed);
  const shape = new Shape();
  const n = 180;
  const rings = [2900, 3500, 4300, 5400, 6600];
  const height = (a: number, k: number) => {
    const [x, z] = [Math.cos(a) * rings[k], Math.sin(a) * rings[k]];
    // Looks for the sea a good way to each side, so that the hills come down to it gently.
    let dry = 0;
    for (let j = -4; j <= 4; j++) if (!within(water, Math.cos(a + j * 0.07) * 2500, Math.sin(a + j * 0.07) * 2500)) dry++;
    const rough = 0.55 + 0.25 * Math.sin(a * 3 + 0.7) + 0.2 * Math.sin(a * 7 + k * 0.9) + 0.13 * Math.sin(a * 17 + k * 2.1) + 0.07 * Math.sin(a * 41 + x * 0.002 + z * 0.0013);
    return look.hills * [0, 0.34, 0.66, 1, 0.8][k] * Math.max(0.08, rough) * (dry / 9) ** 1.5;
  };
  const near: V3 = look.ground === 'sand' ? [0.34, 0.27, 0.19] : look.ground === 'dry' ? [0.16, 0.17, 0.075] : [0.07, 0.12, 0.045];
  const at = (i: number, k: number): V3 => {
    const a = ((i % n) / n) * Math.PI * 2;
    return [Math.cos(a) * rings[k], height(a, k) - (k ? 0 : 2), Math.sin(a) * rings[k]];
  };
  const random = dice(17);
  for (let i = 0; i < n; i++) {
    for (let k = 0; k < rings.length - 1; k++) {
      const shade = 0.75 + random() * 0.4;
      shape.tint = [near[0] * shade, near[1] * shade, near[2] * shade];
      shape.quad(at(i, k), at(i + 1, k), at(i + 1, k + 1), at(i, k + 1));
    }
  }
  const mesh = still(new THREE.Mesh(shape.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), { order: -5.5 });
  mesh.receiveShadow = false;
  parent.add(mesh);
}
