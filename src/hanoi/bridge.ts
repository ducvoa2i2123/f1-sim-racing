import * as THREE from 'three';
import { textured } from './city';
import { SIDES, sign, type Layout, type Side } from './layout';
import { Shape, still, type V3 } from './shapes';

/** How far out a bank runs for each metre it is high. */
export const BANK = 1.7;
/** Metres from the wall's face to the back of it, where the bank starts. */
const WALL = 0.42;
const DECK = 0.9;

/**
 * Where a circuit crosses over itself: grass banks up to the bridge on both sides, the deck,
 * and the walls it rests on. The road, its barriers and the cars take their height from
 * `Circuit.rise`; everything else on the map is flat.
 */
export function addBridge(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture) {
  const { bridge } = layout.circuit;
  if (!bridge) return;
  const { n, step, lift, reach } = layout;
  const [banks, stone] = [new Shape(), new Shape()];
  const middle = Math.round(bridge.over / step);
  const below = Math.round(bridge.under / step);
  // How long the gap has to be depends on how the two roads cross.
  const turn = layout.heading[middle % n] - layout.heading[below % n];
  const room = Math.max(...SIDES.map((side) => reach[side][below % n])) + 0.9;
  const wide = Math.max(...SIDES.map((side) => reach[side][middle % n])) + WALL;
  const gap = Math.ceil((room / Math.abs(Math.sin(turn)) + wide * Math.abs(Math.cos(turn) / Math.sin(turn))) / step);

  const at = (i: number, side: Side, out: number, y: number): V3 => {
    const [x, z] = layout.point(i, out * sign(side));
    return [x, y, z];
  };
  for (let i = middle - Math.ceil(bridge.ramp / step) - 16; i < middle + Math.ceil(bridge.ramp / step) + 16; i++) {
    const [j, k] = [((i % n) + n) % n, (((i + 1) % n) + n) % n];
    if (lift[j] < 0.02 && lift[k] < 0.02) continue;
    const open = i >= middle - gap && i < middle + gap;
    for (const side of SIDES) {
      const [a, b] = [reach[side][j] + WALL, reach[side][k] + WALL];
      if (!open) {
        banks.quad(at(i, side, a - 0.3, lift[j]), at(i + 1, side, b - 0.3, lift[k]), at(i + 1, side, b + lift[k] * BANK, 0), at(i, side, a + lift[j] * BANK, 0));
        continue;
      }
      // The edge of the deck, with a ledge under it.
      stone.tint = [0.56, 0.56, 0.54];
      stone.quad(at(i, side, a, lift[j] - DECK), at(i + 1, side, b, lift[k] - DECK), at(i + 1, side, b, lift[k] + 0.03), at(i, side, a, lift[j] + 0.03));
      stone.quad(at(i, side, a - 0.1, lift[j]), at(i + 1, side, b - 0.1, lift[k]), at(i + 1, side, b, lift[k] + 0.03), at(i, side, a, lift[j] + 0.03));
    }
    if (!open) continue;
    stone.tint = [0.3, 0.3, 0.29];
    const [l, r] = SIDES.map((side) => [at(i, side, reach[side][j] + WALL, lift[j] - DECK), at(i + 1, side, reach[side][k] + WALL, lift[k] - DECK)]);
    stone.quad(l[0], l[1], r[1], r[0]);
  }
  // The walls at each end, and the banks' own ends beside them.
  for (const i of [middle - gap, middle + gap]) {
    const j = ((i % n) + n) % n;
    stone.tint = [0.5, 0.5, 0.48];
    const [l, r] = SIDES.map((side) => reach[side][j] + WALL);
    stone.quad(at(i, 0, l, 0), at(i, 1, r, 0), at(i, 1, r, lift[j]), at(i, 0, l, lift[j]));
    for (const side of SIDES) {
      const out = side ? r : l;
      stone.quad(at(i, side, out, 0), at(i, side, out + lift[j] * BANK, 0), at(i, side, out, lift[j]), at(i, side, out, lift[j]));
    }
  }
  const lawn = textured(new THREE.MeshLambertMaterial({ side: THREE.DoubleSide }), grain, /* glsl */ `
    float a = texture2D(grain, place * 0.05).g, b = texture2D(grain, place * 0.27).r, c = texture2D(grain, place * 1.2).b;
    diffuseColor.rgb = mix(vec3(0.05, 0.095, 0.02), vec3(0.11, 0.145, 0.042), a * 0.5 + b * 0.5) * (0.6 + 0.75 * c);`);
  parent.add(still(new THREE.Mesh(banks.geometry(), lawn), { cast: true }));
  parent.add(still(new THREE.Mesh(stone.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), { cast: true }));
}
