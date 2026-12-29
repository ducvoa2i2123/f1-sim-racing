import type { V2 } from '../car/frame';
import { kindOf, type State } from '../session/tyres';
import { COMPOUNDS, type Compound } from '../tyres/compounds';
import { canvas, DISPLAY, polar, texture, write, type G } from './prints';

/** Everything the screen shows. Null stands for a figure that there is none of yet. */
export interface Figures {
  /** Kilometres an hour. */
  speed: number;
  /** 0 is neutral. */
  gear: number;
  rpm: number;
  lap: number | null;
  /** Seconds since the lap began. */
  time: number | null;
  position: number | null;
  /** Seconds to the next car ahead. */
  ahead: number | null;
  tyre: Compound;
  /** Front left, front right, rear left, rear right, in °C. */
  temps: readonly number[];
  /** Share of the tread that is gone, 0 to 1, in the same order. */
  wear: readonly number[];
  /** What matters most about them. */
  state: State;
  /** Whether the wings are open. */
  straight: boolean;
  overtake: 'off' | 'ready' | 'on';
  /** In the pit lane, with the speed limiter on. */
  limiter: boolean;
}

/** A car standing still in the showroom, on new tyres. */
export const parked = (tyre: Compound): Figures => ({
  speed: 0, gear: 0, rpm: 0, lap: null, time: null, position: null, ahead: null, tyre,
  temps: [20, 20, 20, 20], wear: [0, 0, 0, 0], state: 'cold', straight: false, overtake: 'off', limiter: false,
});

const FONT = '"Titillium Web", Arial, sans-serif';
const INK = { white: '#ffffff', black: '#1b1c1e', soft: '#8d9198', faint: '#4d5057', green: '#17fb22', yellow: '#fcfb1e', red: '#ff3b30', blue: '#46b4ff', orange: '#ff9a3d' };
/** Tyres are due for a change once this much is gone. */
const WORN = { soon: 0.35, now: 0.65 };

/** The surface swings a good way either side of the rubber under it, so it gets some leeway. */
const heatInk = (t: number, tyre: Compound) => {
  const [from, to] = kindOf(tyre).works;
  return t < from - 12 ? INK.blue : t > to + 8 ? INK.red : INK.white;
};
const wearInk = (w: number) => (w >= WORN.now ? INK.red : w >= WORN.soon ? INK.yellow : INK.green);
/** The four tyres in one word. */
const VERDICTS: Record<State, [string, string]> = {
  good: ['GOOD', INK.green], cold: ['COLD', INK.blue], graining: ['GRAIN', INK.yellow], fading: ['FADING', INK.yellow],
  hot: ['HOT', INK.red], blistering: ['BLISTER', INK.red], sliding: ['WATER', INK.blue], 'worn out': ['WORN', INK.red],
};

