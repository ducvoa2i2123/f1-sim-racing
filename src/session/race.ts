import { mark } from './grid';
import { FADES, pick, surge, type Limits, type Survey } from './lap';
import type { Visit } from './pits';

/** The parts of a car's state that other cars react to. Distances are metres and speeds m/s. */
export interface Runner {
  id: string;
  /** Counts from 1, and stays 1 until the car has gone all the way round. */
  lap: number;
  /** From the start line. Below zero on the grid. */
  distance: number;
  speed: number;
  /** How fast the speed is changing, in m/s². */
  gain: number;
  /** Metres left of the middle of the road, and how fast that is changing. */
  left: number;
  slide: number;
  /** The part of `slide` that is not just the racing line crossing the road. */
  drift: number;
  /** 1 while it follows the racing line, 0 while it holds a place beside another car, and in between as it changes. */
  onLine: number;
  limits: Limits;
  /** Whether both wings are open, or only the front one, and the race time before which they stay shut. */
  open: boolean;
  half: boolean;
  shut: number;
  /** Overtake mode: whether it was close enough at the detection line, whether it has the mode for this lap, and whether it is using it now. */
  near: boolean;
  overtake: boolean;
  boost: boolean;
  /** Race time until which `boost` stays on, so that easing off for a moment does not make its light blink. */
  spent: number;
  /** Its trip through the pit lane, or null, and whether it has been asked to make one at the end of this lap. */
  pit: Visit | null;
  asked: boolean;
  /** Seconds after the lights go out before it moves, and how well it gets away. */
  reaction: number;
  launch: number;
  // Set by `watch`, and followed by `drive`.
  /** Where it wants to be, in metres left of the middle of the road, or null for the racing line. */
  aim: number | null;
  /** Whether there is a car close ahead, on a straight, to use overtake mode on. */
  chase: boolean;
  /** The most speed the cars around it allow. */
  hold: number;
  tow: number;
  /** Real metres for each metre along the middle of the road: less than 1 on the inside of a bend. */
  scale: number;
  /** Share of its cornering speed lost to a car close ahead, or to being off the best line. */
  loss: number;
  /** The car it is trying to pass, and on which side. */
  attack: { on: Runner; side: 1 | -1 } | null;
  /** Race time before which it will not try again. */
  rest: number;
  /** Race time until which it is under attack, and has to hold its lane. */
  pressed: number;
}

/** Middle to middle, two cars nearer than this along the road are beside each other. */
const BESIDE = 6.8;
/** Sideways room between their middles when they are. A car is 1.96 m wide. */
const CLEAR = 2.5;
/** Nearer than both of these, two cars would touch. */
const TOUCH = { along: 6, across: 2.12 };
const FAR = 60;
/** The most drag a car ahead can take away, as a share, and how many metres behind it that reaches. */
const TOW = { most: 0.33, reach: 110 };
/** Seconds behind another car from which overtake mode is worth using. */
const CHASE = 1.2;
/** Boxes on the grid are 8 m apart, on alternate sides. The first is just behind the line. */
const SLOT = { first: -1.55, gap: 8, left: 2.7 };
/** Straight road needed to start a pass, and to keep one going. */
const PASS = { start: 130, keep: 25, rest: 9 };

/** What the road ahead of each sample allows. Lists have one entry for each sample of the survey. */
export interface Ahead {
  /** Metres until the next braking point or corner, 0 in one. */
  room: Float64Array;
  /** Which way the next corner goes: 1 for left. */
  turn: Float64Array;
}

/** Works out where cars can pass, from the limits of an ordinary lap. */
export function lookAhead(road: Survey, { speeds }: Limits): Ahead {
  const n = speeds.length;
  const top = Math.max(...speeds);
  const [room, turn] = [new Float64Array(n), new Float64Array(n)];
  for (let i = n - 1; i >= 0; i--) {
    const busy = speeds[i] < top - 0.5;
    room[i] = busy ? 0 : (room[i + 1] ?? 0) + 2;
    turn[i] = busy && Math.abs(road.bend[i]) > 0.004 ? Math.sign(road.bend[i]) : (turn[i + 1] ?? 1);
  }
  return { room, turn };
}

/** The same place on the lap, for a car on the grid that has not reached the line yet. */
const wrapped = (distance: number, length: number) => (distance < 0 ? distance + length : distance);

/** Where a car will be across the road in a moment, so that others can move with it and not after it. */
const soon = (car: Runner) => car.left + car.slide * 0.25;

export class Race {
  /** From the front of the road to the back, starting anywhere: neighbours in the list are neighbours on the road. */
  private queue: Runner[] = [];
  /** The furthest a car's middle can be from the middle of the road. */
  private edge: number;

  constructor(private road: Survey, private ahead: Ahead, private length: number, half: number, private settle = 190) {
    this.edge = half - 1.15;
  }

