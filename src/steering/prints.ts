import '@fontsource/titillium-web/latin-600.css';
import * as THREE from 'three';
import type { V2 } from '../car/frame';
import type { Region } from './shapes';

/**
 * The picture was taken from a little to one side, so parts standing proud of
 * the wheel appear shifted. Take this off their x to centre them.
 */
export const SHIFT = 9;

/** Everything on the wheel that is printed or woven. What its screen shows is in `screen.ts`. Positions are pixels of the reference picture. */
export type G = CanvasRenderingContext2D;
const SANS = 'Arial, Helvetica, sans-serif';

/** `live` is for a picture that keeps changing. It stays in ordinary memory, from where it is several times quicker to send to the graphics card. */
export function canvas(w: number, h: number, live = false): G {
  const c = document.createElement('canvas');
  [c.width, c.height] = [w, h];
  return c.getContext('2d', { willReadFrequently: live })!;
}
export function texture(g: G) {
  const t = new THREE.CanvasTexture(g.canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  return t;
}
export function write(g: G, words: string, x: number, y: number, size: number, colour: string, weight = 700, font = SANS, align: CanvasTextAlign = 'center') {
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  g.fillStyle = colour;
  // Centre on the height of the capitals, which every label here uses.
  g.fillText(words, x, y + size * 0.36);
}
/** Degrees clockwise from straight up, to a point. */
export const polar = ([cx, cy]: V2, degrees: number, r: number): V2 => {
  const a = (degrees * Math.PI) / 180;
  return [cx + Math.sin(a) * r, cy - Math.cos(a) * r];
};
const sector = (g: G, [cx, cy]: V2, r0: number, r1: number, from: number, to: number, colour: string) => {
  const a = (d: number) => ((d - 90) * Math.PI) / 180;
  g.beginPath();
  g.arc(cx, cy, r1, a(from), a(to));
  g.arc(cx, cy, r0, a(to), a(from), true);
  g.closePath();
  g.fillStyle = colour;
  g.fill();
};

/** Width of one repeat of the weave, in picture pixels. */
export const WEAVE = 26;
/** Two-over-two twill, which gives carbon fibre its diagonal steps. */
export function weave() {
  const g = canvas(256, 256);
  const s = 64;
  for (let j = 0; j < 4; j++) {
    for (let i = 0; i < 4; i++) {
      const upright = (i + j) % 4 < 2;
      const [x, y] = [i * s, j * s];
      const shade = upright ? g.createLinearGradient(x, 0, x + s, 0) : g.createLinearGradient(0, y, 0, y + s);
      const [edge, mid] = upright ? ['#45484d', '#858a91'] : ['#1b1c1f', '#3a3c41'];
      shade.addColorStop(0, edge);
      shade.addColorStop(0.5, mid);
      shade.addColorStop(1, edge);
      g.fillStyle = shade;
      g.fillRect(x, y, s, s);
    }
  }
  const t = texture(g);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / WEAVE, 1 / WEAVE);
  return t;
}

export interface Button {
  label: string;
  at: V2;
  colour: string;
  ink?: string;
  /** The two at the top sit in a wide ring. */
  wide?: boolean;
}
export const BUTTONS: Button[] = [
  { label: 'N', at: [508, 203], colour: '#4cc2ef', wide: true },
  { label: 'OV', at: [549, 337], colour: '#3a45d8', ink: '#ffffff' },
  { label: '+10|-1', at: [598, 467], colour: '#fba52a' },
  { label: 'BB-', at: [621, 603], colour: '#f4f4f4' },
  { label: 'A', at: [626, 742], colour: '#ffffff' },
  { label: 'RCH', at: [639, 878], colour: '#fb8a1e' },
  { label: 'PIT', at: [1512, 203], colour: '#fbf62b', wide: true },
  { label: 'R', at: [1471, 337], colour: '#f72632' },
  { label: '+1', at: [1422, 467], colour: '#fba52a' },
  { label: 'BB|+', at: [1399, 603], colour: '#f4f4f4' },
  { label: 'OK', at: [1394, 742], colour: '#ffffff' },
  { label: 'BO', at: [1381, 878], colour: '#fb9a26' },
];
export const CAP = 33;
/** Where a point on cap `i` lies on the sheet of caps, as shares of its size. */
export const capSpot = (i: number, x: number, y: number): V2 => [((i % 4) + 0.5 + x / (CAP * 2.3)) / 4, 1 - (Math.floor(i / 4) + 0.5 - y / (CAP * 2.3)) / 3];
export function caps() {
  const cell = 256;
  const g = canvas(cell * 4, cell * 3);
  BUTTONS.forEach(({ label, colour, ink = '#33363a' }, i) => {
    g.save();
    g.beginPath();
    g.rect((i % 4) * cell, Math.floor(i / 4) * cell, cell, cell);
    g.clip();
    g.fillStyle = colour;
    g.fill();
    g.translate(((i % 4) + 0.5) * cell, (Math.floor(i / 4) + 0.5) * cell);
    g.scale(cell / (CAP * 2.3), cell / (CAP * 2.3));
    const lines = label.split('|');
    const size = label.length > 2 && lines.length === 1 ? 25 : 27;
    lines.forEach((l, k) => write(g, l, 0, (k - (lines.length - 1) / 2) * 21, lines.length > 1 ? 24 : size, ink));
    g.restore();
  });
  return texture(g);
}

