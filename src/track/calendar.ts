import calendar from '../../data/tracks/calendar.json';

/** What the pages show of a circuit before the circuit itself is loaded. `outline` is `[east, north]` in metres, from the start line. */
export interface Entry {
  id: string;
  /** The circuit's full name, and what people call the place. */
  name: string;
  place: string;
  country: string;
  code: string;
  length: number;
  turns: number;
  street: boolean;
  outline: number[][];
}

/** The 22 races of the 2026 season as it was announced in March, in order, and then Hanoi. */
export const CALENDAR: readonly Entry[] = calendar;
export const HOME = 'hanoi';
export const findEntry = (id: string) => CALENDAR.find((c) => c.id === id);
