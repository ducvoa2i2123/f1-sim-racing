import type { V3 } from '../../shapes';
import { JOINTS } from './skeleton';

/** How far a place is from a surface, in metres. Below zero is inside. */
export type Solid = (x: number, y: number, z: number) => number;

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
export const smooth = (a: number, b: number, v: number) => {
  const k = clamp((v - a) / (b - a), 0, 1);
  return k * k * (3 - 2 * k);
};
const bump = (v: number, wide: number) => Math.exp(-((v / wide) ** 2));

/** Joins two solids with a rounded crease, `k` metres wide. */
const join = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
/** A limb that tapers from one radius to another. */
const limb = (a: V3, b: V3, r: number, s: number): Solid => {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = ux * ux + uy * uy + uz * uz;
  return (x, y, z) => {
    const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
    const h = clamp((px * ux + py * uy + pz * uz) / l, 0, 1);
    return Math.hypot(px - ux * h, py - uy * h, pz - uz * h) - (r + (s - r) * h);
  };
};
const egg = (c: V3, r: V3): Solid => (x, y, z) => {
  const [px, py, pz] = [x - c[0], y - c[1], z - c[2]];
  const near = Math.hypot(px / r[0], py / r[1], pz / r[2]);
  const slope = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
  return slope < 1e-6 ? -Math.min(...r) : (near * (near - 1)) / slope;
};
const all = (list: Solid[], k: number): Solid => (x, y, z) => {
  let d = list[0](x, y, z);
  for (let i = 1; i < list.length; i++) d = join(d, list[i](x, y, z), k);
  return d;
};
const J = JOINTS;
const between = (a: V3, b: V3, t: number, off: V3 = [0, 0, 0]): V3 => [a[0] + (b[0] - a[0]) * t + off[0], a[1] + (b[1] - a[1]) * t + off[1], a[2] + (b[2] - a[2]) * t + off[2]];

const trunk = all([
  egg([0, 1.27, -0.012], [0.165, 0.185, 0.112]),
  egg([0, 1.1, 0.004], [0.144, 0.17, 0.104]),
  egg([0, 0.955, -0.006], [0.162, 0.118, 0.112]),
  // Collar bones, the slope from neck to shoulder, and the chest itself.
  limb([-0.125, 1.402, -0.018], [0.125, 1.402, -0.018], 0.062, 0.062),
  limb([0, 1.47, -0.03], [0.14, 1.415, -0.028], 0.05, 0.05), limb([0, 1.47, -0.03], [-0.14, 1.415, -0.028], 0.05, 0.05),
  egg([0.074, 1.315, 0.05], [0.082, 0.07, 0.052]), egg([-0.074, 1.315, 0.05], [0.082, 0.07, 0.052]),
  egg([0.085, 1.33, -0.075], [0.075, 0.095, 0.045]), egg([-0.085, 1.33, -0.075], [0.075, 0.095, 0.045]),
  egg([0.07, 0.905, -0.058], [0.088, 0.09, 0.076]), egg([-0.07, 0.905, -0.058], [0.088, 0.09, 0.076]),
], 0.055);
const collar = egg([0, 1.482, -0.022], [0.074, 0.036, 0.074]);

const arm = all([
  egg([0.186, 1.396, -0.022], [0.068, 0.07, 0.066]),
  limb(J.shoulder, J.elbow, 0.06, 0.05),
  egg(between(J.shoulder, J.elbow, 0.52, [0.006, 0.004, 0.012]), [0.054, 0.074, 0.05]),
  limb(J.elbow, J.wrist, 0.05, 0.036),
  egg(between(J.elbow, J.wrist, 0.28, [0.006, 0.004, 0]), [0.053, 0.066, 0.05]),
], 0.04);
const leg = all([
  limb([0.09, 0.9, -0.004], J.knee, 0.094, 0.066),
  egg(between(J.hip, J.knee, 0.42, [0.012, 0, 0.022]), [0.08, 0.17, 0.076]),
  egg([0.106, 0.505, 0.026], [0.058, 0.07, 0.056]),
  limb(J.knee, [0.112, 0.13, -0.016], 0.062, 0.054),
  egg(between(J.knee, J.ankle, 0.32, [0.004, 0, -0.026]), [0.058, 0.115, 0.058]),
], 0.045);

