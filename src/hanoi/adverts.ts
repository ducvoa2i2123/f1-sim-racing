import * as THREE from 'three';
import { foamAt } from './barriers';
import { ASPECT, boardTexture, layerOf, shown } from './brands';
import { along, LEFT, RIGHT, SIDES, sign, type Layout, type Side } from './layout';
import { dice, Shape, still, type Flat, type V3 } from './shapes';

/** Height of a board on the wall, and how far its foot is off the ground. */
const TALL = 0.88;
const FOOT = 0.07;
const LONG = TALL * ASPECT;
/** The taller row that hangs on the fence. */
const BANNER = { foot: 1.06, tall: 1.05 };
/** Metres before each big stop that carry the most boards. */
const BRAKING = 230;
/** Bridges over the road: metres from the start line, and the brands facing up and down the lap. */
const BRIDGES: { at: number; brand: string; back: string }[] = [
  { at: 1050, brand: 'heineken', back: 'vinfast' },
  { at: 2640, brand: 'vinfast', back: 'vietnamairlines' },
  { at: 3090, brand: 'dhl', back: 'viettel' },
];

/** Elsewhere, over the straights that are long enough, clear of where the wings open and of braking. */
function bridgesOf({ circuit, home, track }: Layout) {
  if (home) return BRIDGES;
  const brands = ['heineken', 'dhl', 'aramco', 'qatar', 'lenovo', 'msc'];
  const length = (z: { from: number; to: number }) => (z.to - z.from + track.length) % track.length;
  return circuit.straights.filter((z) => length(z) > 480 && z.from < z.to).slice(0, 3).map((z, k) => ({ at: z.from + length(z) * 0.45, brand: brands[k * 2], back: brands[k * 2 + 1] }));
}

/** Sponsors' boards all round the circuit, on the walls, the fences, the stands and three bridges. */
export function addAdverts(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture) {
  const paper = boardMaterial();
  const vinyl = paper.material;
  const pieces = new Map<string, Shape>();
  const piece = (x: number, z: number) => {
    const key = `${Math.floor(x / 300)},${Math.floor(z / 300)}`;
    let shape = pieces.get(key);
    if (!shape) pieces.set(key, (shape = new Shape(1)));
    return shape;
  };
  addWallBoards(piece, layout);
  addBanners(piece, layout);
  addStandFronts(piece, layout);
  addBridges(parent, piece, layout);
  addPainted(parent, layout, grain, paper.boards);
  for (const shape of pieces.values()) parent.add(still(new THREE.Mesh(shape.geometry(), vinyl), { cast: true }));
  /** Shows more of the same pictures somewhere else, such as on a big screen. */
  return (shape: Shape) => void parent.add(still(new THREE.Mesh(shape.geometry(), vinyl)));
}

/** Deals out brands in a fixed order: often for the big sponsors, and never the same one twice running. */
function deck(seed: number) {
  const random = dice(seed);
  let cards: string[] = [];
  let last = '';
  let turn = 0;
  return () => {
    if (!cards.length) cards = shown().flatMap((b) => Array.from({ length: b.share }, () => b.id)).sort(() => random() - 0.5);
    let k = cards.findIndex((id) => id !== last);
    if (k < 0) k = 0;
    [last] = cards.splice(k, 1);
    return layerOf(last, turn++);
  };
}

type Piece = (x: number, z: number) => Shape;
/** A flat path a row of boards follows, with the length along it at every point. */
interface Rail {
  points: Flat[];
  at: number[];
  /** Height of the ground at each point, where it is not level. */
  up?: number[];
}

/** The line of a wall's face from sample `from` to sample `to`, `out` metres outside its foot. */
function rail(layout: Layout, side: Side, from: number, to: number, reach: (i: number) => number, out: number): Rail {
  const points: Flat[] = [];
  const at = [0];
  const up: number[] = [];
  for (let i = from; i <= to; i++) {
    const p = layout.point(i, (reach(((i % layout.n) + layout.n) % layout.n) + out) * sign(side));
    up.push(layout.lift[((i % layout.n) + layout.n) % layout.n]);
    if (points.length) at.push(at[at.length - 1] + Math.hypot(p[0] - points[points.length - 1][0], p[1] - points[points.length - 1][1]));
    points.push(p);
  }
  return { points, at, up };
}

/**
 * Hangs one board along a rail, bending it round corners without stretching it.
 * Boards read from left to right for someone on the road, whichever side they are on.
 */
