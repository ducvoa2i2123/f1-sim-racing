import * as THREE from 'three';
import { ASPECT, layerOf } from './brands';
import { Shape, still, type Flat, type V3 } from './shapes';
import { BALCONIES } from './textures';

/** One street wall, as `raise` in `city.ts` built it. */
export interface Street {
  /** Its two ends. The pattern on the wall runs from `q` to `p`. */
  p: Flat;
  q: Flat;
  long: number;
  height: number;
  /** Which facade picture it wears, and how far along that picture it starts, in quarters. */
  layer: number;
  shift: number;
  shop: boolean;
  tint: V3;
}

const FLOOR = 3.4;
const SHOP = 3.8;
const AWNINGS: V3[] = [[0.42, 0.06, 0.045], [0.06, 0.16, 0.34], [0.07, 0.24, 0.12], [0.5, 0.36, 0.06], [0.45, 0.44, 0.42]];

/**
 * Real depth for the buildings that stand close to the track: balconies with rails,
 * awnings, shop signs, air conditioners and ledges, each set exactly over the one
 * drawn on the wall behind it. Further off, the drawing alone is enough.
 */
export class Fronts {
  private things = new Shape();
  private signs = new Shape(1);
  private trade = 0;

  constructor(private random: () => number) {}

  /** Adds everything that sticks out of a narrow house. */
  house(s: Street) {
    const { random, things } = this;
    const bays = Math.max(1, Math.round((s.long / 16) * 4));
    const wide = s.long / bays;
    const at = this.placer(s);
    const heading = this.heading(s);
    const base = s.shop ? SHOP : 0;
    for (let k = 0; k < bays; k++) {
      const middle = (k + 0.5) * wide;
      for (let f = 0; base + (f + 1) * FLOOR < s.height + 0.2; f++) {
        const y = base + f * FLOOR;
        const drawn = BALCONIES[s.layer]?.[3 - (f % 4)]?.[(Math.round(s.shift * 4) + k) % 4];
        if (drawn) {
          const [w, deep] = [wide * 0.92, 0.95];
          things.tint = [s.tint[0] * 0.8, s.tint[1] * 0.8, s.tint[2] * 0.8];
          things.box(...at(middle, deep / 2, y - 0.08), w, 0.16, deep, heading);
          things.tint = drawn.rail;
          if (drawn.solid) {
            things.box(...at(middle, deep - 0.04, y + 0.08), w, 0.88, 0.08, heading);
            for (const e of [-1, 1]) things.box(...at(middle + (e * w) / 2, deep / 2, y + 0.08), 0.06, 0.88, deep, heading);
          } else {
            things.bar(at(middle - w / 2, deep - 0.04, y + 1), at(middle + w / 2, deep - 0.04, y + 1), 0.07);
            for (const e of [-1, 1]) things.bar(at(middle + (e * w) / 2, 0, y + 1), at(middle + (e * w) / 2, deep - 0.04, y + 1), 0.06);
            // Flat strips will do for the uprights: nobody gets near enough to see their sides.
            const n = Math.round(w / 0.34);
            for (let j = 0; j <= n; j++) {
              const d = middle - w / 2 + (w * j) / n;
              things.quad(at(d - 0.022, deep - 0.04, y + 0.05), at(d + 0.022, deep - 0.04, y + 0.05), at(d + 0.022, deep - 0.04, y + 1), at(d - 0.022, deep - 0.04, y + 1));
            }
          }
          // Pots of plants along the rail, and washing on a line.
          if (random() < 0.5) for (let j = 0; j < 5; j++) {
            things.tint = random() < 0.25 ? [0.42, 0.07, 0.2] : [0.07 + random() * 0.05, 0.15 + random() * 0.06, 0.035];
            things.box(...at(middle + (random() - 0.5) * w * 0.86, deep - 0.2, y + 0.75), 0.34, 0.34 + random() * 0.3, 0.3, heading + random());
          }
          if (random() < 0.3) for (let j = 0; j < 5; j++) {
            things.tint = AWNINGS[Math.floor(random() * AWNINGS.length)];
            things.box(...at(middle - w * 0.36 + j * w * 0.18, deep - 0.3, y + 1.35), 0.4, 0.72, 0.03, heading);
          }
        }
        if (random() < 0.42) {
          things.tint = [0.5, 0.5, 0.48];
          things.box(...at(middle + wide * 0.36, 0.16, y + 2.5), 0.82, 0.55, 0.3, heading);
        }
      }
      if (!s.shop) continue;
      const colour = AWNINGS[Math.floor(random() * AWNINGS.length)];
      for (let j = 0; j < 6; j++) {
        const [a, b] = [(k + 0.02 + (j / 6) * 0.96) * wide, (k + 0.02 + ((j + 1) / 6) * 0.96) * wide];
        things.tint = j % 2 ? colour : [0.55, 0.55, 0.53];
        things.quad(at(a, 1.45, 2.35), at(b, 1.45, 2.35), at(b, 0.02, 2.95), at(a, 0.02, 2.95));
        things.quad(at(a, 1.45, 2.15), at(b, 1.45, 2.15), at(b, 1.45, 2.35), at(a, 1.45, 2.35));
      }
      const long = Math.min(wide * 0.94, 5.2);
      const tall = long / ASPECT;
      this.sign(at, middle, long, tall, 3.02, 0.13);
      // A narrow sign that sticks out over the pavement.
      if (random() < 0.55) {
        things.tint = AWNINGS[Math.floor(random() * 4)];
        things.box(...at((k + 0.06) * wide, 0.6, 4.2), 0.12, 2.3, 0.85, heading);
      }
    }
  }

