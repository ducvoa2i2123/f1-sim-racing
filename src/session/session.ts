import { TEAMS } from '../livery/teams';
import type { Track } from '../track/track';
import { COMPOUNDS, type Compound } from '../tyres/compounds';
import { findDriver } from './driver';
import { boxRevs, gearAt, gridRevs, revsAt, slipRevs } from './gearbox';
import { driving, mark, qualify, type Bests } from './grid';
import { effort, inZone, limitsOf, pedals, pick, planLap, survey, swingFlap, timeLap, type Survey, type Zone } from './lap';
import { lookAhead, Race, type Runner } from './race';
import { paceAt, paceTable, type Pace } from './pace';
import { bareAt, entrySpeed, liftAt, offTheRoad, Pits, type PitLane, type Stop } from './pits';
import { floatOf, freshTyres, gripOf, lossesOf, workTyres, wornBy, type Tyres } from './tyres';
import { Weather } from './weather';

/** What a car is doing right now. Distances are metres, speeds m/s, and pedals 0 to 1. */
export interface Telemetry {
  /** From the start line, along the middle of the road. */
  distance: number;
  x: number;
  z: number;
  /** Turn about +Y for the car, as in `Track`. */
  heading: number;
  /** Metres left of the middle of the road. */
  left: number;
  speed: number;
  throttle: number;
  brake: number;
  /** Angle of the front wheels in radians, positive to the left. */
  steer: number;
  /** Speeding up and cornering, in m/s². Positive is forward, and to the left. */
  pull: number;
  side: number;
  gear: number;
  rpm: number;
  /** Overtake mode: `ready` when it has it for this lap, and `on` while it is using it. */
  overtake: 'off' | 'ready' | 'on';
  /** Whether the wings are open for a straight. In low grip, only the front one opens. */
  open: boolean;
  /** How far the flaps of the front and rear wings have swung: 0 is shut, 1 is wide open. */
  flap: number;
  tail: number;
  compound: Compound;
  /** Share of the tread that is gone, averaged over the four, and how many laps they have started. */
  worn: number;
  age: number;
  /** How far up on its jacks the car is, 0 to 1, and which wheels are off, one bit for each, front left first. */
  lift: number;
  bare: number;
  /** In the pit lane. */
  pit: boolean;
}

/** How a time compares: `fastest` of the whole grid, this driver's own `best`, or `slower` than that. */
export type Mark = 'fastest' | 'best' | 'slower';

export interface Timed {
  /** In seconds. */
  time: number;
  mark: Mark;
}

/** A short stretch of a sector, coloured on the map once the car has driven it. */
export interface Stretch {
  from: number;
  to: number;
  state: Mark | 'ahead';
}

/** Why a car is coming in: someone `asked` for it, its tyres are `worn`, it is too wet for them, or too dry. */
export type Reason = 'asked' | 'worn' | 'wet' | 'dry';

/** The quickest anyone has been, and who it was. */
export interface Holder {
  time: number;
  id: string;
}

/** One car on the track. */
export interface Entrant {
  /** The driver's id. */
  id: string;
  car: Telemetry;
}

export interface Course {
  track: Track;
  sectorEnds: number[];
  /** Where the wings may be open. */
  straights: Zone[];
  /** Metres from the start line. A car less than a second behind another at `detect` has overtake mode from `activate`, for one lap. */
  overtake: { detect: number; activate: number };
  pits: PitLane;
  /** On the first lap, cars stay side by side as they left the grid until this many metres past the line. */
  settle?: number;
}

/** A car, its driver's times, and what it shows. */
interface Entry extends Entrant {
  run: Runner;
  tyres: Tyres;
  /** The lap they went on. */
  fitted: number;
  /** The tyre its driver was asked to come in for, or null to leave it to the crew. */
  wish: Compound | null;
  why: Reason | null;
  /** The grip and water that `run.limits` was worked out for. */
  limited: { grip: number; float: number };
  /** Race time when the car began this lap, sector and stretch. */
  lapStart: number;
  sectorStart: number;
  stretchStart: number;
  sectors: (Timed | null)[];
  stretches: Stretch[];
  lastLap: Timed | null;
  bests: Bests;
}

