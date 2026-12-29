/**
 * What the rain has done to the place, for every shader that shows it. `rain.ts` keeps it up
 * to date from the session's weather.
 */
export const WET = {
  /** Millimetres of water on the racing line, and on the rest of the road. */
  line: { value: 0 },
  rest: { value: 0 },
  /** How hard it rains, from 0 to 1, and seconds to move the ripples by. */
  rain: { value: 0 },
  clock: { value: 0 },
  /** How much of the sun gets through the clouds. */
  sun: { value: 1 },
};

/** For surfaces that only get darker: gives `soaked`, from 0 to 1. */
export const SOAKED = /* glsl */ `
  uniform float wetRest;
  float soaked() { return 1.0 - exp(-wetRest * 9.0); }`;