function hang(piece: Piece, path: Rail, from: number, long: number, foot: number, tall: number, layer: number, side: Side, lean = 0) {
  const { points, at, up } = path;
  const place = (d: number): V3 => {
    let k = 0;
    while (k < at.length - 2 && at[k + 1] < d) k++;
    const t = (d - at[k]) / (at[k + 1] - at[k]);
    return [points[k][0] + (points[k + 1][0] - points[k][0]) * t, points[k][1] + (points[k + 1][1] - points[k][1]) * t, up ? up[k] + (up[k + 1] - up[k]) * t : 0];
  };
  const cuts = [from, ...at.filter((d) => d > from + 0.05 && d < from + long - 0.05), from + long];
  const [startX, startZ] = place(from);
  const shape = piece(startX, startZ);
  for (let k = 0; k < cuts.length - 1; k++) {
    const [p, q] = [place(cuts[k]), place(cuts[k + 1])];
    const [u, v] = [(cuts[k] - from) / long, (cuts[k + 1] - from) / long];
    // The wall leans back a little, so the top of the board has to as well.
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const [ox, oz] = [((q[1] - p[1]) / l) * lean * sign(side), (-(q[0] - p[0]) / l) * lean * sign(side)];
    const [a, b]: V3[] = [[p[0], p[2] + foot, p[1]], [q[0], q[2] + foot, q[1]]];
    const [c, d]: V3[] = [[q[0] + ox, q[2] + foot + tall, q[1] + oz], [p[0] + ox, p[2] + foot + tall, p[1] + oz]];
    if (side === LEFT) shape.quad(a, b, c, d, [u, 0, v, 1], [layer]);
    else shape.quad(b, a, d, c, [1 - v, 0, 1 - u, 1], [layer]);
  }
}

/** Whether sample `i` is on the way into a big stop, or on the start straight. */
function busy(layout: Layout, i: number) {
  const start = layout.along(i, 0);
  if (start > -336 && start < 200) return true;
  return layout.circuit.stops.some((k) => {
    const d = layout.along(i, layout.turns[k].at);
    return d > -BRAKING && d < 40;
  });
}

/** Splits one side of the road into runs of samples where a test holds. */
function runs(layout: Layout, ok: (i: number) => boolean) {
  const out: [number, number][] = [];
  let start = -1;
  for (let i = 0; i <= layout.n; i++) {
    const on = i < layout.n && ok(i);
    if (on && start < 0) start = i;
    if (!on && start >= 0) {
      out.push([start, i]);
      start = -1;
    }
  }
  return out;
}

/** Boards on the faces of the concrete walls, a few of one brand and then a few of the next. */
function addWallBoards(piece: Piece, layout: Layout) {
  const { pit, step } = layout;
  for (const side of SIDES) {
    const random = dice(300 + side);
    const deal = deck(500 + side);
    const face = (from: number, to: number, reach: (i: number) => number) => {
      const path = rail(layout, side, from, to, reach, -0.014);
      const end = path.at[path.at.length - 1];
      let d = 0.3;
      while (d + LONG < end) {
        const i = from + Math.floor((d / end) * (to - from));
        const many = 4 + Math.floor(random() * 5);
        // Bare concrete now and then, but not where the cameras linger.
        if (!busy(layout, i % layout.n) && random() < 0.34) {
          d += 14 + random() * 34;
          continue;
        }
        const layer = deal();
        for (let k = 0; k < many && d + LONG < end; k++, d += LONG + 0.03) hang(piece, path, d, LONG, FOOT, TALL, layer, side, 0.043);
        d += 0.4;
      }
    };
    const open = (i: number) => !foamAt(layout, side, i) && !layout.atGarages(i, side) && !layout.atGarages(i + 1, side) && !layout.crossed(i, side);
    for (const [from, to] of runs(layout, open)) face(from, to, (i) => layout.reach[side][i]);
    if (side === pit.side) face(Math.round(pit.wallFrom / step) + 1, Math.round(pit.wallTo / step) - 1, () => pit.wall);
  }
}