const WHEELBASE = 3.4;
const TICK = 1 / 240;
/** Cars look at each other this many ticks apart. */
const GLANCE = 4;
/** Seconds before the first start light, and after the fifth. They come on a second apart. */
const LIGHTS = { before: 1.5, hold: 1.1 };
/** Seconds the wings stay shut after braking. Any less, and a touch of the brakes on a straight would make them flutter. */
const REST = 1;
/** Change in grip after which a car's limits are worked out again. */
const FELT = 0.003;
/** Seconds a lap at Hanoi for each share of the tyres' grip, near the limit. */
const PER_GRIP = 50;
/** Seconds of a clean lap at Hanoi. Gaps between drivers are set for that, and shrink or grow with the lap. */
const USUAL_LAP = 103.8;
/** Metres before the crew comes out that a driver is told to come in. At racing speed that is about 10 seconds before the pit lane. */
const TELL = 550;

/**
 * A race of the whole grid round one circuit. Call `advance` once a frame, then read
 * `field` for every car, and `car`, the timing and `stretches` for the one being followed.
 * Everything on the page draws from the same session.
 */
export class Session {
  running = true;
  /** All the cars, the one being followed included. */
  readonly field: readonly Entrant[];
  /** Set its `sky` to bring rain or send it away. */
  readonly weather = new Weather();

  private entries: Entry[];
  private byId: Map<string, Entry>;
  private road: Survey;
  private race: Race;
  private pits: Pits;
  /** How long a lap is here, where 1 is one of Hanoi. */
  private size: number;
  /** Driver ids in the order they qualified. */
  private grid: string[];
  /** Seconds since the lights went out, below zero until they do. */
  private clock = 0;
  private spare = 0;
  private ticks = 0;
  /** Makes each race different. */
  private luck = 0;
  private table: Pace | null = null;
  /** Which car's limits are looked at next. */
  private turn = 0;

  /** `ids` are the drivers on the grid, and `driver` is the one to follow. */
  constructor(readonly course: Course, ids: string[], public driver: string, private chance = Math.random) {
    const { track, straights } = course;
    this.road = survey(track, straights);
    this.race = new Race(this.road, lookAhead(this.road, limitsOf(this.road, () => 0.975)), track.length, track.half, course.settle);
    this.pits = new Pits(course.pits, TEAMS.map((t) => t.id), this.road, track.length);
    const lap = timeLap(planLap(this.road, 75, () => 0.975), this.road, [track.length])[0];
    this.size = Math.round((lap / USUAL_LAP) * 50) / 50;
    const times = qualify(ids, this.road, track.length, this.size);
    this.grid = [...ids].sort((a, b) => times.get(a)! - times.get(b)!);
    this.entries = ids.map((id) => this.enter(id));
    this.field = this.entries;
    this.byId = new Map(this.entries.map((e) => [e.id, e]));
    this.restart();
  }

  private enter(id: string): Entry {
    return {
      id, car: null!, lapStart: 0, sectorStart: 0, stretchStart: 0, sectors: [], stretches: [], lastLap: null, bests: null!, tyres: null!, fitted: 1, wish: null, why: null, limited: { grip: 0, float: 0 },
      run: { id, lap: 1, distance: 0, speed: 0, gain: 0, left: 0, slide: 0, drift: 0, onLine: 0, limits: null!, open: false, half: false, shut: 0, near: false, overtake: false, boost: false, spent: 0, chase: false, pit: null, asked: false, reaction: 0, launch: 1, aim: null, hold: Infinity, tow: 0, scale: 1, loss: 0, attack: null, rest: 0, pressed: 0 },
    };
  }

