import { DRIVERS } from '../session/driver';
import type { Session } from '../session/session';
import clips from './radio/clips.json';

/** Which of the recorded engineers looks after each driver. Team-mates never share one. */
export type Voice = keyof typeof clips;
const VOICES = Object.keys(clips) as Voice[];
const indexOf = (driver: string) => DRIVERS.findIndex((d) => d.id === driver);
export const voiceOf = (driver: string) => VOICES[indexOf(driver) % VOICES.length];

/** One recorded line: where it starts in its engineer's file and how long it is, in seconds, and its words. */
export interface Line {
  at: number;
  long: number;
  words: string;
}

/** What the engineer has to say, as names of lines in `data/radio/lines.json`. `urgent` cuts off whatever they were saying. */
export interface Call {
  driver: string;
  lines: string[];
  urgent: boolean;
}

/** Finds the recordings for a call. Where there are several takes of a line, `luck` picks one. */
export function linesOf({ driver, lines }: Call, luck = Math.random): Line[] {
  const all = clips[voiceOf(driver)] as unknown as Record<string, [number, number, string][]>;
  return lines.flatMap((name) => {
    const takes = all[name];
    if (!takes) return [];
    const [at, long, words] = takes[Math.floor(luck() * takes.length)];
    return { at, long, words };
  });
}

/** Seconds a car can stand still before the crew calls it a slow stop, and how much later than the rest a nut has to be. */
const SLOW = { nut: 0.9, wait: 0.5 };
/** Seconds after the car is back on the road before the engineer reports. */
const REPORT = 1.2;

/**
 * Listens in on the race for the driver being followed, and says what their engineer would: when
 * to come in and why, what is ready for them, when to go, and where they came out. Call it once a frame.
 */
export function createEngineer(session: Session) {
  const { pits, track } = session.course;
  const callAt = track.length + pits.call;
  const now = () => ({ driver: session.driver, visit: session.visit, distance: session.car.distance, inLane: session.car.pit, time: session.time, lap: session.lap });
  let was = now();
  /** Whether the driver has been told to box on this lap. */
  let told = false;
  /** How the stop went, and when to report it. */
  let result: string | null = null;
  let held = 0;
  let report = Infinity;

  return (): Call | null => {
    const is = now();
    const before = was;
    was = is;
    const say = (lines: string[], urgent = false): Call => ({ driver: is.driver, lines, urgent });
    const name = `name-${indexOf(is.driver)}`;
    if (is.driver !== before.driver || is.time < before.time) {
      // Someone else's radio, or a new race. Nothing that was going on before is news to them.
      told = is.visit === 'asked' && callAt - is.distance < 540;
      result = null;
      held = 0;
      report = Infinity;
      return null;
    }
    const stop = session.stops.find((s) => s.driver === is.driver && s.state !== 'idle');

    if (is.visit === 'asked') {
      const left = callAt - is.distance;
      if (before.visit === 'none') {
        const { reason } = session;
        told = left > 0 && left < 900;
        if (reason && reason !== 'asked') return say([name, reason, 'call']);
        return say([name, told ? 'call' : 'later']);
      }
      if (before.distance < callAt && is.distance >= callAt) {
        told = false;
        return say(['busy'], true);
      }
      if (!told && left > 0 && left < 550) {
        told = true;
        return say([name, 'call']);
      }
      return null;
    }
    if (is.visit === 'none' && before.visit === 'asked') return say(['cancel'], true);
    if (is.visit === 'going' && before.visit !== 'going') return say(['now'], true);
    if (is.inLane && !before.inLane && stop) return say(['limiter', `tyre-${stop.fresh.id}`]);
    if (stop?.state === 'held') held = is.time - stop.since;
    if (stop?.state === 'away' && !result) {
      const ends = stop.plan!.corners.map((c) => c.tight).sort((a, b) => a - b);
      result = ends[3] - ends[2] > SLOW.nut ? 'stuck' : held > SLOW.wait ? 'held' : 'quick';
      return say(['go'], true);
    }
    if (!is.inLane && before.inLane) report = is.time + REPORT;
    if (is.time >= report) {
      const lines = [result ?? 'quick', `place-${session.order.indexOf(is.driver) + 1}`, 'push'];
      result = null;
      held = 0;
      report = Infinity;
      return say(lines);
    }
    return null;
  };
}