/** The dials' numbers and flags, printed on the carbon. `step` is the angle between numbers. */
export interface Dial {
  at: V2;
  ring: number;
  /** Angle of the number 1, and distance of the numbers from the middle. */
  one: number;
  reach: number;
  /** The way the knob's window faces. */
  window: number;
}
const STEP = 360 / 14;
export const DIALS: Dial[] = [
  { at: [792, 680], ring: 82, one: -8 - 6 * STEP, reach: 67, window: 256 },
  { at: [1238, 674], ring: 84, one: 8, reach: 67, window: 217 },
  { at: [815, 904], ring: 91, one: 0, reach: 73, window: 13 },
  { at: [1230, 904], ring: 91, one: -5 * STEP, reach: 71, window: -5 },
];
export const SELECTOR = { at: [1020, 769] as V2, r: 141 };
const MODES: [string, string, string][] = [
  ['TYRE', '#17181a', '#fff'], ['FAIL|B', '#f3202a', '#fff'], ['EXIT', '#16a455', '#fff'], ['BBAL', '#ffffff', '#17181a'], ['DRY', '#fbf521', '#17181a'],
  ['DISP', '#d8f7a2', '#17181a'], ['MODE', '#ffffff', '#17181a'], ['VOL', '#fbf521', '#17181a'], ['GAIN', '#17181a', '#fff'], ['DAMP', '#ffffff', '#17181a'],
  ['AERO', '#b5f3f5', '#17181a'], ['SLIP', '#1613ee', '#fff'], ['SHIFT', '#ffffff', '#17181a'], ['FAIL|A', '#f6a431', '#17181a'],
];
/** The part of the carbon face that carries print: left, top, width and height. */
export const PRINTED = [620, 525, 780, 560] as const;
export function dialFace() {
  const k = 2.6;
  const [left, top, w, h] = PRINTED;
  const g = canvas(w * k, h * k);
  g.scale(k, k);
  g.translate(-left, -top);
  const plate = (words: string, x: number, y: number, width: number, colour: string, size = 23) => {
    g.beginPath();
    g.roundRect(x - width / 2, y - 15, width, 30, 6);
    g.fillStyle = colour;
    g.fill();
    write(g, words, x, y, size, '#fff');
  };
  plate('SOC', 791, 560, 100, '#17181a');
  plate('PU', 1239, 548, 97, '#17181a');
  plate('SCENARIO', 793, 788, 127, '#b843b4');
  plate('HS', 1239, 788, 125, '#48ad6b');

  for (const { at, ring, one, reach } of DIALS) {
    g.beginPath();
    g.arc(...at, ring, 0, Math.PI * 2);
    g.fillStyle = '#17181a';
    g.fill();
    for (let i = 0; i < 14; i++) write(g, String(i + 1), ...polar(at, one + i * STEP, reach), 20, '#fff');
  }
  const flag = (at: V2, r0: number, r1: number, from: number, to: number, colour: string, words: string, ink: string) => {
    sector(g, at, r0, r1, from, to, colour);
    g.save();
    g.translate(...polar(at, (from + to) / 2, (r0 + r1) / 2));
    g.rotate((((from + to) / 2) * Math.PI) / 180);
    write(g, words, 0, 0, 20, ink, 400);
    g.restore();
  };
  flag(DIALS[1].at, 85, 109, -63, -31, '#fbf521', 'FUEL', '#17181a');
  flag(DIALS[1].at, 85, 109, -31, 3, '#16a455', 'REV', '#fff');
  flag(DIALS[1].at, 88, 112, 32, 56, '#f3202a', 'LAP', '#fff');
  flag(DIALS[3].at, 92, 113, 40, 61, '#f4545b', 'P', '#fff');

  const turn = 360 / MODES.length;
  MODES.forEach(([words, colour, ink], i) => {
    sector(g, SELECTOR.at, 70, SELECTOR.r, (i - 0.5) * turn, (i + 0.5) * turn, colour);
    const [x, y] = polar(SELECTOR.at, i * turn, 113);
    const lines = words.split('|');
    lines.forEach((l, n) => write(g, l, x, y + (n - (lines.length - 1) / 2) * 17, 14.5, ink, 900));
  });
  return texture(g);
}

/** Labels stuck to the moulded parts. */
export const STICKERS = {
  entry: [0, 0, 0.62, 0.148], mid: [0, 0.2, 0.62, 0.348], bshape: [0.65, 0, 0.82, 1], torque: [0.83, 0, 1, 1],
} satisfies Record<string, Region>;
export function stickers() {
  const s = 1024;
  const g = canvas(s, s);
  for (const [words, [u0, v0, u1, v1]] of [['ENTRY', STICKERS.entry], ['MID', STICKERS.mid]] as const) {
    g.fillStyle = '#58b96d';
    g.beginPath();
    g.roundRect(u0 * s, v0 * s, (u1 - u0) * s, (v1 - v0) * s, 26);
    g.fill();
    write(g, words, ((u0 + u1) / 2) * s, ((v0 + v1) / 2) * s, 128, '#fff');
  }
  for (const [words, [u0, , u1]] of [['BSHAPE', STICKERS.bshape], ['TORQUE', STICKERS.torque]] as const) {
    [...words].forEach((ch, i) => write(g, ch, ((u0 + u1) / 2) * s, ((i + 0.5) / words.length) * s, 158, '#fff'));
  }
  return texture(g);
}

/** The numbers round a thumbwheel, 1 to 12, one above the other. */
export function numbers() {
  const g = canvas(160, 1536);
  g.fillStyle = '#26282b';
  g.fillRect(0, 0, 160, 1536);
  for (let i = 0; i < 12; i++) write(g, String(i + 1), 80, (i + 0.5) * 128, 118, '#fff');
  const t = texture(g);
  // The 12 is followed by the 1.
  t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Edges of the lit part of the screen. */
export const DISPLAY = [735, 171, 1299, 491] as const;
