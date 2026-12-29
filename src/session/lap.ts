import type { Track } from '../track/track';

/** Round figures for a current Formula 1 car. Tuned by feel, not measured from one. */
const MASS = 800;
/** Most power in watts from the engine, which is about right for 2026, and from the electric motor, which is the rule. */
const ENGINE = 400_000;
const MOTOR = 350_000;
const GRAVITY = 9.81;
const GRIP = 1.75;
/** Half the air density times the area that drags, or presses down, in kg/m. */
const DRAG = 0.95;
/** With both wings open. */
const DRAG_OPEN = 0.76;
const DOWNFORCE = 2.3;
/** The rear tyres push the car, and all four slow it. */
const PUSH_SHARE = 0.62;
const TOP = 101;

/** A part of the lap, in metres from the start line. It can run over the line. */
export interface Zone {
  from: number;
  to: number;
}
/** Seconds the wings' flaps take to swing all the way. The 2026 rules allow 0.4. The air helps to push them shut. */
const SWING = { open: 0.25, shut: 0.15 };
/** Moves the flaps on by some seconds. They are at 0 when shut and 1 when wide open. */
export const swingFlap = (from: number, open: boolean, seconds: number) =>
  open ? Math.min(1, from + seconds / SWING.open) : Math.max(0, from - seconds / SWING.shut);

export const inZone = (zones: Zone[], distance: number) =>
  zones.some(({ from, to }) => (from < to ? distance >= from && distance < to : distance >= from || distance < to));

/** Share of their grip that tyres keep even when they skim over the water, as some of the tread still finds the road. */
const SKIM = 0.35;
/** Water lifts tyres off the road as the car speeds up. This is the share of their grip that is left. At a speed of `float`, half of what they can lose has gone. */
const touching = (speed: number, float: number) => SKIM + (1 - SKIM) / (1 + (speed / float) ** 3);
/** Most grip the tyres can give at this speed, in m/s². */
const hold = (speed: number, grip: number, float = Infinity) => grip * GRIP * (GRAVITY + (DOWNFORCE * speed * speed) / MASS) * touching(speed, float);
/** What is left of it while cornering. */
const spare = (speed: number, bend: number, grip: number, float?: number) => {
  const all = hold(speed, grip, float);
  const used = Math.min(1, (speed * speed * Math.abs(bend)) / all);
  return all * Math.sqrt(1 - used * used);
};
const drag = (speed: number, open: boolean) => ((open ? DRAG_OPEN : DRAG) * speed * speed) / MASS + 0.15;
/**
 * What the electric motor may add at this speed, by the formulas in article C5.2.8 of the 2026 rules.
 * From 290 km/h it fades, and is gone by 345. In overtake mode it stays at full power to 337, and is gone by 355.
 */
function motor(speed: number, overtake: boolean) {
  const kmh = speed * 3.6;
  const most = overtake ? 7100 - 20 * kmh : kmh < 340 ? 1800 - 5 * kmh : 6900 - 20 * kmh;
  return Math.max(0, Math.min(MOTOR, most * 1000));
}
/** Above this speed, in m/s, the motor fades unless the car is in overtake mode. */
export const FADES = 290 / 3.6;
const thrust = (speed: number, overtake: boolean) => (ENGINE + motor(speed, overtake)) / (MASS * Math.max(speed, 12));

/** How hard the wheels have to push to change speed by `gain` m/s², on top of the air holding the car back. Below zero, they brake. */
export const effort = (speed: number, gain: number, open: boolean) => gain + drag(speed, open);

/** How hard the pedals are pressed to change speed by `gain` m/s² at this speed. */
export function pedals(speed: number, gain: number, open: boolean, overtake: boolean) {
  const wanted = effort(speed, gain, open);
  if (wanted >= 0) return { throttle: Math.min(1, wanted / Math.min(thrust(speed, overtake), hold(speed, 1) * PUSH_SHARE)), brake: 0 };
  return { throttle: 0, brake: Math.min(1, -wanted / (hold(speed, 1) * 0.92)) };
}

/** Metres between the samples of a survey. */
const STEP = 2;

/** The racing line measured every `STEP` metres, from the start line to a little past the end of the lap. */
export interface Survey {
  /** Bend in 1/m, positive to the left. */
  bend: Float64Array;
  /** Length of the line for each metre of road. */
  stretch: Float64Array;
  /** Metres left of the middle of the road. */
  left: Float64Array;
  /** Whether the wings may be open here. */
  open: boolean[];
}

