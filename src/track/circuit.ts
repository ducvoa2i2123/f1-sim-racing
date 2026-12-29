import type { Town } from '../hanoi/towns';
import type { Course } from '../session/session';
import { findEntry, HOME, type Entry } from './calendar';
import { derive, type PitHint } from './derive';
import { Track, type CircuitFile } from './track';

export { CALENDAR, findEntry, HOME, type Entry } from './calendar';

/** Everything about a circuit that the race, the map and the scenery need. */
export interface Circuit extends Course {
  id: string;
  entry: Entry;
  /** Where each turn is tightest, in metres from the start line. */
  turns: number[];
  /** The turns where cars brake hardest, counting from 0. */
  stops: number[];
  speedTrap: number;
  look: Look;
  /** Where it crosses over itself, if it does: metres along the lap on the bridge and under it, the height of the road there, and how long each ramp is. */
  bridge?: Bridge;
  /** Height of the road at a place on the lap, in metres. Everywhere but on a bridge the maps have no heights, so it is 0. */
  rise(distance: number): number;
  /** What was taken off the map's own `[east, north]` to put the middle of the circuit in the middle of the world. */
  shift: [number, number];
}

export interface Bridge {
  over: number;
  under: number;
  height: number;
  ramp: number;
}

/** What a circuit's surroundings are like, where the map cannot say. */
export interface Look {
  /** `street` has walls right beside the road. `park` has grass and gravel between the road and the barriers. */
  edge: 'street' | 'park';
  ground: 'grass' | 'dry' | 'sand';
  /** Share of the trees that are palms, and how thickly they grow. */
  palms: number;
  trees: number;
  /** The kind of town round it, the share of the land past the map that is built on, and the height of the hills behind in metres. */
  town: Town;
  built: number;
  hills: number;
  /** What cars run on to when they miss a corner in a park. */
  trap: 'gravel' | 'tarmac';
  /** Whether traffic keeps to the left. */
  left?: boolean;
  /** Whether yachts are moored beside it. */
  boats?: boolean;
  /** Colours of a flag, and whether its bands lie flat, stand up, or it is drawn some other way. */
  flag: Flag;
  /** The colours of the kerbs, and of the run-off painted beside them. */
  kerbs: [string, string];
}
export type Flag = { bands: 'across' | 'down'; colours: string[]; mark?: 'leaf' | 'disc' | 'star' | 'cross' | 'stripes'; tint?: string };

interface Settings {
  /** Metres from edge to edge. From measured widths where there are any, else a common figure for that kind of circuit. */
  width: number;
  pits: PitHint;
  look: Look;
  /**
   * About where each numbered turn is, in metres from the start line. Set by hand to match Formula 1's
   * numbers, which count some kinks and not others. Without it, the sharpest bends are numbered in order.
   */
  turns?: number[];
  bridge?: Bridge;
  /** Points that take the place of the map's own from one number to another, `[east, north]`, and the smallest radius they need. */
  mend?: { from: number; to: number; points: number[][]; tightest: number };
}

/**
 * Monaco's hairpin, the slowest corner of the year. The map draws its two sides 13 m apart and joins them with a
 * point, which no car could drive round. So the sides swing apart a little, and meet in a loop 23 m across.
 */
const FAIRMONT = {
  from: 242, to: 270, tightest: 7,
  points: [
    [312.9, 382.9], [314.6, 379.2], [316.2, 375.5], [317.9, 371.8], [319.7, 368.1], [321.7, 364.6], [323.9, 361.2], [326.7, 358.2],
    [330.0, 356.6], [333.6, 356.0], [337.2, 356.6], [340.4, 358.3], [343.0, 360.8], [344.6, 364.1], [345.2, 367.7], [344.6, 371.3],
    [342.7, 374.9], [340.1, 378.0], [337.4, 381.0], [334.4, 383.8], [331.4, 386.5], [328.4, 389.3], [325.4, 392.0],
  ],
};

