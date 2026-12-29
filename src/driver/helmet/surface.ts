import * as THREE from 'three';
import type { V2 } from '../../car/frame';
import { mirrorX } from '../../car/geo';
import { FLAT } from './map';
import { COLUMNS, onShell, outward, ROWS, shellGrid, toPlane } from './shell';

/** Middle of a helmet sheet, and its size, in pixels of the originals. The driver's left is on the right of the page. */
const MIDDLE = 514.35;
const SHEET: V2 = [1024, 512];
/** Plain black on every sheet. */
export const BLACK: V2 = [0, 460];

/** A spot on the left half of the helmet. */
export interface Spot {
  p: THREE.Vector3;
  /** Which way the shell faces there. */
  n: THREE.Vector3;
  /** Distance from the middle of the sheet, and distance down it. */
  page: V2;
}

/** A smooth curve through evenly spaced values, `at` steps along them. */
function curve(values: V2[], at: number): V2 {
  const last = values.length - 1;
  const i = Math.min(last - 1, Math.max(0, Math.floor(at)));
  const t = at - i;
  const [b, c] = [values[i], values[i + 1]];
  const a = values[i - 1] ?? [2 * b[0] - c[0], 2 * b[1] - c[1]];
  const d = values[i + 2] ?? [2 * c[0] - b[0], 2 * c[1] - b[1]];
  return [0, 1].map((k) =>
    b[k] + (t / 2) * (c[k] - a[k] + t * (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k] + t * (3 * (b[k] - c[k]) + d[k] - a[k])))) as V2;
}

const mix = (a: V2, b: V2, t: number): V2 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];

/**
 * The left half of the shell, with its place on the sheet. Spots are named by
 * column and row of `shellGrid`, which may fall between the lines.
 */
export class Surface {
  private grid = shellGrid();
  private plane = this.grid.map((column) => column.map(toPlane));
  private page: V2[][];

  constructor() {
    const [across, down] = [(FLAT.length - 1) / COLUMNS, (FLAT[0].length - 1) / ROWS];
    const rows = Array.from({ length: ROWS + 1 }, (_, r) => FLAT.map((column) => curve(column, r * down)));
    this.page = Array.from({ length: COLUMNS + 1 }, (_, c) => rows.map((row) => curve(row, c * across)));
  }

  at(column: number, row: number): Spot {
    const [c, r] = [cell(column, COLUMNS), cell(row, ROWS)];
    const [s, t] = [column - c, row - r];
    const [a, b] = [c, c + 1].map((i) => this.grid[i][r].clone().lerp(this.grid[i][r + 1], t));
    const p = onShell(a.lerp(b, s));
    if (column <= 0 || column >= COLUMNS) p.x = 0;
    return { p, n: outward(p), page: mix(mix(this.page[c][r], this.page[c][r + 1], t), mix(this.page[c + 1][r], this.page[c + 1][r + 1], t), s) };
  }

  /** Column and row of a place on the sheet. */
  onPage = (page: V2) => find(this.page, page);
  /** Column and row of the shell below a point. */
  under = (p: THREE.Vector3) => find(this.plane, toPlane(p));
}

const cell = (at: number, count: number) => Math.min(count - 1, Math.max(0, Math.floor(at)));

/** Column and row at which a grid of flat points passes through a target. */
function find(grid: V2[][], [x, y]: V2): V2 {
  let best = Infinity;
  let [c, r] = [0, 0];
  // Start from the nearest of every fourth point.
  for (let i = 0; i < grid.length; i += 4) {
    for (let j = 0; j < grid[0].length; j += 4) {
      const d = (grid[i][j][0] - x) ** 2 + (grid[i][j][1] - y) ** 2;
      if (d < best) [best, c, r] = [d, i, j];
    }
  }
  // Step towards it, taking each square of the grid as flat.
  for (let k = 0; k < 8; k++) {
    const [i, j] = [cell(c, grid.length - 1), cell(r, grid[0].length - 1)];
    const [s, t] = [c - i, r - j];
    const [p00, p10, p01, p11] = [grid[i][j], grid[i + 1][j], grid[i][j + 1], grid[i + 1][j + 1]];
    const [left, right, top, bottom] = [mix(p00, p01, t), mix(p10, p11, t), mix(p00, p10, s), mix(p01, p11, s)];
    const at = mix(left, right, s);
    const [ax, ay, bx, by] = [right[0] - left[0], right[1] - left[1], bottom[0] - top[0], bottom[1] - top[1]];
    const det = ax * by - ay * bx || 1e-9;
    const [dx, dy] = [x - at[0], y - at[1]];
    c = Math.min(grid.length - 0.5, Math.max(-0.5, c + (dx * by - dy * bx) / det));
    r = Math.min(grid[0].length - 0.5, Math.max(-0.5, r + (dy * ax - dx * ay) / det));
  }
  return [c, r];
}

interface Skin {
  /** Which way each point faces. Worked out from the shape if left out. */
  normals?: THREE.Vector3[][];
  /** Place on the sheet, for painted parts. */
  page?: V2[][];
  /** The side that shows, if there are no normals. Away from the middle of the head if left out. */
  facing?: THREE.Vector3;
}

/** A surface over a grid of points, on the driver's left or in the middle. */
export function skin(points: THREE.Vector3[][], { normals, page, facing }: Skin = {}) {
  const [n, m] = [points.length, points[0].length];
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(points.flat().flatMap((p) => p.toArray()), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(points.flatMap((row, i) => row.flatMap((_, j) => {
    const [x, y] = page?.[i][j] ?? BLACK;
    return [(MIDDLE + x + 0.5) / SHEET[0], 1 - (y + 0.5) / SHEET[1]];
  })), 2));
  // Wind every face the same way round, whichever way shows.
  let agree = 0;
  const [u, v] = [new THREE.Vector3(), new THREE.Vector3()];
  const idx: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < m - 1; j++) {
      const [a, b, c, d] = [points[i][j], points[i + 1][j], points[i][j + 1], points[i + 1][j + 1]];
      agree += u.subVectors(d, a).cross(v.subVectors(c, b)).dot(normals?.[i][j] ?? facing ?? a);
      const k = i * m + j;
      idx.push(k, k + m, k + 1, k + m, k + m + 1, k + 1);
    }
  }
  if (agree < 0) for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
  g.setIndex(idx);
  if (normals) g.setAttribute('normal', new THREE.Float32BufferAttribute(normals.flat().flatMap((p) => p.toArray()), 3));
  else {
    g.computeVertexNormals();
    // Where a surface narrows to a point its triangles have no area, so nothing says which way it faces.
    const got = g.getAttribute('normal');
    for (let i = 0; i < got.count; i++) {
      if (u.fromBufferAttribute(got, i).lengthSq() > 0.5) continue;
      u.copy(facing ?? points[Math.floor(i / m)][i % m]).normalize();
      got.setXYZ(i, u.x, u.y, u.z);
    }
  }
  return g;
}

/** The same part on the driver's right, with its paint from the other half of the sheet. */
export function other(g: THREE.BufferGeometry) {
  const m = mirrorX(g);
  const uv = m.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setX(i, (2 * MIDDLE + 1) / SHEET[0] - uv.getX(i));
  return m;
}
