import { COMPOUNDS, type Compound } from '../tyres/compounds';
import { mark } from './grid';
import { pick, surge, type Survey } from './lap';
import type { Runner } from './race';

/**
 * A circuit's pit lane. Distances are metres from the start line along the middle of the
 * road, and below zero before it.
 */
export interface PitLane {
  /** Where a car is told to come in, and where it turns off the road. */
  call: number;
  entry: number;
  /** The speed limit holds between these two. */
  slow: number;
  free: number;
  /** Where the car is back on the road. */
  join: number;
  /** The lane cars drive along, as `[distance, left]`. */
  lane: [number, number][];
  /** The first box, metres from one to the next, and how far left cars stop. */
  first: number;
  apart: number;
  box: number;
  /** Which side of the road it is on: 1 for the left, or -1 for the right. Every sideways place here counts from the middle of the road towards that side. */
  side: 1 | -1;
  /** Whether cars that are coming in have to brake for the entry while they are still on the road. */
  brake?: boolean;
}

/** One car's trip through the lane. */
export interface Visit {
  /** `called` until it leaves the road, then on its way `in`, standing at its `box`, and going `out`. */
  phase: 'called' | 'in' | 'box' | 'out';
  stop: Stop;
  /** Whether it has its new tyres. */
  fitted: boolean;
  /** Where across the road it turned off. */
  from: number;
  /** Metres along the road for each metre driven, and how the car's path slants and bends. */
  per: number;
  slope: number;
  bend: number;
}

/** What happens at one wheel, in seconds after the car stops: nut loose, old wheel off, new one on, nut tight. */
export interface Corner {
  loose: number;
  off: number;
  on: number;
  tight: number;
}

/** Everything one stop will take. The race, the crew and the panel all read their timing from here. */
export interface Plan {
  /** Front then rear, with the wheel on the garage's side first. */
  corners: Corner[];
  /** When the car starts to come down, and when it is let go. */
  down: number;
  total: number;
}

/** `idle` in the garage, `ready` and waiting for a car, `working` on it, `held` for traffic, then `away`. */
export type StopState = 'idle' | 'ready' | 'working' | 'held' | 'away';

/** A team's box, and the stop going on there. */
export interface Stop {
  readonly team: string;
  readonly at: number;
  state: StopState;
  /** Race time when the state began. */
  since: number;
  /** Who is coming in, being worked on, or has just left. */
  driver: string | null;
  worn: Compound;
  fresh: Compound;
  plan: Plan | null;
  /** Seconds the car has stood still so far, or stood in all once it has gone. */
  time: number;
  count: number;
  best: number;
}

/** 80 km/h. */
const LIMIT = 80 / 3.6;
/** How hard cars slow and speed up in the lane, in m/s². */
const EASE = { slow: 11, stop: 9, go: 9, road: 20 };
/** Metres before the box where a car leaves the lane, and after it where it is back in it. */
const TURN = { in: 16, straight: 3, out: 15 };
/** Seconds the car takes to go up on the jacks, and to come down. */
const JACK = 0.3;
/** Seconds after a car leaves before its crew goes back in. */
export const LINGER = 5;

const smooth = (t: number) => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
const [HARD, MEDIUM, SOFT] = COMPOUNDS;
const slick = (c: Compound) => c.tread === 'slick';

/** How long each part of a stop will take. `roll` gives numbers from 0 to 1. Most stops are quick, and now and then a nut sticks. */
function planStop(roll: (k: number) => number): Plan {
  const stuck = roll(20) < 0.13 ? Math.floor(roll(21) * 4) : -1;
  const corners = [0, 1, 2, 3].map((i): Corner => {
    const loose = 0.42 + roll(i) * 0.12;
    const off = loose + 0.34 + roll(i + 4) * 0.1;
    const on = off + 0.38 + roll(i + 8) * 0.12;
    return { loose, off, on, tight: on + 0.36 + roll(i + 12) * 0.32 + (i === stuck ? 1 + roll(22) * 2.6 : 0) };
  });
  const down = Math.max(...corners.map((c) => c.tight)) + 0.06;
  return { corners, down, total: down + JACK + 0.05 + roll(16) * 0.12 };
}

