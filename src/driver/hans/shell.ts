import * as THREE from 'three';
import type { V3 } from '../../car/frame';
import { smooth, smooth2 } from '../../car/geo';
import { between, sheet, type Grid, type Sheet, type Slot } from './sheet';
import { bearing, MIDDLE, read, type Trunk } from './surface';

const { clamp, lerp, smoothstep } = THREE.MathUtils;

/** Width of the shoulder belts. */
export const BELT = 0.044;
/** Thickness of the padding, and of the shell on either side of the middle of its wall. */
const PAD = 0.0055;
const WALL = 0.003;
/** How far the middle of the shell's wall is from the body. */
const REST = PAD + WALL;
/** Points across the shell, from the top of the collar to the outer edge of the yoke. */
const COLUMNS = 30;
/** Rows between each pair of the stations below. */
const PER = 3;
/** Where the arms start to round off, and where they end, as bearings. */
const TIP: [number, number] = [3, -9];
/** How far out the two edges of an arm are where it starts to round off. */
const ENDS: [number, number] = [0.084, 0.15];

/** How far out the middle of a shoulder belt is, going forward from behind the seat. */
const BELT_LINE = smooth2([[0.13, 0.126], [0.2, 0.139], [0.25, 0.1435], [0.31, 0.1435], [0.38, 0.138], [0.45, 0.1285], [0.495, 0.113], [0.53, 0.092], [0.567, 0.06], [0.603, 0.026]]);
export const beltLine = (z: number) => read(BELT_LINE, z);

/** A point resting above the body. The surface leans, so raising a point also moves it sideways. This allows for that. */
function above({ over }: Trunk, x: number, degrees: number, lift = REST) {
  return over(2 * x - over(x, degrees, lift).x, degrees, lift);
}

/**
 * The left half of the shell, from the back of the neck round to the end of the
 * arm. Each station has the top of the collar, the corner where it turns into
 * the yoke, and the outer edge of the yoke. On the arms the collar has gone, and
 * the first point is their inner edge.
 */
function stations(body: Trunk): [V3, V3, V3][] {
  const arm = (degrees: number, inner: number, middle: number, outer: number, spare = 0): [V3, V3, V3] =>
    [above(body, inner, degrees), above(body, middle, degrees), above(body, outer, degrees, REST + spare)].map((p) => p.toArray()) as [V3, V3, V3];
  return [
    [[0, 0.824, 0.15], [0, 0.692, 0.204], [0, 0.648, 0.209]],
    [[0.044, 0.825, 0.153], [0.045, 0.69, 0.207], [0.052, 0.647, 0.211]],
    [[0.081, 0.823, 0.166], [0.083, 0.682, 0.217], [0.106, 0.649, 0.214]],
    [[0.107, 0.816, 0.188], [0.1, 0.673, 0.232], [0.148, 0.654, 0.222]],
    [[0.1185, 0.801, 0.215], [0.108, 0.67, 0.243], [0.165, 0.656, 0.24]],
    // Down the front edge of the collar the lines have to stay steeper than the edge, or the sheet folds over itself.
    [[0.1235, 0.774, 0.241], [0.1115, 0.669, 0.251], [0.1695, 0.656, 0.255]],
    [[0.1225, 0.741, 0.2515], [0.113, 0.6685, 0.256], [0.17, 0.656, 0.267]],
    [[0.1195, 0.708, 0.263], [0.1145, 0.668, 0.264], [0.17, 0.656, 0.279]],
    [[0.1145, 0.682, 0.28], [0.1175, 0.667, 0.279], [0.17, 0.656, 0.294]],
    [[0.1055, 0.6715, 0.307], [0.125, 0.667, 0.306], [0.17, 0.6545, 0.314]],
    arm(82, 0.099, 0.132, 0.169, 0.0095),
    arm(62, 0.095, 0.131, 0.167, 0.006),
    arm(44, 0.092, 0.128, 0.1645, 0.003),
    arm(28, 0.09, 0.1255, 0.161, 0.001),
    arm(14, 0.087, 0.121, 0.156),
    arm(TIP[0], ENDS[0], (ENDS[0] + ENDS[1]) / 2, ENDS[1]),
  ];
}