/** Creases in cloth, in metres: rings round the joints that bend, and slack gathered at the belt and over the boots. */
export function creases(x: number, y: number, z: number) {
  const side = Math.abs(x);
  let fold = 0;
  // Along the arm, measured from the elbow.
  const [ax, ay] = [J.wrist[0] - J.shoulder[0], J.wrist[1] - J.shoulder[1]];
  const l = Math.hypot(ax, ay);
  const along = ((side - J.elbow[0]) * ax + (y - J.elbow[1]) * ay) / l;
  const across = Math.abs((side - J.elbow[0]) * ay - (y - J.elbow[1]) * ax) / l;
  if (across < 0.12 && side > 0.2) {
    const turn = Math.atan2(z + 0.02, across + 0.01);
    fold += 0.0052 * bump(along, 0.075) * Math.sin(along * 118 + turn * 2.2);
    fold += 0.0034 * bump(along + 0.2, 0.06) * Math.sin(along * 96 + turn * 2.6 + 1);
    fold += 0.0036 * bump(along - 0.2, 0.05) * Math.sin(along * 150 + turn * 1.6);
  }
  if (side < 0.23) {
    const turn = Math.atan2(z, side - 0.1);
    const knee = y - J.knee[1];
    fold += 0.0058 * bump(knee - 0.01, 0.09) * Math.sin(knee * 98 + Math.sin(turn) * 2.1);
    fold += 0.0072 * bump(y - 0.165, 0.06) * Math.sin(y * 128 + Math.sin(turn * 2) * 1.4);
    // Slanting folds from the hips down into the legs.
    fold += 0.0046 * bump(y - 0.85, 0.075) * Math.sin(y * 72 + side * 58 + z * 26);
    fold += 0.0048 * bump(y - 1.045, 0.045) * Math.sin(Math.atan2(z, x) * 9 + y * 60);
    // The back and sides of the chest hang in long soft folds.
    fold += 0.0032 * bump(y - 1.2, 0.09) * Math.sin(x * 62 + y * 34 + z * 40) * (z < 0.03 ? 1 : 0.45);
  }
  return fold;
}

/** The overalls. */
export const suit: Solid = (x, y, z) => {
  const s = Math.abs(x);
  let d = trunk(x, y, z);
  d = join(d, collar(x, y, z), 0.018);
  d = join(d, arm(s, y, z), 0.042);
  const l = leg(s, y, z);
  d = join(d, l, 0.05 * smooth(0.78, 0.92, y) + 0.004);
  // A belt nips in the waist, and the legs end over the boots.
  d += 0.005 * bump(y - 1.0, 0.018);
  // Sleeves end inside the gloves.
  const cuff = s > 0.3 ? (s - 0.505) * 0.63 - (y - 1.012) * 0.77 : -1;
  return Math.max(d - creases(x, y, z), 0.105 - y, cuff);
};

/** A boot, on the left. */
export const boot: Solid = (() => {
  const upper = all([
    limb([0.112, 0.17, -0.02], [0.112, 0.075, -0.024], 0.045, 0.043),
    limb([0.113, 0.045, -0.058], [0.128, 0.04, 0.12], 0.037, 0.036),
    egg([0.128, 0.047, 0.135], [0.046, 0.04, 0.064]), egg([0.117, 0.075, 0.035], [0.036, 0.042, 0.07]), egg([0.112, 0.05, -0.062], [0.038, 0.05, 0.036]),
  ], 0.03);
  const sole = limb([0.113, 0.02, -0.062], [0.131, 0.02, 0.14], 0.045, 0.05);
  return (x, y, z) => Math.max(Math.min(upper(x, y, z), Math.max(sole(x, y, z), y - 0.026)), -y);
})();

