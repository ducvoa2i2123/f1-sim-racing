import * as THREE from 'three';

/** Points in rows and columns. The outside of the sheet is where rows cross columns by the right-hand rule. */
export type Grid = THREE.Vector3[][];
/** Something that varies over a grid, by row and column. */
type Over = (i: number, j: number) => number;

/** An opening through a sheet. Its place and size are in rows and columns of the grid. */
export interface Slot {
  row: number;
  column: number;
  /** How many rows and columns either side are laid again to make room for it. */
  rows: number;
  columns: number;
  /** Its edge, as an offset in rows and columns, for a direction in radians. */
  edge(turn: number): [number, number];
}

interface SheetOptions {
  /** Steps round each edge. */
  edge?: number;
  /** Closes the two ends. Not needed where a sheet narrows to a point. */
  caps?: boolean;
  slots?: Slot[];
  /** Shades from the grid instead of the triangles, for a large curved surface. */
  fine?: boolean;
  /** Where in each row the texture's middle line is, in metres from the first column. */
  line?: (i: number) => number;
}

export interface Sheet {
  geometry: THREE.BufferGeometry;
  /** Which way is out, at every point of the grid. */
  normals: Grid;
  top: Grid;
  under: Grid;
  /** The two edges of each slot, outside and inside. */
  rims: [THREE.Vector3[], THREE.Vector3[]][];
}

/** Which way a grid of points faces. Rows that have shrunk to a point take the answer of the row beside them. */
export function facing(grid: Grid): Grid {
  const [a, b] = [new THREE.Vector3(), new THREE.Vector3()];
  const last = grid.length - 1;
  const n = grid.map((row, i) => row.map((_, j) => {
    a.subVectors(grid[Math.min(last, i + 1)][j], grid[Math.max(0, i - 1)][j]);
    b.subVectors(row[Math.min(row.length - 1, j + 1)], row[Math.max(0, j - 1)]);
    return new THREE.Vector3().crossVectors(a, b);
  }));
  const flat = (i: number) => n[i].some((v) => v.lengthSq() < 1e-18);
  const middle = last >> 1;
  for (let i = middle + 1; i <= last; i++) if (flat(i)) n[i].forEach((v, j) => v.copy(n[i - 1][j]));
  for (let i = middle - 1; i >= 0; i--) if (flat(i)) n[i].forEach((v, j) => v.copy(n[i + 1][j]));
  for (const row of n) for (const v of row) v.normalize();
  return n;
}

/** A point between the points of a grid. */
export function between(grid: Grid, i: number, j: number) {
  const r = Math.min(grid.length - 2, Math.max(0, Math.floor(i)));
  const c = Math.min(grid[0].length - 2, Math.max(0, Math.floor(j)));
  const across = (row: THREE.Vector3[]) => row[c].clone().lerp(row[c + 1], j - c);
  return across(grid[r]).lerp(across(grid[r + 1]), i - r);
}

/**
 * Gives a grid of points a thickness, with rounded edges. This makes the shell,
 * its padding and the belts. Texture coordinates are metres along and across.
 */
