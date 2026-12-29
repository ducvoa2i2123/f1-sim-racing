import * as THREE from 'three';
import type { Flag } from '../track/circuit';
import { dice } from './shapes';

type Paint = (g: CanvasRenderingContext2D, w: number, h: number) => void;

export function canvas(w: number, h: number, paint: Paint) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  paint(c.getContext('2d', { willReadFrequently: true })!, w, h);
  return c;
}

export function picture(w: number, h: number, paint: Paint, repeat = false) {
  const t = new THREE.CanvasTexture(canvas(w, h, paint));
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Cloudy noise that repeats without a seam, 0 to 1. Each layer has twice the detail of the last. */
function clouds(size: number, first: number, layers: number, seed: number) {
  const out = new Float32Array(size * size);
  const random = dice(seed);
  let weight = 1;
  for (let layer = 0, n = first; layer < layers; layer++, n *= 2) {
    const grid = Float32Array.from({ length: n * n }, random);
    for (let y = 0; y < size; y++) {
      const v = (y / size) * n;
      const j = Math.floor(v);
      const fy = (v - j) * (v - j) * (3 - 2 * (v - j));
      for (let x = 0; x < size; x++) {
        const u = (x / size) * n;
        const i = Math.floor(u);
        const fx = (u - i) * (u - i) * (3 - 2 * (u - i));
        const [a, b] = [j * n, ((j + 1) % n) * n];
        const right = (i + 1) % n;
        const top = grid[a + i] + (grid[a + right] - grid[a + i]) * fx;
        const low = grid[b + i] + (grid[b + right] - grid[b + i]) * fx;
        out[y * size + x] += (top + (low - top) * fy) * weight;
      }
    }
    weight *= 0.55;
  }
  let [least, most] = [Infinity, -Infinity];
  for (const v of out) [least, most] = [Math.min(least, v), Math.max(most, v)];
  return out.map((v) => (v - least) / (most - least));
}

/**
 * One texture that every rough surface shares: broad patches, medium patches,
 * fine grain and streaks, in red, green, blue and alpha.
 */
export function grainTexture() {
  const size = 512;
  const [broad, medium, fine] = [clouds(size, 4, 6, 11), clouds(size, 16, 5, 23), clouds(size, 128, 2, 37)];
  const streak = clouds(size, 64, 3, 51);
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    const [x, y] = [i % size, Math.floor(i / size)];
    data[i * 4] = broad[i] * 255;
    data[i * 4 + 1] = medium[i] * 255;
    data[i * 4 + 2] = fine[i] * 255;
    // Squeezed in one direction, so it runs in long thin lines.
    data[i * 4 + 3] = streak[Math.floor(y / 32) * size + x] * 255;
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Small ripples, as directions for light to bounce. */
export function rippleTexture() {
  const size = 256;
  const h = clouds(size, 8, 4, 77);
  const data = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const at = (a: number, b: number) => h[((b + size) % size) * size + ((a + size) % size)];
      const [dx, dy] = [(at(x + 1, y) - at(x - 1, y)) * 6, (at(x, y + 1) - at(x, y - 1)) * 6];
      const l = Math.hypot(dx, dy, 1);
      data.set([(-dx / l) * 127 + 128, (-dy / l) * 127 + 128, 127 / l + 128, 255], (y * size + x) * 4);
    }
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Eight metres of concrete wall, made of two blocks. */
export const wallTexture = () => picture(1024, 128, (g, w, h) => {
  g.fillStyle = '#b9b8b3';
  g.fillRect(0, 0, w, h);
  const random = dice(5);
  for (let i = 0; i < 5200; i++) {
    const v = 150 + random() * 70;
    g.fillStyle = `rgba(${v},${v - 1},${v - 6},.16)`;
    g.fillRect(random() * w, random() * h, 1 + random() * 14, 1 + random() * 3);
  }
  // Water marks from the top, and tyre dirt along the bottom.
  for (let i = 0; i < 70; i++) {
    g.fillStyle = `rgba(80,78,72,${0.03 + random() * 0.07})`;
    g.fillRect(random() * w, 0, 1 + random() * 5, h * (0.2 + random() * 0.7));
  }
  const dirt = g.createLinearGradient(0, h * 0.55, 0, h);
  dirt.addColorStop(0, 'rgba(52,50,48,0)');
  dirt.addColorStop(1, 'rgba(52,50,48,.5)');
  g.fillStyle = dirt;
  g.fillRect(0, 0, w, h);
  for (const x of [0, w / 2]) {
    g.fillStyle = 'rgba(30,30,30,.75)';
    g.fillRect(x - 2, 0, 5, h);
    g.fillStyle = 'rgba(255,255,255,.2)';
    g.fillRect(x + 3, 0, 2, h);
    g.fillStyle = 'rgba(40,40,40,.55)';
    for (const k of [0.25, 0.75]) g.fillRect(x + (w / 2) * k - 5, h * 0.12, 10, 7);
  }
}, true);

/** One metre of catch fencing, square mesh with a thicker cable. */
export const fenceTexture = () => {
  const t = picture(256, 256, (g, w, h) => {
    g.clearRect(0, 0, w, h);
    g.fillStyle = 'rgba(172,176,178,.8)';
    for (let i = 0; i < 16; i++) {
      g.fillRect(i * 16, 0, 1.4, h);
      g.fillRect(0, i * 16, w, 1.4);
    }
    g.fillStyle = 'rgba(150,154,157,1)';
    g.fillRect(0, 0, w, 4);
  }, true);
  t.anisotropy = 16;
  return t;
};

/** Two clumps of leaves side by side: a broad tree's, and one palm frond. */
export const leafTexture = () => {
  const t = picture(1024, 512, (g) => {
    g.clearRect(0, 0, 1024, 512);
    const random = dice(9);
    for (let i = 0; i < 4200; i++) {
      const a = random() * Math.PI * 2;
      const r = Math.sqrt(random()) * 212 * (0.82 + 0.18 * Math.sin(a * 5 + 1));
      const [x, y] = [256 + Math.cos(a) * r, 256 + Math.sin(a) * r];
      const lit = (0.62 + random() * 0.55) * (0.74 + (0.26 * i) / 4200);
      g.save();
      g.translate(x, y);
      g.rotate(random() * 7);
      g.fillStyle = `rgb(${(80 + random() * 18) * lit},${111 * lit},${(48 + random() * 14) * lit})`;
      g.beginPath();
      g.ellipse(0, 0, 9 + random() * 7, 3.6 + random() * 2.6, 0, 0, 7);
      g.fill();
      g.restore();
    }
    // Loose leaves past the edge, so the outline is ragged and lets the sky through.
    for (let i = 0; i < 620; i++) {
      const a = random() * Math.PI * 2;
      const r = 190 + random() ** 1.6 * 56;
      const lit = 0.75 + random() * 0.45;
      g.save();
      g.translate(256 + Math.cos(a) * r, 256 + Math.sin(a) * r);
      g.rotate(random() * 7);
      g.fillStyle = `rgb(${(86 + random() * 18) * lit},${116 * lit},${(48 + random() * 14) * lit})`;
      g.beginPath();
      g.ellipse(0, 0, 8 + random() * 5, 3.2 + random() * 2, 0, 0, 7);
      g.fill();
      g.restore();
    }
    // The frond hangs from its left end.
    g.strokeStyle = 'rgb(108,122,60)';
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(512, 256);
    g.lineTo(1012, 256);
    g.stroke();
    for (let i = 0; i < 46; i++) {
      const t = i / 45;
      const x = 530 + t * 470;
      const long = 200 * Math.sin(Math.PI * Math.min(1, 0.16 + t * 0.86)) + 14;
      for (const side of [-1, 1]) {
        const lit = 0.62 + random() * 0.38;
        g.strokeStyle = `rgb(${76 * lit},${104 * lit},${46 * lit})`;
        g.lineWidth = 6;
        g.beginPath();
        g.moveTo(x, 256);
        g.quadraticCurveTo(x + 40, 256 + side * long * 0.6, x + 74, 256 + side * long);
        g.stroke();
      }
    }
  });
  t.generateMipmaps = true;
  return t;
};

export const CROWD_METRES = 24;
const SHIRTS = ['#d6241c', '#d6241c', '#c91f1f', '#e7e5df', '#e7e5df', '#f2f2ee', '#24406f', '#3b78b8', '#f0c419', '#1f1f24', '#58606b', '#e58aa0', '#4f8a5b', '#e0732c'];
/** A row of people sitting and standing, 24 m long. Plenty of red shirts, and a few leaf hats. */
export const crowdTexture = () => picture(2048, 96, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  const random = dice(21);
  const shirts = SHIRTS;
  const hair = ['#17120f', '#1f1713', '#120f0e'];
  const seats = CROWD_METRES / 0.5;
  for (let i = 0; i < seats; i++) {
    if (random() < 0.13) continue;
    const x = ((i + 0.5) / seats) * w + (random() - 0.5) * 8;
    const up = random() < 0.24 ? 14 : random() * 6;
    const top = 34 - up;
    const shirt = shirts[Math.floor(random() * shirts.length)];
    g.fillStyle = shirt;
    g.beginPath();
    g.roundRect(x - 15, top + 17, 30, h, 9);
    g.fill();
    g.fillStyle = 'rgba(0,0,0,.18)';
    g.fillRect(x + 5, top + 24, 10, h);
    if (shirt.startsWith('#d6') && random() < 0.8) {
      g.fillStyle = '#ffd400';
      star(g, x, top + 34, 6.5);
    }
    const skin = ['#d9a77f', '#c99268', '#e2b48f'][Math.floor(random() * 3)];
    if (random() < 0.2) {
      g.strokeStyle = skin;
      g.lineWidth = 6;
      g.beginPath();
      g.moveTo(x - 12, top + 24);
      g.lineTo(x - 17, top - 8);
      g.moveTo(x + 12, top + 24);
      g.lineTo(x + 16, top - 10);
      g.stroke();
    }
    g.fillStyle = skin;
    g.beginPath();
    g.ellipse(x, top + 9, 7.5, 9.5, 0, 0, 7);
    g.fill();
    const hat = random();
    if (hat < 0.14) {
      g.fillStyle = '#e8d6a4';
      g.beginPath();
      g.moveTo(x, top - 9);
      g.lineTo(x + 17, top + 6);
      g.lineTo(x - 17, top + 6);
      g.fill();
    } else {
      g.fillStyle = hat < 0.42 ? shirts[Math.floor(random() * shirts.length)] : hair[Math.floor(random() * 3)];
      g.beginPath();
      g.ellipse(x, top + 5, 8.5, 7.5, 0, Math.PI, 0);
      g.fill();
    }
  }
}, true);

/** The same people from above, for when a camera looks down on or along the rows: 6 m of seats, 12 rows deep. */
export const seatsTexture = () => picture(512, 1024, (g, w, h) => {
  const random = dice(64);
  g.fillStyle = '#8d9196';
  g.fillRect(0, 0, w, h);
  const [across, rows] = [12, 12];
  for (let j = 0; j < rows; j++) {
    const y = (j / rows) * h;
    g.fillStyle = 'rgba(20,22,26,.55)';
    g.fillRect(0, y + 62, w, 22);
    for (let i = 0; i < across; i++) {
      const x = ((i + 0.5) / across) * w;
      g.fillStyle = '#b9bdc2';
      g.fillRect(x - 17, y + 12, 34, 40);
      if (random() < 0.13) continue;
      g.fillStyle = SHIRTS[Math.floor(random() * SHIRTS.length)];
      g.beginPath();
      g.ellipse(x, y + 34, 19, 13, 0, 0, 7);
      g.fill();
      g.fillStyle = random() < 0.15 ? '#e8d6a4' : '#1b1512';
      g.beginPath();
      g.arc(x, y + 31, 8.5, 0, 7);
      g.fill();
    }
  }
}, true);

export function star(g: CanvasRenderingContext2D, x: number, y: number, r: number) {
  g.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    const d = i % 2 ? r * 0.382 : r;
    g.lineTo(x + Math.cos(a) * d, y + Math.sin(a) * d);
  }
  g.closePath();
  g.fill();
}

