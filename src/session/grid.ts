import { pick, planLap, timeLap, type Survey } from './lap';

/** One driver's best times in seconds: the lap, each sector, and each short stretch of the map. Infinity until there is one. */
export interface Bests {
  lap: number;
  sectors: number[];
  stretches: number[];
}

/**
 * Seconds a lap each driver gives away to the quickest. The order follows the final
 * 2026 championship table, and the sizes of the gaps are our own guess.
 */
const GAPS: Record<string, number> = {
  ant: 0, ver: 0.1, rus: 0.16, nor: 0.2, ham: 0.2, lec: 0.22, pia: 0.32, had: 0.5, law: 0.8, gas: 0.9, lin: 0.98,
  col: 1.02, bea: 1.1, bor: 1.18, hul: 1.2, sai: 1.25, alo: 1.4, alb: 1.45, cam: 1.55, str: 1.8, bot: 1.95, per: 2,
};
/** Using this much less of the tyres' grip costs a second a lap at Hanoi. */
const GRIP_PER_SECOND = 0.0206;
/** Flying laps each driver gets in qualifying. */
const LAPS = 3;

/** A steady number for each driver between 0 and 1, so the same driver is always strong in the same places. */
export const mark = (id: string, salt: number) => {
  let h = salt * 7919 + 17;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 100_003;
  // Codes that differ by a letter would come out close together without this last step.
  return (h * 0.618034) % 1;
};

/**
 * How much of the tyres' grip a driver uses at each distance, where 1 is all of it.
 * Everyone is stronger in some corners than others, no two laps are the same, and the
 * road gets quicker as the race goes on. `lap` counts from 1, and is below 1 in qualifying.
 * `luck` is any number, and makes one race differ from the next: some drivers find up to
 * half a second a lap that they did not have in qualifying, and others lose it.
 * `size` is how long a lap takes, where 1 is one of Hanoi: on a short lap the same gap in
 * seconds takes a larger difference in grip.
 */
export function driving(id: string, lap: number, length: number, luck = 0, size = 1) {
  const around = (Math.PI * 2) / length;
  const [a, b, c] = [mark(id, 1), mark(id, 2), mark(id, 3) + luck].map((v) => v * Math.PI * 2);
  const day = luck ? ((mark(id, 6) + luck * 13) % 1) - 0.5 : 0;
  const base = 0.976 - (((GAPS[id] ?? 1) + day) * GRIP_PER_SECOND) / size + 0.004 * (1 - Math.exp(-Math.max(0, lap) / 5));
  return (distance: number) => {
    // Past the line it is already the next lap, so speeds join up from one to the next.
    const n = lap + Math.floor(distance / length);
    const s = (distance % length) * around;
    const habit = Math.sin(s * 3 + a) * 0.012 + Math.sin(s * 7 + b) * 0.008;
    const form = Math.sin(s * 5 + c + n * 2.4) * 0.008 + Math.sin(s * 2 + c * 2 + n * 5.1) * 0.007;
    return base + habit + form;
  };
}

/** Everyone's best lap in qualifying, in seconds, worked out with the same physics as the race. It sets the order on the grid. */
export function qualify(ids: string[], road: Survey, length: number, size = 1) {
  return new Map(ids.map((id) => {
    let best = Infinity;
    let speed = 80;
    for (let lap = -LAPS; lap <= 0; lap++) {
      const plan = planLap(road, speed, driving(id, lap, length, 0, size));
      speed = pick(plan, length);
      // The first is only there to cross the line at full speed.
      if (lap > -LAPS) best = Math.min(best, timeLap(plan, road, [length])[0]);
    }
    return [id, best] as const;
  }));
}
