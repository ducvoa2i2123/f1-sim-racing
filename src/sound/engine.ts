/**
 * The sound of one Formula 1 engine, worked out from its revs and how hard it is pulling.
 *
 * It is a V6 with a turbo. Each cylinder fires once every two turns, and the two banks share
 * their crank pins, so the gaps between bangs are 90 and 150 degrees in turn. That uneven beat
 * is what gives these engines their voice. Every bang goes down a pipe for its bank, then both
 * share the turbo and one tailpipe. The rest is what sits on top: hissing gas, the gears, the
 * electric motor and the turbo's whistle.
 *
 * Nothing here knows about the page, so it runs in the sound thread and in checks alike.
 */

/** What an engine is told, in this order. Loudness is 0 to 1. */
export const FIELDS = [
  /** Changes whenever this voice is given to another car. Below zero, it is not in use. */
  'car',
  /** Which of `MAKERS` built it. */
  'maker',
  'rpm',
  'gear',
  /** How hard it pulls, 0 to 1. */
  'load',
  /** How much it spits and bangs. */
  'pops',
  /** 1 while it is held to the pit lane's speed limit. */
  'limiter',
  /** How hard the electric motor works, either way. */
  'motor',
  /** Speed on the road, in m/s. */
  'speed',
  /** The wind, for whoever rides along. */
  'air',
  /** How much higher it sounds for coming closer. 1 when it is not. */
  'pitch',
  'left',
  'right',
  /** The highest note that still gets through, in Hz. Distance and a helmet both dull it. */
  'tone',
  /** How loud the gears, motor and turbo are beside the exhaust. */
  'mech',
  /** How much of it comes back off the walls. */
  'echo',
] as const;
export type Field = (typeof FIELDS)[number];
export type Order = Record<Field, number>;
const AT = Object.fromEntries(FIELDS.map((f, i) => [f, i])) as Record<Field, number>;

/** What sets one maker's engines apart: the length of its pipes, where the sound is strongest, and how even its cylinders are. */
interface Maker {
  name: string;
  /** Milliseconds for sound to go down each pipe and back: the left bank, the right one, and the tailpipe. */
  pipes: [number, number, number];
  /** The two notes that its bodywork and pipes bring out, in Hz. */
  body: [number, number];
  uneven: number;
  /** How raw it is, against 1. */
  edge: number;
  /** Brings them all to the same loudness. */
  trim: number;
}
/** The five makers of 2026. Small differences, chosen by ear from how people describe them. */
export const MAKERS: Maker[] = [
  { name: 'Mercedes', pipes: [1.9, 2.15, 3.3], body: [560, 2350], uneven: 0.07, edge: 0.9, trim: 1 },
  { name: 'Ferrari', pipes: [1.75, 2.05, 2.95], body: [600, 2650], uneven: 0.09, edge: 1.05, trim: 1 },
  { name: 'Red Bull Ford', pipes: [2.05, 2.3, 3.55], body: [520, 2200], uneven: 0.11, edge: 1.1, trim: 1 },
  { name: 'Honda', pipes: [2.2, 2.5, 3.8], body: [480, 2050], uneven: 0.14, edge: 1.2, trim: 1 },
  { name: 'Audi', pipes: [1.65, 1.9, 3.1], body: [630, 2850], uneven: 0.1, edge: 1.15, trim: 1 },
];
const BY_TEAM: Record<string, number> = { mercedes: 0, mclaren: 0, williams: 0, alpine: 0, ferrari: 1, haas: 1, cadillac: 1, redbull: 2, racingbulls: 2, astonmartin: 3, audi: 4 };
/** Which of `MAKERS` a team buys from, or is. */
export const makerOf = (team: string) => BY_TEAM[team] ?? 0;

/** When each cylinder fires, as a share of two turns of the crank. Odd ones are on the right bank. */
const FIRING = [0, 90, 240, 330, 480, 570].map((degrees) => degrees / 720);
/** How long one bang lasts, as a share of the same. */
const BANG = 0.27;
/** Seconds the spark is cut for a change up. */
const CUT = 0.036;