/** A country's flag, simply: its bands, and one mark on them. */
export const flagTexture = ({ bands, colours, mark, tint = '#ffffff' }: Flag) => picture(384, 256, (g, w, h) => {
  colours.forEach((c, i) => {
    g.fillStyle = c;
    if (bands === 'across') g.fillRect(0, (h * i) / colours.length, w, h / colours.length + 1);
    else g.fillRect((w * i) / colours.length, 0, w / colours.length + 1, h);
  });
  g.fillStyle = tint;
  if (mark === 'star') star(g, w / 2, h / 2, h * 0.3);
  else if (mark === 'disc') {
    g.beginPath();
    g.arc(w / 2, h / 2, h * 0.3, 0, Math.PI * 2);
    g.fill();
  } else if (mark === 'leaf') {
    // A maple leaf, near enough at the size of a flag on a pole.
    const leaf = [[0, -1], [0.18, -0.62], [0.42, -0.72], [0.34, -0.3], [0.62, -0.5], [0.7, -0.34], [0.98, -0.3], [0.86, -0.04], [0.98, 0.06], [0.5, 0.36], [0.55, 0.52], [0.06, 0.44], [0.08, 0.95]];
    g.beginPath();
    for (const [x, y] of leaf) g.lineTo(w / 2 + x * h * 0.34, h / 2 + y * h * 0.34);
    for (const [x, y] of leaf.slice().reverse()) g.lineTo(w / 2 - x * h * 0.34, h / 2 + y * h * 0.34);
    g.fill();
  } else if (mark === 'cross') {
    // The Union Flag: white crosses with red ones inside them.
    const cross = (colour: string, slant: number, upright: number) => {
      g.strokeStyle = colour;
      g.lineWidth = h * slant;
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(w, h);
      g.moveTo(w, 0);
      g.lineTo(0, h);
      g.stroke();
      g.fillStyle = colour;
      g.fillRect(0, (h * (1 - upright)) / 2, w, h * upright);
      g.fillRect((w - h * upright) / 2, 0, h * upright, h);
    };
    cross(tint, 0.2, 0.34);
    cross('#c8102e', 0.07, 0.2);
  } else if (mark === 'stripes') {
    // The corner of the American flag, with rows of dots for its stars.
    g.fillRect(0, 0, w * 0.42, h * (4 / 7));
    g.fillStyle = '#ffffff';
    for (let x = 0; x < 6; x++) for (let y = 0; y < 5; y++) g.fillRect(w * (0.035 + x * 0.066), h * (0.045 + y * 0.108), 6, 6);
  }
});

