import type { PitLane } from '../session/pits';
import { limitsOf, planLap, survey, timeLap, type Zone } from '../session/lap';
import type { Track } from './track';

/**
 * Maps say where the road goes, and little else. This works the rest out from its shape: where
 * the turns are, where cars may open their wings, where the overtake lines and sectors go, and
 * a pit lane that fits. The places are ours, and not the ones Formula 1 uses.
 */
export interface Derived {
  turns: number[];
  sectorEnds: number[];
  straights: Zone[];
  overtake: { detect: number; activate: number };
  speedTrap: number;
  /** The turns at the end of each straight, counting from 0. */
  stops: number[];
  settle: number;
  pits: PitLane;
}

/** What is known about a circuit's pit lane: which side it is on, and where it leaves and joins the road, in metres from the start line. */
export interface PitHint {
  side: 1 | -1;
  entry?: number;
  exit?: number;
}

/** Metres between samples here. */
const STEP = 2;
/** Grip of a good lap, as in the race. */
const GRIP = 0.975;

/** `numbered` is how many turns the circuit has, or about where each of them is. */
export function derive(track: Track, numbered: number | number[], hint: PitHint): Derived {
  const L = track.length;
  const n = Math.floor(L / STEP);
  const wrap = (i: number) => ((i % n) + n) % n;
  /** Bend of the middle of the road in 1/m, positive to the left. */
  const bend = Float64Array.from({ length: n }, (_, i) => {
    const turned = track.at(i * STEP + 5).heading - track.at(i * STEP - 5).heading;
    return Math.atan2(Math.sin(turned), Math.cos(turned)) / 10;
  });
  const turns = typeof numbered === 'number' ? findTurns(bend, numbered) : numbered.map((at) => tightest(bend, at));

  // Drive one lap by itself, to see where it is flat out and where it brakes.
  const road = survey(track, []);
  const grip = () => GRIP;
  const plan = planLap(road, 75, grip);
  const limits = limitsOf(road, grip).speeds;
  // Lists run a little past the line, so read the second time round it.
  const speed = (i: number) => (i * STEP < 600 ? plan[wrap(i) + n] ?? plan[wrap(i)] : plan[wrap(i)]);
  const speeds = Float64Array.from({ length: n }, (_, i) => speed(i));
  const straights = findStraights(track, speeds, L);

  /** The straight that the lap ends on, or failing that the one that starts soonest after the last turn. */
  const home = straights.find((z) => z.from > z.to) ?? straights.reduce((a, b) => (span(b, L) > span(a, L) ? b : a));
  const activate = home.from;
  // Just before the corner that leads on to it.
  const before = turns.filter((t) => ahead(t, activate, L) < 400).sort((a, b) => ahead(a, activate, L) - ahead(b, activate, L))[0] ?? activate - 70;
  const detect = (before - 37 + L) % L;

  // The first turn after each straight, as long as it is close.
  const stops = [...new Set(straights.map((z) => turns.reduce((a, _, k) => (ahead(z.to, turns[k], L) < ahead(z.to, turns[a], L) ? k : a), 0)))].filter((k) => straights.some((z) => ahead(z.to, turns[k], L) < 260));

  let trap = home;
  for (const z of straights) if (speeds[wrap(Math.round(z.to / STEP) - 12)] > speeds[wrap(Math.round(trap.to / STEP) - 12)] + 0.4) trap = z;

  // Three parts that take about as long as each other, to the nearest ten metres.
  const marks = Array.from({ length: 200 }, (_, i) => ((i + 1) * L) / 200);
  const times = timeLap(plan, road, marks);
  const third = (k: number) => Math.round(marks[times.findIndex((t) => t >= (times[199] * k) / 3)] / 10) * 10;

  // Cars leave the grid side by side, and need to be in line before the first corner.
  const first = limits.findIndex((v, i) => v < 72 || (i > 20 && Math.abs(bend[wrap(i)]) > 1 / 90));
  return {
    turns, straights, stops, sectorEnds: [third(1), third(2)], overtake: { detect, activate }, speedTrap: (trap.to - 45 + L) % L,
    settle: Math.max(40, Math.min(190, first * STEP - 70)),
    pits: findPits(track, bend, hint),
  };
}

/** Metres from one place forward to another. */
const ahead = (from: number, to: number, length: number) => (to - from + length) % length;
const span = (z: Zone, length: number) => ahead(z.from, z.to, length);

/** The sharpest place within a few metres of `about`. */
function tightest(bend: Float64Array, about: number) {
  const n = bend.length;
  let best = Math.round(about / STEP);
  for (let i = best - 7, end = best + 7; i <= end; i++) if (Math.abs(bend[(i + n) % n]) > Math.abs(bend[best])) best = (i + n) % n;
  return best * STEP;
}

/**
 * Where each turn is tightest. Every bend is found first, and the ones that turn the road the
 * most are kept, as many as the circuit is known to have.
 */