const SIZE = 1024;
const table = (at: (u: number) => number) => Float32Array.from({ length: SIZE + 1 }, (_, i) => at(i / SIZE));
/** A bang with the throttle open, which cracks, and with it shut, which only thuds. */
const HARD = table((u) => (1 - Math.exp(-u * 48)) * Math.exp(-u * 8.5) * (1 - u) - 0.16 * Math.sin(Math.PI * u) ** 2);
const DULL = table((u) => Math.sin(Math.PI * Math.min(1, u * 1.7)) ** 2 * 0.62 - 0.1 * Math.sin(Math.PI * u));
const SINE = table((u) => Math.sin(2 * Math.PI * u));
const sine = (turns: number) => SINE[((turns - Math.floor(turns)) * SIZE) | 0];

/** A pipe that sends back part of what reaches its end, turned over and dulled. */
class Pipe {
  private line: Float32Array;
  private at = 0;
  private dull = 0;
  constructor(rate: number, ms: number, private back: number, private soft: number) {
    this.line = new Float32Array(Math.max(2, Math.round((rate * ms) / 1000)));
  }
  run(x: number) {
    const { line } = this;
    this.dull += (line[this.at] - this.dull) * this.soft;
    const y = x + this.dull * this.back;
    line[this.at] = y;
    if (++this.at === line.length) this.at = 0;
    return y;
  }
}

/** Lets through what is near one note. */
class Band {
  private a = 0;
  private b = 0;
  private f: number;
  private d: number;
  constructor(rate: number, hz: number, sharp: number) {
    this.f = 2 * Math.sin((Math.PI * Math.min(hz, rate / 6.5)) / rate);
    this.d = 1 / sharp;
  }
  run(x: number) {
    this.b += this.f * this.a;
    this.a += this.f * (x - this.b - this.d * this.a);
    return this.a;
  }
}

/** Squashes loud peaks softly, as a microphone close to one of these does. */
const squash = (x: number) => (x > 3 ? 1 : x < -3 ? -1 : (x * (27 + x * x)) / (27 + 9 * x * x));

/** How quickly each thing follows its orders, in seconds. */
const EASE: Partial<Record<Field, number>> = { load: 0.02, left: 0.03, right: 0.03, pitch: 0.04, tone: 0.05, motor: 0.05, air: 0.12, mech: 0.05, echo: 0.05, speed: 0.05, pops: 0.03 };
const GLIDES = Object.entries(EASE).map(([name, seconds]) => ({ at: AT[name as Field], seconds }));

export class Engine {
  private now = new Float32Array(FIELDS.length).fill(0);
  private goal = new Float32Array(FIELDS.length).fill(0);
  /** Orders for the next car, while this one fades out. */
  private waiting: Float32Array | null = null;
  private seed: number;
  private pipes!: [Pipe, Pipe, Pipe];
  private body!: [Band, Band];
  private hiss!: Band;
  private maker = MAKERS[0];
  private rpm = 5000;
  private turn = 0;
  /** The next cylinder to fire, and how strong the last bang of each was. */
  private next = 0;
  private bangs = new Float32Array(6);
  private hardness = 0;
  /** Seconds since the last change of gear, and which way it went. */
  private shift = 9;
  private way = 0;
  private clock = 0;
  /** How fast the turbo spins, 0 to 1. */
  private spool = 0.3;
  private whine = [0, 0, 0, 0];
  private high = 0;
  private dull = [0, 0];
  private wind = [0, 0, 0];
  /** The engine and the turbo never turn quite evenly. */
  private wobble = 0;
  private drift = 0;

  constructor(private rate: number, seed = 1) {
    this.seed = (seed * 7919 + 12345) | 0;
    this.build(0);
  }

  private build(maker: number) {
    const { rate } = this;
    const m = (this.maker = MAKERS[maker] ?? MAKERS[0]);
    this.pipes = [new Pipe(rate, m.pipes[0], -0.52, 0.5), new Pipe(rate, m.pipes[1], -0.52, 0.5), new Pipe(rate, m.pipes[2], -0.4, 0.42)];
    this.body = [new Band(rate, m.body[0], 1.3), new Band(rate, m.body[1], 1.5)];
    this.hiss = new Band(rate, 2900, 0.8);
  }

