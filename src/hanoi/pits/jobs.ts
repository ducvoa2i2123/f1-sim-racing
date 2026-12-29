import { FRONT_WHEEL, REAR_WHEEL, TYRE_RADIUS } from '../../car/parts/wheels';
import { liftAt, type Stop } from '../../session/pits';
import type { V3 } from '../shapes';

/** Where somebody wants to be, and what they are doing with their body. Places are in the box, as in `Box`. */
export interface Pose {
  x: number;
  z: number;
  /** Which way they face, turned like a car's heading: 0 looks the way the car does. */
  face: number;
  /** 0 stands, 1 kneels. */
  crouch: number;
  /** How far the back leans forward, in radians. */
  lean: number;
  /** Where the middle of each palm is, or null to let the arm hang. The nearer hand takes the nearer place, unless the arms are crossed. */
  hands: [V3 | null, V3 | null];
  crossed?: boolean;
  /** What they are watching. */
  look: V3;
  /** Metres a second they may move at. */
  pace: number;
}

export interface Job {
  name: string;
  /** Where they work, and how, some seconds after the car stopped. Below zero, they are waiting for it. */
  at(stop: Readonly<Stop>, time: number): Pose;
}

/** Where a loose wheel is, and which one: `new` ones arrive in someone's arms, and old ones leave that way. */
export interface LooseWheel {
  /** Index of the person holding it. */
  by: number;
  corner: number;
  fresh: boolean;
}

/** From 0 to 1 between two times, starting and ending gently, as an arm does. */
const smooth = (a: number, b: number, t: number) => {
  const k = Math.min(1, Math.max(0, (t - a) / (b - a)));
  return k * k * k * (k * (k * 6 - 15) + 10);
};
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const between = (a: V3, b: V3, k: number): V3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

/** The four corners of the car: which side, how far along, and which way is away from the middle of the car. */
const CORNERS = [0, 1, 2, 3].map((i) => {
  const wheel = i < 2 ? FRONT_WHEEL : REAR_WHEEL;
  return { side: i % 2 ? -1 : 1, z: wheel.z, hub: wheel.x, half: wheel.half, out: i < 2 ? 1 : -1 };
});
/** Turned to face the car from its left, side 1, or its right, side -1. */
const facing = (side: number) => (side > 0 ? -Math.PI / 2 : Math.PI / 2);
/** Down the lane, where the car comes from. */
const COMING: V3 = [-3.5, 0.8, -26];
const HEARD = -1.1;
/** Metres further back the wheel crews wait while the car swings in, closing up as it stops. */
const back = (t: number) => (t < -0.22 ? 0.4 : 0);

/** Middle of the old wheel as it comes off and is carried away. */
export function oldWheel(stop: Readonly<Stop>, corner: number, t: number): V3 {
  const { side, z, hub, out } = CORNERS[corner];
  const { loose, off } = stop.plan!.corners[corner];
  const on: V3 = [side * hub, TYRE_RADIUS + 0.09, z];
  const clear: V3 = [side * (hub + 0.55), 0.46, z - out * 0.12];
  const down: V3 = [side * (hub + 1.7), 0.37, z - out * 0.72];
  // Off and away in one sweep: it is already moving when it clears the axle.
  const [pull, carry] = [smooth(loose, off + 0.12, t), smooth(off - 0.08, off + 0.95, t)];
  const at = between(between(on, clear, pull), down, carry);
  at[1] += Math.sin(Math.PI * carry) * 0.09;
  return at;
}
/** Middle of the new wheel as it goes on. */
export function newWheel(stop: Readonly<Stop>, corner: number, t: number): V3 {
  const { side, z, hub, out } = CORNERS[corner];
  const { off, on } = stop.plan!.corners[corner];
  const wait: V3 = [side * (hub + 0.75), 0.6, z + out * 0.86];
  const near: V3 = [side * (hub + 0.38), TYRE_RADIUS + 0.1, z];
  const home: V3 = [side * hub, TYRE_RADIUS + 0.09, z];
  // Round in front of the axle, then straight on, without stopping in between.
  const lined = off + (on - off) * 0.6;
  return between(between(wait, near, smooth(off - 0.3, lined + 0.05, t)), home, smooth(lined - 0.12, on, t));
}
/** Where the nozzle of a wheel gun is. */
export function gunAt(stop: Readonly<Stop>, corner: number, t: number): V3 {
  const { side, z, hub, half, out } = CORNERS[corner];
  const plan = stop.plan?.corners[corner];
  const nut: V3 = [side * (hub + half + 0.03), TYRE_RADIUS + (t > 0.1 ? 0.09 : 0), z];
  const clear: V3 = [side * (hub + half + 0.42), 0.5, z + out * 0.05];
  const ready: V3 = [clear[0] + side * 0.36, 0.52, clear[2]];
  if (!plan || t < 0) return between(ready, nut, smooth(-0.35, 0, plan ? t : -1));
  if (t < plan.on) return between(nut, clear, smooth(plan.loose, plan.loose + 0.15, t));
  return between(clear, nut, smooth(plan.on - 0.06, plan.on + 0.1, t) * (1 - smooth(plan.tight, plan.tight + 0.18, t)));
}
/** The jacks: how high the end under the car is, and where the handle is. */
export function jackAt(stop: Readonly<Stop>, front: boolean, t: number) {
  const up = stop.plan && t > 0 ? liftAt(stop.plan, t) : 0;
  const end = front ? 1 : -1;
  const gone = stop.plan ? smooth(stop.plan.total - 0.12, stop.plan.total + 0.35, t) : 0;
  // It slides under the car as it stops, and is dragged clear before it goes.
  const aside = front ? gone * 2.1 : smooth(0.25, -0.5, t) * 0.5 + gone * 0.7;
  const z = front ? 3.02 + gone * 0.9 : -2.62 - (1 - smooth(-0.3, 0.12, t)) * 0.8 - gone * 0.8;
  return { x: aside, z, end, up };
}

