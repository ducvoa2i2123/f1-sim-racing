import type { V3 } from '../../shapes';
import type { Pose } from '../jobs';
import { BONE, BONES, JOINTS as J, LENGTH } from './skeleton';
import { HAND } from './sculpt';

/** Numbers for each person in the picture of bones: three rows of four for every bone. */
export const ROW = BONES * 12;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const turnTo = (a: number, b: number) => Math.atan2(Math.sin(b - a), Math.cos(b - a));
const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => {
  const l = Math.hypot(...a) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const blend = (a: V3, b: V3, k: number): V3 => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const flip = (a: V3, side: number): V3 => [a[0] * side, a[1], a[2]];

/** A value with momentum. It speeds up and slows down on the way to its goal, and never overshoots. */
class Eased {
  private pace = 0;
  constructor(public at = 0) {}
  /** `lag` is about how many seconds behind it runs. */
  to(goal: number, lag: number, seconds: number, most = 1e6) {
    if (seconds <= 0) return this.at;
    const w = 2 / lag;
    const k = w * seconds;
    const fade = 1 / (1 + k + 0.48 * k * k + 0.235 * k * k * k);
    const gap = clamp(this.at - goal, -most * lag, most * lag);
    const run = (this.pace + w * gap) * seconds;
    this.pace = (this.pace - w * run) * fade;
    this.at = this.at - gap + (gap + run) * fade;
    return this.at;
  }
  turn(goal: number, lag: number, seconds: number) {
    return this.to(this.at + turnTo(this.at, goal), lag, seconds, 9);
  }
}

/** Three axes as columns: x to the side, y along the bone or up, z to its front. */
type Frame = [V3, V3, V3];
/** The frame of a bone that runs along `y` with its front towards `front`. */
const frame = (y: V3, front: V3): Frame => {
  const z = unit(add(front, y, -dot(front, y)));
  return [cross(y, z), y, z];
};
/** The frame of something upright, turned by `yaw` and tipped forward by `pitch`. */
const upright = (yaw: number, pitch: number): Frame => {
  const [s, c, p, q] = [Math.sin(yaw), Math.cos(yaw), Math.sin(pitch), Math.cos(pitch)];
  return [[c, 0, -s], [s * p, q, c * p], [s * q, -p, c * q]];
};
const within = ([x, y, z]: Frame, p: V3): V3 => [x[0] * p[0] + y[0] * p[1] + z[0] * p[2], x[1] * p[0] + y[1] * p[1] + z[1] * p[2], x[2] * p[0] + y[2] * p[1] + z[2] * p[2]];
const LEVEL: Frame = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
const AHEAD: V3 = [0, 0, 1];

/** The frames of both sides' limbs as they were sculpted. */
const REST = ([1, -1] as const).map((side) => {
  const along = (a: V3, b: V3) => frame(unit(flip(sub(b, a), side)), AHEAD);
  return { arm: along(J.shoulder, J.elbow), forearm: along(J.elbow, J.wrist), hand: frame(flip(HAND.along, side), AHEAD), thigh: along(J.hip, J.knee), shin: along(J.knee, J.ankle) };
});

/** Finds the middle joint of a limb. `out` is the way it points, and the end is pulled in when it is out of reach. */
function bend(from: V3, to: V3, first: number, second: number, pole: V3) {
  const way = sub(to, from);
  const far = clamp(Math.hypot(...way), Math.abs(first - second) + 0.02, (first + second) * 0.998);
  const dir = unit(way);
  const out = unit(add(pole, dir, -dot(pole, dir)));
  const u = (first * first - second * second + far * far) / (2 * far);
  const h = Math.sqrt(Math.max(0, first * first - u * u));
  return { joint: add(add(from, dir, u), out, h), end: add(from, dir, far), out };
}

/** How hard people push off and pull up, in m/s², and seconds they take to get into it. */
const LEGS = { push: 8.5, stop: 11, ready: 0.07 };

/** One foot. It stays where it is on the ground until it is time for a step. */
interface Foot {
  x: number;
  z: number;
  yaw: number;
  up: number;
  /** 0 to 1 through a step, or 1 when it stands. */
  step: number;
  time: number;
  from: { x: number; z: number; yaw: number };
}
/** One hand. `off` is how far it still is from where its job wants it, and fades with momentum. */
interface Hand {
  goal: V3 | null;
  off: V3;
  run: V3;
  hold: Eased;
}

/** Somebody on a pit crew: where they are, how they stand, and how that carries on from a moment ago. */
export class Person {
  /** Metres from where they want to be. */
  away = 0;
  x: number;
  z: number;
  /** Speed and push, across and along. */
  private vx = 0;
  private vz = 0;
  private ax = 0;
  private az = 0;
  private face: Eased;
  private crouch = new Eased();
  private lean = new Eased();
  private twist = new Eased();
  private gaze = [new Eased(), new Eased()];
  private feet: Foot[];
  private hands: Hand[];
  private time: number;
  /** How high the hips are, and the seconds since that was last worked out. */
  private rise: Eased | null = null;
  private owed = 0;
  /** How tall they are, compared with the sculpture. */
  private size: number;

  constructor(pose: Pose, private seed: number) {
    this.x = pose.x;
    this.z = pose.z;
    this.face = new Eased(pose.face);
    this.size = 0.955 + ((seed * 0.618034) % 1) * 0.085;
    this.time = seed * 3.7;
    this.feet = [0, 1].map((i) => {
      const [x, z] = this.stance(i, 0);
      return { x, z, yaw: pose.face, up: 0, step: 1, time: 1, from: { x, z, yaw: pose.face } };
    });
    this.hands = [0, 1].map((i) => ({ goal: pose.hands[i], off: [0, 0, 0], run: [0, 0, 0], hold: new Eased(pose.hands[i] ? 1 : 0) }));
  }

  get heading() {
    return this.face.at;
  }
  private get speed() {
    return Math.hypot(this.vx, this.vz);
  }

  /** Where a foot belongs under the body. Kneeling puts one well ahead and the other behind. */
  private stance(i: number, soon: number): [number, number] {
    const side = i ? -1 : 1;
    const down = this.crouch.at;
    const wide = mix(0.115 + (this.seed % 3) * 0.012, 0.15, down) * side;
    const ahead = mix(i ? -0.015 : 0.02, i ? -0.36 : 0.27, down);
    const [s, c] = [Math.sin(this.face.at), Math.cos(this.face.at)];
    const more = (soon * soon) / 2;
    return [this.x + this.vx * soon + this.ax * more + c * wide + s * ahead, this.z + this.vz * soon + this.az * more - s * wide + c * ahead];
  }

  /** Walks or runs towards a place: pushes off, and slows down in time to stop there. */
  private go(pose: Pose, seconds: number) {
    const [dx, dz] = [pose.x - this.x, pose.z - this.z];
    this.away = Math.hypot(dx, dz);
    if (seconds <= 0) return;
    const wish = Math.min(pose.pace, Math.sqrt(2 * LEGS.stop * 0.55 * this.away), this.away / 0.13) / (this.away || 1);
    let [ax, az] = [(dx * wish - this.vx) / 0.075, (dz * wish - this.vz) / 0.075];
    const hard = Math.hypot(ax, az);
    const slowing = this.vx * ax + this.vz * az < 0;
    const most = slowing ? LEGS.stop : LEGS.push;
    if (hard > most) [ax, az] = [(ax * most) / hard, (az * most) / hard];
    const k = 1 - Math.exp(-seconds / LEGS.ready);
    this.ax += (ax - this.ax) * k;
    this.az += (az - this.az) * k;
    this.vx += this.ax * seconds;
    this.vz += this.az * seconds;
    this.x += this.vx * seconds;
    this.z += this.vz * seconds;
  }

  /** Moves a moment on towards a pose. */
  move(pose: Pose, seconds: number) {
    const { face, crouch, lean } = this;
    this.time += seconds;
    this.owed += seconds;
    const [wasX, wasZ] = [this.x, this.z];
    this.go(pose, seconds);
    const walking = this.away > 0.85;
    const { speed } = this;
    face.turn(walking && speed > 0.5 ? Math.atan2(this.vx, this.vz) : pose.face, walking ? 0.2 : 0.16, seconds);
    crouch.to(walking ? 0 : pose.crouch, 0.2, seconds);
    lean.to(walking ? 0.05 + speed * 0.055 : pose.lean, 0.19, seconds);
    this.step(seconds, speed);

    // Each hand takes the place nearer to it, whichever side of the car they are on.
    let [one, two] = pose.hands;
    if (one && two && !pose.crossed) {
      const [lx, lz] = [Math.cos(face.at), -Math.sin(face.at)];
      if ((one[0] - two[0]) * lx + (one[2] - two[2]) * lz < 0) [one, two] = [two, one];
    }
    [one, two].forEach((goal, i) => {
      const hand = this.hands[i];
      if (goal && this.away < 0.75) {
        // A place that moves is followed closely. One that jumps is reached for.
        const jump = hand.goal && hand.hold.at > 0.1 ? sub(goal, hand.goal) : ([0, 0, 0] as V3);
        if (Math.hypot(...jump) > 0.01 + seconds * 2.6) hand.off = sub(hand.off, jump);
        hand.goal = goal;
      } else if (hand.goal) {
        // Let go of, or still out of reach: the hand drops from where it was, beside the body.
        hand.goal = [hand.goal[0] + this.x - wasX, hand.goal[1], hand.goal[2] + this.z - wasZ];
      }
      const w = 13;
      const fade = Math.exp(-w * seconds);
      for (let k = 0; k < 3; k++) {
        const run = (hand.run[k] + w * hand.off[k]) * seconds;
        hand.off[k] = (hand.off[k] + run) * fade;
        hand.run[k] = (hand.run[k] - w * run) * fade;
      }
      hand.hold.to(goal && this.away < 0.75 ? 1 : 0, 0.22, seconds);
      if (hand.hold.at < 0.02) hand.off = [0, 0, 0];
    });

    // The chest turns towards the work, and the eyes go there first.
    let bearing = 0;
    const [a, b] = this.hands;
    if (one && two && !pose.crossed && a.goal && b.goal) bearing = turnTo(face.at, Math.atan2((a.goal[0] + b.goal[0]) / 2 - this.x, (a.goal[2] + b.goal[2]) / 2 - this.z));
    this.twist.to(walking ? 0 : clamp(bearing * 0.7, -0.6, 0.6), 0.18, seconds);
    const [lx, ly, lz] = pose.look;
    const eyes = this.size * mix(1.62, 1.16, crouch.at);
    const flat = Math.hypot(lx - this.x, lz - this.z);
    this.gaze[0].to(clamp(turnTo(face.at + this.twist.at, Math.atan2(lx - this.x, lz - this.z)), -1.15, 1.15), 0.2, seconds);
    this.gaze[1].to(clamp(Math.atan2(eyes - ly, Math.max(0.3, flat)), -0.45, 0.85), 0.2, seconds);
  }

  /** Lifts a foot when the body has moved away from over it, and sets it down where the body will be. */
  private step(seconds: number, speed: number) {
    const long = clamp(0.32 - speed * 0.036, 0.19, 0.32);
    this.feet.forEach((foot, i) => {
      const other = this.feet[1 - i];
      const aim = this.stance(i, long * 0.5);
      const off = Math.hypot(aim[0] - foot.x, aim[1] - foot.z);
      const turned = Math.abs(turnTo(foot.yaw, this.face.at));
      // One foot at a time, except at a run.
      const free = other.step >= 1 || (speed > 2.2 && other.step > 0.62);
      const late = Math.hypot(this.stance(1 - i, 0)[0] - other.x, this.stance(1 - i, 0)[1] - other.z) > off + 0.02;
      if (foot.step >= 1 && free && !late && (off > 0.075 + speed * 0.05 || turned > 0.42)) {
        foot.step = 0;
        foot.time = long;
        foot.from = { x: foot.x, z: foot.z, yaw: foot.yaw };
      }
      if (foot.step >= 1) return;
      foot.step = Math.min(1, foot.step + seconds / foot.time);
      const land = this.stance(i, (1 - foot.step) * foot.time + long * 0.42 * Math.min(1, speed));
      const k = foot.step ** 3 * (foot.step * (foot.step * 6 - 15) + 10);
      foot.x = mix(foot.from.x, land[0], k);
      foot.z = mix(foot.from.z, land[1], k);
      foot.yaw = foot.from.yaw + turnTo(foot.from.yaw, this.face.at) * k;
      foot.up = (0.5 - 0.5 * Math.cos(2 * Math.PI * foot.step)) * (0.05 + Math.min(0.12, speed * 0.035));
    });
  }

  /** Where the middle of something they carry in front of them is. */
  load(): V3 {
    const far = 0.45 * this.size;
    return [this.x + Math.sin(this.face.at) * far, 0.93 * this.size, this.z + Math.cos(this.face.at) * far];
  }

  /** Writes where every bone is, for the shader. `loaded` puts both hands on what they carry. */
  write(to: Float32Array, start: number, loaded: boolean) {
    const { size: s, feet, time, seed } = this;
    const [yaw, down, lean, twist] = [this.face.at, this.crouch.at, this.lean.at, this.twist.at];
    const calm = (1 - Math.min(1, this.speed)) * (1 - down * 0.7);
    // Nobody stands quite still: weight goes from one leg to the other, and the chest rises and falls.
    const sway = Math.sin(time * 0.55 + seed) * 0.018 * calm;
    const breath = Math.sin(time * 1.7 + seed * 2);
    const ahead: V3 = [Math.sin(yaw), 0, Math.cos(yaw)];
    const left: V3 = [Math.cos(yaw), 0, -Math.sin(yaw)];

    const put = (bone: number, rest: Frame, origin: V3, now: Frame, at: V3) => {
      let o = start + bone * 12;
      const r: number[] = [];
      for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) r.push((now[0][i] * rest[0][j] + now[1][i] * rest[1][j] + now[2][i] * rest[2][j]) * s);
      for (let i = 0; i < 3; i++) {
        to[o++] = r[i * 3];
        to[o++] = r[i * 3 + 1];
        to[o++] = r[i * 3 + 2];
        to[o++] = at[i] - (r[i * 3] * origin[0] + r[i * 3 + 1] * origin[1] + r[i * 3 + 2] * origin[2]);
      }
    };

    // Hips: as high as the pose wants, and no higher than both legs can reach.
    // The heel of a foot that is left behind comes up, and the ankle with it.
    const heels = feet.map((f) => {
      const behind = -((f.x - this.x) * ahead[0] + (f.z - this.z) * ahead[2]);
      return clamp((behind - 0.16) * 0.5, 0, 0.17) * (1 - down) * Math.min(1, this.speed * 1.5);
    });
    const ankles = feet.map((f, i): V3 => [f.x + ahead[0] * heels[i] * 0.5, (J.ankle[1] + (i ? down * 0.075 : 0)) * s + f.up + heels[i], f.z + ahead[2] * heels[i] * 0.5]);
    let high = mix(0.938, 0.505, down) * s;
    const middle = add([this.x, 0, this.z], ahead, -Math.sin(lean) * 0.17 * s);
    middle[0] += left[0] * sway;
    middle[2] += left[2] * sway;
    feet.forEach((_, i) => {
      const side = i ? -1 : 1;
      const [hx, hz] = [middle[0] + left[0] * 0.092 * s * side, middle[2] + left[2] * 0.092 * s * side];
      const reach = (LENGTH.thigh + LENGTH.shin) * s * 0.992;
      const flat = Math.min(reach * 0.9, Math.hypot(ankles[i][0] - hx, ankles[i][2] - hz));
      high = Math.min(high, Math.sqrt(reach * reach - flat * flat) + ankles[i][1] + 0.025 * s);
    });
    this.rise ??= new Eased(high);
    const hips: V3 = [middle[0], this.rise.to(high, 0.09, this.owed), middle[2]];
    this.owed = 0;
    const spine = [upright(yaw + twist * 0.1, lean * 0.4 + down * 0.08), upright(yaw + twist * 0.5, lean * 0.78), upright(yaw + twist, lean * 1.05 - breath * 0.008)];
    const belly = add(hips, within(spine[0], sub(J.belly, J.pelvis)), s);
    const chest = add(belly, within(spine[1], sub(J.chest, J.belly)), s);
    chest[1] += breath * 0.0025;
    const nape = add(chest, within(spine[2], sub(J.neck, J.chest)), s);
    const [gy, gp] = [this.gaze[0].at + Math.sin(time * 0.31 + seed * 5) * 0.12 * calm, this.gaze[1].at];
    const neck = upright(yaw + twist + gy * 0.45, mix(lean, gp, 0.5));
    const skull = upright(yaw + twist + gy, gp);
    const head = add(nape, within(neck, sub(J.head, J.neck)), s);
    put(BONE.pelvis, LEVEL, J.pelvis, spine[0], hips);
    put(BONE.belly, LEVEL, J.belly, spine[1], belly);
    put(BONE.chest, LEVEL, J.chest, spine[2], chest);
    put(BONE.neck, LEVEL, J.neck, neck, nape);
    put(BONE.head, LEVEL, J.head, skull, head);

    // How far ahead of each other the feet are, which the arms swing against.
    const stride = clamp(((feet[1].x - feet[0].x) * ahead[0] + (feet[1].z - feet[0].z) * ahead[2]) * (1 - down), -0.7, 0.7);
    const run = Math.min(1, this.speed / 3.4);
    const carried = this.load();
    for (const i of [0, 1]) {
      const side = i ? -1 : 1;
      const rest = REST[i];

      const hip = add(hips, within(spine[0], flip(sub(J.hip, J.pelvis), side)), s);
      const toes = yaw + turnTo(yaw, feet[i].yaw) * 0.6 + side * 0.1;
      const kneel = i ? down : 0;
      const pole: V3 = [Math.sin(toes) * (1 - kneel * 0.45), mix(0.12, -0.85, kneel), Math.cos(toes) * (1 - kneel * 0.45)];
      const leg = bend(hip, ankles[i], LENGTH.thigh * s, LENGTH.shin * s, pole);
      const thigh = frame(unit(sub(leg.joint, hip)), leg.out);
      const calf = unit(sub(leg.end, leg.joint));
      put(BONE.thigh[i], rest.thigh, flip(J.hip, side), thigh, hip);
      put(BONE.shin[i], rest.shin, flip(J.knee, side), frame(calf, cross(thigh[0], calf)), leg.joint);
      // Toes push off at the start of a step, and stay down behind somebody who kneels.
      const roll = feet[i].step < 1 ? Math.sin(Math.min(1, feet[i].step * 1.5) * Math.PI) * 0.6 * Math.min(1, this.speed) : 0;
      put(BONE.foot[i], LEVEL, flip(J.ankle, side), upright(feet[i].yaw + side * 0.12, kneel * 0.95 + Math.max(roll, heels[i] * 5.2)), leg.end);

      const hand = this.hands[i];
      const shoulder = add(chest, within(spine[2], flip(sub(J.shoulder, J.chest), side)), s);
      const hang = add(add(add(shoulder, left, side * 0.075 * s), ahead, 0.05 + stride * side * 0.42), [0, 1, 0], -0.53 * s + run * 0.2);
      if (run > 0) hang.splice(0, 3, ...add(hang, ahead, run * 0.12));
      const busy = loaded ? 1 : hand.hold.at;
      const goal: V3 = loaded ? add(add(carried, left, side * 0.33), [0, 1, 0], -0.05) : hand.goal ? add(hand.goal, hand.off) : hang;
      const aim = blend(hang, goal, busy);
      const reach = unit(sub(aim, shoulder));
      const wrist = add(aim, reach, -LENGTH.palm * 1.05 * s * busy);
      const elbowOut = add(add([left[0] * side * 0.55, -0.65, left[2] * side * 0.55], ahead, -0.6), [0, 1, 0], run * 0.2);
      const limb = bend(shoulder, wrist, LENGTH.arm * s, LENGTH.forearm * s, elbowOut);
      // An arm folds away from where its elbow points.
      const upper = frame(unit(sub(limb.joint, shoulder)), [-limb.out[0], -limb.out[1], -limb.out[2]]);
      const lower = unit(sub(limb.end, limb.joint));
      const folded = cross(upper[0], lower);
      // Thumbs point up on something held from both sides, and ahead when the arms hang.
      const thumb = unit(blend(ahead, [0, 1, 0], busy));
      const palm = frame(unit(blend(lower, reach, busy * 0.5)), thumb);
      put(BONE.arm[i], rest.arm, flip(J.shoulder, side), upper, shoulder);
      put(BONE.forearm[i], rest.forearm, flip(J.elbow, side), frame(lower, blend(folded, palm[2], 0.55)), limb.joint);
      put(BONE.hand[i], rest.hand, flip(J.wrist, side), palm, limb.end);
      const curl = (0.2 + busy * (loaded ? 0.3 : 0.85)) * side;
      const [cs, sn] = [Math.cos(curl), Math.sin(curl)];
      const fingers: Frame = [add([palm[0][0] * cs, palm[0][1] * cs, palm[0][2] * cs], palm[1], -sn), add([palm[1][0] * cs, palm[1][1] * cs, palm[1][2] * cs], palm[0], sn), palm[2]];
      const knuckle = add(limb.end, palm[1], LENGTH.palm * s);
      put(BONE.fingers[i], rest.hand, flip(J.knuckle, side), fingers, knuckle);
    }
  }
}