/** A gloved hand on the left, fingers loosely curled. `along` runs to the fingertips, `thumb` to the thumb and `palm` out of the palm. */
export const HAND = (() => {
  const [w, k] = [J.wrist, J.knuckle];
  const l = Math.hypot(k[0] - w[0], k[1] - w[1], k[2] - w[2]);
  const along: V3 = [(k[0] - w[0]) / l, (k[1] - w[1]) / l, (k[2] - w[2]) / l];
  const thumb: V3 = [0, 0, 1];
  const palm: V3 = [along[1] * thumb[2] - along[2] * thumb[1], along[2] * thumb[0] - along[0] * thumb[2], along[0] * thumb[1] - along[1] * thumb[0]];
  return { along, thumb, palm };
})();
const onHand = (a: number, t: number, p: number): V3 => [0, 1, 2].map((i) => J.wrist[i] + HAND.along[i] * a + HAND.thumb[i] * t + HAND.palm[i] * p) as V3;
export const glove: Solid = (() => {
  const palm = all([
    limb(onHand(0.012, 0.012, 0), onHand(0.08, 0.026, 0.002), 0.02, 0.0165), limb(onHand(0.012, -0.012, 0), onHand(0.078, -0.028, 0.003), 0.02, 0.0155),
    limb(onHand(0.02, 0, 0.004), onHand(0.082, 0, 0.002), 0.021, 0.0165), egg(onHand(0.035, 0.025, 0.012), [0.022, 0.022, 0.022]),
  ], 0.018);
  // Four fingers of three bones each, bending a little more towards the tips.
  const fingers = [[0.03, 0.09, 1], [0.0105, 0.096, 1.08], [-0.0095, 0.092, 1.0], [-0.0285, 0.083, 0.8]].map(([t, start, size]) => {
    const p0 = onHand(start - 0.012, t, 0.003);
    const p1 = onHand(start + 0.03 * size, t * 1.06, 0.012);
    const p2 = onHand(start + 0.05 * size, t * 1.05, 0.026);
    const p3 = onHand(start + 0.06 * size, t * 1.02, 0.045);
    return all([limb(p0, p1, 0.0112, 0.0102), limb(p1, p2, 0.0102, 0.0096), limb(p2, p3, 0.0096, 0.0088)], 0.006);
  });
  const thumb = all([limb(onHand(0.024, 0.03, 0.006), onHand(0.056, 0.052, 0.018), 0.0145, 0.012), limb(onHand(0.056, 0.052, 0.018), onHand(0.083, 0.056, 0.032), 0.012, 0.0102)], 0.008);
  const cuff = limb(onHand(-0.055, 0, 0), onHand(0.004, 0, 0), 0.041, 0.0285);
  return (x, y, z) => {
    let d = join(palm(x, y, z), cuff(x, y, z), 0.02);
    for (const f of fingers) d = join(d, f(x, y, z), 0.007);
    d = join(d, thumb(x, y, z), 0.012);
    // Open at the cuff, which goes over the sleeve.
    const back = (x - J.wrist[0]) * HAND.along[0] + (y - J.wrist[1]) * HAND.along[1] + (z - J.wrist[2]) * HAND.along[2];
    return Math.max(d, -0.052 - back);
  };
})();