export interface Shell {
  shell: Sheet;
  /** The left pad. The right one mirrors it. */
  pad: THREE.BufferGeometry;
  /** The rubber lining of the left slot, which stops the tether from wearing on the shell. */
  lining: THREE.BufferGeometry;
  /** The row down the middle of the back, and the left slot. */
  centre: number;
  slot: Slot;
}

/** The moulded shell and its padding. */
export function buildShell(body: Trunk): Shell {
  const left = stations(body);
  // One station from the other side, so that the halves meet in a smooth curve.
  const rails = [0, 1, 2].map((k) => smooth([[-left[1][k][0], left[1][k][1], left[1][k][2]], ...left.map((s) => s[k])], PER).slice(PER));
  const half: Grid = rails[0].map((_, i) => fold(rails.map((r) => new THREE.Vector3(...r[i]))));
  /** How far down each row the corner is. The weave lines up on it. */
  const folds = rails[0].map((p, i) => new THREE.Vector3(...p).distanceTo(new THREE.Vector3(...rails[1][i])));

  // The arms end in a half circle, so the rows there close up to a point.
  const steps = 9;
  const middle = (ENDS[0] + ENDS[1]) / 2;
  for (let k = 1; k <= steps; k++) {
    const q = Math.sin(((k / steps) * Math.PI) / 2);
    const width = k === steps ? 0 : Math.sqrt(1 - q * q);
    const degrees = lerp(TIP[0], TIP[1], q);
    half.push(Array.from({ length: COLUMNS }, (_, j) => above(body, middle + (lerp(...ENDS, j / (COLUMNS - 1)) - middle) * width, degrees)));
    folds.push(folds[rails[0].length - 1] * width);
  }
  soften(half, rails[0].length);
  settle(half, body);
  const mirrored = half.slice(1).reverse().map((row) => row.map((p) => new THREE.Vector3(-p.x, p.y, p.z)));
  const grid = [...mirrored, ...half];
  const centre = half.length - 1;

  /** The belt lies in a shallow channel, between two lips. The rest of the edge is a little thicker, as a rolled edge is. */
  const up = (i: number, j: number) => {
    const p = grid[i][j];
    const yoke = 1 - smoothstep(p.y, 0.672, 0.7);
    const off = Math.abs(Math.abs(p.x) - beltLine(p.z));
    // The inner lip is a low one, because the bottom of the helmet is just above it.
    const lips = (Math.abs(p.x) > beltLine(p.z) ? 0.0032 : 0.0014) * smoothstep(off, BELT / 2 + 0.0002, BELT / 2 + 0.0045);
    const edge = Math.min(j, COLUMNS - 1 - j) / (COLUMNS - 1);
    return WALL + yoke * lips + (1 - yoke) * 0.0012 * (1 - smoothstep(edge, 0, 0.07));
  };
  const slot = cut(grid, centre);
  // On the right-hand side the rows run the other way.
  const twin = { ...slot, row: 2 * centre - slot.row, edge: (turn: number): [number, number] => {
    const [r, c] = slot.edge(Math.atan2(Math.sin(turn), -Math.cos(turn)));
    return [-r, c];
  } };
  const shell = sheet(grid, up, () => WALL, { slots: [slot, twin], fine: true, line: (i) => folds[Math.abs(i - centre)] });
  return { shell, pad: padding(shell, rails, centre, body), lining: lining(shell.rims[0]), centre, slot };
}

