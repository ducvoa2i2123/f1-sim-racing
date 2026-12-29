import type { Compound, CompoundId } from '../tyres/compounds';

/**
 * How hot and how worn a car's four tyres are, for all five kinds. They warm up and wear as
 * the car leans on them, from the forces it really makes, and water gets under them.
 */
export interface Tyres {
  readonly compound: Compound;
  /** The tread's surface in °C: front left, front right, rear left, rear right. */
  temps: number[];
  /** The rubber underneath, all four together. It follows the surface slowly, and decides the grip. */
  core: number;
  /** Share of the tread that is gone, from 0 to 1, in the same order as `temps`. */
  wear: number[];
  /** How rough the rubber has become from sliding while cold, and how burnt from overheating. Both 0 to 1. */
  grained: number;
  blistered: number;
}

/** What sets one kind of tyre apart from the others. */
interface Kind {
  /** Grip when new and warm on a dry road. */
  grip: number;
  /** How many times quicker than a hard one it wears. */
  wears: number;
  /** Where it works well, in °C. */
  works: [from: number, to: number];
  /** How warm it goes on the car. */
  blanket: number;
  /** Joules to warm it by a degree. */
  soak: number;
  /** Litres of water a second that it can push aside when new. */
  clears: number;
  /** Share of its grip lost on a road that is wet but has no depth of water. */
  film: number;
  /** How much its tread blocks bend and rub on a dry road, which heats and wears them. */
  squirm: number;
}

/**
 * From Pirelli and the FIA: the temperatures the three dry tyres work at (those of the C5, C4
 * and C3 of 2019, the last ones published), the blankets, and the water that the two rain tyres
 * clear. The rest is chosen to give believable laps: slicks give way to intermediates once a lap
 * takes about 112% of a dry one, and those to wets at about 118%, as Pirelli says of the real ones.
 */
const KINDS: Record<CompoundId, Kind> = {
  soft: { grip: 1.014, wears: 2.2, works: [85, 115], blanket: 70, soak: 8000, clears: 5, film: 0.34, squirm: 0 },
  medium: { grip: 1.003, wears: 1.5, works: [90, 120], blanket: 70, soak: 9500, clears: 5, film: 0.35, squirm: 0 },
  hard: { grip: 0.992, wears: 1, works: [105, 135], blanket: 70, soak: 11_500, clears: 5, film: 0.37, squirm: 0 },
  intermediate: { grip: 0.885, wears: 3, works: [45, 95], blanket: 70, soak: 9500, clears: 30, film: 0.16, squirm: 0.9 },
  wet: { grip: 0.845, wears: 2.1, works: [40, 85], blanket: 40, soak: 11_000, clears: 85, film: 0.138, squirm: 1.5 },
};
export const kindOf = (compound: Compound): Readonly<Kind> => KINDS[compound.id];

const MASS = 800;
const GRAVITY = 9.81;
/** As in `lap.ts`. */
const DOWNFORCE = 2.3;
const GRIP = 1.75;
/** Share of the weight on the front wheels. */
const FRONT = 0.46;
/** Height of the middle of the car over its length and its width, which set how much weight moves when it brakes and turns. */
const TIP = { along: 0.09, across: 0.18 };
/** How much a tyre slides at the very limit, as a share of the car's speed. The front ones are narrower and do the steering, so they scrub more. */
const SLIDE = { front: 0.165, rear: 0.095 };
/** Watts a tyre loses for each degree: standing still, more for each m/s, and more again in water. */
const COOL = { still: 60, wind: 2.6, water: 6 };
const AIR = 30;
/** Seconds for the rubber underneath to follow the surface. */
const SINK = 22;
/** Tread lost for each joule by a hard tyre. */
const WEAR = 1.15e-8;
/**
 * Races here run through their tyres this many times faster than real ones do. Otherwise
 * nobody would see a pit stop for half an hour.
 */
export const HURRY = 5.2;
/** Half the width in metres of the water that a tyre has to push aside, front and rear averaged. */
const WIDTH = 0.33;
/** Millimetres of water that make a road properly wet. */
const FILM = 0.1;

const clamp = (v: number) => Math.min(1, Math.max(0, v));
/** Average share of the tread that is gone. */
export const wornBy = ({ wear }: Readonly<Tyres>) => (wear[0] + wear[1] + wear[2] + wear[3]) / 4;
/** How dry the road feels to a tread block, from 1 on a dry road to 0. */
const dryness = (water: number) => Math.exp(-water / FILM);

export const freshTyres = (compound: Compound): Tyres => {
  const { blanket } = KINDS[compound.id];
  return { compound, temps: [blanket, blanket, blanket, blanket], core: blanket, wear: [0, 0, 0, 0], grained: 0, blistered: 0 };
};