/** A taller row on the fence at the big stops and in front of the stands. It leaves gaps for the marker boards. */
function addBanners(piece: Piece, layout: Layout) {
  const { step } = layout;
  const long = BANNER.tall * ASPECT;
  const marks = layout.snags.flatMap((s) => (s.board ? [s.board] : []));
  const seated = SIDES.map(() => new Uint8Array(layout.n));
  for (const stand of layout.stands) {
    for (let k = 0; k <= 80; k++) {
      const [x, z] = along(stand.front, k / 80);
      const { i, left } = layout.nearest(x, z);
      if (i < 0) continue;
      for (let j = -2; j <= 2; j++) seated[left > 0 ? LEFT : RIGHT][(i + j + layout.n) % layout.n] = 1;
    }
  }
  for (const side of SIDES) {
    const deal = deck(700 + side);
    const wanted = (i: number) => {
      if (layout.atGarages(i, side) || layout.atGarages(i + 1, side) || layout.atPits(i, side) || layout.crossed(i, side) || !layout.fenced(i, side)) return false;
      if (marks.some((m) => m.side === side && Math.abs(layout.along(i, m.i * step)) < 5)) return false;
      const stop = layout.circuit.stops.some((k) => {
        const d = layout.along(i, layout.turns[k].at);
        // Outside the bend, where cars and cameras are looking.
        return Math.sign(layout.turns[k].bend) !== sign(side) && d > -120 && d < 46;
      });
      return stop || seated[side][i] === 1;
    };
    for (const [from, to] of runs(layout, wanted)) {
      const path = rail(layout, side, from, to, (i) => layout.reach[side][i], 0.22);
      const end = path.at[path.at.length - 1];
      let layer = deal();
      let k = 0;
      for (let d = 0.2; d + long < end; d += long + 0.06) {
        if (k++ % 4 === 3) layer = deal();
        hang(piece, path, d, long, BANNER.foot, BANNER.tall, layer, side);
      }
    }
  }
}

/** One long row across the foot of each grandstand. */
function addStandFronts(piece: Piece, layout: Layout) {
  const tall = 1.75;
  const deal = deck(900);
  for (const stand of layout.stands) {
    const points = Array.from({ length: 41 }, (_, k) => {
      const [f, b] = [along(stand.front, k / 40), along(stand.back, k / 40)];
      const l = Math.hypot(b[0] - f[0], b[1] - f[1]);
      return [f[0] - ((b[0] - f[0]) / l) * 0.1, f[1] - ((b[1] - f[1]) / l) * 0.1] as Flat;
    });
    // Someone facing the stand should have its left end on their left.
    const back = along(stand.back, 0);
    const [p, q] = [points[0], points[40]];
    const side = (q[0] - p[0]) * (back[1] - p[1]) - (q[1] - p[1]) * (back[0] - p[0]) < 0 ? LEFT : RIGHT;
    const at = [0];
    for (let k = 1; k <= 40; k++) at.push(at[k - 1] + Math.hypot(points[k][0] - points[k - 1][0], points[k][1] - points[k - 1][1]));
    let layer = deal();
    let k = 0;
    for (let d = 0.4; d + tall * ASPECT < at[40]; d += tall * ASPECT + 0.15) {
      if (k++ % 3 === 2) layer = deal();
      hang(piece, { points, at }, d, tall * ASPECT, 0.5, tall, layer, side);
    }
  }
}

/** Footbridges that carry a big board each way. Fixed cameras keep clear of them. */
function addBridges(parent: THREE.Object3D, piece: Piece, layout: Layout) {
  const frame = new Shape();
  const tall = 2.5;
  for (const { at, brand, back } of bridgesOf(layout)) {
    const i = Math.round(at / layout.step);
    const h = layout.heading[i];
    const [l, r] = [layout.reach[LEFT][i] + 1.5, -layout.reach[RIGHT][i] - 1.5];
    const spot = (left: number, y: number, on: number): V3 => {
      const [x, z] = layout.point(i, left);
      return [x + Math.sin(h) * on, y, z + Math.cos(h) * on];
    };
    const middle = (l + r) / 2;
    frame.tint = [0.5, 0.51, 0.52];
    frame.box(...spot(middle, 6.3, 0), l - r + 1.6, 0.35, 2.7, h);
    frame.tint = [0.2, 0.21, 0.23];
    for (const left of [l, r]) {
      for (const on of [-1.1, 1.1]) frame.bar(spot(left, 0, on), spot(left, 9.4, on), 0.32);
      for (let y = 1; y < 6; y += 2.6) frame.bar(spot(left, y, -1.1), spot(left, y + 2.4, 1.1), 0.12);
    }
    for (const on of [-1.25, 1.25]) for (const y of [6.65, 9.3]) frame.bar(spot(l + 0.5, y, on), spot(r - 0.5, y, on), 0.18);
    // A dark lining behind the boards, so light does not show round them.
    frame.tint = [0.08, 0.085, 0.09];
    frame.box(...spot(middle, 6.7, 0), l - r, tall + 0.05, 2.4, h);
    const shape = piece(...layout.point(i, 0));
    const long = tall * ASPECT;
    for (const [facing, layer] of [[-1, layerOf(brand)], [1, layerOf(back)]]) {
      // Facing the board, its left end is on the road's left for cars going round, and on its right from the other way.
      const [on, a, b] = [facing * 1.3, middle - (facing * long) / 2, middle + (facing * long) / 2];
      shape.quad(spot(a, 6.72, on), spot(b, 6.72, on), spot(b, 6.72 + tall, on), spot(a, 6.72 + tall, on), [0, 0, 1, 1], [layer]);
    }
    for (let left = r; left <= l; left += 1.6) {
      const [x, y, z] = spot(left, 7.9, 0);
      layout.snags.push({ x, y, z, r: 2.1 });
    }
  }
  parent.add(still(new THREE.Mesh(frame.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.2 })), { cast: true }));
}