  /** Lines everyone up on the grid again, with no times, ready for the lights. */
  restart() {
    const { sectorEnds } = this.course;
    this.clock = -(LIGHTS.before + 4 + LIGHTS.hold);
    this.spare = this.ticks = 0;
    this.luck = this.chance();
    this.pits.reset();
    this.weather.reset();
    this.grid.forEach((id, slot) => {
      const e = this.byId.get(id)!;
      this.race.place(e.run, slot, this.luck);
      e.lapStart = 0;
      e.lastLap = null;
      this.fit(e, this.weather.low ? this.best(this.weather.water) : COMPOUNDS[[2, 2, 1, 1, 0][Math.floor(((mark(id, 8) + this.luck * 5) % 1) * 5)]]);
      e.wish = e.why = null;
      this.startLap(e);
      e.bests = { lap: Infinity, sectors: [...sectorEnds, 0].map(() => Infinity), stretches: e.stretches.map(() => Infinity) };
      e.car = this.show(e, null);
    });
    this.race.watch(this.entries.map((e) => e.run), 0);
  }

  /** Follows another driver, wherever that car is. */
  change(driver: string) {
    this.driver = driver;
  }

  // The car being followed.

  private get entry() {
    return this.byId.get(this.driver)!;
  }
  get car() {
    return this.entry.car;
  }
  /** Counts from 1. */
  get lap() {
    return this.entry.run.lap;
  }
  /** Seconds since this lap began. The first one begins when the lights go out. */
  get lapTime() {
    return Math.max(0, this.clock - this.entry.lapStart);
  }
  /** This lap's finished sectors. */
  get sectors() {
    return this.entry.sectors;
  }
  get lastLap() {
    return this.entry.lastLap;
  }
  get stretches() {
    return this.entry.stretches;
  }
  /** This driver's best times. */
  get own() {
    return this.entry.bests;
  }
  get tyres(): Readonly<Tyres> {
    return this.entry.tyres;
  }
  /**
   * Asks the driver to come in at the end of this lap for a kind of tyre, or for whatever the crew
   * thinks best. Asking for the same again, or for nothing in particular, takes it back. Once the crew is
   * out, it is too late to change.
   */
  callIn(compound: Compound | null = null) {
    const { entry } = this;
    if (entry.run.pit) return;
    entry.run.asked = !(entry.run.asked && (!compound || entry.wish === compound));
    entry.wish = entry.run.asked ? compound : null;
    entry.why = entry.run.asked ? 'asked' : null;
  }
  /** The kind of tyre the driver was asked to come in for, if any. */
  get wish() {
    return this.entry.wish;
  }
  /** Why this driver was last told to come in. Null if they have been told to stay out since. */
  get reason() {
    return this.entry.why;
  }
  /** Whether this driver is coming in: not at all, asked to, or already on the way. */
  get visit(): 'none' | 'asked' | 'going' {
    const { pit, asked } = this.entry.run;
    return pit ? 'going' : asked ? 'asked' : 'none';
  }
  /** Seconds to the next car ahead in the race, or null for the leader and until the race starts. */
  get ahead() {
    const me = this.entry.run;
    const place = this.order.indexOf(this.driver);
    if (!place || !this.time) return null;
    const other = this.byId.get(this.order[place - 1])!.run;
    return (this.race.progress(other) - this.race.progress(me)) / Math.max(me.speed, 10);
  }
  /** The sector the car is in, counting from 0. */
  get sector() {
    return this.course.sectorEnds.filter((end) => this.entry.run.distance >= end).length;
  }

  // Everyone.

  /** Seconds a lap that a new set of each of `COMPOUNDS` loses to the best one, with this much water on the road. */
  gaps(water: number) {
    this.table ??= paceTable(this.road, this.course.track.length);
    const times = this.table.map((list) => paceAt(list, water));
    const best = Math.min(...times);
    return times.map((t) => t - best);
  }

  private best(water: number) {
    return COMPOUNDS[this.gaps(water).indexOf(0)];
  }

  /** Every team's box and pit stop, in the order of the boxes. */
  get stops(): readonly Readonly<Stop>[] {
    return this.pits.stops;
  }

  /** Seconds since the lights went out. It stays at 0 until they do. */
  get time() {
    return Math.max(0, this.clock);
  }

  /** How many of the five red start lights are lit. */
  get lights() {
    return this.clock >= 0 ? 0 : Math.max(0, Math.min(5, Math.floor(this.clock + 4 + LIGHTS.hold) + 1));
  }

  /** Driver ids from the leader to the last car. */
  get order() {
    return [...this.entries].sort((a, b) => this.race.progress(b.run) - this.race.progress(a.run)).map((e) => e.id);
  }