  /** Ledges and pillars for the long open corridors of a school. */
  school(s: Street) {
    const { things } = this;
    const bays = Math.max(1, Math.round((s.long / 16) * 4));
    const at = this.placer(s);
    const heading = this.heading(s);
    things.tint = [s.tint[0] * 0.92, s.tint[1] * 0.92, s.tint[2] * 0.92];
    for (let y = 3.6; y < s.height + 1; y += 3.6) things.box(...at(s.long / 2, 0.28, Math.min(y, s.height) - 0.1), s.long, 0.24, 0.6, heading);
    for (let k = 0; k <= bays; k++) things.box(...at((k * s.long) / bays, 0.2, 0), 0.42, s.height, 0.44, heading);
  }

  addTo(parent: THREE.Object3D, board: (shape: Shape) => void) {
    parent.add(still(new THREE.Mesh(this.things.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide })), { cast: true }));
    board(this.signs);
  }

  private sign(at: (d: number, out: number, y: number) => V3, middle: number, long: number, tall: number, y: number, out: number) {
    // Never the same trade twice next door to itself.
    this.trade += 1 + Math.floor(this.random() * 5);
    const layer = layerOf('shop', this.trade);
    this.things.tint = [0.12, 0.12, 0.13];
    this.signs.quad(at(middle - long / 2, out, y), at(middle + long / 2, out, y), at(middle + long / 2, out, y + tall), at(middle - long / 2, out, y + tall), [0, 0, 1, 1], [layer]);
    for (const e of [-1, 1]) this.things.bar(at(middle + (e * long) / 2, 0, y + tall / 2), at(middle + (e * long) / 2, out, y + tall / 2), tall);
  }

  /** Turns metres along the wall from `q`, metres out from it, and height into a place. */
  private placer({ p, q, long }: Street) {
    const [dx, dz] = [(p[0] - q[0]) / long, (p[1] - q[1]) / long];
    // Outlines run clockwise from above, so outwards is to the left of going from p to q.
    return (d: number, out: number, y: number): V3 => [q[0] + dx * d - dz * out, y, q[1] + dz * d + dx * out];
  }

  private heading({ p, q }: Street) {
    // A box is this wide across its heading, so point it straight out of the wall.
    return Math.atan2(-(p[1] - q[1]), p[0] - q[0]);
  }
}
