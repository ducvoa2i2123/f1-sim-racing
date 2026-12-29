/** What the sky is asked to do. */
export type Sky = 'dry' | 'light' | 'heavy';

/** Millimetres of water that each kind of rain keeps on the racing line, with cars driving through it. */
export const DEPTH: Record<Sky, number> = { dry: 0, light: 0.55, heavy: 2.3 };
/** Away from the line, no tyres push the water aside. */
const OFF_LINE = 1.35;
/** Seconds for rain to set in or stop, for the road to fill, and for it to drain. Quick, like the wear of the tyres. */
const PACE = { sky: 14, fill: 75, line: 85, rest: 150 };
/** Millimetres that dry up each second when no rain falls. Without it, the last film would never quite go. */
const DRY_UP = 0.0006;
/** From this much water the race follows the rules for low grip: only the front wings open, and nobody has overtake mode. */
export const LOW_GRIP = 0.08;

/** The rain, and the water it leaves on the road. */
export class Weather {
  sky: Sky = 'dry';
  /** How hard it rains now, as the millimetres it would leave on the line in the end. */
  rain = 0;
  /** Millimetres of water on the racing line, and on the rest of the road. */
  water = 0;
  rest = 0;

  /** For a new race. When it is already raining, the road is wet from the start. */
  reset() {
    this.rain = this.water = DEPTH[this.sky];
    this.rest = this.rain * OFF_LINE;
  }

  advance(seconds: number) {
    const to = DEPTH[this.sky];
    this.rain += (to - this.rain) * Math.min(1, seconds / PACE.sky);
    if (Math.abs(this.rain - to) < 0.002) this.rain = to;
    this.water = settle(this.water, this.rain, PACE.line, seconds);
    this.rest = settle(this.rest, this.rain * OFF_LINE, PACE.rest, seconds);
  }

  /** What the radar says: the water on the line some seconds from now, if the sky stays as it is. */
  ahead(seconds: number) {
    const to = DEPTH[this.sky];
    const k = Math.exp(-seconds / (to > this.water ? PACE.fill : PACE.line));
    return Math.max(0, to + (this.water - to) * k - (to ? 0 : DRY_UP * seconds));
  }

  get low() {
    return this.water > LOW_GRIP;
  }
}

function settle(now: number, to: number, drain: number, seconds: number) {
  const next = now + (to - now) * Math.min(1, seconds / (to > now ? PACE.fill : drain));
  return Math.max(0, next - (to < 0.01 ? DRY_UP * seconds : 0));
}