/** Soft dark patch under the car. */
export const shadeTexture = () => picture(128, 256, (g, w, h) => {
  g.clearRect(0, 0, w, h);
  g.filter = 'blur(9px)';
  g.fillStyle = 'rgba(0,0,0,1)';
  g.beginPath();
  g.roundRect(w * 0.2, h * 0.1, w * 0.6, h * 0.8, 14);
  g.fill();
});

/** Rows and columns in the sign sheet. */
export const SIGNS = { across: 8, down: 4, straight: 23, brake: [24, 25, 26, 27], detect: 28, activate: 29 };
/** Turn numbers 1 to 23, the straight mode board, the 200, 150, 100 and 50 m boards, then the two for overtake mode. */
export const signTexture = () => picture(1024, 512, (g) => {
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const board = (k: number, back: string, front: string, text: string, size: number) => {
    const [x, y] = [(k % SIGNS.across) * 128, Math.floor(k / SIGNS.across) * 128];
    g.fillStyle = back;
    g.fillRect(x, y, 128, 128);
    g.strokeStyle = front;
    g.lineWidth = 5;
    g.strokeRect(x + 7, y + 7, 114, 114);
    g.fillStyle = front;
    g.font = `700 ${size}px Bahnschrift, 'DIN Alternate', Barlow, sans-serif`;
    const lines = text.split(' ');
    lines.forEach((line, i) => g.fillText(line, x + 64, y + 69 + (i - (lines.length - 1) / 2) * size * 1.15));
  };
  for (let i = 0; i < 23; i++) board(i, '#f4f4f1', '#15161a', String(i + 1), 78);
  board(SIGNS.straight, '#0f8a45', '#ffffff', 'STRAIGHT MODE', 25);
  board(SIGNS.detect, '#f2c500', '#15161a', 'OVERTAKE DETECTION', 21);
  board(SIGNS.activate, '#e8590c', '#ffffff', 'OVERTAKE ACTIVATION', 21);
  SIGNS.brake.forEach((k, i) => board(k, '#f4f4f1', '#15161a', String(200 - i * 50), 60));
});

