import * as THREE from 'three';
import { FENCE_HEIGHT, LEFT, RIGHT, SIDES, sign, type Layout, type Side } from './layout';
import { Shape, still, type V3 } from './shapes';
import { fenceTexture, SIGNS, signTexture, wallTexture } from './textures';

const HEIGHT = 1.02;
const THICK = 0.42;
const PIECE = 90;
const POST_EVERY = 2;

/** Concrete walls, catch fencing, foam blocks at the big stops, and the boards that count down to them. */
export function addBarriers(parent: THREE.Object3D, layout: Layout) {
  const concrete = new THREE.MeshLambertMaterial({ map: wallTexture(), vertexColors: true });
  const steel = new THREE.MeshStandardMaterial({ color: 0x8d9296, roughness: 0.5, metalness: 0.55 });
  // Plain colour, because a camera close to the fence looks through many layers of it at once.
  const mesh = new THREE.MeshBasicMaterial({ map: fenceTexture(), color: 0xb4b8ba, transparent: true, depthWrite: false, side: THREE.DoubleSide });
  even(mesh);

  for (const side of SIDES) {
    for (let from = 0; from < layout.n; from += PIECE) {
      const to = Math.min(layout.n, from + PIECE);
      const [wall, fence, posts] = [new Shape(), new Shape(), new Shape()];
      for (let i = from; i < to; i++) {
        if (layout.atGarages(i, side) || layout.atGarages(i + 1, side) || layout.crossed(i, side)) continue;
        addWall(wall, layout, i, (k) => layout.reach[side][k], side);
        if (!layout.fenced(i, side)) continue;
        addFence(fence, layout, i, side);
        if (i % POST_EVERY === 0) addPost(posts, layout, i, side);
      }
      if (!wall.empty) parent.add(still(new THREE.Mesh(wall.geometry(), concrete), { cast: true }));
      if (!posts.empty) parent.add(still(new THREE.Mesh(posts.geometry(), steel), { cast: true, far: 420 }));
      if (!fence.empty) parent.add(still(new THREE.Mesh(fence.geometry(), mesh), { order: 10, far: 420 }));
    }
  }
  addPitWall(parent, layout, concrete);
  addFoam(parent, layout);
  addBoards(parent, layout, steel);
}

/** The place `out` metres from the middle of the road and `up` metres high. */
function spot(layout: Layout, i: number, side: Side, out: number, up: number): V3 {
  const [x, z] = layout.point(i, out * sign(side));
  return [x, layout.lift[((i % layout.n) + layout.n) % layout.n] + up, z];
}

/** Two metres of wall: the face, the top and the back. */
function addWall(shape: Shape, layout: Layout, i: number, reach: (k: number) => number, side: Side, height = HEIGHT) {
  const [a, b] = [reach(i % layout.n), reach((i + 1) % layout.n)];
  const [u, v] = [(i * layout.step) / 8, ((i + 1) * layout.step) / 8];
  const shade = 0.9 + 0.1 * Math.sin(i * 0.7) * Math.sin(i * 0.31);
  shape.tint = [shade, shade, shade];
  const face = (p: V3, q: V3, r: V3, s: V3, uv: [number, number, number, number]) =>
    side === LEFT ? shape.quad(p, q, r, s, uv) : shape.quad(q, p, s, r, [uv[2], uv[1], uv[0], uv[3]]);
  const lean = 0.05;
  face(spot(layout, i, side, a, 0), spot(layout, i + 1, side, b, 0), spot(layout, i + 1, side, b + lean, height), spot(layout, i, side, a + lean, height), [u, 0, v, 1]);
  face(spot(layout, i, side, a + lean, height), spot(layout, i + 1, side, b + lean, height), spot(layout, i + 1, side, b + THICK, height), spot(layout, i, side, a + THICK, height), [u, 0.86, v, 0.98]);
  face(spot(layout, i + 1, side, b + THICK, 0), spot(layout, i, side, a + THICK, 0), spot(layout, i, side, a + THICK, height), spot(layout, i + 1, side, b + THICK, height), [v, 0, u, 1]);
}

/** Mesh that rises from the top of the wall and leans over the road. */
function addFence(shape: Shape, layout: Layout, i: number, side: Side) {
  const [a, b] = [layout.reach[side][i % layout.n], layout.reach[side][(i + 1) % layout.n]];
  const [u, v] = [i * layout.step, (i + 1) * layout.step];
  const bend: [number, number][] = [[0.3, HEIGHT], [0.3, 3.05], [0.02, 3.55], [-0.34, FENCE_HEIGHT]];
  for (let k = 0; k < bend.length - 1; k++) {
    const [[o, y], [p, z]] = [bend[k], bend[k + 1]];
    shape.quad(spot(layout, i, side, a + o, y), spot(layout, i + 1, side, b + o, y), spot(layout, i + 1, side, b + p, z), spot(layout, i, side, a + p, z), [u, y, v, z]);
  }
}

