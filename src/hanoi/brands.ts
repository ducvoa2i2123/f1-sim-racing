import '@fontsource/barlow/600.css';
import '@fontsource/barlow/700.css';
import '@fontsource/barlow/700-italic.css';
import '@fontsource/barlow/900.css';
import '@fontsource/barlow/900-italic.css';
import '@fontsource/michroma/400.css';
import '@fontsource/titillium-web/600.css';
import '@fontsource/titillium-web/900.css';
import * as THREE from 'three';
import { HOME, type Entry } from '../track/circuit';
import { canvas, star } from './textures';

/**
 * Trackside adverts. Every mark is drawn here with plain lettering and, at most,
 * a simplified emblem. VinFast was the race's title sponsor in 2020. The rest are
 * Formula 1's partners and large Vietnamese companies.
 */
type G = CanvasRenderingContext2D;
export const BOARD = { width: 1024, height: 192 };
/** A board is this many times as long as it is tall, wherever it hangs, so letters are never stretched. */
export const ASPECT = BOARD.width / BOARD.height;
const [W, H] = [BOARD.width, BOARD.height];

const BARLOW = 'Barlow, Bahnschrift, Arial, sans-serif';
const WIDE = "Michroma, 'Segoe UI', Arial, sans-serif";
const TITILLIUM = "'Titillium Web', Arial, sans-serif";
const SERIF = "Georgia, 'Times New Roman', serif";
const ROUND = "'Century Gothic', Futura, 'Trebuchet MS', Barlow, sans-serif";

/** The fonts have to arrive before anything is drawn, Vietnamese letters included. */
export async function loadFonts() {
  const faces = ['600 80px Barlow', '700 80px Barlow', 'italic 700 80px Barlow', '900 80px Barlow', 'italic 900 80px Barlow', '400 80px Michroma', "600 80px 'Titillium Web'", "900 80px 'Titillium Web'"];
  await Promise.allSettled(faces.map((f) => document.fonts.load(f, 'AaHÀNỘIệ0')));
}

interface Words {
  x?: number;
  y?: number;
  size: number;
  font?: string;
  style?: string;
  colour?: string;
  align?: CanvasTextAlign;
  spacing?: number;
  /** Shrinks the letters, all by the same amount, until they fit this width. */
  fit?: number;
}

/** Draws a line of lettering centred on `y`, and returns how wide it came out. */
function write(g: G, words: string, { x = W / 2, y = H / 2, size, font = BARLOW, style = '700', colour = '#fff', align = 'center', spacing = 0, fit = W - 90 }: Words) {
  const set = (s: number) => {
    g.font = `${style} ${s}px ${font}`;
    g.letterSpacing = `${spacing * s}px`;
  };
  set(size);
  let wide = g.measureText(words).width;
  if (wide > fit) {
    set((size * fit) / wide);
    wide = fit;
  }
  g.fillStyle = colour;
  g.textAlign = align;
  g.textBaseline = 'alphabetic';
  // Centre on the height of the letters themselves. Accents and tails hang outside it.
  const m = g.measureText('x' === words ? 'x' : words.toLowerCase() === words ? 'n' : 'H');
  g.fillText(words, x + (align === 'center' ? (spacing * size) / 2 : 0), y + m.actualBoundingBoxAscent / 2);
  g.letterSpacing = '0px';
  return wide;
}

const back = (g: G, colour: string | CanvasGradient) => {
  g.fillStyle = colour;
  g.fillRect(0, 0, W, H);
};
const across = (g: G, stops: string[]) => {
  const fill = g.createLinearGradient(0, 0, W, 0);
  stops.forEach((c, i) => fill.addColorStop(i / (stops.length - 1), c));
  return fill;
};
const path = (g: G, points: number[][], colour: string) => {
  g.fillStyle = colour;
  g.beginPath();
  points.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
  g.closePath();
  g.fill();
};
const disc = (g: G, x: number, y: number, r: number, colour: string) => {
  g.fillStyle = colour;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.fill();
};

