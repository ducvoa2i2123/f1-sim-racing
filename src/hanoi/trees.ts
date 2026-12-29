import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Land, Plant } from './land';
import { LEFT, RIGHT, sign, type Layout, type Side } from './layout';
import { area, dice, inside, PLACE_SHADOW, Shape, type Flat, type V3 } from './shapes';
import { cutout } from './stands';
import { leafTexture } from './textures';

/** Street trees, park trees, and the palms down the middle of the boulevard. */
export function addTrees(parent: THREE.Object3D, land: Land, time: { value: number }) {
  const { layout } = land;
  const trees = [...land.plants, ...plant(layout, land)];
  // Cameras need to know what the trees would hide.
  // None stands further from the road than this looks.
  for (const t of trees) if ((t.kind === 'tree' || t.kind === 'palm') && layout.nearest(t.x, t.z).i >= 0) layout.heights.fill([0, 1, 2, 3, 4, 5].map((k): Flat => [t.x + Math.cos(k) * 2.9 * t.size, t.z + Math.sin(k) * 2.9 * t.size]), 8.6 * t.size);
  const leaves = cutout(new THREE.MeshLambertMaterial({ map: leafTexture(), vertexColors: true, alphaTest: 0.4, alphaToCoverage: true, side: THREE.DoubleSide }), (shader) => {
    // A light wind moves the tops, each tree in its own time.
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time;')
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        float gust = time * 1.35 + instanceMatrix[3].x * 0.13 + instanceMatrix[3].z * 0.09;
        transformed.x += (sin(gust) + 0.5 * sin(gust * 2.7 + position.y * 1.9 + position.x)) * 0.011 * position.y;
        transformed.z += (cos(gust * 0.83) + 0.5 * sin(gust * 3.1 + position.x * 1.7)) * 0.009 * position.y;`);
    // Leaves let light through, so the side away from the sun is not black.
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <normal_fragment_begin>', 'float faceDirection = 1.0;\nvec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;')
      .replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * 0.16;');
  });
  const bark = new THREE.MeshLambertMaterial({ color: 0x6b5a49 });
  const kinds = [
    { kind: 'tree', shapes: [crown(1), crown(2), crown(3)], simple: [crown(1, 0.4), crown(2, 0.4), crown(3, 0.4)], trunk: trunk(false), far: 170 },
    { kind: 'palm', shapes: [fronds()], simple: null, trunk: trunk(true), far: 0 },
    { kind: 'sapling', shapes: [crown(2, 0.3)], simple: null, trunk: null, far: 900 },
    { kind: 'bush', shapes: [bush(1), bush(2)], simple: null, trunk: null, far: 260 },
    { kind: 'flower', shapes: [bush(3)], simple: null, trunk: null, far: 260 },
  ];
  for (const kind of kinds) {
    const all = trees.filter((t) => t.kind === kind.kind);
    // One drawing for each square of ground, so the trees behind the camera cost nothing.
    const squares = new Map<string, Plant[]>();
    const size = kind.simple ? 300 : 400;
    for (const t of all) {
      const key = `${Math.floor(t.x / size)},${Math.floor(t.z / size)}`;
      const list = squares.get(key);
      if (list) list.push(t);
      else squares.set(key, [t]);
    }
    let k = 0;
    for (const list of squares.values()) {
      const pick = k++ % kind.shapes.length;
      const grown = grove(kind.shapes[pick], leaves, list, true, kind.far);
      parent.add(grown);
      if (kind.trunk) parent.add(grove(kind.trunk, bark, list, false, 320));
      if (!kind.simple) continue;
      // Far trees, and every tree's shadow, are drawn from fewer and larger cards.
      const simple = grove(kind.simple[pick], leaves, list, true, 0);
      simple.userData.stand = kind.far;
      grown.castShadow = false;
      parent.add(simple);
    }
  }
}

function grove(g: THREE.BufferGeometry, m: THREE.Material, trees: Plant[], tinted: boolean, far: number) {
  const mesh = new THREE.InstancedMesh(g, m, trees.length);
  const [at, turn, size, place, up, colour] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0), new THREE.Color()];
  trees.forEach((t, i) => {
    const own = Math.abs(Math.sin(t.x * 12.9 + t.z * 78.2) * 437.5) % 1;
    turn.setFromAxisAngle(up, own * 6.28);
    mesh.setMatrixAt(i, at.compose(place.set(t.x, 0, t.z), turn, size.set(t.size, t.size * (0.9 + own * 0.25), t.size)));
    // Bougainvillea, pink or orange, hides nearly all of its leaves.
    if (t.kind === 'flower') mesh.setColorAt(i, own < 0.7 ? colour.setRGB(4.6, 0.55, 3.4) : colour.setRGB(5.2, 1.7, 0.6));
    else if (tinted) mesh.setColorAt(i, colour.setRGB(0.78 + own * 0.3, 0.9 + ((own * 7) % 1) * 0.22, 0.75 + ((own * 13) % 1) * 0.3));
  });
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.layers.enable(PLACE_SHADOW);
  mesh.computeBoundingSphere();
  if (far) mesh.userData.far = far;
  return mesh;
}

/** Chooses where trees go: never on a road, a building, a stand or the circuit. */
function plant(layout: Layout, land: Land) {
  const random = dice(1010);
  const trees: Plant[] = [];
  const { city, heights, home } = layout;
  const { look } = layout.circuit;
  const taken = new Set<number>();
  const cell = (x: number, z: number) => Math.floor(x / 4) * 8192 + Math.floor(z / 4);
  const roads = new Set<number>();
  for (const r of city.roads) {
    for (let i = 1; i < r.points.length; i++) {
      const [[ax, az], [bx, bz]] = [r.points[i - 1], r.points[i]];
      const l = Math.hypot(bx - ax, bz - az);
      for (let d = 0; d <= l; d += 2) {
        for (let w = -r.width / 2; w <= r.width / 2; w += 2) roads.add(cell(ax + ((bx - ax) * d) / l - ((bz - az) * w) / l, az + ((bz - az) * d) / l + ((bx - ax) * w) / l));
      }
    }
  }
  const water = city.water.map((ring) => ({ ring, box: bounds(ring) }));
  const courts = layout.stands.map((s) => {
    const ring = [...s.front, ...s.front.map(([x, z]) => layout.point(Math.max(0, layout.nearest(x, z).i), 0)).reverse()];
    return { ring, box: bounds(ring) };
  });
  const within = (list: typeof courts, x: number, z: number) => list.some(({ ring, box }) => x > box[0] && x < box[2] && z > box[1] && z < box[3] && inside(ring, x, z));
  const add = (x: number, z: number, size: number, palm: boolean, clear = 3.4) => {
    const key = cell(x, z);
    if (taken.has(key) || (clear && roads.has(key)) || heights.busy(x, z, palm ? Math.min(clear, 1.5) : clear) || layout.onCourse(x, z, palm ? 1.6 : 4.6) || within(courts, x, z) || within(water, x, z)) return;
    taken.add(key);
    trees.push({ x, z, size, kind: palm ? 'palm' : 'tree' });
  };

  // Down the strip between the two halves of the boulevard, where there is room.
  for (let i = 0; i < layout.n && home; i += 6) {
    const reach = layout.reach[LEFT][i];
    if (!layout.shared[LEFT][i] || i * layout.step > 1700) continue;
    const middle = layout.verge[LEFT][i] - 0.2;
    if (middle - reach > 2.6) add(...layout.point(i, middle), 0.85 + random() * 0.3, true, 0);
  }
  // A loose row behind the walls all the way round.
  for (const side of [LEFT, RIGHT] as Side[]) {
    for (let i = 0; i < layout.n; i += 4) {
      if (random() < (home ? 0.3 : 1 - 0.45 * look.trees)) continue;
      const [x, z] = layout.point(i, (layout.reach[side][i] + 5.5 + random() * 9) * sign(side));
      add(x, z, 0.75 + random() * 0.55, !home && random() < look.palms);
    }
  }
  for (const r of city.roads) {
    if (r.width < 6.5 || r.race) continue;
    let carry = random() * 10;
    for (let i = 1; i < r.points.length; i++) {
      const [[ax, az], [bx, bz]] = [r.points[i - 1], r.points[i]];
      const l = Math.hypot(bx - ax, bz - az);
      for (; carry < l; carry += 10 + random() * 6) {
        for (const w of [-1, 1]) {
          const out = w * (r.width / 2 + 2.2);
          if (random() < (home ? 0.8 : 0.6 * look.trees)) add(ax + ((bx - ax) * carry) / l - ((bz - az) * out) / l, az + ((bz - az) * carry) / l + ((bx - ax) * out) / l, 0.7 + random() * 0.6, !home && random() < look.palms, 2.6);
        }
      }
      carry -= l;
    }
  }
  for (const ring of city.green) {
    const [x0, z0, x1, z1] = bounds(ring);
    const want = home ? Math.min(900, area(ring) / 130) : Math.min(500, (area(ring) / 800) * look.trees);
    for (let k = 0; k < want * 1.6; k++) {
      const [x, z] = [x0 + random() * (x1 - x0), z0 + random() * (z1 - z0)];
      if (inside(ring, x, z)) add(x, z, 0.7 + random() * 0.8, random() < (home ? 0.08 : look.palms));
    }
  }
  // Woods, thickest near the circuit. There is a limit to how many trees can be drawn.
  let left = 9000;
  const woods = city.wood.map((ring) => ({ ring, near: Math.min(...ring.filter((_, k) => k % 3 === 0).map(([x, z]) => Math.min(layout.nearest(x, z).away, Math.hypot(x, z) - 200))) })).sort((a, b) => a.near - b.near);
  for (const { ring } of woods) {
    const [x0, z0, x1, z1] = bounds(ring).map((v) => Math.max(-layout.edge, Math.min(layout.edge, v)));
    const tries = Math.min(left, ((x1 - x0) * (z1 - z0)) / (look.ground === 'grass' ? 62 : 95));
    left -= tries * 0.6;
    for (let k = 0; k < tries; k++) {
      const [x, z] = [x0 + random() * (x1 - x0), z0 + random() * (z1 - z0)];
      if (inside(ring, x, z)) add(x, z, 0.85 + random() * 0.75, random() < look.palms * 0.5, 2.6);
    }
    if (left <= 0) break;
  }
  if (!home) {
    for (let k = 0; k < 420 * look.trees; k++) {
      const [x, z] = [(random() - 0.5) * 2 * layout.edge, (random() - 0.5) * 2 * layout.edge];
      if (land.free(x, z)) add(x, z, 0.6 + random() * 0.8, random() < look.palms, 2.6);
    }
    return trees;
  }
  // Gardens and spare ground among the houses, and banks of the river.
  // They grow in clumps, with open ground between.
  for (let k = 0; k < 700; k++) {
    const [x, z] = [(random() - 0.5) * 2700, (random() - 0.5) * 2700];
    const many = Math.floor(random() ** 2 * 16) + 1;
    const palm = random() < 0.12;
    for (let j = 0; j < many; j++) {
      const [a, r] = [random() * 6.28, Math.sqrt(random()) * (3 + many * 1.7)];
      const [px, pz] = [x + Math.cos(a) * r, z + Math.sin(a) * r];
      if (land.free(px, pz)) add(px, pz, 0.45 + random() * 0.95, palm, 2.6);
    }
  }
  return trees;
}

function bounds(ring: Flat[]) {
  const [xs, zs] = [ring.map((p) => p[0]), ring.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)];
}

/** A head of leaves made of a few rounded clumps. Overlapping cards take light as if each clump were a solid ball. */
function crown(seed: number, detail = 1) {
  const random = dice(seed * 77);
  const shape = new Shape();
  const mid = new THREE.Vector3(0, 5.6, 0);
  const wide = [2.5, 2.1, 2.9][seed - 1];
  const [dir, side, up, spin, n] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Quaternion(), new THREE.Vector3()];
  const lobes = [{ c: new THREE.Vector3(0, 6.5, 0), r: 1.9 }];
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * 6.28 + random() * 0.9;
    lobes.push({ c: new THREE.Vector3(Math.cos(a) * wide * (0.6 + random() * 0.3), 4.7 + random() * 1.5, Math.sin(a) * wide * (0.6 + random() * 0.3)), r: 1.2 + random() * 0.6 });
  }
  for (const lobe of lobes) {
    const cards = Math.max(2, Math.round((lobe.r > 1.6 ? 7 : 5) * detail));
    for (let k = 0; k < cards; k++) {
      const y = 1 - ((k + 0.5) / cards) * 1.6;
      const a = k * 2.39996 + random() * 2;
      const flat = Math.sqrt(Math.max(0, 1 - y * y));
      dir.set(Math.cos(a) * flat, y, Math.sin(a) * flat);
      const c = lobe.c.clone().addScaledVector(dir, lobe.r * 0.55);
      side.crossVectors(new THREE.Vector3(0.01, 1, 0.02), dir).normalize();
      up.crossVectors(dir, side).normalize();
      spin.setFromAxisAngle(dir, random() * 6.28);
      side.applyQuaternion(spin);
      up.applyQuaternion(spin);
      const r = lobe.r * (0.82 + random() * 0.3) * (detail < 1 ? 1.16 : 1);
      const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([s, t], i) => {
        const p = c.clone().addScaledVector(side, s * r).addScaledVector(up, t * r).addScaledVector(dir, s * t * 0.3 * lobe.r);
        n.copy(p).sub(lobe.c).normalize().multiplyScalar(0.7).add(p.clone().sub(mid).normalize()).normalize();
        // Deeper in and lower down is darker, which gives the head its depth.
        const lit = THREE.MathUtils.clamp(0.56 + 0.2 * (p.y - 4.4) * 0.6 + 0.1 * Math.hypot(p.x, p.z) - 0.1, 0.4, 1.06);
        shape.tint = [lit, lit, lit];
        return shape.corner(p.x, p.y, p.z, n.x, Math.max(-0.15, n.y), n.z, i === 1 || i === 2 ? 0.5 : 0, i > 1 ? 1 : 0);
      });
      shape.triangle(ids[0], ids[1], ids[2]);
      shape.triangle(ids[0], ids[2], ids[3]);
    }
  }
  return shape.geometry();
}

/** A clump of leaves that starts at the ground. A row of them makes a hedge. */
function bush(seed: number) {
  const random = dice(seed * 31);
  const shape = new Shape();
  const mid = new THREE.Vector3(0, 0.55, 0);
  const n = new THREE.Vector3();
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI + random() * 0.4;
    const [c, s] = [Math.cos(a), Math.sin(a)];
    const [r, tall, off] = [0.95 + random() * 0.3, 1.15 + random() * 0.35, (random() - 0.5) * 0.5];
    const ids = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([w, h], i) => {
      const p: V3 = [c * w * r + s * off, h * tall - 0.06, s * w * r - c * off];
      n.set(...p).sub(mid).normalize();
      const lit = 0.5 + 0.5 * h;
      shape.tint = [lit, lit, lit];
      return shape.corner(p[0], p[1], p[2], n.x, Math.max(0.15, n.y), n.z, i === 1 || i === 2 ? 0.47 : 0.03, h ? 0.97 : 0.3);
    });
    shape.triangle(ids[0], ids[1], ids[2]);
    shape.triangle(ids[0], ids[2], ids[3]);
  }
  return shape.geometry();
}

/** A crown of drooping fronds on a tall bare trunk. */
function fronds() {
  const shape = new Shape();
  const n = 19;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2 + (k % 3) * 0.13;
    const lift = [1.05, 0.6, 0.15][k % 3];
    const long = 3.7;
    const parts = 4;
    let [r, y] = [0.05, 8.2];
    let ids: number[] = [];
    for (let i = 0; i <= parts; i++) {
      const t = i / parts;
      const w = 0.72;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      const lit = 0.75 + 0.3 * t;
      shape.tint = [lit, lit, lit];
      const p: V3 = [c * r, y, s * r];
      const next = [-1, 1].map((e) => shape.corner(p[0] - s * w * e, p[1] - 0.22, p[2] + c * w * e, c * 0.35, 0.9, s * 0.35, 0.5 + t * 0.5, e < 0 ? 0 : 1));
      if (i) {
        shape.triangle(ids[0], ids[1], next[0]);
        shape.triangle(ids[1], next[1], next[0]);
      }
      ids = next;
      const slope = lift - t * 1.7;
      r += (long / parts) * Math.cos(slope);
      y += (long / parts) * Math.sin(slope);
    }
  }
  return shape.geometry();
}

function trunk(palm: boolean) {
  if (palm) return new THREE.CylinderGeometry(0.13, 0.24, 8.3, 7, 1, true).translate(0, 4.15, 0);
  // A short trunk that forks into the crown.
  const parts: THREE.BufferGeometry[] = [new THREE.CylinderGeometry(0.17, 0.27, 3.6, 7, 1, true).translate(0, 1.8, 0)];
  const [from, to, up] = [new THREE.Vector3(0, 3.3, 0), new THREE.Vector3(), new THREE.Vector3(0, 1, 0)];
  for (let k = 0; k < 4; k++) {
    to.set(Math.cos(k * 1.7) * (1.1 + (k % 2) * 0.5), 5.2 + (k % 3) * 0.5, Math.sin(k * 1.7) * (1.1 + (k % 2) * 0.5));
    const way = to.clone().sub(from);
    const limb = new THREE.CylinderGeometry(0.05, 0.13, way.length(), 5, 1, true).translate(0, way.length() / 2, 0);
    parts.push(limb.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(up, way.normalize())).translate(from.x, from.y, from.z));
  }
  return mergeGeometries(parts);
}