  /** Puts a car in its box on the grid, counting from 0. */
  place(car: Runner, slot: number, luck: number) {
    car.lap = 1;
    car.distance = SLOT.first - slot * SLOT.gap;
    car.speed = car.gain = car.slide = car.drift = car.tow = car.loss = 0;
    car.open = car.half = car.near = car.overtake = car.boost = car.chase = false;
    car.shut = car.spent = 0;
    car.attack = null;
    car.pit = null;
    car.asked = false;
    car.rest = car.pressed = car.onLine = 0;
    car.hold = Infinity;
    car.left = car.aim = slot % 2 ? -SLOT.left : SLOT.left;
    car.reaction = 0.16 + ((mark(car.id, 4) + luck * 7) % 1) * 0.16;
    car.launch = 0.9 + ((mark(car.id, 5) + luck * 11) % 1) * 0.1;
  }

  /** How far a car has gone since the start, to put them in order. */
  progress = (car: Runner) => (car.lap - 1) * this.length + car.distance;

  /** Metres from one car forward to another, less than one lap. */
  private gap(from: Runner, to: Runner) {
    const d = to.distance - from.distance;
    return d < 0 ? d + this.length : d;
  }

  /** The same in real metres, which are shorter on the inside of a bend. */
  private between = (from: Runner, to: Runner) => this.gap(from, to) * Math.min(from.scale, to.scale);

  /** Lets every car look at the ones round it, and choose a speed and a place on the road. */
  watch(cars: Runner[], clock: number) {
    const { road, ahead, length, edge, queue } = this;
    queue.length = 0;
    queue.push(...cars);
    queue.sort((a, b) => wrapped(b.distance, length) - wrapped(a.distance, length));
    const n = queue.length;
    for (const car of queue) {
      const s = wrapped(car.distance, length);
      car.scale = Math.min(1, pick(road.stretch, s) - (car.left - pick(road.left, s)) * pick(road.bend, s));
    }
    for (let i = 0; i < n; i++) {
      const me = queue[i];
      const s = wrapped(me.distance, length);
      const { left } = me;
      const room = pick(ahead.room, s);
      const line = pick(road.left, s);
      let [low, high] = [-edge, edge];
      let aim = line;
      let beside = Infinity;
      /** Keeping its own lane, even where that is on the racing line now. */
      let lane = false;
      me.hold = Infinity;
      me.tow = 0;
      me.loss = 0;
      me.chase = false;

      if (me.attack?.on.pit) me.attack = null;
      if (me.attack) {
        const away = this.gap(me, me.attack.on);
        const past = length - away;
        const done = past < 45 && past > BESIDE + 3;
        // Whoever has just been passed takes a moment before trying to get the place back.
        if (done) me.attack.on.rest = clock + PASS.rest;
        if (done || room < PASS.keep || (away > 45 && past > 45)) me.attack = null;
      }
      // The first straight is run side by side, as cars leave the grid. After that, a driver under attack holds their lane.
      if ((me.lap === 1 && me.distance < this.settle && clock < 25) || (clock < me.pressed && room > PASS.keep)) {
        aim = left;
        lane = true;
      }

      for (let k = 1; k < Math.min(n, 6); k++) {
        const other = queue[(i - k + n) % n];
        const gap = this.between(me, other);
        if (k === 1) me.chase = gap < me.speed * CHASE && room > PASS.keep;
        const across = left - other.left;
        // The hole in the air is wider than the car that makes it.
        me.tow = Math.max(me.tow, TOW.most * Math.max(0, 1 - gap / TOW.reach) * Math.max(0, 1 - Math.abs(across) / 5));
        if (gap > FAR) break;
        const apart = Math.abs(across) > CLEAR - 0.3;
        const keep = 7.3 + me.speed * 0.14;
        if (Math.abs(across) < 1.6) me.loss = Math.max(me.loss, 0.01 * Math.max(0, 1 - gap / Math.max(12, me.speed * 0.9)));
        if (gap < BESIDE) {
          // Steer apart, whether or not there is room yet.
          if (Math.abs(across) > 0.9) {
            if (across > 0) low = Math.max(low, soon(other) + CLEAR);
            else high = Math.min(high, soon(other) - CLEAR);
          }
          if (apart) {
            // Two cars cannot share a corner for long, so the one behind gives way.
            if (room < PASS.keep) me.hold = Math.min(me.hold, other.speed - 3);
            beside = Math.min(beside, other.speed);
          } else me.hold = Math.min(me.hold, other.speed - 4);
          continue;
        }
        // Lapped cars let the leaders through.
        const lapped = this.progress(me) - this.progress(other) > length / 2;
        if (!me.attack && k === 1 && clock > me.rest && gap < keep + 9 && room > PASS.start && (me.speed > other.speed - 0.5 || lapped)) me.attack = { on: other, side: this.sideToPass(me, other, s) };
        if (me.attack?.on === other) {
          other.pressed = clock + 0.4;
          aim = other.left + me.attack.side * (CLEAR + 0.25);
          if (apart) continue;
        }
        if (!apart || room < PASS.keep) me.hold = Math.min(me.hold, other.speed + (gap - keep) * 0.9);
      }
      // Beside or just past another car, leave it room.
      for (let k = 1; k < Math.min(n, 5); k++) {
        const other = queue[(i + k) % n];
        const gap = this.between(other, me);
        if (gap > 28) break;
        const across = left - other.left;
        if (gap < BESIDE + 1.5 && Math.abs(across) > 0.9) {
          if (across > 0) low = Math.max(low, soon(other) + CLEAR);
          else high = Math.min(high, soon(other) - CLEAR);
        }
        const lapped = this.progress(other) - this.progress(me) > length / 2;
        if (lapped && room > PASS.keep) me.hold = Math.min(me.hold, other.speed - 6);
      }
      if (me.attack && this.gap(me, me.attack.on) < BESIDE) {
        me.attack.on.pressed = clock + 0.4;
        aim = left;
        lane = true;
      }
      // Squeezed from both sides: split the difference, and drop back from whoever is ahead.
      if (low > high) {
        me.hold = Math.min(me.hold, beside - 2.5);
        low = high = Math.max(-edge, Math.min(edge, (low + high) / 2));
      }
      aim = Math.max(low, Math.min(high, aim));
      // Half a metre of kerb is there to be used, and no more.
      aim = Math.max(-edge - 0.5, Math.min(edge + 0.5, aim));
      me.aim = !lane && Math.abs(aim - line) < 0.02 ? null : aim;
      // Off the best line, corners are tighter.
      me.loss += Math.min(0.03, Math.abs(left - line) * 0.007);
    }
    this.nudge();
  }