/** Two wings that make a V, one inside the other. */
function vinfastMark(g: G, x: number, y: number, s: number, colour: string) {
  for (const m of [-1, 1]) {
    path(g, [[x + m * s, y - s * 0.62], [x + m * s * 0.62, y - s * 0.62], [x + m * s * 0.02, y + s * 0.44], [x + m * s * 0.02, y + s * 0.72]], colour);
    path(g, [[x + m * s * 0.5, y - s * 0.62], [x + m * s * 0.24, y - s * 0.62], [x + m * s * 0.02, y - s * 0.2], [x + m * s * 0.02, y + s * 0.2]], colour);
  }
}
const vinfast = (paper: string, ink: string) => (g: G) => {
  back(g, paper);
  vinfastMark(g, 170, H / 2, 84, ink);
  // The thin letters are drawn twice with an outline, which makes them heavier.
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.lineJoin = 'round';
  write(g, 'VINFAST', { x: 600, size: 98, font: WIDE, style: '400', colour: ink, fit: 680 });
  g.strokeText('VINFAST', 600, H / 2 + g.measureText('H').actualBoundingBoxAscent / 2);
};

/** Slanted F and 1, with the gap between them left open. */
function f1Mark(g: G, x: number, y: number, h: number, colour: string) {
  const at = (points: number[][]) => path(g, points.map(([a, b]) => [x + (a - b * 0.55) * h, y + (b - 0.5) * h]), colour);
  at([[0.75, 0], [1.9, 0], [1.9, 0.24], [1.1, 0.24], [0.85, 0.36], [0.85, 1], [0.5, 1], [0.5, 0.3]]);
  at([[1.05, 0.38], [1.8, 0.38], [1.8, 0.62], [1.05, 0.62]]);
  at([[2.05, 0], [2.6, 0], [2.6, 1], [2.24, 1], [2.24, 0.24], [2.05, 0.24]]);
}
/** Where the boards are going up. Everywhere but Hanoi, that decides what the local ones say. */
let host: Entry | null = null;
export const setHost = (entry: Entry) => void (host = entry.id === HOME ? null : entry);
const TITLES: Record<string, string> = {
  AU: 'AUSTRALIAN', CN: 'CHINESE', JP: 'JAPANESE', CA: 'CANADIAN', MC: 'MONACO', AT: 'AUSTRIAN', GB: 'BRITISH', BE: 'BELGIAN', HU: 'HUNGARIAN', NL: 'DUTCH', IT: 'ITALIAN', AZ: 'AZERBAIJAN', SG: 'SINGAPORE', MX: 'MEXICO CITY', BR: 'SÃO PAULO', QA: 'QATAR', AE: 'ABU DHABI',
};
/** What a race is called. Countries with more than one name theirs after the place. */
const titleOf = (e: Entry) => (e.code === 'US' ? (e.id === 'miami' ? 'MIAMI' : e.id === 'austin' ? 'UNITED STATES' : 'LAS VEGAS') : e.id === 'catalunya' ? 'BARCELONA' : e.code === 'ES' ? 'SPANISH' : TITLES[e.code] ?? e.country.toUpperCase());

const race = (paper: string, ink: string, mark: string) => (g: G) => {
  back(g, paper);
  f1Mark(g, 62, H / 2, 104, mark);
  write(g, host ? titleOf(host) : 'VINFAST VIETNAM', { x: 390, y: 66, size: 74, font: TITILLIUM, style: '900', colour: ink, align: 'left', fit: 590 });
  write(g, host ? 'GRAND PRIX 2026' : 'GRAND PRIX 2020', { x: 390, y: 131, size: 58, font: TITILLIUM, style: '600', colour: ink, align: 'left', fit: 590, spacing: 0.06 });
};

const heineken = (paper: string, ink: string) => (g: G) => {
  back(g, paper);
  g.fillStyle = '#e2001a';
  star(g, 92, H / 2 + 3, 50);
  // The brand's e leans back, as if it were smiling.
  g.fillStyle = ink;
  g.font = `700 122px ${SERIF}`;
  g.textAlign = 'left';
  g.textBaseline = 'alphabetic';
  let x = 160;
  for (const c of 'Heineken') {
    const w = g.measureText(c).width;
    g.save();
    g.translate(x + w / 2, 126);
    if (c === 'e') {
      g.translate(0, -30);
      g.rotate(-0.24);
      g.translate(0, 30);
    }
    g.fillText(c, -w / 2, 0);
    g.restore();
    x += w - 3;
  }
  g.fillStyle = '#1b4fa3';
  g.beginPath();
  g.roundRect(x + 24, 40, 978 - x - 24, 112, 16);
  g.fill();
  write(g, '0.0', { x: (x + 24 + 978) / 2, size: 92, style: '900', fit: 978 - x - 60 });
};

const dhl = (g: G) => {
  back(g, '#ffcc00');
  for (const y of [101, 116, 131]) {
    path(g, [[0, y], [262 - (y - 101) * 0.35, y], [258 - (y - 101) * 0.35, y + 9], [0, y + 9]], '#d40511');
    path(g, [[772 - (y - 101) * 0.35, y], [W, y], [W, y + 9], [768 - (y - 101) * 0.35, y + 9]], '#d40511');
  }
  write(g, 'DHL', { size: 178, style: 'italic 900', colour: '#d40511', spacing: 0.02 });
};

