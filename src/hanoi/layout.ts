import { HOME, type Circuit } from '../track/circuit';
import type { Track } from '../track/track';
import { area, inside, middle, type Flat } from './shapes';

const FILES = import.meta.glob<string>('../../data/tracks/surroundings/*.json', { query: '?url', import: 'default', eager: true });

export interface Building {
  height: number | null;
  points: Flat[];
  kind: string;
  name?: string;
  gap: number;
}

/** What stands round the circuit, from OpenStreetMap. All outlines are `[x, z]` in metres. */
export interface City {
  buildings: Building[];
  water: Flat[][];
  green: Flat[][];
  pitch: { kind: string; points: Flat[] }[];
  /** `race` marks link roads and old layouts of the circuit, which have no traffic. */
  roads: { width: number; points: Flat[]; race?: boolean }[];
  // The next four are not in Hanoi's file, which was made first.
  stands: Stand[];
  wood: Flat[][];
  /** Gravel traps, beaches and dunes. */
  sand: Flat[][];
  parking: Flat[][];
}

/** The file keeps `[east, north]`. Outlines come back clockwise as seen from above. */
export async function loadCity({ id, shift }: Circuit): Promise<City> {
  const file: City = { stands: [], wood: [], sand: [], parking: [], ...(await (await fetch(FILES[`../../data/tracks/surroundings/${id}.json`])).json()) };
  const turn = (ring: Flat[]) => {
    for (const p of ring) [p[0], p[1]] = [p[0] - shift[0], shift[1] - p[1]];
    return ring;
  };
  const outline = (ring: Flat[]) => (area(turn(ring)) < 0 ? ring.reverse() : ring);
  for (const b of file.buildings) outline(b.points);
  for (const ring of [...file.water, ...file.green, ...file.wood, ...file.sand, ...file.parking, ...file.pitch.map((p) => p.points)]) outline(ring);
  for (const r of file.roads) turn(r.points);
  for (const s of file.stands) [turn(s.front), turn(s.back)];
  return file;
}

/** A grandstand: its front and back edges, from one end to the other. */
export interface Stand {
  front: Flat[];
  back: Flat[];
  roof?: boolean;
  /** Rows of seats. */
  rows?: number;
}

/** The pit wall, lane and garages, in metres from the start line. They run over the line, so places after it count on past the end of the lap. */
export interface PitPlace {
  side: Side;
  from: number;
  to: number;
  wallFrom: number;
  wallTo: number;
  /** Metres from the middle of the road to the wall. */
  wall: number;
  /** The garages' front. */
  frontFrom: number;
  frontTo: number;
}

/** How deep the pit buildings are that stand in for the real ones. */
export const PIT_DEEP = 15;

/** Corner points from Formula 1's official 2020 map, [east, north]. */
const STANDS: { front: Flat[]; back: Flat[]; roof?: boolean; beside?: number }[] = [
  { front: [[-498, -389], [-266, -203]], back: [[-473, -420], [-240, -233]], roof: true, beside: -31 },
  { front: [[-242, -183], [-88, -62]], back: [[-219, -213], [-65, -92]], roof: true, beside: -31 },
  { front: [[-49, 601], [-51, 441]], back: [[-88, 599], [-91, 438]] },
  { front: [[-21, 846], [-42, 620]], back: [[-61, 849], [-83, 621]] },
  { front: [[49, 421], [56, 579]], back: [[89, 419], [97, 578]] },
  { front: [[67, 603], [91, 834]], back: [[107, 603], [131, 831]] },
  { front: [[554, -702], [590, -722], [639, -711], [667, -678], [673, -631]], back: [[535, -735], [603, -762], [659, -748], [704, -700], [710, -621]] },
  { front: [[-43, 208], [-78, 211], [-111, 195], [-161, 131], [-165, 58]], back: [[-38, 247], [-91, 252], [-135, 239], [-171, 213], [-214, 140], [-200, 40]] },
];

/** Heights of everything that could hide the car, on a grid of small squares. */
export class Heights {
  private cells: Uint8Array;
  private wide: number;
  private deep: number;

  constructor(private x0: number, private z0: number, x1: number, z1: number, private cell = 1.5) {
    this.wide = Math.ceil((x1 - x0) / cell);
    this.deep = Math.ceil((z1 - z0) / cell);
    this.cells = new Uint8Array(this.wide * this.deep);
  }

