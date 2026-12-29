import type { PitLane } from '../session/pits';
import file from '../../data/tracks/circuits/hanoi.json';
import type { Circuit, Entry } from './circuit';
import { Track, type CircuitFile } from './track';

/**
 * Turn 11 to 12 as Formula 1's official 23-turn map draws it, [east, north] in metres.
 * The street map cuts this hairpin about 22 m short, and too tightly to drive.
 */
const HAIRPIN = {
  from: 687,
  to: 727,
  points: [
    [61.8, 804.1], [64.7, 820.3], [68.3, 839], [67.9, 851.3], [64, 859.7], [56.9, 862.2], [48.3, 858.6], [35.4, 847.5],
    [23, 835.6], [10.5, 823.7], [4.6, 813.2], [0.9, 798.7], [-2, 782.5], [-4.7, 762.2],
  ],
};
const circuit: CircuitFile = {
  ...file,
  centerline_m: [...file.centerline_m.slice(0, HAIRPIN.from), ...HAIRPIN.points, ...file.centerline_m.slice(HAIRPIN.to)],
};

export const createHanoi = () => new Track(circuit, 12);

/** Where each turn is tightest, in metres from the start line. */
export const TURNS = [
  288, 370, 592, 688, 754, 1594, 1630, 1740, 1852, 2728, 3476, 3534, 4024, 4114, 4198, 4268, 4346, 4434, 4598, 4746, 4926, 5092, 5272,
];

/**
 * No race was ever held here, and Formula 1 published no timing lines that we could find.
 * These are our own: the lap cut into three similar times, and the three long straights,
 * where every car may open its wings.
 */
export const SECTOR_ENDS = [1500, 3900];
export const STRAIGHTS = [
  { from: 830, to: 1500 },
  { from: 1920, to: 3380 },
  { from: 5340, to: 210 },
];
/**
 * Overtake mode. A car less than a second behind another at the first line may use extra power
 * from the second line on, for one lap. The rules leave the places to each circuit. These are
 * just before the last corner and just after it.
 */
export const OVERTAKE = { detect: 5235, activate: 5340 };
/** The pit lane, between the pit wall and the garages in `hanoi/layout.ts`. It is too narrow past the wall for the lane to stay as wide. */
export const PITS: PitLane = {
  call: -470, entry: -342, slow: -286, free: 74, join: 118,
  lane: [[-286, 12.3], [30, 12.3], [72, 9.8], [118, 4.6]],
  first: -262, apart: 20.3, box: 17, side: 1,
};
export const SPEED_TRAP = 3330;

/** Hanoi in the same shape as the other circuits, with its places set by hand. */
export const hanoi = (entry: Entry): Circuit => ({
  id: entry.id, entry, shift: [0, 0], rise: () => 0, track: createHanoi(), turns: TURNS, sectorEnds: SECTOR_ENDS, straights: STRAIGHTS, overtake: OVERTAKE, pits: PITS, speedTrap: SPEED_TRAP, stops: [0, 5, 10, 12, 21],
  look: { edge: 'street', ground: 'grass', palms: 0.12, trees: 1, town: 'pale', built: 1, hills: 0, trap: 'tarmac', kerbs: ['#a93a2c', '#c9a53e'], flag: { bands: 'across', colours: ['#da251d'], mark: 'star', tint: '#ffff00' } },
});