export const EYES = { y: 1.618, x: 0.0325, z: 0.0815, r: 0.0128 };
/** The head under a fireproof hood that leaves the eyes and nose open. Skin and cloth are told apart by the shader. */
export const face: Solid = (() => {
  const { x: ex, y: ey, z: ez } = EYES;
  const skull = all([
    egg([0, 1.632, -0.008], [0.077, 0.1, 0.096]), egg([0, 1.572, 0.02], [0.062, 0.07, 0.07]), limb([0, 1.45, -0.026], [0, 1.56, -0.012], 0.058, 0.056),
    egg([0, 1.647, 0.062], [0.056, 0.02, 0.03]),
  ], 0.035);
  const cheeks = [1, -1].map((s) => egg([s * 0.04, 1.59, 0.062], [0.022, 0.02, 0.022]));
  const nose = all([limb([0, 1.628, 0.084], [0, 1.592, 0.103], 0.0085, 0.0115), egg([0, 1.587, 0.098], [0.0165, 0.0095, 0.012])], 0.012);
  const lids = [1, -1].map((s) => egg([s * ex, ey, ez - 0.003], [0.0185, 0.0125, 0.0145]));
  return (x, y, z) => {
    let d = skull(x, y, z);
    for (const c of cheeks) d = join(d, c(x, y, z), 0.025);
    // Sockets under the brow, then lids round each eye, with a slit to look through.
    d = Math.max(d, -(Math.hypot((Math.abs(x) - ex) / 1.35, y - ey, (z - ez - 0.012) * 0.8) - 0.0155));
    d = join(d, nose(x, y, z), 0.014);
    for (const l of lids) d = join(d, l(x, y, z), 0.008);
    return Math.max(d, -Math.max(Math.abs(y - ey + 0.0009) - 0.0037 * Math.sqrt(Math.max(0, 1 - ((Math.abs(x) - ex) / 0.0155) ** 2)), ez + 0.004 - z));
  };
})();
export const eye: Solid = (x, y, z) => Math.hypot(x - EYES.x, y - EYES.y, z - EYES.z + 0.002) - EYES.r;

const shellOuter = all([egg([0, 1.635, -0.012], [0.121, 0.137, 0.144]), egg([0, 1.56, 0.03], [0.096, 0.066, 0.118]), egg([0, 1.548, -0.06], [0.1, 0.05, 0.075])], 0.045);
/** The opening of the helmet: wide, with round corners. */
const opening = (x: number, y: number, z: number) => {
  const [dx, dy] = [Math.max(0, Math.abs(x) - 0.088), Math.max(0, Math.abs(y - 1.618) - 0.018)];
  return Math.max(Math.hypot(dx, dy) - 0.024, 0.015 - z);
};
export const shell: Solid = (x, y, z) => {
  const d = shellOuter(x, y, z);
  // A ridge along the top and a groove above the visor keep it from looking like a ball.
  const relief = 0.004 * bump(x, 0.022) * smooth(1.67, 1.74, y) + 0.002 * bump(Math.abs(x) - 0.075, 0.01) * smooth(1.66, 1.72, y);
  return Math.max(d - relief, -(d + 0.017), -opening(x, y, z), 1.515 - y);
};
/** The clear visor, a hair outside the shell and a little larger than the opening. */
export const visor: Solid = (x, y, z) => {
  const d = shellOuter(x, y, z) - 0.0035;
  const [dx, dy] = [Math.max(0, Math.abs(x) - 0.094), Math.max(0, Math.abs(y - 1.62) - 0.024)];
  return Math.max(d, -(d + 0.004), Math.hypot(dx, dy) - 0.026, 0.004 - z);
};
/** Rubber round the opening and along the bottom edge. */
export const trim: Solid = (x, y, z) => {
  const d = Math.abs(shellOuter(x, y, z) + 0.002) - 0.0045;
  return Math.min(Math.max(d, Math.abs(opening(x, y, z)) - 0.0045), Math.max(d, Math.abs(y - 1.518) - 0.007));
};

/** A surface found by `skin`: corners, which way each faces, and triangles. */
export interface Mesh {
  position: number[];
  normal: number[];
  index: number[];
}

/**
 * Finds the surface of a solid on a grid with squares of `cell` metres. Large empty blocks
 * are skipped, and each corner is then slid onto the exact surface.
 */
