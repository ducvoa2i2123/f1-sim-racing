import * as THREE from 'three';
import type { V2, V3 } from '../car/frame';
import { loft, smooth2, turned } from '../car/geo';
import { REAR_WHEEL, TYRE_RADIUS } from '../car/parts/wheels';
import type { Compound, Tread } from './compounds';
import { sidewallTexture, treadMaps } from './textures';
import { setUsed, treadMaterial, type Used } from './tread';

const HALF = REAR_WHEEL.half;
const GROOVE_DEPTH = 0.0042;

/** Half of the tyre's outline, from the centre of the tread to the bead: `[radius, x / half width]`. */
const TREAD_EDGE: V2[] = [[0.35, 0], [0.3498, 0.35], [0.3488, 0.62], [0.3455, 0.82], [0.3385, 0.945]];
const SIDEWALL: V2[] = [[0.3385, 0.945], [0.326, 0.995], [0.306, 1.01], [0.28, 0.995], [0.256, 0.955], [0.24, 0.9], [0.235, 0.86]];

/**
 * Spins an outline about the X axis. Normals come from the outline itself, so
 * neighbouring pieces shade as one surface. `sink` cuts into it, for grooves, and is kept
 * as `aSink` so that the grooves can wear away.
 */
function revolve(outline: V2[], around: number, sink?: (u: number, v: number) => number) {
  const n = outline.length;
  const length = [0];
  for (let j = 1; j < n; j++) length[j] = length[j - 1] + Math.hypot(outline[j][0] - outline[j - 1][0], outline[j][1] - outline[j - 1][1]);
  const pos: number[] = [];
  const nrm: number[] = [];
  const uv: number[] = [];
  const sunk: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= around; i++) {
    const u = i / around;
    const [c, s] = [Math.cos(u * Math.PI * 2), Math.sin(u * Math.PI * 2)];
    for (let j = 0; j < n; j++) {
      const [a, b] = [outline[Math.max(0, j - 1)], outline[Math.min(n - 1, j + 1)]];
      const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const [nr, nx] = [(b[1] - a[1]) / l, -(b[0] - a[0]) / l];
      const v = length[j] / length[n - 1];
      const d = sink ? sink(u, v) : 0;
      const r = outline[j][0] - nr * d;
      pos.push(outline[j][1] - nx * d, s * r, c * r);
      nrm.push(nx, s * nr, c * nr);
      uv.push(u, v);
      sunk.push(d);
      if (i < around && j < n - 1) {
        const k = i * n + j;
        idx.push(k, k + 1, k + n, k + 1, k + n + 1, k + n);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (sink) g.setAttribute('aSink', new THREE.Float32BufferAttribute(sunk, 1));
  g.setIndex(idx);
  return g;
}

/** Lays the texture flat against the side of the tyre, upright as seen from outside. */
function projectFromSide(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, 0.5 - p.getZ(i) / TYRE_RADIUS / 2, 0.5 + p.getY(i) / TYRE_RADIUS / 2);
  return g;
}

const scaled = (o: V2[], per: number): V2[] => smooth2(o.map(([r, x]) => [r, x * HALF]), per);
const flipped = (o: V2[]): V2[] => o.map(([r, x]): V2 => [r, -x]).reverse();

const rubber = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial({ roughness: 0.62, metalness: 0, ...o });

/** Tread shapes are shared: the three slicks differ only in their sidewalls and in how used they are. */
const treads = new Map<Tread, THREE.BufferGeometry>();
function treadMesh(tread: Tread) {
  let g = treads.get(tread);
  if (!g) {
    const slick = tread === 'slick';
    const half = scaled(TREAD_EDGE, slick ? 6 : 20);
    const outline = [...flipped(half), ...half.slice(1)];
    const maps = slick ? null : treadMaps(tread);
    g = revolve(outline, slick ? 256 : 1440, (u, v) => (maps ? (1 - maps.height(u, v)) * GROOVE_DEPTH : 0));
    treads.set(tread, g);
  }
  return new THREE.Mesh(g, treadMaterial(tread));
}

let shared: THREE.Group | undefined;
/** Inner sidewall and wheel, the same for every compound. */
function wheel() {
  if (shared) return shared.clone();
  shared = new THREE.Group();
  shared.add(new THREE.Mesh(revolve(flipped(scaled(SIDEWALL, 6)), 192), rubber({ color: 0x1b1c1e })));

  const gloss = new THREE.MeshPhysicalMaterial({ color: 0x131417, metalness: 0.5, roughness: 0.34, clearcoat: 1, clearcoatRoughness: 0.16, side: THREE.DoubleSide });
  const satin = new THREE.MeshPhysicalMaterial({ color: 0x2b2d32, metalness: 0.6, roughness: 0.36, clearcoat: 0.6, clearcoatRoughness: 0.2, side: THREE.DoubleSide });
  const barrel: V2[] = [[0.236, -0.86], [0.226, -0.78], [0.216, -0.6], [0.214, 0], [0.216, 0.52], [0.222, 0.7], [0.23, 0.8], [0.2375, 0.86], [0.24, 0.89], [0.236, 0.905]];
  shared.add(new THREE.Mesh(revolve(scaled(barrel, 5), 160), gloss));

  // Six pairs of spokes. Each pair meets at the hub and spreads towards the rim.
  const spoke = (angle: number, spread: number) => {
    const sections = [[0.034, 0.036, 0.34, 0.016], [0.07, 0.036, 0.44, 0.0165], [0.13, 0.034, 0.76, 0.0135], [0.185, 0.03, 0.97, 0.012], [0.213, 0.026, 1.03, 0.017]].map(([r, x, out, w]): V3[] => {
      const a = angle + spread * out;
      const depth = 0.012 + 0.03 * Math.max(0, 0.1 - r);
      return Array.from({ length: 16 }, (_, k): V3 => {
        const t = (k / 16) * Math.PI * 2;
        const side = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.55 * w;
        return [x + Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.7 * depth, Math.sin(a) * r + Math.cos(a) * side, Math.cos(a) * r - Math.sin(a) * side];
      });
    });
    return loft(sections, { per: 6 });
  };
  for (let i = 0; i < 6; i++) {
    for (const s of [-1, 1]) shared.add(new THREE.Mesh(spoke((i / 6) * Math.PI * 2 + 0.3, s * 0.235), satin));
  }
  // The step inside the rim that the spokes land on.
  shared.add(new THREE.Mesh(revolve([[0.216, -0.012], [0.2095, -0.004], [0.2085, 0.012], [0.2085, 0.036], [0.21, 0.046], [0.2165, 0.054]], 160), satin));
  shared.add(new THREE.Mesh(turned([[0.03, 0.066], [0.046, 0.062], [0.056, 0.045], [0.06, 0.02], [0.06, -0.05]], [0, 0, 0], 48), satin));

  const nut = new THREE.MeshStandardMaterial({ color: 0xd9cfa6, metalness: 1, roughness: 0.28, side: THREE.DoubleSide });
  shared.add(new THREE.Mesh(turned([[0.019, 0.05], [0.0195, 0.094], [0.022, 0.098], [0.027, 0.096], [0.034, 0.072], [0.036, 0.058]], [0, 0, 0], 48), nut));
  const dark = new THREE.MeshStandardMaterial({ color: 0x0a0b0d, roughness: 0.7, side: THREE.DoubleSide });
  shared.add(new THREE.Mesh(turned([[0, 0.054], [0.0195, 0.054]], [0, 0, 0], 32), dark));
  // Brake drum behind the spokes.
  shared.add(new THREE.Mesh(turned([[0, -0.03], [0.15, -0.032], [0.165, -0.045], [0.17, -0.12]], [0, 0, 0], 64), dark));
  return shared.clone();
}

/** A tyre on its wheel, centred on the origin, with its outer face towards +X. */
export function buildTyre(compound: Compound) {
  const group = new THREE.Group();
  group.name = compound.id;
  const side = projectFromSide(revolve(scaled(SIDEWALL, 8), 192));
  const paint = sidewallTexture(compound.colour, TYRE_RADIUS);
  // Half the colour is fixed and half takes the light, so red stays red at any angle.
  const face = rubber({ map: paint, color: 0x9a9a9a, emissiveMap: paint, emissive: 0xffffff, emissiveIntensity: 0.5 });
  group.add(treadMesh(compound.tread), new THREE.Mesh(side, face), wheel());
  return group;
}

/** Makes a tyre from `buildTyre` look as used as it is. */
export const wearTyre = (tyre: THREE.Group, used: Used) => setUsed((tyre.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial, used);