  /** Between -1 and 1. */
  private random() {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) | 0;
    return this.seed / 2147483648;
  }

  /** Tells it what to do from now on. Reads `FIELDS.length` numbers of a list, from `from` on. */
  tell(list: ArrayLike<number>, from = 0) {
    const { goal, now } = this;
    const [car, gear] = [goal[AT.car], goal[AT.gear]];
    if (list[from] !== car && car >= 0 && !this.silent) {
      this.waiting = Float32Array.from({ length: goal.length }, (_, i) => list[from + i]);
      goal[AT.left] = goal[AT.right] = goal[AT.echo] = goal[AT.air] = 0;
      return;
    }
    this.waiting = null;
    for (let i = 0; i < goal.length; i++) goal[i] = list[from + i];
    if (goal[AT.car] < 0) {
      goal[AT.left] = goal[AT.right] = goal[AT.echo] = goal[AT.air] = 0;
      return;
    }
    if (car !== goal[AT.car] || now[AT.tone] === 0) {
      // Another car: start as it is, but fade in.
      if (this.maker !== MAKERS[goal[AT.maker]]) this.build(goal[AT.maker]);
      now.set(goal);
      now[AT.left] = now[AT.right] = now[AT.echo] = now[AT.air] = 0;
      this.rpm = goal[AT.rpm];
      this.shift = 9;
      this.spool = 0.3 + 0.6 * goal[AT.load];
    } else if (gear !== goal[AT.gear] && gear > 0 && goal[AT.gear] > 0) {
      this.shift = 0;
      this.way = Math.sign(goal[AT.gear] - gear);
    }
  }

  /** Whether it would make a sound at all. */
  get silent() {
    const { now, goal } = this;
    const loud = (of: Float32Array) => of[AT.left] + of[AT.right] + of[AT.echo] + of[AT.air];
    return loud(now) < 1e-3 && loud(goal) < 1e-3;
  }

  /** Chooses how strong the next bang is. */
  private bang(i: number) {
    const { now, goal, maker, shift, way } = this;
    const load = now[AT.load];
    const pops = now[AT.pops];
    this.wobble += (this.random() * 0.006 - this.wobble) * 0.25;
    // Cylinders are never quite the same as each other, nor the same twice.
    const own = 1 + maker.uneven * (((i * 37) % 7) / 3 - 1);
    let strong = own * (1 + this.random() * (0.05 + 0.1 * (1 - load) + pops * 0.3)) * (0.17 + 0.83 * load);
    this.hardness = Math.min(1.25, (0.12 + load * 0.95) * maker.edge);
    if (way > 0 && shift < CUT) strong *= 0.08;
    // The cylinders that light up again after the cut do it with a crack.
    else if (way > 0 && shift < CUT + 0.03) strong *= 1.75;
    else if (way < 0 && shift < 0.06) strong = Math.max(strong, 0.72 * own);
    // The limiter leaves out most of the bangs, some 24 times a second.
    if (goal[AT.limiter] > 0.5) {
      const beat = (this.clock * 24) % 1;
      if (beat > 0.42) strong *= 0.12;
      else if (beat < 0.12) strong *= 1.5;
    }
    // Fuel that did not burn goes off in the pipe.
    const spit = pops + (way < 0 && shift < 0.32 ? 0.35 : 0);
    if (spit > 0.02 && this.random() > 1 - spit * 0.36) {
      strong += 0.5 + 0.75 * Math.abs(this.random());
      this.hardness = 1.25;
    }
    return strong;
  }

  /** Adds the next stretch of sound to three lists: left, right, and what goes out to echo. */
  render(left: Float32Array, right: Float32Array, echo: Float32Array | null, frames = left.length) {
    const { now, goal, rate, pipes, body, maker, whine, dull, wind, bangs } = this;
    if (this.silent) {
      if (!this.waiting) return;
      this.tell(this.waiting);
    }
    const dt = frames / rate;
    let [leftLoud, rightLoud, echoLoud, airLoud] = [now[AT.left], now[AT.right], now[AT.echo], now[AT.air]];
    for (const { at, seconds } of GLIDES) now[at] += (goal[at] - now[at]) * (1 - Math.exp(-dt / (this.waiting ? 0.006 : seconds)));
    // How loud it is changes with every sample, or you would hear the steps.
    const [leftStep, rightStep, echoStep, airStep] = [(now[AT.left] - leftLoud) / frames, (now[AT.right] - rightLoud) / frames, (now[AT.echo] - echoLoud) / frames, (now[AT.air] - airLoud) / frames];
    // Revs fall as the clutch takes the next gear, and jump up a little slower going down.
    const { shift, way } = this;
    const follow = shift > 0.2 ? 0.016 : way > 0 ? (shift < 0.012 ? 0.2 : 0.012) : 0.02;
    const rpmStep = ((goal[AT.rpm] * (way < 0 && shift < 0.09 ? 1.03 : 1) - this.rpm) * (1 - Math.exp(-dt / follow))) / frames;
    // The turbo takes its time.
    const spun = 0.22 + 0.78 * now[AT.load] * Math.min(1, this.rpm / 9500);
    this.spool += (spun - this.spool) * (1 - Math.exp(-dt / (spun > this.spool ? 0.3 : 0.5)));

    const revs = this.rpm / 60;
    this.drift += (this.random() * 260 - this.drift) * 0.02;
    const mech = now[AT.mech];
    const pitch = now[AT.pitch] / rate;
    const [gearHz, motorHz, turboHz] = [now[AT.speed] * 26.5 * pitch, revs * 15 * pitch, (3100 + 4300 * this.spool + this.drift) * pitch];
    const [gearLoud, motorLoud, turboLoud] = [0.05 * Math.min(1, now[AT.speed] / 45), 0.045 * now[AT.motor], 0.014 * this.spool * this.spool];
    const drive = 1.35 + 0.9 * now[AT.load];
    const gas = 0.1 + 0.5 * now[AT.load] * now[AT.load];
    const cut = 1 - Math.exp((-2 * Math.PI * Math.min(now[AT.tone], rate * 0.45)) / rate);
    const airy = Math.max(airLoud, now[AT.air]) > 0.001;
    const mix = () => Math.min(1, this.hardness);
    let hard = mix();

    for (let n = 0; n < frames; n++) {
      leftLoud += leftStep;
      rightLoud += rightStep;
      echoLoud += echoStep;
      airLoud += airStep;
      this.rpm += rpmStep;
      this.turn += (this.rpm / 120) * (1 + this.wobble) * pitch;
      while (this.turn >= FIRING[this.next]) {
        bangs[this.next] = this.bang(this.next);
        hard = mix();
        if (++this.next === 6) {
          this.next = 0;
          this.turn -= 1;
          break;
        }
      }

      let a = 0;
      let b = 0;
      for (let i = 0; i < 6; i++) {
        const since = this.turn - FIRING[i];
        const u = (since < 0 ? since + 1 : since) / BANG;
        if (u >= 1) continue;
        const k = (u * SIZE) | 0;
        const p = (HARD[k] * hard * 1.7 + DULL[k] * (1 - hard)) * bangs[i];
        if (i & 1) b += p;
        else a += p;
      }
      const noise = this.random();
      const raw = a + b;
      let y = pipes[2].run(pipes[0].run(a) + pipes[1].run(b));
      y += this.hiss.run(noise * Math.abs(raw)) * gas;
      y = squash(y * drive);
      y = y * 0.55 + body[0].run(y) * 0.5 + body[1].run(y) * 0.42 * maker.edge;
      y *= maker.trim;
      // Nothing below what a small speaker, or a microphone on the car, can carry.
      this.high += (y - this.high) * 0.011;
      y -= this.high;

      if (mech > 0.001) {
        whine[0] += gearHz;
        whine[1] += motorHz;
        whine[2] += turboHz;
        y += mech * ((sine(whine[0]) + 0.5 * sine(whine[0] * 2.02)) * gearLoud + (sine(whine[1]) + 0.35 * sine(whine[1] * 3)) * motorLoud + (sine(whine[2]) + 0.6 * sine(whine[2] * 1.51)) * turboLoud);
      }
      dull[0] += (y - dull[0]) * cut;
      dull[1] += (dull[0] - dull[1]) * cut;
      y = dull[1];
      let l = y * leftLoud;
      let r = y * rightLoud;
      if (airy) {
        // Two winds, one for each ear.
        wind[0] += (noise - wind[0]) * 0.09;
        wind[1] += (this.random() - wind[1]) * 0.09;
        wind[2] += (wind[0] + wind[1] - wind[2]) * 0.006;
        l += (wind[0] - wind[2] * 0.5) * airLoud;
        r += (wind[1] - wind[2] * 0.5) * airLoud;
      }
      left[n] += l;
      right[n] += r;
      if (echo) echo[n] += y * echoLoud;
    }
    for (let i = 0; i < whine.length; i++) whine[i] -= Math.floor(whine[i]);
    this.shift += dt;
    this.clock += dt;
  }
}
