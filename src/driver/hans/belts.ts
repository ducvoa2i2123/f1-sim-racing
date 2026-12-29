import * as THREE from 'three';
import type { V2 } from '../../car/frame';
import { mirrorX } from '../../car/geo';
import { adjuster, buckle, seatMatrix, tongue, type Seat } from './fittings';
import { sheet, strap, type Grid } from './sheet';
import { BELT, beltLine, type Shell } from './shell';
import { read, type Trunk } from './surface';

const { degToRad, smoothstep } = THREE.MathUtils;

/** Half the thickness of the webbing. */
export const HALF = 0.0011;
/** Where the shoulder belts go through the seat, as `[y, z]`. */
const ANCHOR: V2 = [0.58, 0.13];
/** The buckle's place on the belly: distance down the spine from the neck, and height above the overalls. */
const BUCKLE: V2 = [0.4, 0.0085];

/** Length of one repeat of the webbing's picture, in metres. */
const REPEAT = 0.024;

/** A strap of webbing. The picture has plain weave in its left half and a sewn cross in its right half. */
export function webbing(grid: Grid, { sewn = false, thick = HALF, sides = 2 } = {}) {
  const { geometry } = sheet(grid, () => thick, () => thick, { edge: sides, caps: true });
  const uv = geometry.getAttribute('uv');
  const width = grid[0][0].distanceTo(grid[0][grid[0].length - 1]);
  const length = uv.getX(uv.count - 1);
  for (let i = 0; i < uv.count; i++) {
    const across = THREE.MathUtils.clamp(uv.getY(i) / width, 0.012, 0.988);
    // A sewn piece shows the cross once.
    uv.setXY(i, (across + (sewn ? 1 : 0)) / 2, uv.getX(i) / (sewn ? length : REPEAT));
  }
  return geometry;
}

export interface Belts {
  webbing: THREE.BufferGeometry[];
  metal: THREE.BufferGeometry[];
  plastic: THREE.BufferGeometry[];
}

/** The six-point harness: two belts over the shoulders, two across the lap and two between the legs. */
export function buildBelts(body: Trunk, shell: Shell): Belts {
  const out: Belts = { webbing: [], metal: [], plastic: [] };
  const both = (kind: keyof Belts, ...shapes: THREE.BufferGeometry[]) => out[kind].push(...shapes.flatMap((g) => [g, mirrorX(g)]));

  const centre = body.round(0, BUCKLE[0], 1, BUCKLE[1]);
  const face = centre.clone().sub(body.round(0, BUCKLE[0], 1)).normalize();
  const middle: Seat = { at: centre, along: new THREE.Vector3(1, 0, 0), out: face };
  const parts = buckle();
  for (const kind of ['plastic', 'metal'] as const) out[kind].push(...parts[kind].map((g) => g.applyMatrix4(seatMatrix(middle))));

  const [grip, wide] = [adjuster(BELT), tongue(BELT)];
  const adjust = (at: Seat) => both('metal', ...grip.map((g) => g.clone().applyMatrix4(seatMatrix(at))));
  /** Belts run away from the buckle, so their first row is where the tongue holds them. */
  const fasten = (grid: Grid, width: number) => {
    const end = seat(grid, 0);
    const along = end.at.clone().sub(centre).normalize();
    both('metal', (width === BELT ? wide.clone() : tongue(width)).applyMatrix4(seatMatrix({ at: end.at.clone().addScaledVector(along, -0.031), along, out: end.out })));
    // The end is folded back round the bar and sewn down.
    both('webbing', webbing(raise(grid.slice(0, 5), HALF * 1.9), { sewn: true, thick: HALF * 0.9 }));
  };

  const over = shoulderBelt(body, shell).reverse();
  // Turned round, the strap would face the body.
  for (const row of over) row.reverse();
  both('webbing', webbing(over));
  fasten(over, BELT);
  const from = seat(over, over.findIndex((row) => row[2].z < 0.553));
  adjust(from);
  // The loose end hangs from the adjuster, over the belly, with a sewn tab to pull.
  const tail = draped([from.at.clone().addScaledVector(from.out, 0.004), body.round(0.094, 0.318, 0.1, 0.0045), body.round(0.102, 0.345, 0.1, 0.0025), body.round(0.105, 0.372, 0.1, 0.003)], body.facing, BELT * 0.94, 5);
  both('webbing', webbing(tail), webbing(raise(tail.slice(-5), HALF * 1.8), { sewn: true, thick: HALF * 0.9 }));

  // Round the hips, by angle from straight ahead and distance down the spine.
  const lap = [[17, 0.4015], [30, 0.406], [48, 0.417], [66, 0.434], [84, 0.455], [104, 0.476]].map(([a, down]) => body.round(Math.sin(degToRad(a)) * 1.5, down, Math.cos(degToRad(a)), 0.0035));
  const hips = draped(lap, body.facing, BELT, 5);
  both('webbing', webbing(hips));
  fasten(hips, BELT);
  adjust(seat(hips, 11));

  const legs = draped([body.round(0.0185, 0.454, 0.1, 0.003), body.round(0.02, 0.485, 0.1, 0.003), body.round(0.021, 0.512, 0.1, 0.002), new THREE.Vector3(0.022, 0.345, 0.713), new THREE.Vector3(0.022, 0.312, 0.7)], () => face, 0.034, 5);
  both('webbing', webbing(legs));
  fasten(legs, 0.034);
  return out;
}