export function survey(track: Track, zones: Zone[]): Survey {
  const line = Array.from({ length: Math.ceil((track.length + 700) / STEP) }, (_, i) => track.line(i * STEP));
  const list = (get: (l: (typeof line)[0]) => number) => Float64Array.from(line, get);
  return {
    bend: list((l) => l.bend),
    stretch: list((l) => l.stretch),
    left: list((l) => l.left),
    open: line.map((_, i) => inZone(zones, (i * STEP) % track.length)),
  };
}

/** Reads a list that has one entry every `STEP` metres. */
export function pick(list: Float64Array, distance: number) {
  const u = Math.min(distance / STEP, list.length - 1.001);
  const i = Math.floor(u);
  return list[i] + (list[i + 1] - list[i]) * (u - i);
}

/** What a lap allows at each point: the most speed from which the car can still make every bend ahead, and its grip. */
export interface Limits {
  speeds: Float64Array;
  grips: Float64Array;
  /** The speed in m/s at which water has half lifted the tyres. Infinity on a dry road. */
  float: number;
}

/**
 * Finds the limit in each bend, then how late the car can brake for it.
 * `grip` is how well this lap is driven at each distance, where 1 is perfect.
 */
export function limitsOf({ bend, stretch }: Survey, grip: (distance: number) => number, float = Infinity): Limits {
  const n = bend.length;
  const grips = bend.map((_, i) => grip(i * STEP));
  const speeds = bend.map((k, i) => {
    // Speed raises downforce, so solve v²·bend = grip·(g + k·v²) for v.
    const m = grips[i] * GRIP;
    const left = Math.abs(k) - (m * DOWNFORCE) / MASS;
    const dry = left > 0 ? Math.min(TOP, Math.sqrt((m * GRAVITY) / left)) : TOP;
    if (float === Infinity || hold(dry, grips[i], float) >= dry * dry * Math.abs(k)) return dry;
    // Water takes more away the faster the car goes, which has no neat answer, so close in on it.
    let [low, high] = [0, dry];
    for (let n = 0; n < 12; n++) {
      const v = (low + high) / 2;
      if (hold(v, grips[i], float) > v * v * Math.abs(k)) low = v;
      else high = v;
    }
    return low;
  });
  for (let i = n - 2; i >= 0; i--) {
    const v = speeds[i + 1];
    const slow = spare(v, bend[i + 1], grips[i + 1], float) * 0.92 + drag(v, false);
    speeds[i] = Math.min(speeds[i], Math.sqrt(v * v + 2 * slow * STEP * stretch[i]));
  }
  return { speeds, grips, float };
}

/** How hard the car can speed up, in m/s². `open` is for its wings, `tow` is the share of drag that a car ahead takes away, and `float` is as in `Limits`. */
export function surge(speed: number, bend: number, grip: number, open: boolean, tow = 0, overtake = false, float = Infinity) {
  return Math.min(thrust(speed, overtake), spare(speed, bend, grip, float) * PUSH_SHARE) - drag(speed, open) * (1 - tow);
}

/** The speed to drive at each point of a survey on a clear road, in m/s. */
export type Plan = Float64Array;

export function planLap(road: Survey, startSpeed: number, grip: (distance: number) => number, float = Infinity): Plan {
  const { speeds, grips } = limitsOf(road, grip, float);
  speeds[0] = Math.min(speeds[0], startSpeed);
  for (let i = 1; i < speeds.length; i++) {
    const v = speeds[i - 1];
    // In the wet only the front wing may open, which hardly makes the car faster.
    const gain = surge(v, road.bend[i - 1], grips[i - 1], road.open[i] && float === Infinity, 0, false, float);
    speeds[i] = Math.min(speeds[i], Math.sqrt(Math.max(1, v * v + 2 * gain * STEP * road.stretch[i])));
  }
  return speeds;
}

/** How long a planned lap takes to reach each of `marks`, which are metres from the start line in order. */
export function timeLap(plan: Plan, { stretch }: Survey, marks: number[]) {
  const out: number[] = [];
  let time = 0;
  for (let i = 0; out.length < marks.length; i++) {
    const took = (2 * STEP * ((stretch[i] + stretch[i + 1]) / 2)) / (plan[i] + plan[i + 1]);
    while (out.length < marks.length && marks[out.length] <= (i + 1) * STEP) out.push(time + took * (marks[out.length] / STEP - i));
    time += took;
  }
  return out;
}