const gunner = (corner: number): Job => ({
  name: `gun ${corner}`,
  at(stop, t) {
    const { side, z } = CORNERS[corner];
    const plan = stop.plan?.corners[corner];
    const gun = gunAt(stop, corner, t);
    const done = plan && t > plan.tight + 0.15;
    // An arm goes up when the nut is tight.
    const signal: V3 | null = plan && done && t < stop.plan!.total + 0.8 ? [side * 2.0, 1.45, z - 0.1] : null;
    return {
      x: side * (done ? 2.35 : 1.66 + back(t)), z, face: facing(side), crouch: done ? 0.75 : 1, lean: done ? 0.1 : 0.32, pace: 2.6,
      hands: [[gun[0] + side * 0.2, gun[1] - 0.11, gun[2]], signal ?? [gun[0] + side * 0.1, gun[1] + 0.085, gun[2]]], look: t < HEARD ? COMING : done ? [0, 0.7, 0] : [side * 0.7, 0.36, z],
    };
  },
});

const puller = (corner: number): Job => ({
  name: `off ${corner}`,
  at(stop, t) {
    const { side, z, hub, out } = CORNERS[corner];
    const plan = stop.plan?.corners[corner];
    if (!plan || t < 0) {
      return {
        x: side * (1.5 + back(t)), z: z - out * 0.62, face: facing(side) + side * out * 0.4, crouch: 0.55, lean: 0.55, pace: 4,
        hands: [[side * (hub + 0.42 + back(t)), 0.62, z + 0.05], [side * (hub + 0.46 + back(t)), 0.56, z - out * 0.45]], look: t < HEARD ? COMING : [side * hub, 0.36, z],
      };
    }
    const wheel = oldWheel(stop, corner, t);
    const away = smooth(plan.off - 0.2, plan.off + 0.7, t);
    // One hand on each side of the tyre, at nine o'clock and three.
    const hold = (across: number): V3 => [wheel[0] + side * 0.07, wheel[1] + 0.03, wheel[2] + across * 0.37];
    const upright = smooth(plan.off + 0.95, plan.off + 1.4, t);
    return {
      x: side * mix(1.52, 3.15, away), z: z - out * mix(0.42, 0.78, away), face: facing(side) + side * out * 0.3 * (1 - away), crouch: mix(0.55, 0.45, away) * (1 - upright), lean: mix(0.6, 0.55, away) * (1 - upright), pace: 4.5,
      hands: upright > 0.1 ? [null, null] : [hold(1), hold(-1)], look: upright > 0.1 ? [0, 0.8, 0] : wheel,
    };
  },
});

const fitter = (corner: number): Job => ({
  name: `on ${corner}`,
  at(stop, t) {
    const { side, z, out } = CORNERS[corner];
    const plan = stop.plan?.corners[corner];
    const wheel = plan ? newWheel(stop, corner, t) : ([side * 1.5, 0.58, z + out * 0.86] as V3);
    const done = plan && t > plan.on + 0.12;
    const step = plan ? smooth(plan.off - 0.3, plan.on, t) : 0;
    const hold = (across: number): V3 => [wheel[0] + side * 0.07, wheel[1] + 0.02, wheel[2] + across * 0.37];
    return {
      x: side * (done ? 2.5 : mix(2.12, 1.54, step)), z: z + out * (done ? 1.1 : mix(0.98, 0.3, step)), face: facing(side) - side * out * 0.2 * (1 - step), crouch: done ? 0.05 : mix(0.2, 0.62, step), lean: done ? 0.05 : mix(0.25, 0.55, step), pace: 4,
      hands: done ? [null, null] : [hold(1), hold(-1)], look: t < HEARD ? COMING : done ? [0, 0.8, 0] : [side * 0.8, 0.4, z],
    };
  },
});