  /** Height in metres, to the nearest half metre, or 0 where the ground is clear. */
  at(x: number, z: number) {
    const [i, j] = [Math.floor((x - this.x0) / this.cell), Math.floor((z - this.z0) / this.cell)];
    return i < 0 || j < 0 || i >= this.wide || j >= this.deep ? 0 : this.cells[j * this.wide + i] / 2;
  }

  /** Whether anything stands within `reach` metres. */
  busy(x: number, z: number, reach: number) {
    for (let a = -reach; a <= reach; a += this.cell) for (let b = -reach; b <= reach; b += this.cell) if (this.at(x + a, z + b)) return true;
    return false;
  }

  mark(x: number, z: number, height: number) {
    const [i, j] = [Math.floor((x - this.x0) / this.cell), Math.floor((z - this.z0) / this.cell)];
    if (i < 0 || j < 0 || i >= this.wide || j >= this.deep) return;
    const k = j * this.wide + i;
    this.cells[k] = Math.max(this.cells[k], Math.min(255, height * 2));
  }

  /** Marks every square inside an outline, one row at a time. */
  fill(ring: Flat[], height: number) {
    const zs = ring.map((p) => p[1]);
    const c = this.cell / 2;
    const cuts: number[] = [];
    for (let z = Math.min(...zs) + 0.01; z <= Math.max(...zs); z += c) {
      cuts.length = 0;
      for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
        if (az > z !== bz > z) cuts.push(((bx - ax) * (z - az)) / (bz - az) + ax);
      }
      cuts.sort((p, q) => p - q);
      for (let k = 0; k + 1 < cuts.length; k += 2) {
        for (let x = cuts[k]; x < cuts[k + 1]; x += c) this.mark(x, z, height);
        this.mark(cuts[k + 1], z, height);
      }
    }
  }
}

export const LEFT = 0;
export const RIGHT = 1;
export const SIDES = [LEFT, RIGHT] as const;
export type Side = typeof LEFT | typeof RIGHT;
/** +1 for left and -1 for right, to multiply sideways distances by. */
export const sign = (side: Side) => (side === LEFT ? 1 : -1);

/** Size of the squares that sort the road's samples for quick look-ups. */
const SQUARE = 24;
const WALL = 1.3;
/** Metres of grass between the road and the barrier on a circuit in a park, and the most there is outside a corner. */
const GRASS = { least: 6.5, most: 25 };
export const FENCE_HEIGHT = 3.9;

/**
 * Works out where everything beside the road goes: how far off the walls stand,
 * where kerbs run, and which real buildings have to make way. Lists have one entry
 * per track sample, about 2 m apart. `reach` is metres from the middle of the road.
 */
export class Layout {
  readonly n: number;
  readonly step: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  readonly heading: Float32Array;
  /** Bend of the middle of the road in 1/m, positive to the left. */
  readonly bend: Float32Array;
  /** Metres left of the middle that cars run. */
  readonly line: Float32Array;
  /** Height of the road in metres, which is 0 everywhere but on a bridge. */
  readonly lift: Float32Array;
  /** 0 to 1: how much rubber and braking the road has seen. */
  readonly wear: Float32Array;
  /** 0 to 1: how much of the verge is painted. */
  readonly paint: [Float32Array, Float32Array];
  readonly reach: [Float32Array, Float32Array];
  /** How far a strip of planting or paving runs behind each wall. Between two stretches it meets the other's. */
  readonly verge: [Float32Array, Float32Array];
  readonly shared: [Uint8Array, Uint8Array];
  /** 0 to 1 along each kerb, easing in and out at its ends. */
  readonly kerb: [Float32Array, Float32Array];
  readonly turns: { at: number; bend: number }[];
  readonly stands: Stand[];
  readonly buildings: Building[];
  readonly heights: Heights;
  /** Lamp heads, flags and boards: small things that must not hang in front of a fixed camera. Boards also say where they are. */
  readonly snags: { x: number; y: number; z: number; r: number; board?: { i: number; side: Side } }[] = [];
  readonly pit: PitPlace;
  /** Hanoi has its own pit building and landmarks. Everywhere else they are made up from the map. */
  readonly home: boolean;
  /** Whether grass and gravel lie between the road and the barriers. */
  readonly park: boolean;
  /** How far the detailed ground reaches from the middle of the map, in metres. */
  readonly edge: number;
  readonly track: Track;
  private squares = new Map<number, number[]>();
  /** For each sample, the samples of other stretches that run close beside it. */
  private rivals: number[][];
  /** Where people sit behind the wall, and the gravel traps near the road. Worked out when first needed. */
  private watched: [Uint8Array, Uint8Array] | null = null;
  private sandy: Outline[] | null = null;

