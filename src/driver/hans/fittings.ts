import * as THREE from 'three';
import { toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V2 } from '../../car/frame';
import { roundRect } from '../../steering/shapes';

/**
 * The hard parts of the belts and tethers. Each is made lying flat, in metres,
 * with x along the belt, y across it and z away from the body.
 */

/** Where a part goes: a place, the way the belt runs, and the way out of the body. */
export interface Seat {
  at: THREE.Vector3;
  along: THREE.Vector3;
  out: THREE.Vector3;
}

export function seatMatrix({ at, along, out }: Seat, to = new THREE.Matrix4()) {
  const x = along.clone().addScaledVector(out, -along.dot(out)).normalize();
  return to.makeBasis(x, out.clone().cross(x), out).setPosition(at);
}

/** A flat plate with round edges, from `z0` up to `z1`. */
export function pressed(outline: V2[], z0: number, z1: number, bevel: number, holes: V2[][] = [], steps = 1) {
  const way = (points: V2[], clockwise: boolean) => {
    const p = points.map((q) => new THREE.Vector2(...q));
    return THREE.ShapeUtils.isClockWise(p) === clockwise ? p : p.reverse();
  };
  const shape = new THREE.Shape(way(outline, false));
  shape.holes.push(...holes.map((h) => new THREE.Path(way(h, true))));
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: z1 - z0 - 2 * bevel, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: steps, curveSegments: 1,
  });
  g.translate(0, 0, z0 + bevel);
  // One step makes a crisp edge. More are for one that looks round.
  return steps > 1 ? toCreasedNormals(g, 0.7) : g;
}

const circle = (r: number, n: number, wave: (a: number) => number = () => 0): V2[] =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [Math.cos(a) * (r + wave(a)), Math.sin(a) * (r + wave(a))];
  });

/** A round part with its axis pointing out. Profile points are `[radius, z]`, from the middle outwards. */
export const spun = (profile: V2[], sides = 40) =>
  new THREE.LatheGeometry([...profile].reverse().map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-5), z)), sides).rotateX(Math.PI / 2);

/** The round release buckle: a black body with a metal rim, and a three-armed handle to twist. */
export function buckle() {
  return {
    plastic: [spun([[0, 0.0145], [0.021, 0.0145], [0.0245, 0.0135], [0.0275, 0.0105]]), spun([[0.0305, 0.0085], [0.0325, 0.006], [0.0325, -0.004], [0.028, -0.007], [0, -0.007]])],
    metal: [
      spun([[0.0272, 0.0095], [0.0285, 0.0112], [0.0305, 0.0106], [0.0315, 0.0085], [0.0312, 0.0065]]),
      pressed(circle(0.0148, 54, (a) => 0.0046 * Math.cos(3 * a)), 0.0135, 0.0215, 0.0022, [], 3),
      spun([[0, 0.0232], [0.0045, 0.0232], [0.006, 0.0222], [0.006, 0.021]], 20),
    ],
  };
}

/** The metal tongue on the end of a belt. It starts inside the buckle, at x = 0, and holds the belt by a bar at the far end. */
export function tongue(width: number) {
  const half = width / 2 + 0.004;
  const outline: V2[] = [[-0.004, -0.0085], [0.012, -0.0095], [0.022, -half + 0.003], [0.026, -half], [0.036, -half], [0.0395, -half + 0.0035], [0.0395, half - 0.0035], [0.036, half], [0.026, half], [0.022, half - 0.003], [0.012, 0.0095], [-0.004, 0.0085]];
  return pressed(outline, -0.0012, 0.0012, 0.0005, [roundRect(0.0262, -width / 2 - 0.0005, 0.0338, width / 2 + 0.0005, 0.002, 2)]);
}

/** The sliding adjuster: a frame, with a bar inside that grips the belt and a lip to lift it by. */
export function adjuster(width: number) {
  const half = width / 2;
  return [
    pressed(roundRect(-0.0155, -half - 0.0055, 0.0155, half + 0.0055, 0.005, 4), -0.0012, 0.0042, 0.0012, [roundRect(-0.0095, -half - 0.0005, 0.0095, half + 0.0005, 0.002, 2)]),
    pressed(roundRect(-0.004, -half - 0.002, 0.004, half + 0.002, 0.0025, 3), 0.0022, 0.0066, 0.0016),
  ];
}

/** Outline of the tether's end fitting: a ring round the post with a tail for the strap. */
const RING = 0.0135;
export const TAIL = 0.031;
const EYE: V2[] = [
  ...Array.from({ length: 25 }, (_, i): V2 => {
    const a = THREE.MathUtils.degToRad(48 + (i / 24) * 264);
    return [Math.cos(a) * RING, Math.sin(a) * RING];
  }),
  [0.0155, -0.0108], [0.027, -0.0112], [TAIL - 0.0012, -0.0102], [TAIL, -0.0082], [TAIL, 0.0082], [TAIL - 0.0012, 0.0102], [0.027, 0.0112], [0.0155, 0.0108],
];

/** The clip that sits on the helmet's post. Its hard-wearing parts are coloured in, so that it can stay one mesh. */
export function clip(body: THREE.Color, steel: THREE.Color) {
  const parts: [THREE.BufferGeometry, THREE.Color][] = [
    [pressed(EYE, -0.0022, 0.0022, 0.0011, [circle(0.0052, 24)], 2), body],
    [spun([[0.0049, -0.001], [0.005, 0.0027], [0.0062, 0.0034], [0.0092, 0.0034], [0.0102, 0.0029], [0.0106, 0.0018]], 28), steel],
    // The clamp over the end of the strap, and its two rivets.
    [pressed(roundRect(0.0165, -0.0112, 0.0225, 0.0112, 0.0022, 3), 0.001, 0.0056, 0.0012, [], 2), body],
    ...[-0.0085, 0.0085].map((y): [THREE.BufferGeometry, THREE.Color] => [spun([[0, 0.0066], [0.0012, 0.0064], [0.0019, 0.0055]], 12).translate(0.0195, y, 0), steel]),
  ];
  return parts.map(([g, c]) => {
    const flat = g.index ? g.toNonIndexed() : g;
    const n = flat.getAttribute('position').count;
    const colours = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) c.toArray(colours, i * 3);
    return flat.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  });
}
