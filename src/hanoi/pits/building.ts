import * as THREE from 'three';
import { garageTexture } from '../landmarks';
import { PIT_DEEP, type Layout } from '../layout';
import { Shape, still, type V3 } from '../shapes';

/**
 * Garages with a floor of glass above them, for every circuit but Hanoi. The real buildings are
 * all different; this is a plain one of about the usual size, and it follows the road.
 */
export function addGarages(parent: THREE.Object3D, layout: Layout, plain: THREE.Material, glass: THREE.Material) {
  const { pit, track } = layout;
  const { apart } = layout.circuit.pits;
  const [shape, panes, doors, tops] = [new Shape(), new Shape(), new Shape(), new Shape()];
  const front = track.half + 14.6;
  const long = pit.frontTo - pit.frontFrom;
  /** `u` metres along the building, `v` back from its front and `y` up. */
  const at = (u: number, v: number, y: number): V3 => {
    const [x, z] = layout.beside(pit.frontFrom + u, pit.side, front + v);
    return [x, y, z];
  };
  const n = Math.ceil(long / 5);
  /** A band all along the building, from one height and depth to another. */
  const band = (s: Shape, v0: number, y0: number, v1: number, y1: number, from = 0, to = long) => {
    for (let k = 0; k < n; k++) {
      const [a, b] = [from + ((to - from) * k) / n, from + ((to - from) * (k + 1)) / n];
      s.quad(at(a, v0, y0), at(b, v0, y0), at(b, v1, y1), at(a, v1, y1));
    }
  };
  /** A floor or a roof: its edges, its top and its underside. */
  const slab = (v0: number, v1: number, y: number, thick: number) => {
    band(shape, v0, y, v0, y + thick);
    band(shape, v1, y, v1, y + thick);
    // The tops throw no shadow of their own, or they would ripple. The undersides do it for them.
    band(tops, v0, y + thick, v1, y + thick);
    band(shape, v0, y, v1, y);
    for (const u of [0, long]) shape.quad(at(u, v0, y), at(u, v1, y), at(u, v1, y + thick), at(u, v0, y + thick));
  };

  // One pair of doors for every box, behind the place where its car stops.
  const boxes = layout.circuit.pits.first - apart / 2 + track.length - pit.frontFrom;
  for (let k = 0; k < 11; k++) {
    const [a, m, b] = [boxes + k * apart, boxes + (k + 0.5) * apart, boxes + (k + 1) * apart];
    doors.quad(at(a, 0.9, 0), at(m, 0.9, 0), at(m, 0.9, 5), at(a, 0.9, 5), [0, 0, 0.5, 1]);
    doors.quad(at(m, 0.9, 0), at(b, 0.9, 0), at(b, 0.9, 5), at(m, 0.9, 5), [0.5, 0, 1, 1]);
  }
  shape.tint = [0.56, 0.57, 0.57];
  band(shape, 1, 0, 1, 5, 0, boxes);
  band(shape, 1, 0, 1, 5, boxes + 11 * apart, long);
  for (let k = 0; k <= 11; k++) shape.bar(at(boxes + k * apart, 0.5, 0), at(boxes + k * apart, 0.5, 5), 0.7);
  band(shape, PIT_DEEP, 0, PIT_DEEP, 9.6);
  for (const u of [0, long]) shape.quad(at(u, 1, 0), at(u, PIT_DEEP, 0), at(u, PIT_DEEP, 9.6), at(u, 1, 9.6));
  shape.tint = tops.tint = [0.62, 0.62, 0.61];
  slab(-1.4, PIT_DEEP + 0.4, 5, 0.55);
  slab(-2.6, PIT_DEEP + 1, 9.6, 0.5);

  band(panes, 2.2, 5.55, 2.2, 9.6);
  shape.tint = [0.72, 0.73, 0.74];
  for (let u = 0; u <= long; u += apart / 5) {
    shape.bar(at(u, 2.1, 5.55), at(u, 2.1, 9.6), 0.12);
    shape.bar(at(u, -1.25, 5.55), at(u, -1.25, 6.6), 0.07);
  }
  for (let k = 0; k < n; k++) for (const y of [6.1, 6.6]) shape.bar(at((long * k) / n, -1.25, y), at((long * (k + 1)) / n, -1.25, y), 0.06);
  // Plant for the air conditioning, on the roof.
  shape.tint = [0.42, 0.43, 0.44];
  for (let u = 14; u < long - 10; u += 17) {
    const [x, , z] = at(u, 9, 0);
    shape.box(x, 10.1, z, 3.4, 1.5, 4 + (u % 3), track.at(pit.frontFrom + u).heading);
  }

  parent.add(still(new THREE.Mesh(doors.geometry(), new THREE.MeshLambertMaterial({ map: garageTexture(), side: THREE.DoubleSide }))));
  parent.add(still(new THREE.Mesh(shape.geometry(), plain), { cast: true }));
  parent.add(still(new THREE.Mesh(tops.geometry(), plain)));
  const both = (glass as THREE.MeshStandardMaterial).clone();
  both.side = THREE.DoubleSide;
  parent.add(still(new THREE.Mesh(panes.geometry(), both)));
}
