import { COMPOUNDS, type Compound } from '../tyres/compounds';
import { effort, pick, planLap, timeLap, type Survey } from './lap';
import { floatOf, freshTyres, gripOf, kindOf, stateOf, workTyres, wornBy, type State, type Tyres } from './tyres';

/** Grip that a good driver uses, from 0 to 1. */
const SKILL = 0.975;
/** Most tread that a car can go on with. After this there is only the cord. */
export const BARE = 0.97;

/** One lap of a stint, and the tyres at the end of it. */
export interface Lap {
  time: number;
  /** Share of the tread that is gone, averaged over the four. */
  worn: number;
  /** °C inside the rubber. */
  core: number;
  grained: number;
  blistered: number;
  state: State;
}

/**
 * Drives one car by itself for `laps` laps on one set of tyres, or until they are worn
 * through. It is the same physics as the race, with nobody in the way. `water` is the
 * millimetres of it on the road, and `hurry` as in `workTyres`.
 */
export function stint(road: Survey, length: number, compound: Compound, water: number, laps: number, hurry = 1): Lap[] {
  const tyres = freshTyres(compound);
  const out: Lap[] = [];
  let speed = 70;
  while (out.length < laps && wornBy(tyres) < BARE) {
    // The tyres change during the lap, so drive it in pieces, each with the grip they have by then.
    const [time, end] = drive(road, length, tyres, water, speed, hurry);
    speed = end;
    out.push({ time, worn: wornBy(tyres), core: tyres.core, grained: tyres.grained, blistered: tyres.blistered, state: stateOf(tyres, water) });
  }
  return out;
}

const PIECES = 3;
/** One lap. Returns its time and the speed over the line. */
function drive(road: Survey, length: number, tyres: Tyres, water: number, speed: number, hurry: number): [number, number] {
  let time = 0;
  const STEP = 8;
  for (let piece = 0; piece < PIECES; piece++) {
    const [from, to] = [(length * piece) / PIECES, (length * (piece + 1)) / PIECES];
    const grip = gripOf(tyres, water) * SKILL;
    const plan = planLap(road, speed, () => grip, floatOf(tyres, water));
    const [before, after] = timeLap(plan, road, [Math.max(from, 0.01), to]);
    time += after - before;
    for (let s = from; s < to; s += STEP) {
      const [a, b] = [pick(plan, s), pick(plan, s + STEP)];
      const seconds = (STEP * pick(road.stretch, s) * 2) / (a + b);
      const side = a * a * pick(road.bend, s);
      workTyres(tyres, a, effort(a, (b - a) / seconds, road.open[Math.floor(s / 2)] && water < 0.03), side, water, seconds, hurry);
    }
    speed = pick(plan, to);
  }
  return [time, speed];
}

/** Depths of water in millimetres that `paceTable` works out. */
export const DEPTHS = [0, 0.05, 0.1, 0.15, 0.2, 0.3, 0.4, 0.6, 0.8, 1, 1.25, 1.5, 1.75, 2, 2.5, 3];

const RUN_UP = 690;

/** Lap times in seconds on new, warm tyres: one list for each of `COMPOUNDS`, with one time for each of `DEPTHS`. */
export type Pace = number[][];

export function paceTable(road: Survey, length: number): Pace {
  return COMPOUNDS.map((compound) => {
    const tyres = { ...freshTyres(compound), core: kindOf(compound).works[0] };
    return DEPTHS.map((water) => {
      const grip = gripOf(tyres, water) * SKILL;
      const plan = planLap(road, 70, () => grip, floatOf(tyres, water));
      // Timed from a little way in, so that how fast it began does not matter.
      const [from, to] = timeLap(plan, road, [RUN_UP, length + RUN_UP]);
      return to - from;
    });
  });
}

/** Reads the table between its depths. */
export function paceAt(times: number[], water: number) {
  const last = DEPTHS.length - 1;
  let i = 1;
  while (i < last && DEPTHS[i] < water) i++;
  const k = Math.min(1, (water - DEPTHS[i - 1]) / (DEPTHS[i] - DEPTHS[i - 1]));
  return times[i - 1] + (times[i] - times[i - 1]) * k;
}