function aramcoMark(g: G, x: number, y: number, r: number, one?: string) {
  const colours = ['#84bd00', '#00a3e0', '#0033a0', '#00843d'];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    g.save();
    g.translate(x + Math.cos(a) * r * 0.62, y + Math.sin(a) * r * 0.62);
    g.rotate(a + Math.PI / 4);
    g.fillStyle = one ?? colours[k % 4];
    g.fillRect(-r * 0.2, -r * 0.2, r * 0.4, r * 0.4);
    g.restore();
  }
  disc(g, x, y, r * 0.2, one ?? '#00a3e0');
}
const aramco = (light: boolean) => (g: G) => {
  back(g, light ? '#ffffff' : across(g, ['#0033a0', '#0091c8', '#64a70b']));
  write(g, 'aramco', { x: 430, size: 148, font: TITILLIUM, style: '600', colour: light ? '#0a2f6b' : '#fff' });
  aramcoMark(g, 790, H / 2, 74, light ? undefined : '#fff');
};

const aws = (g: G) => {
  back(g, '#232f3e');
  write(g, 'aws', { y: 76, size: 142, style: '700', spacing: -0.02 });
  g.strokeStyle = '#ff9900';
  g.lineWidth = 11;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(398, 132);
  g.quadraticCurveTo(512, 186, 618, 138);
  g.stroke();
  path(g, [[640, 124], [598, 124], [634, 160]], '#ff9900');
};

const lenovo = (paper: string) => (g: G) => {
  back(g, paper);
  write(g, 'Lenovo', { size: 142, style: '600', spacing: 0.015 });
};

const qatar = (paper: string, ink: string) => (g: G) => {
  back(g, paper);
  write(g, 'QATAR', { x: 74, y: 98, size: 112, font: SERIF, style: '400', colour: ink, align: 'left', fit: 400, spacing: 0.04 });
  write(g, 'AIRWAYS', { x: 500, y: 110, size: 62, font: SERIF, style: '400', colour: ink, align: 'left', fit: 300, spacing: 0.08 });
  // An oryx: a round head and two long curved horns.
  g.strokeStyle = ink;
  g.lineCap = 'round';
  for (const [w, d] of [[8, 0], [6, 22]]) {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(878 + d * 0.3, 132 - d * 0.3);
    g.quadraticCurveTo(856 + d, 60, 924 + d, 24);
    g.stroke();
  }
  path(g, [[866, 122], [904, 118], [884, 172], [862, 176]], ink);
};

const msc = (g: G) => {
  back(g, '#0b2345');
  g.strokeStyle = '#fff';
  g.lineWidth = 7;
  g.beginPath();
  g.arc(150, H / 2, 72, 0, Math.PI * 2);
  g.stroke();
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    const long = k % 2 ? 40 : 62;
    path(g, [[150 + Math.cos(a) * long, 96 + Math.sin(a) * long], [150 + Math.cos(a + 0.5) * 16, 96 + Math.sin(a + 0.5) * 16], [150 + Math.cos(a - 0.5) * 16, 96 + Math.sin(a - 0.5) * 16]], '#fff');
  }
  const wide = write(g, 'MSC', { x: 262, size: 140, style: '900', align: 'left' });
  write(g, 'CRUISES', { x: 262 + wide + 34, size: 92, style: '600', align: 'left', fit: W - 330 - wide, spacing: 0.08 });
};

const salesforce = (g: G) => {
  back(g, '#ffffff');
  for (const [x, y, r] of [[330, 104, 62], [410, 74, 62], [500, 66, 60], [590, 72, 64], [676, 96, 66], [560, 122, 60], [450, 124, 56]]) disc(g, x, y, r, '#00a1e0');
  write(g, 'salesforce', { x: 504, y: 100, size: 76, style: 'italic 700', fit: 380 });
};