function findTurns(bend: Float64Array, count: number) {
  const n = bend.length;
  const at = (i: number) => bend[((i % n) + n) % n];
  const start = bend.findIndex((_, i) => Math.abs(at(i)) < 1 / 900);
  const found: { at: number; score: number }[] = [];
  const note = (from: number, to: number) => {
    let [best, angle] = [from, 0];
    for (let i = from; i < to; i++) {
      angle += Math.abs(at(i)) * STEP;
      if (Math.abs(at(i)) > Math.abs(at(best))) best = i;
    }
    // A long gentle bend turns the road as far as a chicane does, but the chicane has a number of its own.
    found.push({ at: (best % n) * STEP, score: angle * Math.min(1.6, Math.sqrt(Math.abs(at(best)) * 60)) });
  };
  for (let i = start; i < start + n; ) {
    if (Math.abs(at(i)) <= 1 / 900) {
      i++;
      continue;
    }
    const side = Math.sign(at(i));
    let to = i + 1;
    while (to < start + n && Math.sign(at(to)) === side && Math.abs(at(to)) > 1 / 900) to++;
    // One long bend can be two turns, with a straighter piece between them.
    let from = i;
    let [peak, dip, dipAt] = [0, Infinity, i];
    for (let k = i; k < to; k++) {
      const v = Math.abs(at(k));
      if (dip < Infinity && v > dip * 1.75 && v > 1 / 260 && peak > dip * 1.75) {
        note(from, dipAt);
        [from, peak, dip] = [dipAt, v, Infinity];
      }
      if (v > peak) [peak, dip] = [v, Infinity];
      else if (v < dip) [dip, dipAt] = [v, k];
    }
    note(from, to);
    i = to;
  }
  return found.sort((a, b) => b.score - a.score).slice(0, count).map((t) => t.at).sort((a, b) => a - b);
}

/** Every stretch that is long and straight enough to open the wings on: from just after one corner to the braking point for the next. */
function findStraights(track: Track, speeds: Float64Array, L: number): Zone[] {
  const n = speeds.length;
  const at = (i: number) => ((i % n) + n) % n;
  const line = Float64Array.from({ length: n }, (_, i) => Math.abs(track.line(i * STEP).bend));
  for (const [tightest, shortest] of [[1 / 520, 330], [1 / 420, 240], [1 / 220, 150]]) {
    const ok = (i: number) => line[at(i)] < tightest && speeds[at(i + 1)] >= speeds[at(i)] - 0.03 && speeds[at(i)] > 42;
    const start = speeds.findIndex((_, i) => !ok(i));
    const zones: Zone[] = [];
    for (let i = start; i < start + n; i++) {
      if (!ok(i)) continue;
      let to = i;
      while (ok(to)) to++;
      // A kink taken flat out does not end a straight.
      const most = to + 60;
      for (let k = to; k < most && line[at(k)] < 1 / 330 && speeds[at(k)] > 70; k++) if (ok(k)) {
        while (ok(k)) k++;
        to = k;
      }
      if ((to - i) * STEP >= shortest) zones.push({ from: Math.round((at(i) * STEP) / 10) * 10, to: Math.round((at(to) * STEP) / 10) * 10 });
      i = to;
    }
    if (zones.length) return zones.map((z) => ({ from: z.from % L, to: z.to % L })).sort((a, b) => a.from - b.from);
  }
  return [];
}

/** The boxes, and what they need on either side, in metres. */
const TEAMS = 11;
const PIT = {
  /** From where a car leaves the road to the speed limit, and from the end of the limit back to the road. */
  in: 56, out: 44,
  /** Clear lane before the first box and after the last. */
  before: 24, after: 18,
  apart: { least: 13.2, most: 20.3 },
  /** How far the lane may reach either way from the start line. */
  most: 430,
};

/** Fits a pit lane beside the start line, as far along the real one as the bends allow. */
function findPits(track: Track, bend: Float64Array, { side, entry, exit }: PitHint): PitLane {
  const n = bend.length;
  const { half } = track;
  const near = Array.from({ length: Math.floor(track.length / 8) }, (_, i) => ({ s: i * 8, ...track.at(i * 8) }));
  /** Whether the lane and the garages fit beside the road here: not wrapped round the inside of a tight bend, and clear of any other piece of road. */
  const room = (u: number) => {
    const inner = bend[((Math.round(u / STEP) % n) + n) % n] * side;
    if (inner > 1 / 48) return false;
    const spot = track.at(u + track.length, side * (half + 17));
    return near.every((p) => {
      const away = Math.abs(((p.s - u + track.length * 1.5) % track.length) - track.length / 2);
      return away < 160 || Math.hypot(p.x - spot.x, p.z - spot.z) > half + 9;
    });
  };
  const reach = (way: 1 | -1) => {
    let u = 0;
    while (Math.abs(u) < PIT.most && room(u + way * 4)) u += way * 4;
    // Not quite up to the corner.
    return Math.abs(u) < PIT.most ? u - way * 12 : u;
  };
  let [from, to] = [reach(-1), reach(1)];
  const need = PIT.in + PIT.before + PIT.after + PIT.out + (TEAMS - 1) * PIT.apart.least;
  // The real lane's ends, as long as that leaves enough of it.
  if (entry !== undefined) from = Math.max(from, Math.min(entry, to - need));
  if (exit !== undefined) to = Math.min(to, Math.max(exit, from + need));
  const spare = to - from - PIT.in - PIT.before - PIT.after - PIT.out;
  const apart = Math.max(PIT.apart.least, Math.min(PIT.apart.most, spare / (TEAMS - 1)));
  const row = apart * (TEAMS - 1);
  const [low, high] = [from + PIT.in + PIT.before, to - PIT.out - PIT.after - row];
  // Most of the garages stand before the line, as nearly everywhere.
  const first = Math.max(low, Math.min(high, -row * 0.62));
  const [lane, wide] = [half + 6.3, half + 11];
  const free = to - PIT.out;
  return {
    side, call: from - 130, entry: from, slow: from + PIT.in, free, join: to,
    lane: [[from + PIT.in, lane], [Math.max(first + row + PIT.after, free - 44), lane], [free, half + 3.8], [to, half - 1.4]],
    first, apart, box: wide, brake: true,
  };
}
