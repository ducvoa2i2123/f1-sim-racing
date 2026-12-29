import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V2, V3 } from '../../car/frame';
import { indexed, mirrorX, smooth2, turned } from '../../car/geo';
import { TETHER_POST } from '../fit';
import { COLUMNS, fromPlane, onShell, outward, ROWS, toPlane } from './shell';
import { BLACK, other, skin, Surface, type Spot } from './surface';

/** What each part is made of. Every one becomes a single mesh. */
export type Stuff = 'paint' | 'strip' | 'visor' | 'black' | 'cloth' | 'metal';
export type Shapes = Record<Stuff, THREE.BufferGeometry[]>;

const { lerp, clamp, smoothstep } = THREE.MathUtils;
const range = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);
/** Straight-line steps between known points, held level past both ends. */
function steps(x: number, knots: V2[]) {
  if (x <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) if (x <= knots[i][0]) return lerp(knots[i - 1][1], knots[i][1], (x - knots[i - 1][0]) / (knots[i][0] - knots[i - 1][0]));
  return knots[knots.length - 1][1];
}
const raise = ({ p, n }: Spot, height: number) => p.clone().addScaledVector(n, height);

/** The visor stands this far off the shell, which leaves room for its seal. */
const PROUD = 0.0016;
/** The visor laps over the shell this far below and behind the eye opening. */
const LAP = 0.003;

// Places on the sheets, as distance from the middle of the page and distance down it.
/** The outer edge of the sun strip, from the brow to its end. */
const STRIP: V2[] = [[104.8, 43.2], [112.3, 56], [121.9, 71.2], [137, 95], [156.7, 120.3], [176, 144.5], [195, 169], [204.5, 189.5]];
const STRIP_END: V2 = [174.6, 194.6];
const EYE_CORNER: V2 = [177, 214];
const PIVOT: V2 = [196, 200];
/** Two sheets draw the visor as a piece of its own. This is its top edge and its bottom edge. */
const PIECE_TOP: V2[] = [[0, 405.5], [60, 406.5], [124, 410], [138, 395], [150, 378], [170, 375], [185, 388]];
const PIECE_BOTTOM: V2[] = [[0, 498], [32, 498], [48, 502], [100, 490], [140, 471], [165, 456], [185, 388]];
const PIECE_HALF = 184;

/** A patch that follows the shell. `place` gives column, row and height above the shell for shares of the way across and along. */
function patch(shell: Surface, across: number, along: number, place: (s: number, t: number) => V3) {
  const spots = range(across).map((s) => range(along).map((t) => {
    const [c, r, height] = place(s, t);
    const spot = shell.at(c, r);
    return { ...spot, p: raise(spot, height), base: spot.p };
  }));
  return { points: spots.map((l) => l.map((x) => x.p)), page: spots.map((l) => l.map((x) => x.page)), normals: spots.map((l) => l.map((x) => x.n)), base: spots.map((l) => l.map((x) => x.base)) };
}

/** A turned part standing on the shell. Profile points are `[radius, height]`, from the shell up to the middle of its top. */
function stud({ p, n }: Pick<Spot, 'p' | 'n'>, profile: V2[], sides = 28) {
  const g = new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(r, 1e-5), h)), sides);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n)).translate(p.x, p.y, p.z);
  return toCreasedNormals(g, 0.7);
}

/** A round bead along a closed line of points. */
function bead(points: THREE.Vector3[], radius: number, sides = 8) {
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points, true, 'centripetal'), points.length, radius, sides, true);
}

/** Left half of a loop, from the middle of one end to the middle of the other, made whole. */
const whole = (half: THREE.Vector3[]) => [...half, ...half.slice(1, -1).reverse().map((p) => new THREE.Vector3(-p.x, p.y, p.z))];

