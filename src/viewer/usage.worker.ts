import { survey } from '../session/lap';
import { DEPTHS, paceTable, stint, type Lap, type Pace } from '../session/pace';
import { createHanoi, STRAIGHTS } from '../track/hanoi';
import { COMPOUNDS } from '../tyres/compounds';

/** Millimetres of water, and how many laps to drive. `pace` asks for the table of lap times as well. */
export interface Ask {
  water: number;
  laps: number;
  pace: boolean;
}
export interface Answer {
  /** One stint for each of `COMPOUNDS`. */
  stints: Lap[][];
  depths: number[];
  pace: Pace | null;
}

/** Drives the stints away from the page, which would otherwise stop for a second or two. */
addEventListener('message', ({ data: { water, laps, pace } }: MessageEvent<Ask>) => {
  const track = createHanoi();
  const road = survey(track, STRAIGHTS);
  const stints = COMPOUNDS.map((c) => stint(road, track.length, c, water, laps));
  postMessage({ stints, depths: DEPTHS, pace: pace ? paceTable(road, track.length) : null } satisfies Answer);
});
