import { mark } from './grid';

/** Speed in m/s at which each gear reaches the limiter. */
const GEARS = [22, 32, 42, 52, 63, 74, 86, 101];
const REVS = { low: 5200, change: 11_800 };
/** Share of a gear's top speed at which the car changes up out of it, and back down into it. The gap stops it going to and fro at a steady speed. */
const CHANGE = { up: 0.985, down: 0.9 };
/** What drivers hold the engine at before the lights go out. Without a motor on the turbo, 2026 cars need it to get the turbo spinning. */
const HOLD = 10_700;
/** The least it drops to while the clutch slips on the way off. */
const SLIP = 8_600;

/** The gear to be in at this speed. `last` is the one it was in, if it has been driving. */
export function gearAt(speed: number, last?: number) {
  let gear = last ?? 1;
  while (gear < GEARS.length && speed >= GEARS[gear - 1] * CHANGE.up) gear++;
  while (gear > 1 && speed < GEARS[gear - 2] * CHANGE.down) gear--;
  return gear;
}

/** What the engine turns at on the move. */
export const revsAt = (speed: number, gear: number) => Math.max(REVS.low, Math.min(1, speed / GEARS[gear - 1]) * REVS.change);

/** Standing on the grid, some seconds before (below zero) or after the lights go out: up from idle, then held, never quite steady. */
export function gridRevs(id: string, clock: number) {
  const own = mark(id, 14);
  // They bring the revs up one after another, not all at once.
  const up = Math.min(1, Math.max(0, (clock + 6.4 - own * 1.6) / 0.9));
  const waver = Math.sin(clock * (5 + own * 4) + own * 40) * 0.6 + Math.sin(clock * 13.7 + own * 90) * 0.4;
  return REVS.low + (HOLD + own * 500 - REVS.low + waver * 330) * up;
}

/** Standing in the box: idle, then up again just before the car is let go. */
export const boxRevs = (left: number) => REVS.low + (9_400 - REVS.low) * Math.min(1, Math.max(0, (0.7 - left) / 0.35));

/** Pulling away: the clutch slips, so the engine turns faster than the wheels ask for. */
export const slipRevs = (speed: number) => (speed < 16 ? SLIP + 60 * speed : 0);