/** How far up the car is, from 0 to 1, some seconds into a stop. */
export const liftAt = (plan: Plan, time: number) => smooth((time - 0.08) / JACK) * (1 - smooth((time - plan.down) / JACK));

/** Which wheels are off, one bit for each, in the order of `corners`. */
export const bareAt = (plan: Plan, time: number) => plan.corners.reduce((bits, c, i) => bits | (time >= c.off - 0.18 && time < c.on ? 1 << i : 0), 0);

/** How far left of the road's middle the lane runs at a place, for a car that turned off the road at `from`. */
export function laneAt({ lane, entry, slow, side }: PitLane, u: number, from: number) {
  if (u < slow) return from + (lane[0][1] * side - from) * smooth((u - entry) / (slow - entry));
  for (let i = 1; i < lane.length; i++) {
    const [[a, p], [b, q]] = [lane[i - 1], lane[i]];
    if (u < b) return (p + (q - p) * smooth((u - a) / (b - a))) * side;
  }
  return lane[lane.length - 1][1] * side;
}

/** The most speed, in m/s, at which a car on its way in can still slow down for the entry, from `far` metres before it. */
export const entrySpeed = ({ entry, slow }: PitLane, far: number) => Math.sqrt(LIMIT * LIMIT + 2 * EASE.slow * 0.8 * (slow - entry) + 2 * EASE.road * far);

/** The boxes, the crews' stops, and the cars in the lane. */
export class Pits {
  readonly stops: Stop[];
  private inside: Runner[] = [];
  /** Millimetres of water in the lane, where cars have to brake and pull away more gently. */
  water = 0;

  /** `teams` are in the order of their boxes. */
  constructor(readonly lane: PitLane, teams: string[], private road: Survey, private length: number) {
    this.stops = teams.map((team, k) => ({
      team, at: lane.first + k * lane.apart, state: 'idle', since: 0, driver: null, worn: HARD, fresh: HARD, plan: null, time: 0, count: 0, best: Infinity,
    }));
  }

  reset() {
    this.inside = [];
    for (const s of this.stops) Object.assign(s, { state: 'idle', since: 0, driver: null, plan: null, time: 0, count: 0, best: Infinity });
  }

  /** Metres from the start line, below zero before it. */
  private along = (run: Runner) => (run.distance > this.length / 2 ? run.distance - this.length : run.distance);

  /**
   * Gets the crew ready for a car. It has to stay out for another lap when they are busy with
   * the other one. `wanted` is the tyre to fit. Without it, the crew picks a dry one.
   */
  call(run: Runner, team: string, worn: Compound, wanted: Compound | null, clock: number, luck: number) {
    const stop = this.stops.find((s) => s.team === team)!;
    if (stop.state !== 'idle') return false;
    const roll = (k: number) => (mark(run.id, 31 + k) + luck * (17 + k) + run.lap * 0.379 * (k + 1)) % 1;
    // Never the same again straight away, and the hard ones less often. After rain it does not matter, so mostly soft.
    const choice = [SOFT, MEDIUM, HARD].filter((c) => c !== worn);
    const fresh = wanted ?? choice[roll(17) < (slick(worn) ? 0.6 : 0.7) ? 0 : 1];
    Object.assign(stop, { state: 'ready', since: clock, driver: run.id, worn, fresh, plan: planStop(roll), time: 0 });
    run.pit = { phase: 'called', stop, fitted: false, from: 0, per: 1, slope: 0, bend: 0 };
    return true;
  }

  /** Takes a car that was called off the road, once it is at the entry. */
  enter(run: Runner) {
    if (run.pit?.phase !== 'called') return;
    run.pit.phase = 'in';
    run.pit.from = run.left;
    run.attack = null;
    this.inside.push(run);
  }

  /** How far left of the road's middle a car runs at a place in the lane. */
  private path({ stop, from }: Visit, u: number) {
    const left = laneAt(this.lane, u, from);
    if (u < this.lane.slow) return left;
    const off = u - stop.at;
    const aside = off < 0 ? smooth((off + TURN.in) / (TURN.in - TURN.straight)) : 1 - smooth((off - 0.6) / TURN.out);
    return left + (this.lane.box * this.lane.side - left) * aside;
  }