const [RED, WHITE, BLUE, GREEN, YELLOW] = ['#c8102e', '#f4f4f2', '#1d3f94', '#0b7a3b', '#ffcd00'];
const flat = (...colours: string[]): Flag => ({ bands: 'across', colours });
const upright = (...colours: string[]): Flag => ({ bands: 'down', colours });
const street = (more: Partial<Look> & { flag: Flag }): Look => ({ edge: 'street', ground: 'grass', palms: 0, trees: 0.7, town: 'pale', built: 0.8, hills: 0, trap: 'tarmac', kerbs: [RED, WHITE], ...more });
const park = (more: Partial<Look> & { flag: Flag }): Look => ({ edge: 'park', ground: 'grass', palms: 0, trees: 0.8, town: 'brick', built: 0.12, hills: 60, trap: 'gravel', kerbs: [RED, WHITE], ...more });

/** Pit lanes are the real ones' sides and ends, from OpenStreetMap. */
const SETTINGS: Record<string, Settings> = {
  melbourne: { width: 12.2, pits: { side: -1 }, look: park({ trees: 1, built: 0.8, hills: 0, left: true, flag: { bands: 'across', colours: [BLUE], mark: 'star', tint: WHITE } }), turns: [402, 444, 1136, 1272, 1492, 1930, 1998, 2530, 3368, 3474, 4156, 4412, 4674, 4820] },
  shanghai: { width: 12.7, pits: { side: -1 }, look: park({ town: 'pale', built: 0.5, hills: 0, trap: 'tarmac', flag: { bands: 'across', colours: ['#de2910'], mark: 'star', tint: '#ffde00' } }), turns: [504, 708, 774, 926, 1254, 1484, 1926, 2240, 2444, 2560, 3040, 3126, 3262, 4680, 4758, 5046] },
  suzuka: { bridge: { over: 4938, under: 2568, height: 5.7, ramp: 290 }, width: 10.5, pits: { side: -1, entry: -245, exit: 540 }, look: park({ trees: 1, town: 'pale', built: 0.35, hills: 330, left: true, flag: { bands: 'across', colours: [WHITE], mark: 'disc', tint: '#bc002d' } }), turns: [718, 818, 1118, 1256, 1390, 1562, 1800, 2310, 2474, 2804, 2922, 3140, 3822, 4062, 4992, 5412, 5464, 5552] },
  miami: { width: 13, pits: { side: -1, entry: -440, exit: 305 }, look: street({ palms: 0.6, town: 'warm', kerbs: ['#e0559a', '#2fb5b8'], flag: { bands: 'across', colours: [RED, WHITE, RED, WHITE, RED, WHITE, RED], mark: 'stripes', tint: BLUE } }) },
  montreal: { width: 10.5, pits: { side: 1, entry: -300, exit: 460 }, look: street({ trees: 1, town: 'brick', built: 0.6, hills: 90, flag: { bands: 'down', colours: [RED, WHITE, WHITE, RED], mark: 'leaf', tint: RED } }), turns: [352, 420, 826, 886, 1114, 1344, 1414, 2106, 2160, 2788, 2918, 3296, 4002, 4030] },
  monaco: { mend: FAIRMONT, width: 10, pits: { side: -1, entry: -335, exit: 180 }, look: street({ palms: 0.35, town: 'warm', hills: 760, built: 0.4, boats: true, flag: flat(RED, WHITE) }), turns: [222, 504, 778, 912, 1136, 1250, 1310, 1394, 1746, 2048, 2104, 2326, 2482, 2522, 2648, 2674, 2806, 2854, 2946] },
  catalunya: { width: 11, pits: { side: -1, entry: -390, exit: 470 }, look: park({ ground: 'dry', town: 'warm', built: 0.35, hills: 420, flag: flat('#aa151b', '#f1bf00', '#f1bf00', '#aa151b') }), turns: [848, 972, 1164, 1740, 2154, 2350, 2560, 2650, 2922, 3510, 3638, 3804, 4066, 4320] },
  spielberg: { width: 11, pits: { side: -1, entry: -560, exit: 375 }, look: park({ trees: 1, hills: 900, flag: flat(RED, WHITE, RED) }), turns: [336, 984, 1270, 2068, 2208, 2602, 2966, 3050, 3624, 3862] },
  silverstone: { width: 13.8, pits: { side: -1, entry: -400, exit: 550 }, look: park({ trees: 0.5, hills: 30, left: true, flag: { bands: 'across', colours: ['#012169'], mark: 'cross', tint: WHITE } }), turns: [346, 582, 826, 970, 1174, 1934, 2178, 2538, 3022, 3544, 3646, 3832, 3974, 4124, 4974, 5452, 5518, 5702] },
  'spa-francorchamps': { width: 10.5, pits: { side: -1, entry: -180, exit: 495 }, look: park({ trees: 1.2, hills: 230, built: 0.06, flag: upright('#1a1a1a', '#fdda24', '#ef3340') }), turns: [426, 1078, 1166, 1304, 2448, 2538, 2680, 3118, 3316, 3812, 4110, 4504, 4716, 4994, 5174, 5914, 6234, 6762, 6818] },
  hungaroring: { width: 10.5, pits: { side: -1, entry: -400, exit: 395 }, look: park({ ground: 'dry', town: 'warm', hills: 200, flag: flat('#cd2a3e', WHITE, '#436f4d') }), turns: [602, 1108, 1298, 1784, 2050, 2356, 2388, 2570, 2698, 2894, 3104, 3500, 3750, 4060] },
  zandvoort: { width: 10.5, pits: { side: -1, entry: -250, exit: 470 }, look: park({ trees: 0.4, kerbs: ['#e8630a', WHITE], flag: flat('#ae1c28', WHITE, '#21468b') }), turns: [300, 654, 780, 1014, 1206, 1392, 1632, 1994, 2224, 2452, 3070, 3160, 3454, 3716] },
  monza: { width: 10.5, pits: { side: -1, entry: -250, exit: 430 }, look: park({ trees: 1.2, town: 'warm', built: 0.6, hills: 0, kerbs: [GREEN, WHITE], flag: upright('#009246', WHITE, '#ce2b37') }), turns: [910, 944, 1376, 2120, 2158, 2508, 2856, 3926, 4036, 4112, 5116] },
  madring: { width: 12, pits: { side: -1, entry: -450, exit: 425 }, look: street({ ground: 'dry', trees: 0.5, town: 'warm', hills: 160, flag: flat('#aa151b', '#f1bf00', '#f1bf00', '#aa151b') }) },
  baku: { width: 11.5, pits: { side: 1, entry: -300, exit: 330 }, look: street({ ground: 'dry', trees: 0.5, palms: 0.1, town: 'sand', hills: 170, flag: flat('#0092bc', '#e4002b', '#00af66') }) },
  'marina-bay': { width: 12, pits: { side: 1, entry: -330, exit: 445 }, look: street({ palms: 0.3, left: true, flag: flat('#ee2536', WHITE) }), turns: [376, 466, 524, 664, 924, 1362, 1746, 1956, 2144, 2576, 2724, 2796, 2988, 3554, 3770, 4274, 4330, 4628, 4726] },
  austin: { width: 13, pits: { side: 1, entry: -550, exit: 200 }, look: park({ ground: 'dry', trees: 0.5, hills: 40, trap: 'tarmac', kerbs: [RED, WHITE], flag: { bands: 'across', colours: [RED, WHITE, RED, WHITE, RED, WHITE, RED], mark: 'stripes', tint: BLUE } }), turns: [326, 566, 818, 928, 1026, 1244, 1378, 1584, 1638, 1844, 2246, 3438, 3656, 3742, 3936, 4142, 4242, 4468, 4680, 4992] },
  'mexico-city': { width: 11.6, pits: { side: -1, entry: -380, exit: 385 }, look: park({ ground: 'dry', trees: 0.8, town: 'warm', built: 0.9, hills: 620, trap: 'tarmac', kerbs: [GREEN, WHITE], flag: upright('#006341', WHITE, '#c8102e') }), turns: [1050, 1136, 1186, 1890, 1956, 2114, 2436, 2546, 2618, 2814, 2916, 3480, 3662, 3720, 3762, 3840, 3942] },
  interlagos: { width: 11.7, pits: { side: 1, entry: -430, exit: 430 }, look: park({ town: 'warm', built: 0.9, hills: 110, trap: 'tarmac', kerbs: [YELLOW, GREEN], flag: { bands: 'across', colours: ['#009739'], mark: 'disc', tint: '#fedd00' } }), turns: [258, 364, 546, 1326, 1502, 1920, 2054, 2236, 2350, 2660, 2816, 3148, 3292, 3512, 3880] },
  'las-vegas': { width: 13, pits: { side: 1 }, look: street({ ground: 'sand', trees: 0.3, palms: 0.8, town: 'sand', hills: 640, flag: { bands: 'across', colours: [RED, WHITE, RED, WHITE, RED, WHITE, RED], mark: 'stripes', tint: BLUE } }), turns: [242, 464, 510, 642, 1534, 1802, 2002, 2042, 2196, 2670, 3030, 3192, 3706, 5146, 5180, 5230, 6054] },
  lusail: { width: 12, pits: { side: -1, entry: -430, exit: 430 }, look: park({ ground: 'sand', trees: 0.15, palms: 0.9, town: 'sand', built: 0.3, hills: 0, trap: 'tarmac', kerbs: ['#8a1538', WHITE], flag: upright(WHITE, '#8a1538', '#8a1538') }), turns: [680, 1000, 1216, 1612, 1840, 2106, 2494, 2840, 3060, 3162, 3340, 3676, 3910, 4122, 4428, 4868] },
  'yas-marina': { width: 12.7, pits: { side: -1, entry: -300, exit: 300 }, look: park({ ground: 'sand', trees: 0.35, palms: 0.8, town: 'sand', built: 0.2, hills: 0, boats: true, trap: 'tarmac', kerbs: [BLUE, WHITE], flag: flat('#00732f', WHITE, '#1a1a1a') }), turns: [346, 598, 714, 808, 1432, 2612, 2670, 2942, 3714, 4054, 4186, 4320, 4430, 4548, 4846, 5072] },
};

