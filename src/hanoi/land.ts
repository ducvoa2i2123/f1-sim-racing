import { LEFT, RIGHT, SIDES, sign, type Layout } from './layout';
import type { Flat } from './shapes';

/** What can grow on a spot chosen by another part of the scene. */
export interface Plant {
  x: number;
  z: number;
  size: number;
  kind: 'tree' | 'palm' | 'bush' | 'flower' | 'sapling';
}
export interface Person {
  x: number;
  z: number;
  /** Height of the ground they stand on. */
  y?: number;
  /** One of the figures in `people.ts`. Left out, any visitor. */
  figure?: number;
}
export interface Parked {
  x: number;
  z: number;
  heading: number;
  kind: 'car' | 'scooter' | 'bus' | 'van';
}

/** Metres to a square. */
const CELL = 2;

/**
 * Keeps track of which ground is taken, so nothing invented is ever put on a real road,
 * lake, pitch or building, or on something else. Parts of the scene claim the ground they
 * use, and leave lists of the plants, people and vehicles they want.
 */
export class Land {
  readonly plants: Plant[] = [];
  readonly people: Person[] = [];
  readonly parked: Parked[] = [];
  /** Metres from the middle to each side of the ground it knows about, and squares from side to side. */
  private edge: number;
  private wide: number;
  private taken: Uint8Array;

  constructor(readonly layout: Layout) {
    const { city, reach, n } = layout;
    this.edge = Math.ceil(layout.edge / CELL) * CELL;
    this.wide = (this.edge * 2) / CELL;
    this.taken = new Uint8Array(this.wide * this.wide);
    for (const b of layout.buildings) this.claim(b.points, 1.5);
    for (const ring of [...city.water, ...city.pitch.map((p) => p.points)]) this.claim(ring, 2);
    for (const ring of [...city.wood, ...city.sand, ...city.parking]) this.claim(ring);
    for (const s of layout.stands) this.claim([...s.front, ...s.back.slice().reverse()], 5);
    for (const r of city.roads) {
      const half = r.width / 2 + (r.width > 6.5 ? 3.4 : 1.6);
      for (let i = 1; i < r.points.length; i++) this.strip(r.points[i - 1], r.points[i], half);
    }
    // The circuit itself, and the ground between each stand and the wall.
    for (let i = 0; i < n; i++) {
      for (const side of SIDES) for (let d = 0; d < reach[side][i] + 3.4 + layout.lift[i] * 1.7; d += 1.6) this.mark(...layout.point(i, d * sign(side)));
    }
    for (const s of layout.stands) {
      const near = s.front.map(([x, z]) => layout.point(Math.max(0, layout.nearest(x, z).i), 0));
      this.claim([...s.front, ...near.reverse()], 0);
    }
  }

  free(x: number, z: number) {
    const [i, j] = [Math.floor((x + this.edge) / CELL), Math.floor((z + this.edge) / CELL)];
    return i >= 0 && j >= 0 && i < this.wide && j < this.wide && !this.taken[j * this.wide + i];
  }

  mark(x: number, z: number) {
    const [i, j] = [Math.floor((x + this.edge) / CELL), Math.floor((z + this.edge) / CELL)];
    if (i >= 0 && j >= 0 && i < this.wide && j < this.wide) this.taken[j * this.wide + i] = 1;
  }

  /** Whether every part of an outline is free. */
  fits(ring: Flat[]) {
    return this.scan(ring, 0, (x, z) => this.free(x, z));
  }

  claim(ring: Flat[], spare = 0) {
    this.scan(ring, spare, (x, z) => {
      this.mark(x, z);
      return true;
    });
  }

  /** Metres to the middle of the road, from anywhere. Slow, so not for every square of ground. */
  toTrack(x: number, z: number) {
    const { layout } = this;
    let best = Infinity;
    for (let i = 0; i < layout.n; i += 8) best = Math.min(best, (layout.x[i] - x) ** 2 + (layout.z[i] - z) ** 2);
    return Math.sqrt(best);
  }

  /** How many metres are free from the wall outwards beside sample `i`, up to `most`. */
  depth(i: number, side: typeof LEFT | typeof RIGHT, from: number, most: number) {
    for (let d = from; d < from + most; d += 1.5) if (!this.free(...this.layout.point(i, (this.layout.reach[side][i] + d) * sign(side)))) return d - from;
    return most;
  }

  private strip(a: Flat, b: Flat, half: number) {
    const long = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const [dx, dz] = [(b[0] - a[0]) / long, (b[1] - a[1]) / long];
    for (let d = -half / 2; d <= long + half / 2; d += 1.5) {
      for (let w = -half; w <= half; w += 1.5) this.mark(a[0] + dx * d - dz * w, a[1] + dz * d + dx * w);
    }
  }

  /** Visits the squares inside an outline, and those within about `spare` metres of it, row by row. Stops when `see` says no. */
  private scan(ring: Flat[], spare: number, see: (x: number, z: number) => boolean) {
    const zs = ring.map((p) => p[1]);
    const cuts: number[] = [];
    const EDGE = this.edge;
    for (let z = Math.max(-EDGE, Math.min(...zs) - spare + 0.01); z <= Math.min(EDGE, Math.max(...zs) + spare); z += CELL * 0.9) {
      for (const off of spare ? [-spare, 0, spare] : [0]) {
        cuts.length = 0;
        for (let i = 0, k = ring.length - 1; i < ring.length; k = i++) {
          const [[ax, az], [bx, bz]] = [ring[i], ring[k]];
          if (az > z + off !== bz > z + off) cuts.push(((bx - ax) * (z + off - az)) / (bz - az) + ax);
        }
        cuts.sort((p, q) => p - q);
        for (let c = 0; c + 1 < cuts.length; c += 2) {
          const to = Math.min(EDGE, cuts[c + 1] + spare);
          for (let x = Math.max(-EDGE, cuts[c] - spare); x < to; x += CELL * 0.9) if (!see(x, z)) return false;
          if (cuts[c + 1] + spare <= EDGE && !see(to, z)) return false;
        }
      }
    }
    return true;
  }
}

/** Corners of a rectangle turned like a car: `w` across and `d` along. Clockwise as seen from above. */
export function plot(x: number, z: number, w: number, d: number, heading: number): Flat[] {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([a, b]): Flat => [x + (c * a * w + s * b * d) / 2, z + (c * b * d - s * a * w) / 2]).reverse();
}