export function helmetShapes(): Shapes {
  const shell = new Surface();
  const shapes: Shapes = { paint: [], strip: [], visor: [], black: [], cloth: [], metal: [] };
  const pair = (stuff: Stuff, ...parts: THREE.BufferGeometry[]) => shapes[stuff].push(...parts.flatMap((g) => [g, other(g)]));

  // The shell itself.
  const lines = range(COLUMNS).map((c) => range(ROWS).map((r) => shell.at(c * COLUMNS, r * ROWS)));
  pair('paint', skin(lines.map((l) => l.map((x) => x.p)), { normals: lines.map((l) => l.map((x) => x.n)), page: lines.map((l) => l.map((x) => x.page)) }));

  addVisor(shell, shapes, pair);
  addVents(shell, pair);
  addTail(shell, pair);
  addNeck(shell, shapes);

  // Tether posts for the HANS device. They stand straight out to the sides.
  const root = shell.at(...shell.under(new THREE.Vector3(...TETHER_POST))).p.x - 0.001;
  const post = toCreasedNormals(turned([[0.0092, root], [0.0092, root + 0.0014], [0.0084, root + 0.0022], [0.0042, root + 0.0022], [0.0042, 0.1275], [0.0066, 0.1282], [0.0074, 0.1295], [0.0072, 0.1312], [0.0056, 0.1322], [0, 0.1325]],
    [0, TETHER_POST[1], TETHER_POST[2]], 28), 0.6);
  shapes.metal.push(post, mirrorX(post));
  return shapes;
}

function addVisor(shell: Surface, shapes: Shapes, pair: (stuff: Stuff, ...parts: THREE.BufferGeometry[]) => void) {
  const end = shell.onPage(STRIP_END)[0];
  const corner = shell.onPage(EYE_CORNER)[0];

  // The sun strip, from the eye opening up to its outer edge on the sheet. It lies over the shell, as part of the visor.
  const [across, up] = [30, 6];
  const outer = new THREE.CatmullRomCurve3(STRIP.map(([x, y]) => new THREE.Vector3(x, y, 0)), false, 'centripetal').getSpacedPoints(across);
  const strip = range(across).map((s, i) => {
    const [c1, r1] = shell.onPage([outer[i].x, outer[i].y]);
    return range(up).map((t) => shell.at(lerp(s * end, i ? c1 : 0, t), Math.max(0, r1) * t));
  });
  const face = (rows: Spot[][]) => ({ points: rows.map((l) => l.map((x) => raise(x, PROUD))), normals: rows.map((l) => l.map((x) => x.n)), page: rows.map((l) => l.map((x) => x.page)) });
  const { points, ...rest } = face(strip);
  pair('strip', skin(points, rest));
  // The cut edge of the visor, along the top and down the end of the strip.
  const cut = [...strip.map((l) => l[up]), ...strip[across].slice(0, up).reverse()];
  pair('strip', wall(cut, PROUD, -0.0005));

  // The lens. Lines run from the top edge of the opening down to the bottom edge, and meet at its corner.
  const edge = (c: number) => {
    const lap = c <= end ? 0 : LAP * smoothstep(c, end, end + 3);
    const row = shell.at(c, 1).p.distanceTo(shell.at(c, 0).p);
    return shell.at(c, lap / row);
  };
  const [wide, tall] = [34, 16];
  const top = range(wide).map((s) => edge(s * corner));
  const bottom = range(wide).map((s) => edge(lerp(COLUMNS, corner, s)));
  const walked = [0];
  for (let i = 1; i <= wide; i++) walked.push(walked[i - 1] + top[i].p.distanceTo(top[i - 1].p));
  const height = top[0].p.distanceTo(bottom[0].p);
  const lens = top.map((a, i) => {
    const [[u0, v0], [u1, v1]] = [toPlane(a.p), toPlane(bottom[i].p)];
    const x = (walked[i] / walked[wide]) * PIECE_HALF;
    const [y0, y1] = [steps(x, PIECE_TOP), steps(x, PIECE_BOTTOM)];
    return range(tall).map((t): Spot => {
      const p = onShell(fromPlane([lerp(u0, u1, t), lerp(v0, v1, t)]));
      if (!i) p.x = 0;
      return { p, n: outward(p), page: [x, Math.min(y1, y0 + (p.distanceTo(a.p) / height) * (PIECE_BOTTOM[0][1] - PIECE_TOP[0][1]))] };
    });
  });
  const glass = face(lens);
  pair('visor', skin(glass.points, glass));
  pair('black', wall([...top, ...bottom.slice(0, -1).reverse()], PROUD, -0.004));

  // Pivots, just behind the corners of the opening.
  const pivot = shell.at(...shell.onPage(PIVOT));
  pair('black', stud(pivot, [[0.0106, -0.001], [0.0106, 0.0026], [0.0098, 0.0036], [0.0062, 0.0038], [0.0058, 0.0031], [0, 0.0031]], 36));
  pair('metal', stud(pivot, [[0.0036, 0.003], [0.0036, 0.0036], [0.003, 0.004], [0, 0.004]], 6));

  // A post on each side that holds the tear-off films, and the tab of the top film, which sticks out past the edge for the driver to pull.
  const on = (s: number, t: number) => {
    const { p, n } = lens[Math.round(s * wide)][Math.round(t * tall)];
    return { p: p.clone().addScaledVector(n, PROUD), n };
  };
  pair('metal', stud(on(0.8, 0.5), [[0.0034, -0.0005], [0.0034, 0.0014], [0.0026, 0.0021], [0, 0.0022]], 20));
  const [from, to] = [on(0.86, 0.6).p, shell.at(...shell.onPage([196, 238])).p];
  const side = to.clone().sub(from).cross(from).normalize();
  const tab = range(12).map((t) => {
    // Square at the root, with a round end.
    const half = 0.0056 * Math.sqrt(1 - clamp((t - 0.8) / 0.2, 0, 1) ** 2 * 0.95);
    return range(4).map((k) => {
      const p = onShell(from.clone().lerp(to, t).addScaledVector(side, (k * 2 - 1) * half));
      return p.addScaledVector(outward(p), PROUD + 0.0005 + 0.0012 * t * t);
    });
  });
  // Only on the driver's left, and seen from both sides.
  shapes.black.push(skin(tab, { facing: from }), skin(tab, { facing: from.clone().negate() }));

  // The catch that holds the visor shut, on the driver's left. Many of the sheets have one drawn in the same place.
  const [tl, tr, br, bl]: V2[] = [[130, 260], [183, 251], [163, 281], [149, 283]];
  const place = (s: number, t: number, h: number): V3 => {
    const at = [0, 1].map((k) => lerp(lerp(tl[k], tr[k], s), lerp(bl[k], br[k], s), t)) as V2;
    return [...shell.onPage(at), h] as V3;
  };
  const round = (v: number) => Math.min(1, Math.min(v, 1 - v) / 0.1);
  const { points: catchPoints } = patch(shell, 14, 12, (s, t) => place(s, t, 0.0024 * Math.sqrt(Math.min(round(s), round(t))) - 0.0004));
  shapes.black.push(skin(catchPoints));
  shapes.metal.push(stud(shell.at(...shell.onPage([160.5, 265])), [[0.0054, 0.001], [0.0054, 0.0032], [0.0046, 0.0039], [0.0019, 0.0039], [0.0015, 0.0032], [0, 0.0032]], 24));
}