const jack = (front: boolean): Job => ({
  name: front ? 'front jack' : 'rear jack',
  at(stop, t) {
    const { x, z, end, up } = jackAt(stop, front, t);
    const waiting = !front && t < -0.4;
    const handle: V3 = [x, mix(0.98, 0.5, up), z + end * (0.78 + up * 0.12)];
    return {
      x: waiting ? 1.7 : x + 0.05, z: waiting ? -4.1 : z + end * 1.28, face: front ? Math.PI : 0, crouch: 0.12 + up * 0.35, lean: 0.35 + up * 0.25, pace: front ? 4 : 5,
      hands: waiting ? [null, null] : [[handle[0] + 0.12, handle[1], handle[2]], [handle[0] - 0.12, handle[1], handle[2]]], look: t < 0 ? (front ? [0, 0.7, -14] : COMING) : [0, 0.25, z],
    };
  },
});

/** Holds the car steady while it is up. */
const steady = (side: number): Job => ({
  name: 'steady',
  at(stop, t) {
    const busy = t > -0.1 && stop.plan && t < stop.plan.total - 0.1;
    return {
      x: side * (busy ? 1.3 : 2.25), z: 0.02, face: facing(side), crouch: busy ? 0.18 : 0, lean: busy ? 0.4 : 0.05, pace: 3.4,
      hands: busy ? [[side * 0.66, 0.7, 0.26], [side * 0.66, 0.7, -0.2]] : [null, null], look: t < HEARD ? COMING : busy ? [0, 0.6, 0.1] : [0, 0.8, 1.5],
    };
  },
});

/** Turns the screw that sets the front flaps, and gets out of the way. */
const winger = (side: number): Job => ({
  name: 'front wing',
  at(stop, t) {
    const busy = t > -0.1 && t < 1.25 && stop.plan;
    return {
      x: side * (busy ? 1.3 : 1.95), z: busy ? 3.32 : 3.75, face: facing(side) + side * 0.55, crouch: 0.95, lean: busy ? 0.55 : 0.2, pace: 3,
      hands: busy ? [[side * 0.86, 0.36, 2.8], [side * 0.92, 0.39, 3.0]] : [null, null], look: t < HEARD ? COMING : busy ? [side * 0.8, 0.25, 2.8] : [0, 0.6, 1],
    };
  },
});

/** Stands ahead with a hand up until the car may go. */
const caller: Job = {
  name: 'release',
  at(stop, t) {
    const go = stop.state === 'away';
    const wait = !go && t > -3;
    return { x: 2.7, z: 4.9, face: Math.PI + 0.45, crouch: 0, lean: 0, pace: 3, hands: [go ? [2.05, 1.35, 5.6] : null, wait ? [2.4, 1.95, 4.65] : null], look: t < HEARD ? COMING : go ? [0, 0.8, 12] : [0, 0.7, 0] };
  },
};
const marshal: Job = {
  name: 'extinguisher',
  at: () => ({ x: 3.0, z: -3.3, face: -Math.PI / 2 - 0.3, crouch: 0, lean: 0, pace: 3, hands: [[2.72, 0.76, -3.42], [2.74, 0.88, -3.2]], look: [0, 0.6, -1.5] }),
};

/** Twenty people. The first twelve look after the wheels: gun, off and on for each corner in turn. */
export const JOBS: Job[] = [
  ...[0, 1, 2, 3].flatMap((i) => [gunner(i), puller(i), fitter(i)]),
  jack(true), jack(false), steady(1), steady(-1), winger(1), winger(-1), caller, marshal,
];

/** Ways to stand about: where the hands go, as metres to the left, up and ahead. */
const IDLE: { hands: [V3 | null, V3 | null]; crossed?: boolean }[] = [
  { hands: [null, null] },
  { hands: [[-0.13, 1.17, 0.2], [0.13, 1.2, 0.235]], crossed: true },
  { hands: [[0.2, 1.0, 0.04], [-0.2, 1.0, 0.04]] },
  { hands: [null, null] },
  { hands: [[0.05, 0.96, -0.17], [-0.05, 0.93, -0.19]] },
  { hands: [[-0.13, 1.17, 0.2], [0.13, 1.2, 0.235]], crossed: true },
  { hands: [null, [-0.2, 1.0, 0.04]] },
];
/** Waiting in two loose rows in front of the garage, watching the cars go by. */
export function resting(index: number, garage: number, clock: number): Pose {
  const [row, place] = [Math.floor(index / 10), index % 10];
  const loose = Math.sin(index * 12.9) * 0.16;
  const [x, z] = [garage - 1.95 - row * 1.05 + loose, (place - 4.5) * 0.92 + (row ? 0.42 : 0) + Math.sin(index * 5.3) * 0.12];
  const face = -Math.PI / 2 + Math.sin(index * 2.3) * 0.34;
  const { hands, crossed } = IDLE[(index * 5) % IDLE.length];
  const [s, c] = [Math.sin(face), Math.cos(face)];
  const own = (p: V3 | null): V3 | null => p && [x + c * p[0] + s * p[2], p[1], z - s * p[0] + c * p[2]];
  // Each of them follows their own thing for a while, then looks at something else.
  const watch = Math.sin(Math.floor(clock * 0.16 + index * 0.37) * 7.3 + index * 1.9);
  return { x, z, face, crouch: 0, lean: 0.01, pace: 2.4, hands: [own(hands[0]), own(hands[1])], crossed, look: [x - 7, 1.35, z + watch * 7] };
}