  /** The quickest lap anyone has done, or the quickest time through sector `i`. Null until there is one. */
  holder(i?: number): Holder | null {
    let best: Holder | null = null;
    for (const { id, bests } of this.entries) {
      const time = i === undefined ? bests.lap : bests.sectors[i];
      if (time < (best?.time ?? Infinity)) best = { time, id };
    }
    return best;
  }

  advance(seconds: number) {
    if (!this.running) return;
    this.spare += Math.min(seconds, 0.25);
    while (this.spare >= TICK) {
      this.spare -= TICK;
      this.tick();
    }
    for (const e of this.entries) e.car = this.show(e, e.car, seconds);
  }

  /** Development only: moves everyone along until the car being followed is at a place on the lap. Spoils the lap's times. */
  jump(distance: number) {
    const { length } = this.course.track;
    this.clock = Math.max(this.clock, 30);
    this.spare = 0;
    const by = distance - this.entry.run.distance;
    this.pits.reset();
    for (const e of this.entries) {
      const { run } = e;
      run.pit = null;
      run.distance += by;
      while (run.distance >= length) run.distance -= length;
      while (run.distance < 0) run.distance += length;
      run.speed = Math.min(pick(run.limits.speeds, run.distance), 92);
      e.car = this.show(e, null);
    }
  }

  private startLap(e: Entry) {
    e.sectors = [null, null, null];
    e.stretches = this.cut();
    e.sectorStart = e.stretchStart = e.lapStart;
    this.limit(e);
  }

  /** Works out how fast a car can go round on the tyres it has, with the water there is. */
  private limit(e: Entry) {
    const { water } = this.weather;
    const skill = driving(e.id, e.run.lap, this.course.track.length, this.luck, this.size);
    const [grip, float] = [gripOf(e.tyres, water), floatOf(e.tyres, water)];
    e.run.limits = limitsOf(this.road, (distance) => skill(distance) * grip, float);
    e.limited = { grip, float };
  }

  private fit(e: Entry, compound: Compound) {
    e.tyres = freshTyres(compound);
    e.fitted = e.run.lap;
  }

  /** Splits each sector into even stretches of about 230 m. */
  private cut(): Stretch[] {
    const ends = [0, ...this.course.sectorEnds, this.course.track.length];
    return ends.slice(1).flatMap((end, i) => {
      const size = end - ends[i];
      const n = Math.round(size / 230);
      return Array.from({ length: n }, (_, k): Stretch => ({ from: ends[i] + (size * k) / n, to: ends[i] + (size * (k + 1)) / n, state: 'ahead' }));
    });
  }

  private tick() {
    if (this.clock > -0.5 && this.ticks++ % GLANCE === 0) {
      this.race.watch(this.entries.map((e) => e.run).filter((r) => !offTheRoad(r)), this.clock);
      this.pits.tidy(this.clock);
      this.weather.advance(TICK * GLANCE);
      const { water } = this.weather;
      this.pits.water = water;
      if (this.clock >= 0) {
        for (const { run, tyres } of this.entries) {
          const side = run.speed * run.speed * pick(this.road.bend, Math.max(0, run.distance));
          workTyres(tyres, run.speed, effort(run.speed, run.gain, run.open), side, water, TICK * GLANCE);
        }
      }
      // One car at a time, as this takes about a millisecond.
      const e = this.entries[this.turn++ % this.entries.length];
      const { grip, float } = e.limited;
      if (Math.abs(gripOf(e.tyres, water) / grip - 1) > FELT || Math.abs(float / floatOf(e.tyres, water) - 1) > 0.03) this.limit(e);
    }
    if (this.clock >= 0) for (const e of this.entries) this.move(e);
    this.clock += TICK;
  }

