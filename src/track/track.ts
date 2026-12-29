/** The part of a file in `data/tracks/circuits/` that the game uses. Points are metres, [east, north]. */
export interface CircuitFile {
  id: string;
  name: string;
  location: string;
  country: string;
  official_length_m: number;
  centerline_m: number[][];
}

export interface Spot {
  x: number;
  z: number;
  /** Turn about +Y that points the car's nose (+Z) along the track. */
  heading: number;
}

/** Smallest radius for the middle of the road, in metres. Maps draw hairpins as points, which would fold the inside edge over itself. */
const TIGHTEST = 15;

const wrap = (i: number, n: number) => ((i % n) + n) % n;

/**
 * A closed circuit on flat ground, measured in metres from the start line.
 *
 * World axes follow the car's: +Y is up. East is +X and north is -Z, so looking
 * straight down with -Z at the top gives a north-up map. Sideways distances are
 * positive to the car's left.
 */
export class Track {
  /** Once round the middle of the road. */
  readonly length: number;
  /** Evenly spaced samples, about 2 m apart. */
  readonly count: number;
  readonly step: number;
  readonly half: number;
  private middle: Float64Array[];
  /** How far left of the middle the racing line runs, at each sample. */
  private offset: Float64Array;
  /** Bend of the racing line in 1/m, positive to the left, and its length per metre of road. */
  private bend: Float64Array;
  private stretch: Float64Array;

  constructor(readonly file: CircuitFile, readonly width: number, tightest = TIGHTEST) {
    this.half = width / 2;
    const points = file.centerline_m.map(([east, north]) => [east, -north]);
    // The map's points sit on straight pieces, so round the joins, then even the spacing out again.
    const rough = resample(points, 2);
    for (const axis of [rough.x, rough.z]) blur(axis, 2);
    openCorners(rough, tightest);
    const even = resample(Array.from(rough.x, (x, i) => [x, rough.z[i]]), 2);
    this.count = even.x.length;
    this.middle = [even.x, even.z];
    let total = 0;
    for (let i = 0; i < this.count; i++) total += Math.hypot(this.gap(even.x, i), this.gap(even.z, i));
    this.length = total;
    this.step = total / this.count;
    this.offset = this.racingLine(this.half - 1.9);
    [this.bend, this.stretch] = this.measureLine();
  }

  /** A point on the road, `left` metres to the left of its middle. */
  at(distance: number, left = 0): Spot {
    const [x, z] = [this.read(this.middle[0], distance), this.read(this.middle[1], distance)];
    const heading = this.headingAt(distance);
    return { x: x + Math.cos(heading) * left, z: z - Math.sin(heading) * left, heading };
  }

  /** Where the racing line runs, with the heading of a car driving along it. */
  line(distance: number): Spot & { left: number; bend: number; stretch: number } {
    const left = this.read(this.offset, distance);
    const slope = (this.read(this.offset, distance + 2) - this.read(this.offset, distance - 2)) / 4;
    const spot = this.at(distance, left);
    return { ...spot, heading: spot.heading + Math.atan(slope), left, bend: this.read(this.bend, distance), stretch: this.read(this.stretch, distance) };
  }

  private headingAt(distance: number) {
    const [mx, mz] = this.middle;
    const d = this.step;
    return Math.atan2(this.read(mx, distance + d) - this.read(mx, distance - d), this.read(mz, distance + d) - this.read(mz, distance - d));
  }

  /** Smooth reading between samples. */
  private read(list: Float64Array, distance: number) {
    const n = this.count;
    const u = distance / this.step;
    const i = Math.floor(u);
    const t = u - i;
    const [a, b, c, d] = [list[wrap(i - 1, n)], list[wrap(i, n)], list[wrap(i + 1, n)], list[wrap(i + 2, n)]];
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
  }

  private gap(list: Float64Array, i: number) {
    return list[(i + 1) % this.count] - list[i];
  }