export function skin(solid: Solid, from: V3, to: V3, cell: number): Mesh {
  const [nx, ny, nz] = [0, 1, 2].map((i) => Math.ceil((to[i] - from[i]) / cell) + 1);
  const at = (i: number, j: number, k: number) => (k * ny + j) * nx + i;
  const field = new Float32Array(nx * ny * nz).fill(1);
  const B = 6;
  const reach = B * cell * 0.9 + 0.012;
  for (let k = 0; k < nz; k += B) for (let j = 0; j < ny; j += B) for (let i = 0; i < nx; i += B) {
    const d = solid(from[0] + (i + B / 2) * cell, from[1] + (j + B / 2) * cell, from[2] + (k + B / 2) * cell);
    const near = Math.abs(d) < reach;
    for (let c = k; c < Math.min(nz, k + B); c++) for (let b = j; b < Math.min(ny, j + B); b++) for (let a = i; a < Math.min(nx, i + B); a++) {
      field[at(a, b, c)] = near ? solid(from[0] + a * cell, from[1] + b * cell, from[2] + c * cell) : d;
    }
  }
  const place = new Int32Array(field.length).fill(-1);
  const position: number[] = [];
  const CORNERS = [[0, 0, 0], [1, 0, 0], [0, 1, 0], [1, 1, 0], [0, 0, 1], [1, 0, 1], [0, 1, 1], [1, 1, 1]];
  const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    let inside = 0;
    for (let c = 0; c < 8; c++) if ((v[c] = field[at(i + CORNERS[c][0], j + CORNERS[c][1], k + CORNERS[c][2])]) < 0) inside++;
    if (!inside || inside === 8) continue;
    let [x, y, z, n] = [0, 0, 0, 0];
    for (const [a, b] of EDGES) {
      if (v[a] < 0 === v[b] < 0) continue;
      const t = v[a] / (v[a] - v[b]);
      const [p, q] = [CORNERS[a], CORNERS[b]];
      x += p[0] + (q[0] - p[0]) * t;
      y += p[1] + (q[1] - p[1]) * t;
      z += p[2] + (q[2] - p[2]) * t;
      n++;
    }
    place[at(i, j, k)] = position.length / 3;
    position.push(from[0] + (i + x / n) * cell, from[1] + (j + y / n) * cell, from[2] + (k + z / n) * cell);
  }
  const index: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, turned: boolean) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (turned) index.push(a, c, b, a, d, c);
    else index.push(a, b, c, a, c, d);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = field[at(i, j, k)] < 0;
    if (o !== field[at(i + 1, j, k)] < 0) quad(place[at(i, j - 1, k - 1)], place[at(i, j, k - 1)], place[at(i, j, k)], place[at(i, j - 1, k)], !o);
    if (o !== field[at(i, j + 1, k)] < 0) quad(place[at(i - 1, j, k - 1)], place[at(i - 1, j, k)], place[at(i, j, k)], place[at(i, j, k - 1)], !o);
    if (o !== field[at(i, j, k + 1)] < 0) quad(place[at(i - 1, j - 1, k)], place[at(i, j - 1, k)], place[at(i, j, k)], place[at(i - 1, j, k)], !o);
  }
  const normal: number[] = [];
  const e = cell * 0.35;
  for (let i = 0; i < position.length; i += 3) {
    let [x, y, z] = [position[i], position[i + 1], position[i + 2]];
    let g: V3 = [0, 1, 0];
    for (let round = 0; round < 3; round++) {
      const d = solid(x, y, z);
      g = [solid(x + e, y, z) - solid(x - e, y, z), solid(x, y + e, z) - solid(x, y - e, z), solid(x, y, z + e) - solid(x, y, z - e)];
      const l = Math.hypot(...g) || 1;
      g = [g[0] / l, g[1] / l, g[2] / l];
      if (round === 2) break;
      const step = clamp(d, -cell * 0.5, cell * 0.5) * 0.8;
      x -= g[0] * step;
      y -= g[1] * step;
      z -= g[2] * step;
    }
    [position[i], position[i + 1], position[i + 2]] = [x, y, z];
    normal.push(...g);
  }
  return { position, normal, index };
}