  constructor(readonly circuit: Circuit, readonly city: City) {
    const track = (this.track = circuit.track);
    this.home = circuit.id === HOME;
    this.park = circuit.look.edge === 'park';
    const n = (this.n = track.count);
    this.step = track.step;
    const list = () => new Float32Array(n);
    [this.x, this.z, this.heading, this.bend, this.line, this.wear] = [list(), list(), list(), list(), list(), list()];
    this.lift = list().map((_, i) => circuit.rise(i * this.step));
    for (let i = 0; i < n; i++) {
      const s = i * this.step;
      const spot = track.at(s);
      [this.x[i], this.z[i], this.heading[i]] = [spot.x, spot.z, spot.heading];
      this.line[i] = track.line(s).left;
      const turned = track.at(s + 5).heading - track.at(s - 5).heading;
      this.bend[i] = Math.atan2(Math.sin(turned), Math.cos(turned)) / 10;
      const key = this.square(spot.x, spot.z);
      const near = this.squares.get(key);
      if (near) near.push(i);
      else this.squares.set(key, [i]);
    }
    this.turns = circuit.turns.map((at) => ({ at, bend: this.bend[Math.round(at / this.step) % n] }));
    for (let i = 0; i < n; i++) this.wear[i] = Math.max(0.12, ...this.turns.map((t) => Math.min(1, Math.abs(t.bend) * 26) * bell(this.along(i, t.at) + 45, 48)));

    const L = track.length;
    const [x0, z0, x1, z1] = [Math.min(...this.x), Math.min(...this.z), Math.max(...this.x), Math.max(...this.z)];
    this.edge = this.home ? 1460 : Math.max(-x0, -z0, x1, z1) + 480;
    this.heights = this.home ? new Heights(-960, -1000, 960, 960) : new Heights(x0 - 130, z0 - 130, x1 + 130, z1 + 130);
    this.rivals = this.findRivals();
    const building = this.home ? city.buildings.find((b) => b.name === 'Pit Building') : undefined;
    if (building) {
      this.pit = { side: LEFT, from: 5298, to: L + 120, wallFrom: 5342, wallTo: L + 74, wall: 7.4, frontFrom: 5294, frontTo: 5574 };
      this.stands = STANDS.map((s) => this.placeStand(s));
      const taken = this.stands.map(outlineOf);
      for (const ring of taken) this.heights.fill(ring, 12);
      this.buildings = city.buildings.filter((b) => b === building || !this.inTheWay(b, taken));
      for (const b of this.buildings) if (b !== building) this.heights.fill(b.points, b.height ?? 12);
    } else {
      const { entry, slow, free, join, first, apart, side } = circuit.pits;
      this.pit = {
        side: side > 0 ? LEFT : RIGHT, from: L + entry + 26, to: L + join + 2, wallFrom: L + slow + 14, wallTo: L + free, wall: track.half + WALL + 0.1,
        frontFrom: L + first - apart / 2 - 6, frontTo: L + first + apart * 10.5 + 6,
      };
      const blocked = this.pitGround();
      this.buildings = city.buildings.filter((b) => !blocked(b.points));
      for (const b of this.buildings) this.heights.fill(b.points, b.height ?? 9);
      const real = city.stands.filter((s) => !blocked(outlineOf(s)));
      for (const s of real) this.heights.fill(outlineOf(s), topOf(s));
      this.stands = [...real, ...this.moreStands(real)];
    }
    this.paint = [list(), list()];
    this.reach = [this.findReach(LEFT), this.findReach(RIGHT)];
    this.shared = [new Uint8Array(n), new Uint8Array(n)];
    this.verge = [this.findVerge(LEFT), this.findVerge(RIGHT)];
    if (building) this.heights.fill(building.points, 17);
    this.kerb = [this.findKerbs(LEFT), this.findKerbs(RIGHT)];
    this.markWalls();
  }