  /**
   * The smoothest path that stays `room` metres either side of the middle, found by
   * letting go of a stiff strip laid along the road. It uses the full width by itself:
   * wide on the way in, close to the inside, wide on the way out.
   */
  private racingLine(room: number) {
    // Every third sample is enough, and settles much faster.
    const every = 3;
    const n = Math.floor(this.count / every);
    const spots = Array.from({ length: n }, (_, i) => this.at((i * this.length) / n));
    const left = new Float64Array(n);
    const px = Float64Array.from(spots, (s) => s.x);
    const pz = Float64Array.from(spots, (s) => s.z);
    const nx = spots.map((s) => Math.cos(s.heading));
    const nz = spots.map((s) => -Math.sin(s.heading));
    for (let round = 0; round < 4000; round++) {
      for (let i = 0; i < n; i++) {
        const [a, b, c, d] = [wrap(i - 2, n), wrap(i - 1, n), (i + 1) % n, (i + 2) % n];
        // Where the strip would rest if only this point could move.
        const rest = (p: Float64Array) => (4 * (p[b] + p[c]) - p[a] - p[d]) / 6;
        const pull = (rest(px) - px[i]) * nx[i] + (rest(pz) - pz[i]) * nz[i];
        const next = Math.max(-room, Math.min(room, left[i] + pull * 1.5));
        px[i] += (next - left[i]) * nx[i];
        pz[i] += (next - left[i]) * nz[i];
        left[i] = next;
      }
    }
    const out = new Float64Array(this.count);
    for (let i = 0; i < this.count; i++) {
      const u = (i / this.count) * n;
      const k = Math.floor(u);
      out[i] = left[k % n] + (left[(k + 1) % n] - left[k % n]) * (u - k);
    }
    blur(out, 3);
    return out;
  }

  private measureLine() {
    const n = this.count;
    const spots = Array.from({ length: n }, (_, i) => this.at(i * this.step, this.offset[i]));
    const bend = new Float64Array(n);
    const stretch = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      const [a, b, c] = [spots[wrap(i - 2, n)], spots[i], spots[(i + 2) % n]];
      const [ux, uz, vx, vz] = [b.x - a.x, b.z - a.z, c.x - b.x, c.z - b.z];
      const [p, q] = [Math.hypot(ux, uz), Math.hypot(vx, vz)];
      // Left of +Z is +X, so a left turn swings z towards x.
      bend[i] = Math.atan2(uz * vx - ux * vz, ux * vx + uz * vz) / ((p + q) / 2);
      stretch[i] = (p + q) / (4 * this.step);
    }
    blur(bend, 3);
    return [bend, stretch];
  }
}

/** Evenly spaced points along a closed path of straight pieces. */
function resample(points: number[][], spacing: number) {
  const at = [0];
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    at.push(at[i] + Math.hypot(q[0] - p[0], q[1] - p[1]));
  });
  const total = at[points.length];
  const n = Math.round(total / spacing);
  const [x, z] = [new Float64Array(n), new Float64Array(n)];
  for (let i = 0, k = 0; i < n; i++) {
    const s = (i / n) * total;
    while (at[k + 1] < s) k++;
    const t = (s - at[k]) / (at[k + 1] - at[k]);
    const [p, q] = [points[k], points[(k + 1) % points.length]];
    x[i] = p[0] + (q[0] - p[0]) * t;
    z[i] = p[1] + (q[1] - p[1]) * t;
  }
  return { x, z };
}

/** Relaxes only the bends that are tighter than `radius`. */
function openCorners({ x, z }: { x: Float64Array; z: Float64Array }, radius: number) {
  const n = x.length;
  for (let round = 0; round < 500; round++) {
    const near = new Set<number>();
    for (let i = 0; i < n; i++) {
      const [a, c] = [wrap(i - 2, n), (i + 2) % n];
      const [ux, uz, vx, vz] = [x[i] - x[a], z[i] - z[a], x[c] - x[i], z[c] - z[i]];
      const turn = Math.abs(Math.atan2(uz * vx - ux * vz, ux * vx + uz * vz));
      if (turn / ((Math.hypot(ux, uz) + Math.hypot(vx, vz)) / 2) > 1 / radius) for (let k = -6; k <= 6; k++) near.add(wrap(i + k, n));
    }
    if (!near.size) return;
    const [fx, fz] = [x.slice(), z.slice()];
    for (const i of near) {
      const [a, c] = [wrap(i - 1, n), (i + 1) % n];
      x[i] = fx[i] / 2 + (fx[a] + fx[c]) / 4;
      z[i] = fz[i] / 2 + (fz[a] + fz[c]) / 4;
    }
  }
}

/** Bell-shaped smoothing round a closed list. `spread` is in samples. */
function blur(list: Float64Array, spread: number) {
  const n = list.length;
  const reach = Math.ceil(spread * 3);
  const from = list.slice();
  const weights = Array.from({ length: reach * 2 + 1 }, (_, k) => Math.exp(-(((k - reach) / spread) ** 2) / 2));
  const sum = weights.reduce((a, b) => a + b, 0);
  for (let i = 0; i < n; i++) {
    let v = 0;
    for (let k = -reach; k <= reach; k++) v += from[wrap(i + k, n)] * weights[k + reach];
    list[i] = v / sum;
  }
}