/** Printed vinyl that has been out in the weather for a few days. `aMore` says which picture to show. */
function boardMaterial() {
  const m = new THREE.MeshLambertMaterial({ side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -10 });
  const boards = { value: boardTexture() };
  m.onBeforeCompile = (shader) => {
    shader.uniforms.boards = boards;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMore; varying vec3 vBoard;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoard = vec3(uv, aMore);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBoard; uniform highp sampler2DArray boards;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 art = texture(boards, vec3(vBoard.x, 1.0 - vBoard.y, floor(vBoard.z + 0.5))).rgb;
        // White print is not as bright as paper in the sun, and road dirt gathers along the foot.
        art *= 0.8 * mix(0.72, 1.0, smoothstep(0.0, 0.34, vBoard.y));
        float edge = min(vBoard.x, 1.0 - vBoard.x);
        art *= mix(0.55, 1.0, smoothstep(0.0, 0.003, edge));
        // From behind there is only the plain back of the board.
        diffuseColor.rgb = gl_FrontFacing ? art : vec3(0.32, 0.32, 0.31);`);
  };
  return { material: m, boards };
}

/** Logos painted on the tarmac where the run-off is widest, reading the right way up for someone on the road. */
function addPainted(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture, boards: { value: THREE.Texture }) {
  const shape = new Shape(1);
  const brands = layout.home ? ['vinfast', 'heineken', 'dhl', 'race', 'aramco', 'vietnamairlines', 'qatar'] : ['heineken', 'dhl', 'race', 'aramco', 'qatar', 'msc'];
  // On grass there is nothing to paint on.
  if (layout.park) return;
  let count = 0;
  for (const turn of layout.turns) {
    const side = turn.bend > 0 ? RIGHT : LEFT;
    let best: { ring: Flat[]; long: number } | null = null;
    for (let s = turn.at - 14; s <= turn.at + 44; s += 3) {
      const i = Math.round(s / layout.step);
      const k = ((i % layout.n) + layout.n) % layout.n;
      const inner = layout.track.half + 1.5;
      const room = layout.reach[side][k] - 1.4 - inner;
      if (room < 2) continue;
      // The largest flat rectangle that stays clear of the kerb and the foam.
      for (let long = 17; long > (best?.long ?? 8); long -= 0.5) {
        const tall = long / ASPECT;
        const h = layout.heading[k];
        const mid = layout.point(k, (inner + room / 2) * sign(side));
        const at = (a: number, b: number): Flat => [mid[0] + Math.sin(h) * a + Math.cos(h) * b * sign(side), mid[1] + Math.cos(h) * a - Math.sin(h) * b * sign(side)];
        const ok = [-1, -0.5, 0, 0.5, 1].every((a) => [-1, 1].every((b) => {
          const near = layout.nearest(...at((a * long) / 2, (b * tall) / 2));
          const out = Math.abs(near.left);
          return near.i >= 0 && out > inner && out < layout.reach[side][near.i] - 1.35;
        }));
        if (!ok) continue;
        // Near edge first, left end on the reader's left.
        const e = sign(side) * (long / 2);
        best = { long, ring: [at(-e, -tall / 2), at(e, -tall / 2), at(e, tall / 2), at(-e, tall / 2)] };
        break;
      }
    }
    if (!best) continue;
    const [a, b, c, d] = best.ring.map(([x, z]): V3 => [x, 0.012, z]);
    shape.quad(a, b, c, d, [0, 0, 1, 1], [layerOf(brands[count % brands.length])]);
    count++;
  }
  const m = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2.5, polygonOffsetUnits: -20 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.boards = boards;
    shader.uniforms.grain = { value: grain };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMore; varying vec3 vBoard; varying vec2 place;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBoard = vec3(uv, aMore); place = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBoard; varying vec2 place; uniform highp sampler2DArray boards; uniform sampler2D grain;')
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 art = texture(boards, vec3(vBoard.x, 1.0 - vBoard.y, floor(vBoard.z + 0.5))).rgb;
        float grit = texture2D(grain, place * 1.9).b * 0.5 + texture2D(grain, place * 0.13).g * 0.5;
        // Road paint wears off the high points of the tarmac first.
        diffuseColor.rgb = mix(art * 0.62, vec3(0.1), smoothstep(0.62, 0.9, grit) * 0.6) * (0.75 + 0.4 * grit);`);
  };
  if (!shape.empty) parent.add(still(new THREE.Mesh(shape.geometry(), m), { order: -1.5 }));
}