export function sheet(grid: Grid, up: Over, down: Over, { edge = 4, caps = false, slots = [], fine = false, line = () => 0 }: SheetOptions = {}): Sheet {
  const normals = facing(grid);
  const columns = grid[0].length;
  const mid = columns >> 1;
  const top = grid.map((row, i) => row.map((p, j) => p.clone().addScaledVector(normals[i][j], up(i, j))));
  const under = grid.map((row, i) => row.map((p, j) => p.clone().addScaledVector(normals[i][j], -down(i, j))));

  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const put = (p: THREE.Vector3, u: number, v: number) => {
    pos.push(p.x, p.y, p.z);
    uv.push(u, v);
    return pos.length / 3 - 1;
  };

  // Each row becomes a loop: across the top, round one edge, back underneath and round the other.
  const m = 2 * columns + 2 * (edge - 1);
  const [out, spot] = [new THREE.Vector3(), new THREE.Vector3()];
  const along = [0];
  for (let i = 1; i < grid.length; i++) along[i] = along[i - 1] + grid[i][mid].distanceTo(grid[i - 1][mid]);
  const across = grid.map((row, i) => {
    const w = [-line(i)];
    for (let j = 1; j < columns; j++) w[j] = w[j - 1] + row[j].distanceTo(row[j - 1]);
    return w;
  });
  grid.forEach((row, i) => {
    const round = (j: number, inner: number, way: 1 | -1) => {
      const n = normals[i][j];
      const half = top[i][j].distanceTo(under[i][j]) / 2;
      // Square to the edge, which rows may cross at a slant.
      out.subVectors(grid[Math.min(grid.length - 1, i + 1)][j], grid[Math.max(0, i - 1)][j]).cross(n);
      const outer = spot.subVectors(row[j], row[inner]);
      // Where a sheet ends in a point, both edges meet there and face the way it was going.
      if (outer.lengthSq() < 1e-12) outer.subVectors(row[j], grid[i ? i - 1 : 1][mid]);
      if (out.dot(outer) < 0) out.negate();
      out.normalize();
      for (let k = 1; k < edge; k++) {
        const t = (k / edge) * Math.PI;
        spot.lerpVectors(top[i][j], under[i][j], 0.5).addScaledVector(n, half * Math.cos(t) * way).addScaledVector(out, half * Math.sin(t));
        put(spot, along[i], across[i][j] + half * Math.sin(t) * way);
      }
    };
    for (let j = 0; j < columns; j++) put(top[i][j], along[i], across[i][j]);
    round(columns - 1, columns - 2, 1);
    for (let j = columns - 1; j >= 0; j--) put(under[i][j], along[i], across[i][j]);
    round(0, 1, -1);
  });
  /** Where the underside starts in each loop. It runs backwards from there. */
  const turn = columns + edge - 1;

  const opened = (i: number, j: number) => slots.some((s) => i >= s.row - s.rows && i < s.row + s.rows && j >= s.column - s.columns && j < s.column + s.columns);
  for (let i = 0; i < grid.length - 1; i++) {
    for (let k = 0; k < m; k++) {
      const column = k < columns - 1 ? k : k >= turn && k < turn + columns - 1 ? turn + columns - 2 - k : -1;
      if (column >= 0 && opened(i, column)) continue;
      const [a, b] = [i * m + k, i * m + ((k + 1) % m)];
      idx.push(a, a + m, b, b, a + m, b + m);
    }
  }

  const rims = slots.map((s) => {
    // Once round the gap left in the grid, then rings of new points closing in on the slot.
    const gap: [number, number][] = [];
    for (let j = -s.columns; j < s.columns; j++) gap.push([-s.rows, j]);
    for (let i = -s.rows; i < s.rows; i++) gap.push([i, s.columns]);
    for (let j = s.columns; j > -s.columns; j--) gap.push([s.rows, j]);
    for (let i = s.rows; i > -s.rows; i--) gap.push([i, -s.columns]);
    const goal = gap.map(([i, j]) => s.edge(Math.atan2(j / s.columns, i / s.rows)));
    const n = gap.length;
    const close = (points: Grid, first: number[], flip: boolean) => {
      let ring = first;
      for (const t of [0.4, 0.75, 0.93, 1]) {
        const next = gap.map(([i, j], k) => {
          const [r, c] = [s.row + i + (goal[k][0] - i) * t, s.column + j + (goal[k][1] - j) * t];
          const [r0, c0] = [Math.floor(r), Math.floor(c)];
          const cloth = [r0, r0 + 1].map((q) => THREE.MathUtils.lerp(across[q][c0], across[q][c0 + 1], c - c0));
          return put(between(points, r, c), THREE.MathUtils.lerp(along[r0], along[r0 + 1], r - r0), THREE.MathUtils.lerp(cloth[0], cloth[1], r - r0));
        });
        for (let k = 0; k < n; k++) {
          const l = (k + 1) % n;
          if (flip) idx.push(ring[k], ring[l], next[k], ring[l], next[l], next[k]);
          else idx.push(ring[k], next[k], ring[l], ring[l], next[k], next[l]);
        }
        ring = next;
      }
      return ring.map((k) => new THREE.Vector3().fromArray(pos, k * 3));
    };
    const front = close(top, gap.map(([i, j]) => (s.row + i) * m + s.column + j), false);
    const back = close(under, gap.map(([i, j]) => (s.row + i) * m + turn + columns - 1 - s.column - j), true);
    // The walls in between are left open, because a lining covers them.
    return [front, back] as [THREE.Vector3[], THREE.Vector3[]];
  });

  if (caps) {
    for (const [i, flip] of [[0, false], [grid.length - 1, true]] as const) {
      const c = put(spot.lerpVectors(top[i][mid], under[i][mid], 0.5), along[i], across[i][mid]);
      const ring = Array.from({ length: m }, (_, k) => put(spot.fromArray(pos, (i * m + k) * 3), along[i], uv[(i * m + k) * 2 + 1]));
      for (let k = 0; k < m; k++) idx.push(c, ...(flip ? [ring[(k + 1) % m], ring[k]] : [ring[k], ring[(k + 1) % m]]));
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();
  if (fine) {
    // Where rows run close together at a slant, averaging the triangles leaves streaks. The grid itself knows better.
    const n = geometry.getAttribute('normal').array;
    const [over, beneath] = [facing(top), facing(under)];
    grid.forEach((row, i) => row.forEach((_, j) => {
      over[i][j].toArray(n, (i * m + j) * 3);
      beneath[i][j].negate().toArray(n, (i * m + turn + columns - 1 - j) * 3);
    }));
  }
  return { geometry, normals, top, under, rims };
}

/** Lays a strap along a path. `faces` says which way is out at each point of it. */
export function strap(path: THREE.Vector3[], faces: THREE.Vector3[], width: number, columns = 5): Grid {
  const [along, across] = [new THREE.Vector3(), new THREE.Vector3()];
  return path.map((p, i) => {
    along.subVectors(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]);
    across.crossVectors(faces[i], along).normalize();
    return Array.from({ length: columns }, (_, j) => p.clone().addScaledVector(across, (j / (columns - 1) - 0.5) * width));
  });
}