/** Shares of a new, warm tyre's grip that this one has lost, each for one reason. */
export function lossesOf(tyres: Readonly<Tyres>, water: number) {
  const { works: [from, to], film } = KINDS[tyres.compound.id];
  const worn = wornBy(tyres);
  return {
    cold: 0.0011 * Math.max(0, from - tyres.core),
    hot: 0.0018 * Math.max(0, tyres.core - to),
    // A slow fade, and then the cliff: with a third of the tread left, it starts to fall away.
    worn: 0.036 * worn + 0.6 * Math.max(0, worn - 0.66) ** 2,
    surface: 0.012 * tyres.grained + 0.025 * tyres.blistered,
    film: film * (1 - dryness(water)),
  };
}

/** Multiplies how much grip the car has. `water` is the millimetres of it on the road. */
export function gripOf(tyres: Readonly<Tyres>, water = 0) {
  const { cold, hot, worn, surface, film } = lossesOf(tyres, water);
  return KINDS[tyres.compound.id].grip * (1 - Math.min(0.25, cold)) * (1 - Math.min(0.25, hot)) * (1 - worn - surface) * (1 - film);
}

/** The speed in m/s at which water has half lifted the tyres, for `Limits.float`. Worn grooves clear less of it. */
export function floatOf(tyres: Readonly<Tyres>, water: number) {
  if (water < 0.03) return Infinity;
  const { clears, squirm } = KINDS[tyres.compound.id];
  return (clears * (squirm ? 1 - 0.65 * wornBy(tyres) : 1)) / (WIDTH * water);
}

/**
 * Moves the tyres on by some seconds. `push` is how hard the wheels drive the car forward, or
 * below zero slow it, and `side` how hard it corners, positive to the left. Both in m/s².
 * `hurry` makes them wear that many times faster than real ones.
 */
export function workTyres(tyres: Tyres, speed: number, push: number, side: number, water: number, seconds: number, hurry = HURRY) {
  const { temps, wear } = tyres;
  const { wears, works: [from, to], soak, squirm } = KINDS[tyres.compound.id];
  const all = MASS * GRAVITY + DOWNFORCE * speed * speed;
  const shift = MASS * push * TIP.along;
  const roll = MASS * side * TIP.across;
  const dry = dryness(water);
  const cool = COOL.still + (COOL.wind + COOL.water * (1 - dry)) * speed;
  let worked = 0;
  for (let i = 0; i < 4; i++) {
    const front = i < 2;
    const left = i % 2 === 0;
    const axle = front ? all * FRONT - shift : all * (1 - FRONT) + shift;
    // Turning left leans the car on its right.
    const load = Math.max(200, axle / 2 + ((left ? -roll : roll) * axle) / all);
    // All four slow the car and turn it, but only the rear two drive it.
    const share = load / all;
    const along = push < 0 ? MASS * push * share : front ? 0 : (MASS * push) / 2;
    const force = Math.hypot(along, MASS * side * share);
    // Tall blocks of tread bend and rub, unless there is water to cool and grease them.
    const work = force * speed * (front ? SLIDE.front : SLIDE.rear) * Math.min(1, force / (load * GRIP)) * (1 + squirm * dry);
    temps[i] += ((work - cool * (temps[i] - AIR)) / soak) * seconds;
    wear[i] = Math.min(1, wear[i] + work * WEAR * wears * hurry * (1 + Math.max(0, temps[i] - to) / 20) * seconds);
    worked += work;
  }
  tyres.core += ((temps[0] + temps[1] + temps[2] + temps[3]) / 4 - tyres.core) * Math.min(1, seconds / SINK);
  // Cold rubber tears and rolls up, then cleans itself once it is warm. Burnt rubber stays burnt.
  const effort = (worked * hurry * seconds) / 4e8;
  tyres.grained = clamp(tyres.grained + (tyres.core < from ? effort * clamp((from - tyres.core) / 20) : -effort * 1.5));
  tyres.blistered = clamp(tyres.blistered + effort * clamp((tyres.core - to) / 15) * 2);
}

export type State = 'cold' | 'good' | 'graining' | 'hot' | 'blistering' | 'sliding' | 'fading' | 'worn out';
/** The one thing that matters most about a set of tyres right now. */
export function stateOf(tyres: Readonly<Tyres>, water: number): State {
  const { works: [from, to] } = KINDS[tyres.compound.id];
  const worn = wornBy(tyres);
  if (worn > 0.82) return 'worn out';
  // Water has taken more than the tyre could give back at 200 km/h.
  if (lossesOf(tyres, water).film > 0.2 || floatOf(tyres, water) < 56) return 'sliding';
  if (tyres.core > to) return tyres.blistered > 0.25 ? 'blistering' : 'hot';
  if (worn > 0.66) return 'fading';
  if (tyres.grained > 0.3) return 'graining';
  return tyres.core < from - 4 ? 'cold' : 'good';
}