  private move(e: Entry) {
    const { track, sectorEnds, straights, overtake } = this.course;
    const { run } = e;
    const before = run.distance;
    const away = offTheRoad(run);
    const { pits } = this.course;
    if (pits.brake && run.pit && !away) run.hold = Math.min(run.hold, entrySpeed(pits, Math.max(0, track.length + pits.entry - before)));
    const moved = away ? this.pits.drive(run, TICK, this.clock) : this.race.drive(run, TICK, this.clock);
    // The new wheels are the ones that go on, so the change shows once the last old one is off.
    if (run.pit?.phase === 'box' && !run.pit.fitted && run.pit.stop.time > Math.max(...run.pit.stop.plan!.corners.map((c) => c.off))) {
      run.pit.fitted = true;
      this.fit(e, run.pit.stop.fresh);
    }
    // In low grip nobody may use it, not even with it already earned.
    const { low } = this.weather;
    if (low) run.overtake = run.near = false;
    if (!moved) return;
    /** The exact race time when the car passed `mark`, or null if it has not just done so. */
    const passed = (mark: number) => (before < mark && run.distance >= mark ? this.clock + (TICK * (mark - before)) / moved : null);

    // Every car opens its wings on every straight, but not on the way off the grid. Braking shuts them.
    if (run.gain <= -4) run.shut = this.clock + REST;
    const started = run.lap > 1 || run.distance > straights[0].from;
    const open = started && !run.pit && this.clock >= run.shut && inZone(straights, run.distance % track.length);
    // In low grip the rear wing stays shut, so the car gains next to nothing.
    run.open = open && !low;
    run.half = open && low;

    // Nobody is ahead of the leader, so on the first lap this starts once the leader has crossed the line, as the rules ask.
    if (passed(overtake.detect) !== null) run.near = !low && this.race.close(run);
    if (passed(overtake.activate) !== null) run.overtake = run.near;

    if (passed(track.length + pits.call - TELL) !== null) this.decide(e);
    if (passed(track.length + pits.call) !== null) this.call(e);
    if (passed(track.length + this.course.pits.entry) !== null) this.pits.enter(run);

    e.stretches.forEach((s, i) => {
      const at = passed(s.to);
      if (at === null) return;
      s.state = this.judge(e, at - e.stretchStart, (b) => b.stretches, i).mark;
      e.stretchStart = at;
    });
    [...sectorEnds, track.length].forEach((end, i) => {
      const at = passed(end);
      if (at === null) return;
      e.sectors[i] = this.judge(e, at - e.sectorStart, (b) => b.sectors, i);
      e.sectorStart = at;
    });
    const done = passed(track.length);
    if (done === null) return;
    const time = done - e.lapStart;
    const mark: Mark = time < Math.min(...this.entries.map((o) => o.bests.lap)) ? 'fastest' : time < e.bests.lap ? 'best' : 'slower';
    e.lastLap = { time, mark };
    e.bests.lap = Math.min(time, e.bests.lap);
    e.lapStart = done;
    run.distance -= track.length;
    run.lap++;
    this.startLap(e);
  }

  /**
   * Tells a driver to come in at the end of this lap, if the tyres are worn out or are the wrong kind
   * for the water. Some wait a little longer than others. When a person has already asked for a stop, that stands.
   */
  private decide(e: Entry) {
    const { id, run, tyres } = e;
    if (run.pit || (run.asked && e.why === 'asked')) return;
    run.asked = false;
    e.wish = e.why = null;
    const soon = this.weather.ahead(65 + mark(id, 12) * 45);
    if (soon > 0.01 || tyres.compound.tread !== 'slick') {
      const gaps = this.gaps(soon);
      const { worn, surface } = lossesOf(tyres, soon);
      const best = this.best(soon);
      const wrong = best !== tyres.compound && gaps[COMPOUNDS.indexOf(tyres.compound)] + (worn + surface) * PER_GRIP * this.size > 3 + mark(id, 13) * 3;
      if (wrong) e.why = best.levels.water > tyres.compound.levels.water ? 'wet' : best.levels.water < tyres.compound.levels.water ? 'dry' : 'worn';
    }
    if (!e.why && wornBy(tyres) >= 0.6 + mark(id, 9) * 0.14) e.why = 'worn';
    run.asked = e.why !== null;
  }