  /** Metres along the lap from `at` to sample `i`, the short way round. */
  along(i: number, at: number) {
    const L = this.track.length;
    return ((((i * this.step - at) % L) + L * 1.5) % L) - L / 2;
  }

  /** The nearest sample, how far left of the road's middle a place is, and how far away. */
  nearest(x: number, z: number, out = { i: -1, left: 0, away: Infinity }) {
    let [best, found] = [Infinity, -1];
    const [a, b] = [Math.floor(x / SQUARE), Math.floor(z / SQUARE)];
    // Most places are close to the road, so look further only when the near squares are empty.
    for (let ring = 1; ring <= 2 && found < 0; ring++) {
      for (let p = a - ring; p <= a + ring; p++) {
        for (let q = b - ring; q <= b + ring; q++) {
          const list = this.squares.get(p * 4096 + q);
          if (!list) continue;
          for (const i of list) {
            const [dx, dz] = [this.x[i] - x, this.z[i] - z];
            const d = dx * dx + dz * dz;
            if (d < best) {
              best = d;
              found = i;
            }
          }
        }
      }
    }
    out.i = found;
    out.away = best;
    if (found < 0) return out;
    const h = this.heading[out.i];
    out.left = (x - this.x[out.i]) * Math.cos(h) - (z - this.z[out.i]) * Math.sin(h);
    out.away = Math.sqrt(out.away);
    return out;
  }

  /** Whether a place is between the walls. */
  onCourse(x: number, z: number, spare = 0) {
    const { i, left } = this.nearest(x, z);
    return i >= 0 && left < this.reach[LEFT][i] + spare && left > -this.reach[RIGHT][i] - spare;
  }

  point(i: number, left: number): Flat {
    const k = ((i % this.n) + this.n) % this.n;
    return [this.x[k] + Math.cos(this.heading[k]) * left, this.z[k] - Math.sin(this.heading[k]) * left];
  }

  /** Metres along the lap for a sample, counting on past the line where the pits do. */
  private late(i: number) {
    const s = (((i % this.n) + this.n) % this.n) * this.step;
    return s < this.track.length / 2 ? s + this.track.length : s;
  }

  /** Whether the garages are beside this sample, so there is no outer wall on their side. */
  atGarages(i: number, side: Side) {
    const s = this.late(i);
    return side === this.pit.side && s > this.pit.frontFrom && s < this.pit.frontTo;
  }

  /** Whether the pit wall, or the way out of the pits, is between this sample and the barrier. */
  atPits(i: number, side: Side) {
    const s = this.late(i);
    return side === this.pit.side && s > this.pit.wallFrom && s < this.pit.to + 10;
  }

  /** Whether the pit lane runs beside this sample. */
  inPits = (i: number, side: Side) => !this.home && side === this.pit.side && this.pitReach(i * this.step) > 0;

  /** A place beside the road, `s` metres along the lap and `out` metres from the middle. */
  beside(s: number, side: Side, out: number): Flat {
    const { x, z } = this.track.at(s, out * sign(side));
    return [x, z];
  }

  /** The front of the garages, as a line that follows the road. */
  garageFront(every = 6): Flat[] {
    const { frontFrom: a, frontTo: b, side } = this.pit;
    const n = Math.ceil((b - a) / every);
    return Array.from({ length: n + 1 }, (_, k) => this.beside(a + ((b - a) * k) / n, side, this.track.half + 14.6));
  }

  /** Keeps the ground for the pits, and returns a test for what stands on it. The garages here are not quite where the real ones are, so those make way. */
  private pitGround() {
    const { side, from, to, frontFrom, frontTo } = this.pit;
    const { half } = this.track;
    const ring = (a: number, b: number, near: number, far: number): Flat[] => {
      const n = Math.max(2, Math.ceil((b - a) / 12));
      const edge = (out: number) => Array.from({ length: n + 1 }, (_, k) => this.beside(a + ((b - a) * k) / n, side, out));
      return [...edge(near), ...edge(far).reverse()];
    };
    const back = half + 14.6 + PIT_DEEP;
    const taken = [ring(frontFrom - 3, frontTo + 3, half + 2, back + 3), ring(from - 20, to, half, half + 12)];
    const spots = [6, 14, back - half - 4].flatMap((out) => Array.from({ length: 41 }, (_, k) => this.beside(out > 12 ? frontFrom + ((frontTo - frontFrom) * k) / 40 : from + ((to - from) * k) / 40, side, half + out)));
    this.heights.fill(ring(frontFrom, frontTo, half + 14.6, back), 10);
    return (points: Flat[]) => spots.some(([x, z]) => inside(points, x, z)) || taken.some((t) => points.some(([x, z]) => inside(t, x, z)));
  }

