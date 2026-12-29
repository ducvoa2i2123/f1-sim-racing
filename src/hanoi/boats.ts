import * as THREE from 'three';
import { boxed, SIDES, sign, within, type Layout } from './layout';
import { dice, PLACE_SHADOW, Shape, type V3 } from './shapes';

/** Metres long, as it is drawn. Each boat is stretched from this. */
const LONG = 24;

/** Yachts moored in the harbour beside the circuit, with their sterns to the quay. */
export function addBoats(parent: THREE.Object3D, layout: Layout) {
  const water = layout.city.water.map(boxed);
  const random = dice(1929);
  const boats: { x: number; z: number; heading: number; size: number }[] = [];
  for (const side of SIDES) {
    for (let i = 0; i < layout.n; i += 2) {
      const heading = layout.heading[i] + (sign(side) * Math.PI) / 2;
      const [dx, dz] = [Math.sin(heading), Math.cos(heading)];
      // Finds the quay, then lines boats up from it, with larger ones in the rows further out.
      let quay = layout.reach[side][i] + 3;
      for (; quay < 90; quay += 2) if (within(water, ...layout.point(i, quay * sign(side)))) break;
      if (quay >= 90) continue;
      let out = quay + 3;
      for (let row = 0; row < 4; row++) {
        const size = (row ? 22 + row * 7 : 15) * (0.8 + random() * 0.45);
        const [x, z] = layout.point(i, (out + size / 2) * sign(side));
        out += size + (row % 2 ? 26 : 9);
        const afloat = [-0.5, -0.2, 0.2, 0.55].every((t) => [-0.13, 0.13].every((w) => within(water, x + dx * t * size + dz * w * size, z + dz * t * size - dx * w * size)));
        if (!afloat || random() < 0.12) continue;
        if (boats.some((b) => Math.hypot(b.x - x, b.z - z) < (b.size + size) * 0.3 || (Math.hypot(b.x - x, b.z - z) < (b.size + size) * 0.55 && Math.abs(Math.sin(b.heading - heading)) > 0.3))) continue;
        const { away } = layout.nearest(x, z);
        if (away < size / 2 + 8) continue;
        boats.push({ x, z, heading: heading + (random() - 0.5) * 0.05, size });
      }
    }
  }
  if (!boats.length) return;
  const mesh = new THREE.InstancedMesh(yacht(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.32, metalness: 0.05, side: THREE.DoubleSide }), boats.length);
  const [at, turn, size, place, up] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  boats.forEach((b, i) => {
    const s = b.size / LONG;
    mesh.setMatrixAt(i, at.compose(place.set(b.x, 0, b.z), turn.setFromAxisAngle(up, b.heading), size.set(s ** 0.8, s ** 0.75, s)));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.enable(PLACE_SHADOW);
  mesh.matrixAutoUpdate = false;
  mesh.computeBoundingSphere();
  parent.add(mesh);
}

/** A motor yacht with two decks above the hull, its bow towards +Z. */
function yacht() {
  const s = new Shape();
  /** Along the boat: half its width at the deck and at the waterline, and the height of the deck. */
  const ribs: [number, number, number, number][] = [[-12, 2.7, 2.5, 1.7], [-5, 3, 2.7, 1.75], [2, 2.95, 2.4, 1.95], [7, 2.2, 1.35, 2.25], [10.4, 1, 0.35, 2.55], [12, 0.05, 0.02, 2.75]];
  const WHITE: V3 = [0.78, 0.79, 0.8];
  for (let k = 0; k < ribs.length - 1; k++) {
    const [[a, w, l, h], [b, x, m, i]] = [ribs[k], ribs[k + 1]];
    for (const e of [-1, 1]) {
      s.tint = [0.05, 0.08, 0.14];
      s.quad([e * l, -0.3, a], [e * m, -0.3, b], [e * (m + (x - m) * 0.25), 0.35, b], [e * (l + (w - l) * 0.25), 0.35, a]);
      s.tint = WHITE;
      s.quad([e * (l + (w - l) * 0.25), 0.35, a], [e * (m + (x - m) * 0.25), 0.35, b], [e * x, i, b], [e * w, h, a]);
    }
    s.tint = [0.42, 0.3, 0.19];
    s.quad([-w, h, a], [w, h, a], [x, i, b], [-x, i, b]);
  }
  s.tint = WHITE;
  s.quad([-2.5, -0.3, -12], [2.5, -0.3, -12], [2.7, 1.7, -12], [-2.7, 1.7, -12]);
  /** A deckhouse with a dark band of glass round it, and raked ends. */
  const house = (z0: number, z1: number, w: number, y: number, h: number) => {
    const wall = (from: number, to: number, lean0: number, lean1: number) => {
      const ring = (t: number): V3[] => [[-w, y + h * t, z0 + 0.6 * t], [w, y + h * t, z0 + 0.6 * t], [w * (1 - 0.06 * t), y + h * t, z1 - 2 * t], [-w * (1 - 0.06 * t), y + h * t, z1 - 2 * t]];
      const [p, q] = [ring(lean0), ring(lean1)];
      for (let k = 0; k < 4; k++) s.quad(p[k], p[(k + 1) % 4], q[(k + 1) % 4], q[k]);
      return [from, to];
    };
    s.tint = WHITE;
    wall(0, 0.3, 0, 0.3);
    s.tint = [0.03, 0.045, 0.06];
    wall(0.3, 0.75, 0.3, 0.75);
    s.tint = WHITE;
    wall(0.75, 1, 0.75, 1);
    s.box(0, y + h, (z0 + z1) / 2 - 0.9, w * 2.16, 0.14, z1 - z0 + 0.4);
  };
  house(-8.5, 5.5, 2.45, 1.85, 1.9);
  house(-6.5, 2.4, 2, 3.85, 1.7);
  s.tint = [0.7, 0.71, 0.72];
  s.bar([-1.6, 5.6, -3.6], [-1.1, 7, -4.2], 0.16);
  s.bar([1.6, 5.6, -3.6], [1.1, 7, -4.2], 0.16);
  s.box(0, 7, -4.2, 2.6, 0.16, 0.7);
  s.bar([0, 7, -4.2], [0, 8.6, -4.2], 0.06);
  return s.geometry();
}
