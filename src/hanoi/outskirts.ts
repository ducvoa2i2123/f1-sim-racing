import * as THREE from 'three';
import type { House } from './houses';
import { plot, type Land } from './land';
import { dice } from './shapes';

const WALLS = ['#e8c987', '#dcb469', '#efe3c4', '#e9e6dc', '#d9d5c8', '#c3d3cd', '#b9cbd8', '#e3b9a2', '#cfd8b4', '#d8c1a0', '#c9c6be', '#d99f6c', '#a9bfae', '#b7b2a6', '#f0ece2'];
const ROOFS = ['#8b8880', '#96928a', '#7d7a73', '#a09c92', '#8c3a2c', '#9a4633', '#3f6a8e', '#4f7d68', '#7d8589', '#8b8880'];
const TOWERS = ['#d9d6cd', '#cfcabd', '#c9b79a', '#b9c3c9', '#ddd8cc', '#c2ab8c'];
/** The way most lanes here run, so the made-up blocks line up with the real streets. */
const HEADING = 0.93;
const BLOCK = { w: 59, d: 48 };
const EDGE = 1400;

/**
 * The rest of the city: blocks of narrow houses on ground the map leaves empty, then
 * the same out to three and a half kilometres, with groups of towers rising from them.
 * None of these are real buildings.
 */
export function outskirts(land: Land): House[] {
  const random = dice(1972);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const houses: House[] = [];
  const [c, s] = [Math.cos(HEADING), Math.sin(HEADING)];
  const at = (x: number, z: number, a: number, b: number): [number, number] => [x + c * a + s * b, z - s * a + c * b];

  /** Two rows of houses, back to back, `wide` metres each. Every house is its own height and colour. */
  const terrace = (x: number, z: number, w: number, d: number, wide: number, tall: number) => {
    for (const row of [-1, 1]) {
      const deep = d / 2 - 2.5;
      for (let a = -w / 2; a < w / 2 - wide * 0.6; ) {
        const own = wide * (0.8 + random() * 0.5);
        if (random() < 0.9) {
          const back = deep * (0.72 + random() * 0.28);
          const [hx, hz] = at(x, z, a + own / 2, row * (d / 2 - 2 - back / 2));
          houses.push({ x: hx, z: hz, w: own - 0.12, d: back, h: 3.8 + 3.4 * Math.floor(random() * tall + 0.6), heading: HEADING + (row > 0 ? 0 : Math.PI), wall: pick(WALLS), roof: pick(ROOFS), look: 'house' });
        }
        a += own;
      }
    }
  };

  const steps = Math.ceil(3500 / BLOCK.d);
  for (let u = -steps; u <= steps; u++) {
    for (let v = -steps; v <= steps; v++) {
      const [x, z] = at(0, 0, u * BLOCK.w, v * BLOCK.d);
      const far = Math.hypot(x, z);
      if (far > 3500) continue;
      const mapped = Math.abs(x) < EDGE && Math.abs(z) < EDGE;
      const roll = random();
      if (mapped) {
        const ring = plot(x, z, BLOCK.w - 5, BLOCK.d - 4, HEADING);
        if (!land.fits(ring)) continue;
        // Villages, not lone blocks in a field, and never up against the circuit.
        const village = Math.sin(x * 0.0083 + 0.6) + Math.sin(z * 0.0071 + x * 0.003) + Math.sin(z * 0.0127 - 1.1) * 0.6;
        if (village < 0.1 || land.toTrack(x, z) < 210) continue;
        land.claim(ring, 1);
        terrace(x, z, BLOCK.w - 5, BLOCK.d - 4, 5.4, 4.2);
        continue;
      }
      // Fewer gaps to the east, where the old city is. Rice fields and villages lie to the west.
      const east = THREE.MathUtils.smoothstep(x, -2600, 900);
      const patch = 0.5 + 0.5 * Math.sin(x * 0.0041 + 1.3) * Math.sin(z * 0.0052 + x * 0.0013);
      if (roll > 0.42 + 0.3 * east + 0.3 * patch) continue;
      if (far < 2050) terrace(x, z, BLOCK.w - 4, BLOCK.d - 3, 9.5, 4.4);
      else {
        // From two kilometres a whole row reads as one shape.
        for (const row of [-1, 1]) {
          const [hx, hz] = at(x, z, (random() - 0.5) * 6, row * 11);
          houses.push({ x: hx, z: hz, w: 40 + random() * 16, d: 15 + random() * 5, h: 9 + random() * 11, heading: HEADING, wall: pick(WALLS), roof: pick(ROOFS), look: 'house' });
        }
      }
    }
  }

  // Estates of matching towers, each group with its own height, shape and colour.
  for (let k = 0; k < 74; k++) {
    const turn = random() * Math.PI * 2;
    const far = 1500 + random() ** 0.9 * 1900;
    const [x, z] = [Math.cos(turn) * far, Math.sin(turn) * far];
    const east = THREE.MathUtils.smoothstep(x, -2400, 600);
    if ((Math.abs(x) < EDGE && Math.abs(z) < EDGE) || random() > 0.35 + 0.65 * east) continue;
    const [tall, w, d] = [54 + random() ** 1.6 * 100, 24 + random() * 26, 18 + random() * 10];
    const [wall, look, heading] = [pick(TOWERS), random() < 0.24 ? 'glass' : 'slab', HEADING + Math.floor(random() * 2) * (Math.PI / 2)] as const;
    const many = 2 + Math.floor(random() * 5);
    for (let n = 0; n < many; n++) {
      const [a, b] = [((n % 3) - 1) * (w + 26), Math.floor(n / 3) * (d + 40)];
      const [hx, hz] = at(x, z, a + random() * 8, b + random() * 8);
      const h = tall * (0.88 + random() * 0.2);
      houses.push({ x: hx, z: hz, w, d, h, heading, wall, roof: '#8f8b83', look });
      // The set-back top floors and the plant room that finish most towers here.
      houses.push({ x: hx, z: hz, w: w * 0.72, d: d * 0.7, h: h + 7, heading, wall, roof: '#85817a', look });
      if (random() < 0.4) houses.push({ x: hx, z: hz, w: w + 14, d: d + 12, h: 13, heading, wall: '#b9b6ae', roof: '#8f8b83', look: 'glass' });
    }
  }
  return houses;
}