  /**
   * Stands for circuits that only put them up for the race, which are not on the map: opposite the
   * pits, and outside the slow corners. They only go where nothing real is in the way.
   */
  private moreStands(real: Stand[]): Stand[] {
    const { circuit, track, city } = this;
    const L = track.length;
    const out: Stand[] = [];
    let seats = 0;
    for (const s of real) if (this.nearest(...middle(s.front)).i >= 0) seats += Math.hypot(s.front[0][0] - s.front[s.front.length - 1][0], s.front[0][1] - s.front[s.front.length - 1][1]);
    const water = city.water.map(boxed);
    const add = (at: number, long: number, side: Side) => {
      if (seats > 900) return;
      const front = track.half + (this.park ? GRASS.least + 9 : WALL + 3.4);
      const n = Math.round(long / 6);
      for (const more of this.park ? [0, 8, 16] : [0, 5]) {
        for (const rows of [24, 17, 11, 7]) {
          const deep = rows * 0.82;
          const row = (o: number) => Array.from({ length: n + 1 }, (_, k) => this.beside(at + (long * k) / n, side, front + more + o));
          const clear = [-1.5, deep * 0.35, deep * 0.7, deep + 1.5].every((o) => row(o).every(([x, z]) => {
            const { away, i } = this.nearest(x, z);
            return !this.heights.busy(x, z, 1.5) && !within(water, x, z) && (i < 0 || away > front + more + o - 1.5);
          }));
          if (!clear) continue;
          const stand = { front: row(0), back: row(deep), rows, roof: rows > 20 && Math.abs(this.along(Math.round(at / this.step), 0)) < 300 };
          this.heights.fill(outlineOf(stand), topOf(stand));
          out.push(stand);
          seats += long;
          return;
        }
      }
    };
    for (let u = -230; u < 170; u += 68) add(u + L, 62, this.pit.side === LEFT ? RIGHT : LEFT);
    for (const k of circuit.stops) for (const from of [-95, -30]) add(this.turns[k].at + from + L, 54, this.turns[k].bend > 0 ? RIGHT : LEFT);
    for (const turn of this.turns) if (Math.abs(turn.bend) > 1 / 60) add(turn.at - 40 + L, 46, turn.bend > 0 ? RIGHT : LEFT);
    return out;
  }

  private square(x: number, z: number) {
    return Math.floor(x / SQUARE) * 4096 + Math.floor(z / SQUARE);
  }

  /** Lines a stand up with the road where the map's own drawing is too loose, and keeps it clear of the walls. */
  private placeStand(s: (typeof STANDS)[number]): Stand {
    const flat = (p: Flat[]) => p.map(([e, n]): Flat => [e, -n]);
    const [front, back] = [flat(s.front), flat(s.back)];
    if (s.beside !== undefined) {
      const beside = s.beside;
      const line = (left: number) => front.map(([x, z]) => {
        const { i } = this.widest(x, z);
        return this.point(i, left);
      });
      return { front: line(beside), back: line(beside - 34), roof: s.roof };
    }
    const away = middle(back);
    const here = middle(front);
    const l = Math.hypot(away[0] - here[0], away[1] - here[1]);
    const push: Flat = [(away[0] - here[0]) / l, (away[1] - here[1]) / l];
    for (let round = 0; round < 40; round++) {
      let short = 0;
      for (let k = 0; k <= 20; k++) {
        const [x, z] = along(front, k / 20);
        const near = this.nearest(x, z);
        if (near.i >= 0) short = Math.max(short, 17 - near.away);
      }
      if (short <= 0) break;
      for (const p of [...front, ...back]) {
        p[0] += push[0] * Math.min(1, short);
        p[1] += push[1] * Math.min(1, short);
      }
    }
    return { front, back, roof: s.roof };
  }