/** Evens out the first `rows` rows, which leaves the corner below the collar without ripples. Edges stay where they are. */
function soften(half: Grid, rows: number) {
  for (let pass = 0; pass < 4; pass++) {
    const before = half.map((row) => row.map((p) => p.clone()));
    for (let i = 0; i < rows; i++) {
      for (let j = 1; j < COLUMNS - 1; j++) {
        const p = half[i][j].multiplyScalar(4);
        if (i > 0) p.add(before[i - 1][j]);
        else p.add(new THREE.Vector3(-before[1][j].x, before[1][j].y, before[1][j].z));
        p.add(before[i + 1][j]).add(before[i][j - 1]).add(before[i][j + 1]).divideScalar(8);
      }
    }
  }
}

/** Lifts any part of the shell that would press into the body. */
function settle(half: Grid, body: Trunk) {
  for (const row of half) {
    for (const p of row) {
      if (p.x < 0.07 || p.y > 0.7) continue;
      const r = Math.hypot(p.y - MIDDLE[0], p.z - MIDDLE[1]);
      const short = body.reach(p.x, bearing(p.y, p.z), r - REST - 0.004) + REST - r;
      const push = 1 + (short + Math.sqrt(short * short + 1e-7)) / 2 / r;
      p.y = MIDDLE[0] + (p.y - MIDDLE[0]) * push;
      p.z = MIDDLE[1] + (p.z - MIDDLE[1]) * push;
    }
  }
}

/** One line across the shell: down the collar, round the corner, and out across the yoke. */
function fold([top, corner, edge]: THREE.Vector3[]) {
  const [a, b] = [top.distanceTo(corner), corner.distanceTo(edge)];
  const bend = Math.min(0.02, a * 0.9, b * 0.9);
  const [from, to] = [corner.clone().lerp(top, bend / a), corner.clone().lerp(edge, bend / b)];
  const path = [top.clone()];
  for (let k = 0; k <= 40; k++) {
    const t = k / 40;
    path.push(from.clone().multiplyScalar((1 - t) ** 2).addScaledVector(corner, 2 * t * (1 - t)).addScaledVector(to, t * t));
  }
  path.push(edge.clone());
  // More points where it bends, or the shading there comes out streaky.
  const walked = [0];
  for (let k = 1; k < path.length; k++) walked[k] = walked[k - 1] + path[k].distanceTo(path[k - 1]) * (k === 1 ? 1 : k === path.length - 1 ? 1.4 : 2.2);
  let k = 0;
  return Array.from({ length: COLUMNS }, (_, j) => {
    const at = (walked[path.length - 1] * j) / (COLUMNS - 1);
    while (k < path.length - 2 && walked[k + 1] < at) k++;
    return path[k].clone().lerp(path[k + 1], (at - walked[k]) / (walked[k + 1] - walked[k]));
  });
}

/** Height of the tether where it goes through the collar. */
export const TETHER_HEIGHT = 0.777;

/** The upright slot in the left side of the collar that the tether goes through. */
function cut(grid: Grid, centre: number): Slot {
  const [half, tall] = [0.0038, 0.014];
  let [row, column, best] = [0, 0, Infinity];
  for (let i = centre; i < grid.length; i++) {
    for (let j = 0; j < COLUMNS; j++) {
      const d = Math.hypot(grid[i][j].y - TETHER_HEIGHT, grid[i][j].z - 0.2);
      if (d < best && grid[i][j].x > 0) [row, column, best] = [i, j, d];
    }
  }
  // From metres on the surface to rows and columns.
  const u = grid[row + 1][column].clone().sub(grid[row - 1][column]).divideScalar(2);
  const v = grid[row][column + 1].clone().sub(grid[row][column - 1]).divideScalar(2);
  const n = u.clone().cross(v).normalize();
  const downward = new THREE.Vector3(0, -1, 0).addScaledVector(n, n.y).normalize();
  const forward = downward.clone().cross(n);
  const [uu, uv, vv] = [u.dot(u), u.dot(v), v.dot(v)];
  const power = (value: number, p: number) => Math.sign(value) * Math.abs(value) ** p;
  return {
    row, column, rows: 2, columns: 4,
    edge: (turn) => {
      const d = forward.clone().multiplyScalar(power(Math.cos(turn), 0.5) * half).addScaledVector(downward, power(Math.sin(turn), 0.8) * tall);
      const [du, dv] = [d.dot(u), d.dot(v)];
      const det = uu * vv - uv * uv;
      return [(du * vv - dv * uv) / det, (dv * uu - du * uv) / det];
    },
  };
}

