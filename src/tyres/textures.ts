import * as THREE from 'three';
import { seeded } from '../car/geo';
import type { Tread } from './compounds';

const RUBBER = '#1b1c1e';
const rad = THREE.MathUtils.degToRad;

function canvas(w: number, h: number) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!] as const;
}

/** A point on the sidewall: angle in radians, anticlockwise from the right as seen from outside, and radius in metres. */
export type Polar = [angle: number, radius: number];

/** The compound's colour band as closed shapes. It is drawn once and repeated half a turn round. */
export function bandOutlines(): Polar[][] {
  const shapes: Polar[][] = [];
  const patch = (a0: number, a1: number, inner: (t: number) => number, outer: (t: number) => number, lean: number) => {
    const n = Math.max(2, Math.round(Math.abs(a1 - a0) / 1.7));
    const ts = Array.from({ length: n + 1 }, (_, i) => i / n);
    shapes.push([
      ...ts.map((t): Polar => [rad(a0 + (a1 - a0) * t), outer(t)]),
      ...ts.reverse().map((t): Polar => [rad(a0 + (a1 - a0) * t + lean), inner(t)]),
    ]);
  };
  const OUT = 0.323;
  // Solid band, narrowing to a point.
  const inner = (t: number) => 0.291 + 0.028 * t ** 0.75;
  patch(156, 236, inner, () => OUT, 2.5);
  // Dashes along its inside edge.
  for (let a = 165; a < 228; a += 8) {
    const r = inner((a - 156) / 80);
    patch(a, a + 4.4, () => r - 0.0145, () => r - 0.0045, 1.2);
  }
  // Chequers breaking away from the wide end.
  const cell = 0.0148;
  for (let i = 0; i < 7; i++) {
    for (let j = 0; j < 3; j++) {
      if ((i + j) % 2 || (i > 4 && j === 0)) continue;
      const r = OUT - (j + 1) * cell;
      const a = 155.2 - i * 5.1 + j * 0.8;
      patch(a, a - 5.1, () => r, () => r + cell, 0.8);
    }
  }
  return [...shapes, ...shapes.map((shape) => shape.map(([a, r]): Polar => [a + Math.PI, r]))];
}

/**
 * The outer sidewall, painted flat as seen from the side: plain rubber with the
 * compound's colour band.
 */