  /** The last resort: cars that would touch push each other apart, a few centimetres at a time. */
  private nudge() {
    const { queue, edge } = this;
    const n = queue.length;
    for (let i = 0; i < n; i++) {
      for (let k = 1; k < 4; k++) {
        const [me, other] = [queue[i], queue[(i - k + n) % n]];
        if (this.between(me, other) > TOUCH.along) break;
        const across = me.left - other.left;
        const lap = TOUCH.across - Math.abs(across);
        if (lap <= 0) continue;
        const push = Math.min(0.06, lap * 0.3) * (across < 0 ? -1 : 1);
        me.left = Math.max(-edge, Math.min(edge, me.left + push));
        other.left = Math.max(-edge, Math.min(edge, other.left - push));
      }
    }
  }

  /** The side with room, or when both have, the inside of the next corner. */
  private sideToPass(me: Runner, other: Runner, s: number): 1 | -1 {
    const theirs = other.left;
    const [onLeft, onRight] = [this.edge - theirs - CLEAR, this.edge + theirs - CLEAR];
    if (onLeft < 0) return -1;
    if (onRight < 0) return 1;
    // Already well to one side of it.
    const across = me.left - theirs;
    if (Math.abs(across) > 1.2) return across > 0 ? 1 : -1;
    return pick(this.ahead.turn, s) > 0 ? 1 : -1;
  }

  /** Whether the next car ahead is less than a second away, which earns overtake mode. */
  close(car: Runner) {
    const i = this.queue.indexOf(car);
    if (i < 0) return false;
    const other = this.queue[(i - 1 + this.queue.length) % this.queue.length];
    return other !== car && this.gap(car, other) < car.speed;
  }

  /** Moves a car on by `dt` seconds. `clock` counts from when the lights went out. Returns how far it went along the road. */
  drive(car: Runner, dt: number, clock: number) {
    const { road, length } = this;
    if (clock < car.reaction) return 0;
    const s = wrapped(car.distance, length);
    const bend = pick(road.bend, s);
    const launch = car.lap === 1 && clock < 5 ? car.launch : 1;
    const most = car.speed + surge(car.speed, bend, pick(car.limits.grips, s) * launch, car.open, car.tow, car.overtake && car.chase, car.limits.float) * dt;
    const limit = pick(car.limits.speeds, s) * (1 - car.loss);
    const wanted = Math.min(most, limit, Math.max(0, car.hold));
    // No car stops quicker than its tyres allow, whatever is in front of it.
    const next = Math.max(wanted, car.speed - 52 * dt, 0);
    // The extra power only comes in at high speed, and only flat out.
    if (car.overtake && car.chase && next === most) car.spent = clock + 0.8;
    car.boost = clock < car.spent && car.speed > FADES;
    car.gain += ((next - car.speed) / dt - car.gain) * Math.min(1, dt / 0.04);
    car.speed = next;

    const line = pick(road.left, s);
    // The inside of a bend is shorter than the outside.
    const moved = (next * dt) / (pick(road.stretch, s) - (car.left - line) * bend);
    // The racing line itself moves across the road, and a car on it moves along with it.
    car.onLine += Math.max(-dt / 0.35, Math.min(dt / 0.35, (car.aim === null ? 1 : 0) - car.onLine));
    const along = ((pick(road.left, s + moved) - line) / dt) * car.onLine;
    // Moves over like a car steering gently: never faster sideways than its speed allows.
    const fastest = Math.min(4.2, next * 0.13);
    const pull = Math.max(-9, Math.min(9, ((car.aim ?? line) - car.left) * 9 - car.drift * 6));
    car.drift = Math.max(-fastest, Math.min(fastest, car.drift + pull * dt));
    car.slide = along + car.drift;
    car.left += car.slide * dt;
    car.distance += moved;
    return moved;
  }
}