/** A strap through points, smoothed, square to the way `faces` says is out. */
function draped(points: THREE.Vector3[], faces: (p: THREE.Vector3) => THREE.Vector3, width: number, per: number) {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const path = curve.getSpacedPoints((points.length - 1) * per);
  return strap(path, path.map(faces), width);
}

/** The same strap, a little further out. */
function raise(grid: Grid, by: number): Grid {
  return grid.map((row, i) => {
    const { out } = seat(grid, i);
    return row.map((p) => p.clone().addScaledVector(out, by));
  });
}

/** The middle of a strap at one of its rows, with the way it runs and the way it faces. */
export function seat(grid: Grid, i: number): Seat {
  const mid = grid[0].length >> 1;
  const along = grid[Math.min(grid.length - 1, i + 1)][mid].clone().sub(grid[Math.max(0, i - 1)][mid]).normalize();
  const across = grid[i][grid[i].length - 1].clone().sub(grid[i][0]);
  return { at: grid[i][mid].clone(), along, out: along.clone().cross(across).normalize() };
}

/**
 * The left shoulder belt, from the seat over the yoke and down to the buckle. It
 * is pulled tight, so seen from the side it is the shortest way round everything
 * underneath, like a string round a set of pegs.
 */
function shoulderBelt(body: Trunk, { shell: { top }, centre }: Shell): Grid {
  const rows = top.slice(centre);
  const end = 0.603;

  /** The tight line over yoke and body, as `[z, y]`, for a thread that is `x(z)` from the middle of the car. */
  const thread = (x: (z: number) => number) => {
    const pegs: V2[] = [[ANCHOR[1], ANCHOR[0]]];
    for (const row of rows) {
      for (let j = 1; j < row.length; j++) {
        const [a, b] = [row[j - 1], row[j]];
        const [u, v] = [a.x - x(a.z), b.x - x(b.z)];
        if (u > 0 || v <= 0 || a.y > 0.72) continue;
        const t = u / (u - v);
        const z = a.z + (b.z - a.z) * t;
        // A little higher at the back, where it bends down, because rounding off the bend lowers it again.
        pegs.push([z, a.y + (b.y - a.y) * t + HALF + 0.0025 * (1 - smoothstep(z, 0.24, 0.28))]);
        break;
      }
      // Round the edge at the back of the yoke.
      const last = row[row.length - 1];
      if (last.z < 0.25 && Math.abs(last.x - x(last.z)) < 0.012) pegs.push([last.z - 0.005, last.y]);
    }
    // From where the yoke ends the view is along the belly, so the steps have to be small.
    let z = 0.36;
    for (let a = 70; a > -26; a -= a > 0 ? 5 : 1.5) {
      z = body.over(x(z), a, 0.003).z;
      const p = body.over(x(z), a, 0.003);
      pegs.push([p.z, p.y]);
    }
    pegs.sort((a, b) => a[0] - b[0]);
    const line: V2[] = [];
    for (const p of pegs) {
      while (line.length > 1) {
        const [a, b] = [line[line.length - 2], line[line.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) < 0) break;
        line.pop();
      }
      line.push(p);
    }
    return line;
  };

  // Even steps along the middle thread.
  const main = thread(beltLine);
  const fine = Array.from({ length: 401 }, (_, i): V2 => {
    const z = ANCHOR[1] + ((end - ANCHOR[1]) * i) / 400;
    return [z, read(main, z)];
  });
  const walked = [0];
  for (let i = 1; i < fine.length; i++) walked[i] = walked[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1], beltLine(fine[i][0]) - beltLine(fine[i - 1][0]));
  const count = 58;
  let at = 0;
  const steps = Array.from({ length: count + 1 }, (_, k) => {
    while (at < fine.length - 1 && walked[at] < (walked[400] * k) / count) at++;
    const [i0, i1] = [Math.max(0, at - 6), Math.min(400, at + 6)];
    const run = Math.hypot(fine[i1][0] - fine[i0][0], fine[i1][1] - fine[i0][1]);
    // Its sideways lean, and how much z changes for a step along it.
    return { z: fine[at][0], lean: Math.atan2(beltLine(fine[i1][0]) - beltLine(fine[i0][0]), run), slope: (fine[i1][0] - fine[i0][0]) / run };
  });

  const threads = [-0.5, -0.25, 0, 0.25, 0.5].map((share) => {
    const path = steps.map(({ z, lean, slope }): V2 => [z - share * BELT * Math.sin(lean) * slope, beltLine(z) + share * BELT * Math.cos(lean)]);
    const line = share === 0 ? main : thread((z) => read(path, z));
    return path.map(([z, across]) => new THREE.Vector3(across, read(line, z), z));
  });
  const grid = steps.map((_, i) => threads.map((t) => t[i]));
  // Webbing is too stiff to turn a sharp corner.
  for (let pass = 0; pass < 3; pass++) {
    const before = grid.map((row) => row.map((p) => p.clone()));
    for (let i = 1; i < grid.length - 1; i++) grid[i].forEach((p, j) => p.multiplyScalar(2).add(before[i - 1][j]).add(before[i + 1][j]).multiplyScalar(0.25));
  }
  return grid;
}