const tag = (g: G) => {
  back(g, '#0c0c0d');
  const shield = (r: number, colour: string) => path(g, [[-1, -0.86], [1, -0.86], [1, 0.25], [0.62, 0.72], [0, 1], [-0.62, 0.72], [-1, 0.25]].map(([a, b]) => [168 + a * 82 * r, 94 + b * 84 * r]), colour);
  shield(1, '#ffffff');
  shield(0.92, '#e4002b');
  g.fillStyle = '#00843d';
  g.fillRect(168 - 75, 94 - 66, 150, 62);
  g.fillStyle = '#fff';
  g.fillRect(168 - 75, 88, 150, 6);
  write(g, 'TAG', { x: 168, y: 60, size: 56, style: '900' });
  write(g, 'HEUER', { x: 168, y: 120, size: 42, style: '900', fit: 118 });
  write(g, 'TAG HEUER', { x: 634, size: 112, style: '700', spacing: 0.04, fit: 660 });
};

const vuitton = (g: G) => {
  back(g, '#3b2415');
  write(g, 'LOUIS VUITTON', { size: 92, font: ROUND, style: '400', colour: '#e8cf9f', spacing: 0.12, fit: W - 150 });
};

/** Six petals and a pistil, for the golden lotus. */
function lotus(g: G, x: number, y: number, r: number, colour: string) {
  g.fillStyle = colour;
  for (const [a, k] of [[-1.15, 0.86], [1.15, 0.86], [-0.6, 0.98], [0.6, 0.98], [0, 1.08]]) {
    g.save();
    g.translate(x, y + r * 0.62);
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, 0);
    g.bezierCurveTo(r * 0.44, -r * 0.5, r * 0.26, -r * 1.05, 0, -r * 1.42 * k);
    g.bezierCurveTo(-r * 0.26, -r * 1.05, -r * 0.44, -r * 0.5, 0, 0);
    g.fill();
    g.restore();
    g.globalAlpha = 0.86;
  }
  g.globalAlpha = 1;
}
const vietnamAirlines = (paper: string, ink: string) => (g: G) => {
  back(g, paper);
  lotus(g, 128, H / 2 + 4, 66, '#d8a43b');
  write(g, 'Vietnam Airlines', { x: 226, size: 110, style: '600', colour: ink, align: 'left', fit: 740 });
};

const viettel = (paper: string, ink: string) => (g: G) => {
  back(g, paper);
  const wide = write(g, 'viettel', { size: 160, style: '700', colour: ink, spacing: -0.01 });
  // The brand's name sits between a pair of speech marks.
  for (const m of [-1, 1]) {
    const x = W / 2 + m * (wide / 2 + 64);
    path(g, [[x - 26, m < 0 ? 40 : 152], [x + 26, m < 0 ? 40 : 152], [x + (m < 0 ? -26 : 26), 96]], ink);
  }
};

const vinamilk = (paper: string, ink: string) => (g: G) => {
  back(g, paper);
  write(g, 'Vinamilk', { size: 158, style: 'italic 900', colour: ink, spacing: -0.02 });
};

const vietcombank = (g: G) => {
  back(g, '#00603a');
  path(g, [[70, 46], [112, 46], [148, 112], [184, 46], [226, 46], [148, 166]], '#8dc63f');
  path(g, [[122, 46], [174, 46], [148, 92]], '#ffffff');
  write(g, 'Vietcombank', { x: 262, size: 116, style: '700', align: 'left', fit: 710 });
};

const fpt = (g: G) => {
  back(g, '#ffffff');
  [['F', '#0072bc'], ['P', '#f37021'], ['T', '#39b54a']].forEach(([c, colour], k) => {
    const x = 352 + k * 156;
    path(g, [[x - 58, 24], [x + 98, 24], [x + 62, 168], [x - 94, 168]], colour);
    write(g, c, { x: x + 2, size: 132, style: 'italic 900' });
  });
};

const hanoi = (g: G) => {
  if (host) {
    back(g, '#15151e');
    write(g, host.place.toUpperCase(), { size: 112, style: '900', spacing: 0.04, y: 106 });
    return;
  }
  back(g, '#c8201a');
  g.fillStyle = '#ffdd1a';
  star(g, 112, H / 2 + 4, 56);
  star(g, W - 112, H / 2 + 4, 56);
  write(g, 'HÀ NỘI', { size: 118, style: '900', colour: '#ffdd1a', spacing: 0.06, y: 108 });
};