/** The edge of a sheet of material that follows the shell, between two heights above it. */
function wall(line: Spot[], high: number, low: number) {
  const points = line.map((x) => [raise(x, high), raise(x, low)]);
  // Away from the middle of the line, so the outside shows.
  const middle = line.reduce((sum, x) => sum.add(x.p), new THREE.Vector3()).divideScalar(line.length);
  const normals = line.map((x, i) => {
    const along = line[Math.min(i + 1, line.length - 1)].p.clone().sub(line[Math.max(i - 1, 0)].p);
    const out = along.cross(x.n).normalize();
    if (out.dot(x.p.clone().sub(middle)) < 0) out.negate();
    return [out, out];
  });
  return skin(points, { normals, page: points.map((l) => l.map(() => BLACK)) });
}

function addVents(shell: Surface, pair: (stuff: Stuff, ...parts: THREE.BufferGeometry[]) => void) {
  // Two slots in the chin bar, where the sheets have them, each under a small painted hood.
  const slot = patch(shell, 16, 4, (share, t) => {
    // Lines bunch up at the ends, which are round.
    const s = 0.5 - 0.5 * Math.cos(Math.PI * share);
    const round = Math.sqrt(1 - (1 - Math.min(1, Math.min(s, 1 - s) / 0.05)) ** 2);
    const [top, bottom] = [289.5, lerp(302, 295.5, s)];
    return [...shell.onPage([lerp(27.5, 69, s), (top + bottom) / 2 + (bottom - top) * (t - 0.5) * round]), 0.0005];
  });
  pair('black', skin(slot.points));
  const hood = patch(shell, 20, 6, (s, t) => {
    const fade = smoothstep(Math.min(s, 1 - s), 0, 0.3);
    return [...shell.onPage([lerp(21, 76, s), 281.5 + 9 * t]), 0.0027 * fade * smoothstep(t, 0, 1)];
  });
  pair('paint', skin(hood.points, { page: hood.page }));
  pair('black', under(hood, 6));

  // Two low air scoops on the crown. The front of each is a dark mouth, and the rest carries the paint of the shell below.
  const lipAt = 0.13;
  const scoop = (from: number, to: number, along: number) => patch(shell, 24, along, (share, t) => {
    // Closer together towards the sides, where the scoop curves down to the shell.
    const s = 0.5 - 0.5 * Math.cos(Math.PI * share);
    // The mouth is an almond, closed at both ends.
    const v = from ? lerp(from, to, t) : lerp(to - to * Math.sin(Math.PI * s) ** 0.7, to, t);
    // The mouth bows forward in the middle.
    const bow = 0.8 * Math.sin(Math.PI * s);
    const width = Math.sin(Math.PI * clamp(s, 0, 1)) ** 0.5;
    const height = from ? 1 - smoothstep(v, lipAt * 1.4, 1) : t;
    return [lerp(3.5, 6.2, s) - 0.5 * v, lerp(8.4, 14.6, v) - bow * (1 - v), 0.005 * width * height - 0.0002];
  });
  const top = scoop(lipAt, 1, 14);
  pair('paint', skin(top.points, { page: top.page }));
  pair('black', skin(scoop(0, lipAt, 3).points));
}