  /** Whether a car can pull out of its box without getting in the way of one in the lane. */
  private clear(run: Runner, u: number) {
    return !this.inside.some((o) => o !== run && o.pit!.phase !== 'box' && this.along(o) > u - 34 && this.along(o) < u + 12);
  }

  /** Moves a car in the lane on by `dt` seconds, and says how far it went along the road. */
  drive(run: Runner, dt: number, clock: number) {
    const visit = run.pit!;
    const { stop } = visit;
    const { slow, free, join } = this.lane;
    const u = this.along(run);

    if (visit.phase === 'box') {
      const { plan } = stop;
      stop.time += dt;
      run.speed = run.gain = run.slide = 0;
      if (stop.time < plan!.total) return 0;
      if (stop.state === 'working') {
        stop.state = 'held';
        stop.since = clock;
      }
      if (!this.clear(run, u)) return 0;
      visit.phase = 'out';
      stop.state = 'away';
      stop.since = clock;
      stop.count++;
      stop.best = Math.min(stop.best, stop.time);
    }

    // The fastest it may go here: down to the limit, along the lane, and in to the box.
    const calm = 1 - 0.4 * Math.min(1, this.water / 0.4);
    let most = u < slow ? Math.sqrt(LIMIT * LIMIT + 2 * EASE.slow * calm * (slow - u)) : u < free ? LIMIT : Infinity;
    if (visit.phase === 'in') {
      const left = stop.at - u;
      most = Math.min(most, Math.sqrt(2 * EASE.stop * calm * Math.max(0, left)) + 0.25);
      if (left < TURN.in + 4) most = Math.min(most, 16);
    }
    for (const o of this.inside) {
      const gap = this.along(o) - u;
      // A car standing in its box, or turning in to it, is out of the way.
      if (o === run || gap <= 0 || gap > 45 || o.pit!.phase === 'box' || (o.pit!.phase === 'in' && o.pit!.stop.at - this.along(o) < 6)) continue;
      most = Math.min(most, o.speed + Math.max(-6, (gap - 9) * 0.9));
    }
    const push = Math.min(u > free ? 20 : EASE.go, surge(run.speed, 0, 0.95, false)) * calm;
    const next = Math.max(0, Math.min(run.speed + push * dt, Math.max(most, run.speed - 14 * dt)));
    run.gain += ((next - run.speed) / dt - run.gain) * Math.min(1, dt / 0.04);
    run.speed = next;

    const STEP = 0.5;
    const [a, b, c] = [this.path(visit, u - STEP), this.path(visit, u), this.path(visit, u + STEP)];
    visit.slope = (c - a) / (2 * STEP);
    visit.bend = (a + c - 2 * b) / (STEP * STEP);
    // The inside of a bend in the road is shorter, and a slanting path is longer.
    const s = run.distance;
    const across = pick(this.road.stretch, s) - (b - pick(this.road.left, s)) * pick(this.road.bend, s);
    visit.per = 1 / (across * Math.hypot(1, visit.slope));
    let moved = next * dt * visit.per;
    if (visit.phase === 'in' && (u + moved >= stop.at - 0.01 || (next < 0.3 && stop.at - u < 0.1))) {
      moved = Math.max(0, stop.at - u);
      visit.phase = 'box';
      visit.slope = visit.bend = 0;
      run.speed = 0;
      stop.state = 'working';
      stop.since = clock;
      stop.time = 0;
    }
    run.left = this.path(visit, u + moved);
    run.slide = visit.slope * run.speed * visit.per;
    run.distance += moved;
    if (visit.phase === 'out' && u + moved >= join) {
      this.inside = this.inside.filter((o) => o !== run);
      run.pit = null;
      run.drift = run.slide;
      run.onLine = 0;
      // Keep to its own side while it gets up to speed, so that nobody has to swerve.
      run.pressed = clock + 2.5;
      run.shut = clock + 3;
      run.aim = run.left;
    }
    return moved;
  }

  /** Sends crews back in once their car has been gone a while. */
  tidy(clock: number) {
    for (const s of this.stops) if (s.state === 'away' && clock - s.since > LINGER) s.state = 'idle';
  }
}

/** Out of everyone's way: in the lane, and not just on the way there. */
export const offTheRoad = (run: Runner) => run.pit !== null && run.pit.phase !== 'called';
