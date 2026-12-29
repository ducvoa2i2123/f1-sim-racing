import { TEAMS, type Team } from '../livery/teams';

export interface Driver {
  /** Used in addresses, such as `#hanoi/ham`. */
  id: string;
  /** The three letters that stand for the driver on the map. */
  code: string;
  name: string;
  team: Team;
}

/** Everyone on the grid, two for each team. */
export const DRIVERS: Driver[] = TEAMS.flatMap((team) => team.drivers.map((name) => {
  const code = name.slice(name.lastIndexOf(' ') + 1, name.lastIndexOf(' ') + 4).toUpperCase();
  return { id: code.toLowerCase(), code, name, team };
}));

/**
 * Teams whose livery sheet carries the number of the second driver in `team.drivers`.
 * The rest carry the first driver's, except Cadillac, which has no number, and Haas,
 * whose 31 belongs to neither.
 */
const SECOND = new Set(['mercedes', 'ferrari', 'redbull', 'racingbulls', 'williams', 'astonmartin']);

/** The driver whose number is on the team's car. */
export const driverOf = (team: Team) => DRIVERS.filter((d) => d.team === team)[SECOND.has(team.id) ? 1 : 0];

/** Looks up `ham`, or `ferrari` for whoever has the number on that car. */
export function findDriver(id: string | undefined) {
  const team = TEAMS.find((t) => t.id === id);
  return team ? driverOf(team) : DRIVERS.find((d) => d.id === id);
}