/** A band round the inside of a slot, with a lip on both faces of the shell. */
function lining([front, back]: [THREE.Vector3[], THREE.Vector3[]]) {
  // How far into the slot, and how far off the face of the shell.
  const profile: [THREE.Vector3[], number, number][] = [[front, -0.0024, -0.0002], [front, -0.0014, 0.0011], [front, 0.0004, 0.0009], [back, 0.0004, -0.0009], [back, -0.0014, -0.0011], [back, -0.0024, 0.0002]];
  const n = front.length;
  const middle = front.reduce((sum, p) => sum.add(p), new THREE.Vector3()).divideScalar(n);
  const pos: number[] = [];
  const idx: number[] = [];
  front.forEach((p, k) => {
    const out = p.clone().sub(back[k]).normalize();
    const into = front[(k + 1) % n].clone().sub(front[(k + n - 1) % n]).cross(out).normalize();
    if (into.dot(middle.clone().sub(p)) < 0) into.negate();
    for (const [edge, deep, high] of profile) pos.push(...edge[k].clone().addScaledVector(into, deep).addScaledVector(out, high).toArray());
    for (let i = 0; i < profile.length - 1; i++) {
      const [a, b] = [k * profile.length + i, ((k + 1) % n) * profile.length + i];
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((pos.length / 3) * 2), 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Foam between the yoke and the shoulder. It fills whatever gap there is, so nothing floats. Behind the shoulder it hangs free. */
function padding(shell: Sheet, [top, corner, edge]: V3[][], centre: number, body: Trunk) {
  const first = PER * 3;
  const end = shell.under.length - 1 - centre;
  const columns = 9;
  const dist = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
  // Close together at the back, which has round corners.
  const rows = [first, first + 0.15, first + 0.5];
  for (let i = first + 1; i <= end; i++) rows.push(i);
  const thick: number[][] = [];
  const grid = rows.map((i) => {
    const k = Math.min(top.length - 1, Math.round(i));
    // Behind the neck it starts at the corner under the collar, and on the arms at their inner edge.
    const collar = dist(top[k], corner[k]);
    const start = ((collar + 0.02) / (collar + dist(corner[k], edge[k]))) * smoothstep(top[k][1] - corner[k][1], 0.008, 0.05);
    const back = 1 - Math.min(1, (i - first) / 0.8);
    const [from, to] = [start + 0.02 + back * back * 0.05, 0.985 - back * back * 0.07].map((share) => share * (COLUMNS - 1));
    const half: number[] = [];
    thick.push(half);
    return Array.from({ length: columns }, (_, j) => {
      const p = between(shell.under, centre + i, lerp(from, to, j / (columns - 1)));
      const r = Math.hypot(p.y - MIDDLE[0], p.z - MIDDLE[1]);
      const most = lerp(0.012, 0.02, smoothstep(p.z, 0.24, 0.37));
      const deep = clamp(r - body.reach(p.x, bearing(p.y, p.z)) + 0.0012, 0.005, most);
      const scale = 1 - (0.0003 + deep / 2) / r;
      // That was measured towards `MIDDLE`, but the foam is laid square to the body.
      const n = body.facing(p);
      half.push((deep / 2) * clamp((n.y * (p.y - MIDDLE[0]) + n.z * (p.z - MIDDLE[1])) / r, 0.5, 1));
      return new THREE.Vector3(p.x, MIDDLE[0] + (p.y - MIDDLE[0]) * scale, MIDDLE[1] + (p.z - MIDDLE[1]) * scale);
    });
  });
  const half = (i: number, j: number) => thick[i][j];
  return sheet(grid, half, half, { caps: true }).geometry;
}