/** The balconies drawn on each narrow house front, by picture, then floor from the top, then window. Filled in as they are drawn. */
export const BALCONIES: Record<number, ({ rail: [number, number, number]; solid: boolean } | null)[][]> = {};

export const FACADE = { tubeA: 0, tubeB: 1, blank: 2, slab: 3, glass: 4, school: 5, shops: 6, bare: 7 };
/** Metres of wall that one square of each facade covers: across and up. */
export const FACADE_SIZE: [number, number][] = [[16, 13.6], [16, 13.6], [16, 13.6], [18, 13.2], [15, 13.2], [16, 14.4], [16, 3.8], [16, 13.6]];

/**
 * House fronts, drawn once and stacked in one texture. Alpha says what each spot is:
 * full for wall that takes the building's own colour, half for things with a colour
 * of their own, and none for glass.
 */
export function facadeTexture() {
  const size = 512;
  const layers = FACADE_SIZE.length;
  const data = new Uint8Array(size * size * 4 * layers);
  const random = dice(31);
  const colour = canvas(size, size, () => {}).getContext('2d', { willReadFrequently: true })!;
  const mask = canvas(size, size, () => {}).getContext('2d', { willReadFrequently: true })!;
  type Kind = 'wall' | 'own' | 'glass';
  const rect = (kind: Kind, style: string, x: number, y: number, w: number, h: number) => {
    colour.fillStyle = style;
    colour.fillRect(x, y, w, h);
    mask.fillStyle = kind === 'wall' ? '#fff' : kind === 'own' ? '#808080' : '#000';
    mask.fillRect(x, y, w, h);
  };
  const shade = (style: string, x: number, y: number, w: number, h: number) => {
    colour.fillStyle = style;
    colour.fillRect(x, y, w, h);
  };
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const plaster = (stain: number) => {
    rect('wall', '#e9e8e4', 0, 0, size, size);
    for (let i = 0; i < 260; i++) {
      const v = 190 + random() * 60;
      shade(`rgba(${v},${v},${v - 5},.12)`, random() * size, random() * size, 10 + random() * 80, 6 + random() * 40);
    }
    for (let i = 0; i < stain; i++) shade(`rgba(70,66,58,${0.03 + random() * 0.08})`, random() * size, random() * size, 1 + random() * 5, 30 + random() * 130);
  };
  const glass = (x: number, y: number, w: number, h: number) => {
    const deep = pick(['#2c363d', '#25303a', '#33414a', '#1f262c']);
    rect('glass', deep, x, y, w, h);
    shade('rgba(190,215,230,.16)', x, y, w, h * 0.4);
    if (random() < 0.45) shade(pick(['rgba(230,224,208,.5)', 'rgba(170,120,96,.4)', 'rgba(150,170,180,.4)']), x, y, w * (0.25 + random() * 0.3), h);
  };
  const frame = (style: string, x: number, y: number, w: number, h: number, bars: number) => {
    for (let i = 0; i <= bars; i++) rect('own', style, x + (w * i) / bars - 1, y, 3, h);
    rect('own', style, x, y, w, 3);
    rect('own', style, x, y + h - 2, w, 3);
  };
  const conditioner = (x: number, y: number) => {
    rect('own', '#dcdcd6', x, y, 19, 13);
    shade('rgba(40,40,40,.55)', x + 3, y + 3, 9, 8);
  };
  const plants = (x: number, y: number, w: number) => {
    for (let i = 0; i < w / 3; i++) rect('own', pick(['#4f7a37', '#3d6a30', '#6c8f45', '#8a3b4f']), x + random() * w, y - 5 - random() * 9, 5, 9 + random() * 6);
  };

  /** Tall narrow house fronts: a balcony door on every floor. */
  const tube = (wide: boolean) => {
    const balconies: ({ rail: [number, number, number]; solid: boolean } | null)[][] = [0, 1, 2, 3].map(() => [null, null, null, null]);
    BALCONIES[wide ? FACADE.tubeB : FACADE.tubeA] = balconies;
    plaster(30);
    for (let bay = 0; bay < 4; bay++) {
      const x = bay * 128;
      const trim = pick(['#5b3a24', '#e8e6e0', '#3f5f4d', '#2e2f33', '#7a5a34']);
      for (let floor = 0; floor < 4; floor++) {
        const y = floor * 128;
        shade('rgba(0,0,0,.2)', x, y, 128, 7);
        rect('wall', '#f6f5f1', x, y + 118, 128, 10);
        const [w, left] = wide ? [96, 16] : [54 + random() * 16, 12 + random() * 14];
        shade('rgba(0,0,0,.28)', x + left - 4, y + 24, w + 8, 90);
        glass(x + left, y + 28, w, 86);
        frame(trim, x + left, y + 28, w, 86, wide ? 4 : 2);
        if (!wide && random() < 0.6) {
          glass(x + 92, y + 44, 24, 36);
          frame(trim, x + 92, y + 44, 24, 36, 1);
        }
        if (random() < 0.75) {
          // Balcony rail, with its shadow on the wall below.
          shade('rgba(0,0,0,.32)', x + 4, y + 114, 120, 14);
          const rail = pick(['#e9e7e1', '#33353a', '#7c5c36', '#cfd6d8']);
          const solid = random() < 0.35;
          balconies[floor][bay] = { rail: new THREE.Color(rail).toArray() as [number, number, number], solid };
          if (solid) rect('own', rail, x + 4, y + 86, 120, 30);
          else {
            for (let i = 0; i < 20; i++) rect('own', rail, x + 5 + i * 6.2, y + 86, 2, 30);
            rect('own', rail, x + 4, y + 84, 120, 4);
          }
          if (random() < 0.5) plants(x + 10, y + 86, 60 + random() * 40);
        }
        if (random() < 0.45) conditioner(x + 98, y + 22);
      }
      shade('rgba(0,0,0,.16)', x, 0, 3, size);
    }
  };
  const blank = (windows: number) => {
    plaster(90);
    for (let floor = 0; floor < 4; floor++) shade('rgba(60,58,52,.14)', 0, floor * 128 + 122, size, 4);
    for (let i = 0; i < windows; i++) {
      const [x, y] = [20 + random() * 440, Math.floor(random() * 4) * 128 + 40];
      glass(x, y, 30, 40);
      frame('#8b8a84', x, y, 30, 40, 1);
      if (random() < 0.6) conditioner(x + 4, y + 50);
    }
  };
  const slab = () => {
    plaster(10);
    for (let floor = 0; floor < 4; floor++) {
      const y = floor * 128;
      for (let bay = 0; bay < 6; bay++) {
        const x = (bay * size) / 6;
        if (bay % 3 === 2) {
          glass(x + 18, y + 36, 48, 56);
          frame('#d8d8d4', x + 18, y + 36, 48, 56, 2);
          continue;
        }
        rect('own', '#4d5258', x + 6, y + 18, 74, 100);
        glass(x + 14, y + 26, 58, 88);
        frame('#c9ccce', x + 14, y + 26, 58, 88, 3);
        shade('rgba(0,0,0,.35)', x + 6, y + 18, 74, 16);
        rect('wall', '#f1f0ec', x + 6, y + 88, 74, 30);
        if (random() < 0.5) rect('own', pick(['#c96b5a', '#6f94b8', '#d9d4c5', '#8bab7c']), x + 14 + random() * 30, y + 70, 16, 17);
      }
      shade('rgba(0,0,0,.18)', 0, y, size, 5);
    }
  };
  const tower = () => {
    rect('glass', '#4d6877', 0, 0, size, size);
    for (let floor = 0; floor < 4; floor++) {
      for (let bay = 0; bay < 10; bay++) {
        const v = random();
        rect('glass', `rgb(${54 + v * 40},${78 + v * 46},${94 + v * 50})`, bay * 51.2, floor * 128, 50, 98);
        rect('own', '#8f999f', bay * 51.2 - 1, floor * 128, 3, 128);
      }
      rect('wall', '#c9cfd2', 0, floor * 128 + 98, size, 30);
      shade('rgba(0,0,0,.25)', 0, floor * 128 + 98, size, 3);
    }
  };
  const school = () => {
    plaster(16);
    for (let floor = 0; floor < 4; floor++) {
      const y = floor * 128;
      rect('own', '#6f6a5c', 0, y + 14, size, 104);
      for (let bay = 0; bay < 4; bay++) {
        const x = bay * 128;
        glass(x + 26, y + 34, 76, 60);
        frame('#4a7a5d', x + 26, y + 34, 76, 60, 4);
        shade('rgba(0,0,0,.38)', x, y + 14, 128, 26);
        rect('wall', '#ffffff', x - 8, y, 16, 128);
      }
      rect('wall', '#f7f4ea', 0, y + 86, size, 32);
      shade('rgba(0,0,0,.2)', 0, y + 118, size, 5);
    }
  };
  const shops = () => {
    rect('wall', '#e2e0da', 0, 0, size, size);
    for (let bay = 0; bay < 4; bay++) {
      const x = bay * 128;
      const open = random() < 0.6;
      rect('own', open ? '#2b2621' : pick(['#8f979c', '#5d7d94', '#9c8f78']), x + 9, 170, 110, 342);
      // Goods on shelves at the back, in the half dark, and a counter in front.
      if (open) {
        for (let shelf = 262; shelf < 440; shelf += 42) {
          rect('own', '#4b4037', x + 13, shelf, 102, 4);
          for (let i = 0; i < 14; i++) {
            const tall = 8 + random() * 22;
            rect('own', pick(['#7d4434', '#8f7c4e', '#4d6678', '#8a867a', '#566844', '#5a4538', '#7a3040']), x + 15 + i * 7.2, shelf - tall, 6, tall);
          }
        }
        rect('own', pick(['#5c4a38', '#6b6a64', '#3f4d57']), x + 18, 446, 72, 66);
      }
      else for (let i = 0; i < 22; i++) shade('rgba(0,0,0,.18)', x + 9, 172 + i * 15.5, 110, 4);
      // Plain signboards and awnings.
      rect('own', pick(['#b3201c', '#1c5a96', '#e0a51d', '#2d7a48', '#d9d6cc', '#7a2360']), x + 6, 66, 116, 72);
      shade('rgba(255,255,255,.75)', x + 22, 92, 84, 9);
      shade('rgba(255,255,255,.45)', x + 36, 112, 56, 6);
      const awning = pick(['#c8372d', '#2f6ea5', '#3d8a55', '#e2dfd5']);
      for (let i = 0; i < 8; i++) rect('own', i % 2 ? '#ece9e0' : awning, x + 4 + i * 15, 140, 15, 46);
      shade('rgba(0,0,0,.35)', x + 4, 186, 120, 34);
      rect('wall', '#d8d6cf', x - 5, 0, 10, size);
    }
    shade('rgba(0,0,0,.25)', 0, 490, size, 22);
  };

  const painters = [() => tube(false), () => tube(true), () => blank(5), slab, tower, school, shops, () => blank(0)];
  painters.forEach((paint, layer) => {
    paint();
    const [c, m] = [colour.getImageData(0, 0, size, size).data, mask.getImageData(0, 0, size, size).data];
    const start = layer * size * size * 4;
    for (let i = 0; i < size * size * 4; i += 4) {
      data[start + i] = c[i];
      data[start + i + 1] = c[i + 1];
      data[start + i + 2] = c[i + 2];
      data[start + i + 3] = m[i];
    }
  });
  const t = new THREE.DataArrayTexture(data, size, size, layers);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}