export function sidewallTexture(colour: string, tyreRadius: number) {
  const size = 2048;
  const [c, g] = canvas(size, size);
  const px = (r: number) => (r / tyreRadius) * (size / 2);
  g.fillStyle = RUBBER;
  g.fillRect(0, 0, size, size);
  g.translate(size / 2, size / 2);
  g.scale(1, -1);

  // Faint moulding rings and shoulder ticks.
  g.strokeStyle = '#2b2c2f';
  g.lineWidth = 2;
  for (const r of [0.246, 0.262, 0.332]) {
    g.beginPath();
    g.arc(0, 0, px(r), 0, Math.PI * 2);
    g.stroke();
  }
  for (let a = 0; a < 360; a += 7.5) {
    g.beginPath();
    g.moveTo(Math.cos(rad(a)) * px(0.33), Math.sin(rad(a)) * px(0.33));
    g.lineTo(Math.cos(rad(a)) * px(0.343), Math.sin(rad(a)) * px(0.343));
    g.stroke();
  }

  g.fillStyle = colour;
  for (const outline of bandOutlines()) {
    g.beginPath();
    for (const [a, r] of outline) g.lineTo(Math.cos(a) * px(r), Math.sin(a) * px(r));
    g.closePath();
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** How many times each tread tile repeats around the tyre. */
export const TILES = 12;
const TILE_W = 768;
const TILE_H = 1792;

export interface TreadMaps {
  colour: THREE.Texture;
  normal: THREE.Texture;
  /** Height at a point: 1 is the running surface, 0 is the bottom of a groove. */
  height: (u: number, v: number) => number;
}

/** One tile of tread. Across the canvas runs round the tyre; down the canvas runs over its width. */
export function treadMaps(tread: Tread): TreadMaps {
  let maps = made.get(tread);
  if (!maps) made.set(tread, (maps = makeTreadMaps(tread)));
  return maps;
}
const made = new Map<Tread, TreadMaps>();

function makeTreadMaps(tread: Tread): TreadMaps {
  const [, g] = canvas(TILE_W, TILE_H);
  g.fillStyle = '#fff';
  g.fillRect(0, 0, TILE_W, TILE_H);
  if (tread === 'slick') drawSlick(g);
  else drawGrooves(g, tread);

  const src = g.getImageData(0, 0, TILE_W, TILE_H).data;
  let h = new Float32Array(TILE_W * TILE_H);
  for (let i = 0; i < h.length; i++) h[i] = src[i * 4] / 255;
  // Round the groove edges a little.
  for (let k = 0; k < 2; k++) h = blur(h, TILE_W, TILE_H, 2);

  const colour = new Uint8Array(TILE_W * TILE_H * 4);
  const normal = new Uint8Array(TILE_W * TILE_H * 4);
  const steep = tread === 'slick' ? 1.6 : 5;
  for (let y = 0; y < TILE_H; y++) {
    for (let x = 0; x < TILE_W; x++) {
      const i = y * TILE_W + x;
      const left = h[y * TILE_W + ((x + TILE_W - 1) % TILE_W)];
      const right = h[y * TILE_W + ((x + 1) % TILE_W)];
      const up = h[Math.max(0, y - 1) * TILE_W + x];
      const down = h[Math.min(TILE_H - 1, y + 1) * TILE_W + x];
      const nx = (left - right) * steep;
      const ny = (up - down) * steep;
      const l = Math.hypot(nx, ny, 1);
      normal.set([(nx / l) * 127 + 128, (ny / l) * 127 + 128, (1 / l) * 127 + 128, 255], i * 4);
      const shade = tread === 'slick' ? 255 : 40 + 215 * h[i] ** 1.5;
      colour.set([shade, shade, shade, 255], i * 4);
    }
  }
  // The mesh is coarser than the picture, so it follows a softened copy. The fine edge comes from the normal map.
  let soft = h;
  if (tread !== 'slick') for (let k = 0; k < 3; k++) soft = blur(soft, TILE_W, TILE_H, 7);
  const texture = (data: Uint8Array<ArrayBuffer>) => {
    const t = new THREE.DataTexture(data, TILE_W, TILE_H);
    t.wrapS = THREE.RepeatWrapping;
    t.repeat.set(TILES, 1);
    t.magFilter = THREE.LinearFilter;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  return {
    colour: texture(colour),
    normal: texture(normal),
    height: (u, v) => {
      const x = Math.floor((((u * TILES) % 1) + 1) * TILE_W) % TILE_W;
      const y = Math.min(TILE_H - 1, Math.floor(v * TILE_H));
      return soft[y * TILE_W + x];
    },
  };
}

/** Box blur, wrapping round the tyre but not over its edges. */
function blur(src: Float32Array<ArrayBuffer>, w: number, h: number, r: number) {
  const pass = (from: Float32Array, count: number, length: number, at: (line: number, k: number) => number, wrap: boolean) => {
    const to = new Float32Array(from.length);
    const clampOrWrap = (k: number) => (wrap ? (k + length) % length : Math.min(length - 1, Math.max(0, k)));
    for (let line = 0; line < count; line++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += from[at(line, clampOrWrap(k))];
      for (let k = 0; k < length; k++) {
        to[at(line, k)] = sum / (2 * r + 1);
        sum += from[at(line, clampOrWrap(k + r + 1))] - from[at(line, clampOrWrap(k - r))];
      }
    }
    return to;
  };
  const across = pass(src, h, w, (line, k) => line * w + k, true);
  return pass(across, w, h, (line, k) => k * w + line, false);
}

/** Smooth rubber: only the mould's centre line and its small pips. */
function drawSlick(g: CanvasRenderingContext2D) {
  const rand = seeded(5);
  g.fillStyle = '#8c8c8c';
  g.fillRect(0, TILE_H / 2 - 2, TILE_W, 4);
  g.fillStyle = '#5a5a5a';
  for (let row = 0; row < 11; row++) {
    for (let k = 0; k < 3; k++) {
      g.beginPath();
      g.arc((k + (row % 2) / 2 + 0.25) * (TILE_W / 3) + rand(-24, 24), ((row + 0.6) / 11.2) * TILE_H + rand(-24, 24), 5, 0, Math.PI * 2);
      g.fill();
    }
  }
}

type Point = [number, number];

function drawGrooves(g: CanvasRenderingContext2D, tread: 'intermediate' | 'wet') {
  g.fillStyle = '#000';
  // Points are in tiles round the tyre, and in half widths out from the centre.
  const groove = (p: [Point, Point, Point, Point], w0: number, w1: number, { sides = [1, -1], shift = 0, from = 0 } = {}) => {
    for (const side of sides) {
      const offset = shift + (side > 0 ? 0 : 0.25);
      for (let i = 0; i <= 260; i++) {
        const t = from + ((1 - from) * i) / 260;
        const k = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3];
        const u = p.reduce((s, q, j) => s + q[0] * k[j], 0) + offset;
        const v = p.reduce((s, q, j) => s + q[1] * k[j], 0);
        const r = (w0 + (w1 - w0) * t) / 2;
        const x = (((u % 1) + 1) % 1) * TILE_W;
        for (const wrap of [-TILE_W, 0, TILE_W]) {
          g.beginPath();
          g.arc(x + wrap, TILE_H / 2 + (side * v * TILE_H) / 2, r, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
  };
  if (tread === 'intermediate') {
    // Long sweeps that leave the centre almost straight and turn out over the shoulder.
    // Every other one starts further out, so they stay evenly spaced as they spread.
    const sweep: [Point, Point, Point, Point] = [[0, 0.04], [0.55, 0.14], [0.98, 0.42], [1.2, 1]];
    groove(sweep, 18, 34);
    groove(sweep, 16, 34, { shift: 0.5, from: 0.4 });
  } else {
    // Straight channels round the tyre, and broad ones carrying water out to the sides.
    for (const v of [0.24, 0.62]) groove([[0, v], [0.33, v + 0.025], [0.67, v - 0.025], [1, v]], 40, 40);
    groove([[0, 0], [0.33, 0.03], [0.67, -0.03], [1, 0]], 24, 24, { sides: [1] });
    for (const s of [0, 0.5]) {
      groove([[s, 0], [s + 0.16, 0.2], [s + 0.3, 0.55], [s + 0.36, 1]], 26, 46);
      groove([[s + 0.31, 0.28], [s + 0.4, 0.38], [s + 0.46, 0.5], [s + 0.5, 0.6]], 13, 13);
      groove([[s + 0.56, 0.66], [s + 0.59, 0.77], [s + 0.61, 0.88], [s + 0.62, 1]], 14, 18);
      groove([[s + 0.2, 0.03], [s + 0.27, 0.09], [s + 0.32, 0.15], [s + 0.36, 0.22]], 11, 11);
    }
  }
}