  /** Sends the crew out for a car that was told to come in. When they are busy with the other one, it has to go round again. */
  private call(e: Entry) {
    const { id, run, tyres } = e;
    if (!run.asked) return;
    const best = this.best(this.weather.ahead(55 + mark(id, 12) * 45));
    const wanted = e.wish ?? (best.tread === 'slick' ? null : best);
    if (!this.pits.call(run, findDriver(id)!.team.id, tyres.compound, wanted, this.clock, this.luck)) return;
    run.asked = false;
    e.wish = null;
  }

  /** Marks a time against this driver's best and the grid's, then keeps it if it is a new best. */
  private judge(e: Entry, time: number, list: (b: Bests) => number[], i: number): Timed {
    let all = Infinity;
    for (const o of this.entries) all = Math.min(all, list(o.bests)[i]);
    const own = list(e.bests);
    const mark: Mark = time < all ? 'fastest' : time < own[i] ? 'best' : 'slower';
    own[i] = Math.min(time, own[i]);
    return { time, mark };
  }

  /** The crew counts wheels from the garage side. The car counts them from its left, so with the garages on the right they swap over. */
  private wheels(bits: number) {
    return this.course.pits.side > 0 ? bits : ((bits & 5) << 1) | ((bits & 10) >> 1);
  }

  /** Works out everything a car shows. The pedals, steering and flap move on smoothly from the last reading, some seconds ago. */
  private show({ run, tyres, fitted }: Entry, last: Telemetry | null, seconds = 0): Telemetry {
    const { track } = this.course;
    const ease = 1 - Math.exp(-seconds / 0.07);
    const { speed } = run;
    // Time left over from the last whole tick still counts, or cars would move in uneven steps.
    const ahead = speed * this.spare;
    const visit = offTheRoad(run) ? run.pit : null;
    const s = run.distance + (visit ? ahead * visit.per : ahead / (pick(this.road.stretch, Math.max(0, run.distance)) || 1));
    const line = track.line(s);
    const left = run.left + run.slide * this.spare;
    const spot = track.at(s, left);
    const still = this.clock < run.reaction || visit?.phase === 'box';
    const foot = still ? { throttle: 0, brake: 1 } : pedals(speed, run.gain, run.open, run.boost);
    const mix = (from: number | undefined, to: number) => (from === undefined ? to : from + (to - from) * ease);
    const gear = gearAt(speed, last?.gear);
    // How far it points away from the way the road goes.
    const slide = visit ? Math.atan(visit.slope) : Math.atan2(run.slide, Math.max(speed, 4));
    const bend = visit ? visit.bend : line.bend;
    const { plan, time } = visit?.phase === 'box' ? visit.stop : { plan: null, time: 0 };
    const leaving = visit ? visit.phase === 'out' : run.lap === 1 && this.clock < 8;
    const rpm = plan ? boxRevs(plan.total - time) : still ? gridRevs(run.id, this.clock) : Math.max(revsAt(speed, gear), leaving ? slipRevs(speed) : 0);
    return {
      // Below zero on the grid. The lap ends on a whole tick, so hold at the line until it does.
      distance: Math.min(s, track.length),
      x: spot.x,
      z: spot.z,
      heading: spot.heading + slide,
      left,
      speed,
      throttle: mix(last?.throttle, foot.throttle),
      brake: mix(last?.brake, foot.brake),
      steer: mix(last?.steer, visit ? Math.atan(WHEELBASE * bend) : Math.atan(WHEELBASE * bend) * 1.15 + (spot.heading + slide - line.heading) * 0.6),
      pull: mix(last?.pull, still ? 0 : run.gain),
      side: mix(last?.side, speed * speed * bend),
      gear,
      rpm,
      overtake: run.boost ? 'on' : run.overtake ? 'ready' : 'off',
      open: run.open || run.half,
      flap: last ? swingFlap(last.flap, run.open || run.half, seconds) : Number(run.open || run.half),
      tail: last ? swingFlap(last.tail, run.open, seconds) : Number(run.open),
      compound: tyres.compound,
      worn: wornBy(tyres),
      age: run.lap - fitted,
      lift: plan ? liftAt(plan, time) : 0,
      bare: plan ? this.wheels(bareAt(plan, time)) : 0,
      pit: visit !== null,
    };
  }
}