function addPost(shape: Shape, layout: Layout, i: number, side: Side) {
  const a = layout.reach[side][i % layout.n];
  shape.bar(spot(layout, i, side, a + 0.34, 0.6), spot(layout, i, side, a + 0.34, 3.05), 0.08);
  shape.bar(spot(layout, i, side, a + 0.34, 3.05), spot(layout, i, side, a + 0.04, 3.57), 0.07);
  shape.bar(spot(layout, i, side, a + 0.04, 3.57), spot(layout, i, side, a - 0.32, FENCE_HEIGHT), 0.06);
}

/** Thin mesh, seen from afar, should fade to an even grey instead of sparkling. */
function even(m: THREE.Material) {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      vec4 wire = texture2D(map, vMapUv);
      wire.rgb /= max(wire.a, 0.02);
      // Edge on, there is more wire behind each spot.
      float facing = clamp(length(dFdx(vMapUv)) / max(length(dFdy(vMapUv)), 1e-5), 0.0, 1.0);
      facing = min(facing, clamp(length(dFdy(vMapUv)) / max(length(dFdx(vMapUv)), 1e-5), 0.0, 1.0));
      wire.a = min(1.0, wire.a * mix(1.5, 0.82, facing));
      diffuseColor *= wire;`);
  };
}

/** The low wall between the straight and the pit lane. */
function addPitWall(parent: THREE.Object3D, layout: Layout, concrete: THREE.Material) {
  const { pit, step } = layout;
  const { side } = pit;
  const shape = new Shape();
  const rail = new Shape();
  const [from, to] = [Math.round(pit.wallFrom / step), Math.round(pit.wallTo / step)];
  for (let i = from; i < to; i++) {
    addWall(shape, layout, i, () => pit.wall, side);
    const [a, b] = [spot(layout, i, side, pit.wall + 0.22, 0), spot(layout, i + 1, side, pit.wall + 0.22, 0)];
    const up = (p: V3, y: number): V3 => [p[0], y, p[2]];
    if (i % 2 === 0) rail.bar(up(a, HEIGHT), up(a, 1.75), 0.05);
    for (const y of [1.4, 1.75]) rail.bar(up(a, y), up(b, y), 0.045);
  }
  // Both ends of the wall, and a foam block in front of the one cars drive towards.
  for (const i of [from, to]) {
    const [x, , z] = spot(layout, i, side, pit.wall + THICK / 2, 0);
    shape.box(x, 0, z, THICK, HEIGHT, 0.3, layout.heading[i % layout.n]);
  }
  parent.add(still(new THREE.Mesh(shape.geometry(), concrete), { cast: true }));
  parent.add(still(new THREE.Mesh(rail.geometry(), new THREE.MeshStandardMaterial({ color: 0xc9cccf, roughness: 0.45, metalness: 0.4 })), { cast: true }));

  // Timing stands along the pit wall, one for each of the eleven teams.
  const stand = new Shape();
  for (let k = 0; k < 11; k++) {
    const i = Math.round((pit.wallFrom + 36 + k * 18) / step);
    if (i * step > pit.wallTo - 94) break;
    const h = layout.heading[i % layout.n];
    const at = (out: number, y: number) => spot(layout, i, side, pit.wall + out, y);
    stand.tint = [0.09, 0.095, 0.11];
    stand.box(...at(1.35, 0), 1.3, 0.5, 5.2, h);
    stand.box(...at(1.9, 2.6), 2, 0.14, 5.4, h);
    stand.tint = [0.2, 0.21, 0.23];
    for (const d of [-2.5, 2.5]) {
      const [x, y, z] = at(0.95, 0.5);
      stand.box(x + Math.sin(h) * d, y, z + Math.cos(h) * d, 0.09, 2.1, 0.09, h);
    }
    stand.tint = [0.03, 0.06, 0.09];
    stand.box(...at(0.75, 1.5), 0.08, 0.6, 4.6, h);
  }
  parent.add(still(new THREE.Mesh(stand.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5 })), { cast: true }));
}

/** Whether foam blocks stand in front of the wall at sample `i`. */
export function foamAt(layout: Layout, side: Side, i: number) {
  const k = ((i % layout.n) + layout.n) % layout.n;
  if (layout.atGarages(k, side) || layout.crossed(k, side) || layout.reach[side][k] < layout.track.half + 2.6) return false;
  return layout.turns.some((t) => {
    const d = layout.along(k, t.at);
    return Math.abs(t.bend) >= 1 / 40 && Math.sign(t.bend) !== sign(side) && d >= -26 && d < 34;
  });
}

/** Red, white and blue-grey foam blocks where cars arrive fastest. */
function addFoam(parent: THREE.Object3D, layout: Layout) {
  const shape = new Shape();
  for (const side of SIDES) {
    for (let i = 0; i < layout.n; i++) {
      if (!foamAt(layout, side, i)) continue;
      const [x, , z] = spot(layout, i, side, layout.reach[side][i] - 0.62, 0);
      shape.tint = [[0.5, 0.03, 0.025], [0.62, 0.62, 0.61], [0.62, 0.62, 0.61]][i % 3] as V3;
      shape.box(x, 0.04, z, 1.05, 1.14, layout.step * (1 + Math.abs(layout.bend[i]) * layout.reach[side][i]) - 0.06, layout.heading[i]);
    }
  }
  parent.add(still(new THREE.Mesh(shape.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true })), { cast: true }));
}

/** Turn numbers, braking distances, and boards for straight mode and overtake mode, fixed above the wall and facing the cars. */
function addBoards(parent: THREE.Object3D, layout: Layout, steel: THREE.Material) {
  const [faces, frames] = [new Shape(), new Shape()];
  const add = (cell: number, at: number, side: Side, size: number, up: number) => {
    const i = ((Math.round(at / layout.step) % layout.n) + layout.n) % layout.n;
    if (layout.atGarages(i, side)) side = side === LEFT ? RIGHT : LEFT;
    const h = layout.heading[i];
    const ground = layout.lift[i];
    up += ground;
    // In a park the wall is too far away to read them on, so they stand on the grass.
    const [x, , z] = spot(layout, i, side, Math.min(layout.reach[side][i] - 0.36, layout.track.half + 3.4) + size / 2, 0);
    const [cx, cz] = [(Math.cos(h) * size) / 2, (-Math.sin(h) * size) / 2];
    const [fx, fz] = [Math.sin(h) * 0.05, Math.cos(h) * 0.05];
    const [u, v] = [(cell % SIGNS.across) / SIGNS.across, 1 - (Math.floor(cell / SIGNS.across) + 1) / SIGNS.down];
    const edge = 0.004;
    // Seen by a driver heading along +h, left is on the left.
    faces.quad([x + cx - fx, up, z + cz - fz], [x - cx - fx, up, z - cz - fz], [x - cx - fx, up + size, z - cz - fz], [x + cx - fx, up + size, z + cz - fz],
      [u + edge, v + edge, u + 1 / SIGNS.across - edge, v + 1 / SIGNS.down - edge]);
    frames.box(x, up - 0.04, z, size + 0.08, size + 0.08, 0.07, h);
    if (layout.park) for (const k of [-0.4, 0.4]) frames.box(x + cx * k * 2, ground, z + cz * k * 2, 0.07, up - ground, 0.07, h);
    layout.snags.push({ x, y: up + size / 2, z, r: size * 0.7, board: { i, side } });
  };
  const { stops, straights, overtake } = layout.circuit;
  layout.turns.forEach((turn, k) => {
    // On the outside, a little before the apex, where a driver is looking.
    add(k, turn.at - 16, turn.bend > 0 ? RIGHT : LEFT, 1.25, 1.35);
  });
  for (const k of stops) {
    const side = layout.turns[k].bend > 0 ? RIGHT : LEFT;
    SIGNS.brake.forEach((cell, n) => add(cell, layout.turns[k].at - 24 - (200 - n * 50), side, 1.1, 1.3));
  }
  for (const zone of straights) add(SIGNS.straight, zone.from, RIGHT, 1.5, 1.35);
  add(SIGNS.detect, overtake.detect, RIGHT, 1.5, 1.35);
  // A little past the line itself, where a straight mode board already stands.
  add(SIGNS.activate, overtake.activate + 6, RIGHT, 1.5, 1.35);
  const paint = new THREE.MeshLambertMaterial({ map: signTexture() });
  parent.add(still(new THREE.Mesh(faces.geometry(), paint)));
  parent.add(still(new THREE.Mesh(frames.geometry(), steel), { cast: true }));
}