function clock(seconds: number) {
  const tenths = Math.floor(seconds * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`;
}

/** The tyre from the side, with its compound's colour round it. */
function drawTyre(g: G, x: number, y: number, colour: string) {
  const disc = (r: number, fill: string) => {
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = fill;
    g.fill();
  };
  disc(42, '#3b3c3e');
  g.lineWidth = 5;
  g.strokeStyle = colour;
  for (const from of [-0.75, Math.PI - 0.75]) {
    g.beginPath();
    g.arc(x, y, 37, from, from + 1.5);
    g.stroke();
  }
  disc(31, '#e4e5e7');
  disc(25, '#33353a');
  g.lineWidth = 3;
  g.strokeStyle = '#d3d5d8';
  for (let i = 0; i < 10; i++) {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(...polar([x, y] as V2, i * 36, 26));
    g.stroke();
  }
  disc(9, '#d3d5d8');
  disc(5, '#26282b');
}

function draw(g: G, f: Figures) {
  const [x0, y0, x1, y1] = DISPLAY;
  const k = g.canvas.width / (x1 - x0);
  g.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
  const fill = (x: number, y: number, w: number, h: number, colour: string) => {
    g.fillStyle = colour;
    g.fillRect(x, y, w, h);
  };
  const say = (words: string | number, x: number, y: number, size: number, colour = INK.white, weight = 600, align: CanvasTextAlign = 'center') =>
    write(g, String(words), x, y, size, colour, weight, FONT, align);
  fill(x0, y0, x1 - x0, y1 - y0, '#0d0e10');

  // Coloured boxes first, so the lines between them stay on top.
  f.wear.forEach((w, i) => fill(i % 2 ? 1189 : x0, i < 2 ? 403 : 447, 111, 44, wearInk(w)));
  if (f.straight || f.limiter) fill(960, 359, 116, 44, f.limiter ? INK.yellow : INK.green);
  if (f.overtake === 'on') fill(960, 403, 116, 44, INK.orange);
  for (const y of [215, 359, 403, 447]) fill(x0, y - 1, x1 - x0, 2, INK.white);
  fill(x0, 259, 225, 2, INK.white);
  for (const x of [960, 1076]) fill(x - 1, 215, 2, y1 - 215, INK.white);

  say('LAP', 752, 194, 24, INK.soft, 600, 'left');
  say(f.lap ?? '–', 804, 194, 34, INK.white, 600, 'left');
  say(f.time === null ? '–' : clock(f.time), 1018, 194, 32);
  say('POS', 1192, 194, 24, INK.soft, 600, 'left');
  say(f.position ?? '–', 1284, 194, 34, INK.white, 600, 'right');

  say('AHEAD', 752, 238, 24, INK.soft, 600, 'left');
  // Orange when it is close enough to earn overtake mode.
  say(f.ahead === null ? '–' : `+${Math.min(99.9, f.ahead).toFixed(1)}`, 946, 238, 38, f.ahead !== null && f.ahead < 1 ? INK.orange : INK.white, 600, 'right');
  drawTyre(g, 793, 309, f.tyre.colour);
  // The longer names of the rain tyres have to be a little smaller to fit.
  say(f.tyre.name.toUpperCase(), 897, 292, f.tyre.name.length > 6 ? 17 : 27, f.tyre.colour);
  const [word, ink] = VERDICTS[f.state];
  say(word, 897, 328, word.length > 5 ? 25 : 32, ink);

  say(f.gear || 'N', 1019, 289, 142);
  say(f.speed, 1188, 274, 96);
  say('km/h', 1188, 334, 27, INK.soft);

  for (const [words, x] of [['Wear', 790], ['Temp', 902], ['Temp', 1132], ['Wear', 1245]] as const) say(words, x, 380, 22);
  if (f.limiter) say('PIT 80', 1018, 380, 28, INK.black);
  else say('STRAIGHT', 1018, 380, 22, f.straight ? INK.black : INK.faint);
  say('OVERTAKE', 1018, 424, 22, f.overtake === 'on' ? INK.black : f.overtake === 'ready' ? INK.orange : INK.faint);
  say(f.rpm, 1018, 469, 34);
  for (let i = 0; i < 4; i++) {
    const [right, y] = [i % 2 === 1, i < 2 ? 425 : 469];
    say(`${Math.round(f.wear[i] * 100)}%`, right ? 1245 : 790, y, 38, INK.black);
    say(`${Math.round(f.temps[i])}°`, right ? 1134 : 905, y, 38, heatInk(f.temps[i], f.tyre));
  }
}

/** The screen, `width` pixels across. It starts with a parked car, and draws again once its lettering has loaded. */
export function screen(width: number) {
  const g = canvas(width, Math.round((width * 320) / 564), true);
  let shown = parked(COMPOUNDS[0]);
  draw(g, shown);
  const map = texture(g);
  const again = () => {
    draw(g, shown);
    map.needsUpdate = true;
  };
  return {
    map,
    show(figures: Figures) {
      shown = figures;
      again();
    },
    ready: document.fonts.load('600 20px "Titillium Web"', '0123456789').then(again),
  };
}