/** Closes the drop from the last line of a raised patch to the shell. */
function under({ points, base }: ReturnType<typeof patch>, row: number) {
  return skin([points.map((l) => l[row]), base.map((l) => l[row])], { facing: base[0][row].clone().sub(base[0][row - 1]) });
}

/** The lip across the back of the crown, which bends forward and fades out round the sides. */
function addTail(shell: Surface, pair: (stuff: Stuff, ...parts: THREE.BufferGeometry[]) => void) {
  const trailing = smooth2([[0, 27.6], [1.5, 27.5], [2.6, 27], [3.5, 25.8], [4.3, 23.8], [5, 21.2]], 8);
  const lip = patch(shell, 40, 10, (s, t) => {
    const c = 5 * s;
    const end = steps(c, trailing);
    const fade = 1 - smoothstep(s, 0.45, 1);
    return [c, lerp(end - lerp(9, 4, s), end, t), 0.0078 * fade * t ** 2.2];
  });
  pair('paint', skin(lip.points, { page: lip.page }));
  pair('black', under(lip, 10));
}

/** Rubber round the bottom edge, and the padded collar inside it. */
function addNeck(shell: Surface, shapes: Shapes) {
  const rim = range(48).map((s) => shell.at(s * COLUMNS, ROWS));
  shapes.black.push(bead(whole(rim.map(({ p, n }) => p.clone().addScaledVector(n, -0.0012))), 0.0024));

  // Each line runs in from the edge, over a soft roll, and up inside round the neck.
  const line = ({ p }: Spot) => {
    const around = Math.atan2(p.x, p.z + 0.03);
    const hole = new THREE.Vector3(Math.sin(around) * 0.066, -0.1, -0.052 + Math.cos(around) * 0.068);
    const [ex, ez] = [p.x * 0.985, p.z * 0.985];
    // Share of the way in, and height above a straight line across.
    const roll: V2[] = [[0, 0.004], [0.1, -0.0012], [0.3, -0.0008], [0.5, 0.0008], [0.62, 0.0002], [0.8, -0.0016], [0.93, 0], [1, 0.006], [1.02, 0.014], [1.03, 0.03]];
    // The hole is level with the back of the shell, and the collar dips to meet the chin.
    const level = Math.max(p.y, -0.1235);
    return roll.map(([s, lift]) => new THREE.Vector3(lerp(ex, hole.x, s), lerp(level, -0.1165, clamp(s, 0, 1)) + lift, lerp(ez, hole.z, s)));
  };
  const half = range(48).map((s) => line(shell.at(s * COLUMNS, ROWS)));
  const collar = skin(half, { facing: new THREE.Vector3(0, -1, 0) });
  shapes.cloth.push(collar, mirrorX(collar));
  // A dark lid above the neck, so there is no way to see up inside.
  const lid = new THREE.CircleGeometry(0.08, 32).rotateX(Math.PI / 2).translate(0, -0.088, -0.052);
  shapes.cloth.push(lid);
}

/** Welds all the shapes of one kind together. */
export function weld(list: THREE.BufferGeometry[]) {
  return mergeGeometries(list.map((g) => {
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name);
    g.clearGroups();
    return indexed(g);
  }));
}