  /** As `nearest`, for places further off. */
  private widest(x: number, z: number) {
    let [best, i] = [Infinity, 0];
    for (let k = 0; k < this.n; k++) {
      const d = (this.x[k] - x) ** 2 + (this.z[k] - z) ** 2;
      if (d < best) [best, i] = [d, k];
    }
    return { i };
  }

  private inTheWay(b: Building, stands: Flat[][]) {
    if (b.kind === 'stadium') return false;
    const [mx, mz] = middle(b.points);
    return stands.some((ring) => inside(ring, mx, mz) || b.points.some(([x, z]) => inside(ring, x, z)) || ring.some(([x, z]) => inside(b.points, x, z)));
  }

  /** How far out the wall stands on one side. */
  private findReach(side: Side) {
    const { n, step, track } = this;
    const want = new Float32Array(n);
    const limit = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      if (this.park) {
        want[i] = this.parkReach(i, side);
        limit[i] = this.roomAt(i, side, want[i]);
        continue;
      }
      want[i] = track.half + WALL;
      for (const t of this.turns) {
        const d = this.along(i, t.at);
        if (Math.abs(d) > 130) continue;
        const outer = Math.sign(t.bend) !== sign(side);
        // Tighter turns get more room on the outside, most of it just after the apex.
        const room = outer ? Math.min(8.5, Math.abs(t.bend) * 140) * bell(d - 14, 30) : 1 * bell(d, 34);
        want[i] = Math.max(want[i], track.half + WALL + room);
        if (outer) this.paint[side][i] = Math.max(this.paint[side][i], Math.min(1, Math.max(0, room - 3) / 2));
      }
      limit[i] = this.roomAt(i, side, want[i]);
      const s = i * step;
      if (side === this.pit.side) want[i] = Math.max(want[i], this.pitReach(s));
      if (side === this.pit.side && want[i] > 10 && this.pitReach(s) > 0) limit[i] = want[i];
    }
    // Traps narrow to a point at each end.
    if (this.park) this.paint[side].set(blur(this.paint[side], 9));
    const smooth = blur(want.map((w, i) => Math.min(w, limit[i])), this.park ? 7 : 5);
    return smooth.map((r, i) => (this.park && side === this.pit.side && this.pitReach(i * step)) || Math.min(r, limit[i]));
  }

  /** How far off the barrier would stand in a park. Also notes where there is gravel or tarmac to stop on. */
  private parkReach(i: number, side: Side) {
    const { half } = this.track;
    const paint = this.paint[side];
    let want = half + GRASS.least;
    for (const t of this.turns) {
      const d = this.along(i, t.at);
      if (Math.abs(d) > 190 || Math.sign(t.bend) === sign(side)) continue;
      // Fast corners need as much room as slow ones, and further round the bend.
      const sharp = Math.abs(t.bend);
      const room = Math.min(GRASS.most, 7 + sharp * 900) * bell(d - 22, sharp > 1 / 45 ? 46 : 62);
      want = Math.max(want, half + room);
      if (sharp > 1 / 160) paint[i] = Math.max(paint[i], Math.min(1, Math.max(0, room - 9) / 4));
    }
    // Where the map knows the gravel traps, those count and not the made-up ones.
    this.sandy ??= this.city.sand.filter((ring) => ring.some(([x, z]) => this.nearest(x, z).away < 45)).map(boxed);
    if (this.sandy.length < 5) return want;
    let [hits, far] = [0, 0];
    for (let d = half + 2; d < half + 30; d += 2) {
      if (!within(this.sandy, ...this.point(i, d * sign(side)))) continue;
      hits++;
      far = d;
    }
    paint[i] = hits > 1 ? 1 : 0;
    return hits > 1 ? Math.max(want, Math.min(half + GRASS.most + 3, far + 2)) : want;
  }

  /** The pit lane's outer edge, or 0 away from the pits. The building's own front is the edge beside it. */
  private pitReach(s: number) {
    const { from, to, frontFrom, frontTo } = this.pit;
    const L = this.track.length;
    const at = s < L / 2 ? s + L : s;
    if (at < from - 26 || at > to) return 0;
    if (!this.home) {
      // A lane, wider in front of the garages, that opens out of the road and closes into it again.
      const { half } = this.track;
      const [edge, lane, front] = [half + WALL, half + 10.6, half + 14.8];
      const ease = (t: number) => Math.min(1, Math.max(0, t)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, t)));
      const wide = lane + (front - lane) * Math.min(ease((at - frontFrom + 14) / 12), ease((frontTo + 14 - at) / 12));
      return edge + (wide - edge) * Math.min(ease((at - from + 26) / 40), ease((to - at) / 50));
    }
    // A little under the building, so no gap shows at its foot.
    const front = 18.9 + ((Math.min(Math.max(at, frontFrom), frontTo) - frontFrom) / (frontTo - frontFrom)) * 5.9;
    if (at < from) return 7.3 + ((at - from + 26) / 26) ** 2 * (front - 7.3);
    const exit = L + 20;
    if (at <= frontTo + 2) return front;
    if (at < exit) return front - ((at - frontTo) / (exit - frontTo)) * 6;
    return 7.3 + (front - 6 - 7.3) * (1 - (at - exit) / (to - exit));
  }

  private findRivals() {
    const gap = Math.round(70 / this.step);
    // Wide run-off has to look further for the next piece of road.
    const [squares, reach] = this.park ? [3, 66] : [2, 40];
    return Array.from({ length: this.n }, (_, i) => {
      const out: number[] = [];
      const [a, b] = [Math.floor(this.x[i] / SQUARE), Math.floor(this.z[i] / SQUARE)];
      for (let p = a - squares; p <= a + squares; p++) {
        for (let q = b - squares; q <= b + squares; q++) {
          for (const j of this.squares.get(p * 4096 + q) ?? []) {
            const apart = Math.min(Math.abs(i - j), this.n - Math.abs(i - j));
            if (apart > gap && Math.hypot(this.x[j] - this.x[i], this.z[j] - this.z[i]) < reach) out.push(j);
          }
        }
      }
      return out;
    });
  }

  /** The most room there is before another stretch of road, or a building, is in the way. */
  private roomAt(i: number, side: Side, want: number) {
    const rivals = this.rivals[i];
    const inner = Math.sign(this.bend[i]) === sign(side) ? 1 / Math.abs(this.bend[i] || 1e-6) - 4 : Infinity;
    let room = this.track.half + 0.7;
    for (let d = room; d <= want + 0.01; d += 0.2) {
      const [x, z] = this.point(i, d * sign(side));
      if (d > inner || rivals.some((j) => Math.hypot(this.x[j] - x, this.z[j] - z) < d + 1.6)) break;
      const [bx, bz] = this.point(i, (d + 1.4) * sign(side));
      if (this.heights.at(bx, bz)) break;
      room = d;
    }
    return room;
  }

  private findVerge(side: Side) {
    return this.reach[side].map((reach, i) => {
      if (side === this.pit.side && this.pitReach(i * this.step)) return reach;
      for (let d = reach + 0.5; d < reach + 9; d += 0.25) {
        const [x, z] = this.point(i, d * sign(side));
        if (this.rivals[i].some((j) => Math.hypot(this.x[j] - x, this.z[j] - z) < d - 0.1)) {
          this.shared[side][i] = 1;
          return d + 0.3;
        }
        if (this.heights.at(x, z)) return Math.max(reach + 0.5, Math.min(d - 0.8, reach + 3.6));
      }
      return reach + 3.6;
    });
  }

  private findKerbs(side: Side) {
    const { n, step } = this;
    const on = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const near = Math.min(...this.turns.map((t) => (Math.abs(t.bend) > 1 / 130 ? Math.abs(this.along(i, t.at)) : 999)));
      const within = this.bend[i] * sign(side) > 1 / 130 && near < 45;
      const swept = this.line[i] * sign(side) > 2.7 && near < 75;
      if (within || swept) on[i] = 1;
    }
    tidyRuns(on, Math.round(14 / step), Math.round(16 / step));
    return blur(on, 1.5);
  }

  /** Whether another piece of the circuit runs where the wall would stand, as where a road crosses itself. */
  crossed(i: number, side: Side) {
    const k = ((i % this.n) + this.n) % this.n;
    // On a bridge one of them passes over the other.
    if (this.circuit.bridge || !this.rivals[k].length) return false;
    const [x, z] = this.point(k, (this.reach[side][k] + 0.2) * sign(side));
    return this.rivals[k].some((j) => Math.hypot(this.x[j] - x, this.z[j] - z) < this.track.half + 0.4);
  }

  /** Whether a tall fence stands on the wall here. In a park, only people need one. */
  fenced(i: number, side: Side) {
    if (!this.park) return true;
    const k = ((i % this.n) + this.n) % this.n;
    if (Math.abs(this.along(k, 0)) < 230) return true;
    if (!this.watched) {
      this.watched = [new Uint8Array(this.n), new Uint8Array(this.n)];
      for (const s of this.stands) {
        for (let t = 0; t <= 60; t++) {
          const { i: at, left } = this.nearest(...along(s.front, t / 60));
          if (at >= 0) for (let j = -9; j <= 9; j++) this.watched[left > 0 ? LEFT : RIGHT][(at + j + this.n) % this.n] = 1;
        }
      }
    }
    return this.watched[side][k] === 1;
  }

  /** Notes the walls and fences, so cameras can tell what they would hide. */
  private markWalls() {
    for (const side of SIDES) {
      for (let i = 0; i < this.n; i++) {
        if (this.atGarages(i, side)) continue;
        const tall = this.fenced(i, side) ? FENCE_HEIGHT : 1;
        for (const out of [0.3, 0.9]) this.heights.mark(...this.point(i, (this.reach[side][i] + out) * sign(side)), tall + 0.6 + this.lift[i]);
        // The bank that a raised road stands on, which nothing else may be built on.
        if (this.lift[i] > 0.3) for (let out = 1; out < this.lift[i] * 1.7 + 2; out += 1.4) this.heights.mark(...this.point(i, (this.reach[side][i] + out) * sign(side)), Math.max(0.5, this.lift[i] - out / 1.7));
      }
    }
  }
}

