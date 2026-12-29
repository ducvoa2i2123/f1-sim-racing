import { COMPOUNDS } from '../../tyres/compounds';

/** What a corner of the light car is made of. The number travels with it to the shader. */
export const STUFF = {
  /** One colour of its own. */
  plain: 0,
  /** The team's livery sheet. */
  sheet: 1,
  /** The upright post of the halo, which each team paints. */
  post: 2,
  helmet: 3,
  suit: 5,
  /** The printed side of a tyre. */
  sidewall: 6,
  /** The livery's disc over the spokes, which some teams run. */
  cover: 7,
  /** Spokes and hub, seen when the wheel turns slowly. */
  rim: 8,
  /** The grey disc that spokes blur into at speed. */
  veil: 9,
  /** The red light at the back. */
  lamp: 10,
} as const;

/** Numbers for the flaps of the two wings in `Level.part`, after the four wheels. */
export const FLAPS = { rear: 5, front: 6 };

/** Lists for one level of detail, as the worker hands them over. */
export interface Level {
  position: Float32Array;
  normal: Int8Array;
  uv: Float32Array;
  /** Colour, then how much clear coat. */
  colour: Uint8Array;
  /** Kind of stuff, what it moves with (0 is the body, 1 to 4 a wheel, then `FLAPS`), roughness and metalness. */
  part: Uint8Array;
  index: Uint32Array;
  /** Metres that this level is off the full car at worst. */
  error: number;
}

/** Hub of each wheel: front left, front right, rear left, rear right. */
export type Hubs = [number, number, number][];

export interface Shapes {
  levels: Level[];
  hubs: Hubs;
}

/** Width and height of each picture in the stack. */
export const SHEET_SIZE = 1536;
/** The sides of the tyres are smaller, so four of them share a layer. Each tyre has two, sharp and then smeared by speed. */
export const TYRE_SIZE = SHEET_SIZE / 2;
export const TYRE_LAYERS = Math.ceil((COMPOUNDS.length * 2) / 4);