const FILES = import.meta.glob<CircuitFile>(
  '../../data/tracks/circuits/{melbourne,shanghai,suzuka,miami,montreal,monaco,catalunya,spielberg,silverstone,spa-francorchamps,hungaroring,zandvoort,monza,madring,baku,marina-bay,austin,mexico-city,interlagos,las-vegas,lusail,yas-marina}.json',
  { import: 'default' },
);

/** Loads a circuit and works out where everything on it goes. */
export async function loadCircuit(id: string): Promise<Circuit> {
  const entry = findEntry(id)!;
  if (id === HOME) return (await import('./hanoi')).hanoi(entry);
  const file = await FILES[`../../data/tracks/circuits/${id}.json`]();
  const { width, pits, look, turns, mend, bridge } = SETTINGS[id];
  const road = mend ? [...file.centerline_m.slice(0, mend.from), ...mend.points, ...file.centerline_m.slice(mend.to)] : file.centerline_m;
  const axis = (k: number) => file.centerline_m.map((p) => p[k]);
  const middle = (list: number[]) => Math.round((Math.min(...list) + Math.max(...list)) / 2);
  const shift: [number, number] = [middle(axis(0)), middle(axis(1))];
  const track = new Track({ ...file, centerline_m: road.map(([e, n]) => [e - shift[0], n - shift[1]]) }, width, mend?.tightest);
  const rise = (distance: number) => {
    if (!bridge) return 0;
    const L = track.length;
    // Level for a little way on the bridge itself.
    const far = Math.abs(((distance - bridge.over + L * 2.5) % L) - L / 2) - 24;
    const t = 1 - Math.min(1, Math.max(0, far / bridge.ramp));
    return bridge.height * t * t * (3 - 2 * t);
  };
  return { id, entry, look, shift, track, bridge, rise, ...derive(track, turns ?? entry.turns, pits) };
}