/** An outline with a box round it, which is quicker to look in. */
export interface Outline {
  ring: Flat[];
  box: [number, number, number, number];
}
export function boxed(ring: Flat[]): Outline {
  const box: Outline['box'] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const [x, z] of ring) {
    box[0] = Math.min(box[0], x);
    box[1] = Math.min(box[1], z);
    box[2] = Math.max(box[2], x);
    box[3] = Math.max(box[3], z);
  }
  return { ring, box };
}
/** Whether a place is inside any of some outlines. */
export const within = (list: Outline[], x: number, z: number) => list.some(({ ring, box }) => x > box[0] && x < box[2] && z > box[1] && z < box[3] && inside(ring, x, z));

export const outlineOf = (s: Stand): Flat[] => [...s.front, ...s.back.slice().reverse()];
/** Height of a stand's last row, in metres. */
export const topOf = (s: Stand) => 1.7 + (s.rows ?? 25) * 0.44;

/** A smooth bump, 1 in the middle. */
export const bell = (x: number, spread: number) => Math.exp(-((x / spread) ** 2));

/** The place `t` of the way along a path of straight pieces. */
export function along(path: Flat[], t: number): Flat {
  const lengths = path.slice(1).map((p, i) => Math.hypot(p[0] - path[i][0], p[1] - path[i][1]));
  let left = Math.min(1, Math.max(0, t)) * lengths.reduce((a, b) => a + b, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (left <= lengths[i] || i === lengths.length - 1) {
      const k = left / lengths[i];
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * k, path[i][1] + (path[i + 1][1] - path[i][1]) * k];
    }
    left -= lengths[i];
  }
  return path[0];
}

/** Closes short gaps and drops short runs in a closed list of 0s and 1s. */
function tidyRuns(on: Float32Array, gap: number, short: number) {
  const n = on.length;
  for (const [value, size] of [[0, gap], [1, short]]) {
    for (let i = 0; i < n; i++) {
      if (on[i] !== value || on[(i - 1 + n) % n] === value) continue;
      let run = 0;
      while (run < n && on[(i + run) % n] === value) run++;
      if (run < size) for (let k = 0; k < run; k++) on[(i + k) % n] = 1 - value;
    }
  }
}

function blur(list: Float32Array, spread: number) {
  const n = list.length;
  const reach = Math.ceil(spread * 3);
  const weights = Array.from({ length: reach * 2 + 1 }, (_, k) => Math.exp(-(((k - reach) / spread) ** 2) / 2));
  const sum = weights.reduce((a, b) => a + b, 0);
  return list.map((_, i) => {
    let v = 0;
    for (let k = -reach; k <= reach; k++) v += list[(i + k + n) % n] * weights[k + reach];
    return v / sum;
  });
}