/** What the shops beside the track sell: noodle soup, coffee, bread, haircuts. No real shop is meant. */
const SHOPS: [string, string, string][] = [
  ['PHỞ BÒ', '#c8201a', '#ffe14d'], ['CÀ PHÊ', '#4a2c17', '#f3e3c3'], ['BÚN CHẢ', '#f2c21a', '#b3151b'], ['BÁNH MÌ', '#e8622a', '#ffffff'],
  ['TẠP HÓA', '#1c5a96', '#ffffff'], ['NHÀ THUỐC', '#ffffff', '#0c7a43'], ['CƠM BÌNH DÂN', '#b3151b', '#ffffff'], ['TRÀ ĐÁ', '#0c7a43', '#ffffff'],
  ['SỬA XE MÁY', '#24272d', '#f2c21a'], ['CẮT TÓC NAM', '#ffffff', '#1c3f8c'], ['HOA TƯƠI', '#f6d9e4', '#a3144f'], ['VĂN PHÒNG PHẨM', '#12509e', '#ffe14d'],
  ['MAY ĐO ÁO DÀI', '#7a1f4d', '#f6dfae'], ['GẠO SẠCH', '#f4f0e2', '#256b2c'],
];
const shop = ([words, paper, ink]: [string, string, string]) => (g: G) => {
  back(g, paper);
  g.strokeStyle = ink;
  g.lineWidth = 5;
  g.strokeRect(14, 14, W - 28, H - 28);
  write(g, words, { size: 112, style: '900', colour: ink, y: 106, fit: W - 130, spacing: 0.02 });
};

/** Every board, with how often it should come up. The two paints of one brand count as one brand. */
export const BRANDS: { id: string; share: number; paint: ((g: G) => void)[] }[] = [
  { id: 'vinfast', share: 7, paint: [vinfast('#1455d9', '#ffffff'), vinfast('#f4f6fa', '#1455d9'), vinfast('#10151f', '#dfe6f2')] },
  { id: 'race', share: 3, paint: [race('#e10600', '#ffffff', '#ffffff'), race('#15151e', '#ffffff', '#e10600')] },
  { id: 'heineken', share: 3, paint: [heineken('#00802b', '#ffffff'), heineken('#ffffff', '#00802b')] },
  { id: 'dhl', share: 4, paint: [dhl] },
  { id: 'aramco', share: 3, paint: [aramco(true), aramco(false)] },
  { id: 'aws', share: 2, paint: [aws] },
  { id: 'lenovo', share: 3, paint: [lenovo('#e1251b')] },
  { id: 'qatar', share: 2, paint: [qatar('#5c0931', '#ffffff'), qatar('#ffffff', '#5c0931')] },
  { id: 'msc', share: 2, paint: [msc] },
  { id: 'salesforce', share: 2, paint: [salesforce] },
  { id: 'tagheuer', share: 2, paint: [tag] },
  { id: 'vuitton', share: 1, paint: [vuitton] },
  { id: 'vietnamairlines', share: 3, paint: [vietnamAirlines('#00566b', '#ffffff')] },
  { id: 'viettel', share: 3, paint: [viettel('#ee0033', '#ffffff'), viettel('#ffffff', '#ee0033')] },
  { id: 'vinamilk', share: 2, paint: [vinamilk('#fdf6e3', '#0a2ea6'), vinamilk('#0a2ea6', '#fdf6e3')] },
  { id: 'vietcombank', share: 2, paint: [vietcombank] },
  { id: 'fpt', share: 1, paint: [fpt] },
  { id: 'hanoi', share: 2, paint: [hanoi] },
  { id: 'shop', share: 0, paint: SHOPS.map(shop) },
];

/** The brands that only belong at Hanoi. */
const LOCAL = ['vinfast', 'vietnamairlines', 'viettel', 'vinamilk', 'vietcombank', 'fpt'];
/** The brands on show at this circuit. */
export const shown = () => (host ? BRANDS.filter((b) => !LOCAL.includes(b.id)) : BRANDS);

/** Where each brand's pictures start in the stack. */
const FIRST = new Map<string, number>();
let layers = 0;
for (const b of BRANDS) {
  FIRST.set(b.id, layers);
  layers += b.paint.length;
}
/** The layer of the picture stack that holds a brand. `turn` picks among its paints. */
export function layerOf(id: string, turn = 0) {
  const brand = BRANDS.find((b) => b.id === id)!;
  return FIRST.get(id)! + (turn % brand.paint.length);
}

/** All boards stacked in one texture, so one material draws every advert on the circuit. */
export function boardTexture() {
  const data = new Uint8Array(W * H * 4 * layers);
  const g = canvas(W, H, () => {}).getContext('2d', { willReadFrequently: true })!;
  let k = 0;
  for (const b of BRANDS) {
    for (const paint of b.paint) {
      paint(g);
      data.set(g.getImageData(0, 0, W, H).data, W * H * 4 * k++);
    }
  }
  const t = new THREE.DataArrayTexture(data, W, H, layers);
  t.colorSpace = THREE.SRGBColorSpace;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 16;
  t.needsUpdate = true;
  return t;
}
