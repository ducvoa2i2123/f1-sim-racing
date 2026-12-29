import * as THREE from 'three';

export type V3 = [number, number, number];
/** A place on the ground, `[x, z]`. */
export type Flat = [number, number];

/** Which lights an object throws a shadow from. The sun has one shadow map for the car and two for the place. */
export const CAR_SHADOW = 1;
export const PLACE_SHADOW = 2;

/** The same numbers every time, so the place never changes between visits. */
export function dice(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Collects flat faces and turns them into one mesh, which is far cheaper to draw than many. */
export class Shape {
  private pos: number[] = [];
  private nrm: number[] = [];
  private uv: number[] = [];
  private col: number[] = [];
  private more: number[] = [];
  private idx: number[] = [];
  /** Colour of the faces added next. */
  tint: V3 = [1, 1, 1];

  /** `size` numbers go with every corner under the shader name `aMore`. */
  constructor(private size = 0) {}

  get empty() {
    return this.idx.length === 0;
  }

  corner(x: number, y: number, z: number, nx: number, ny: number, nz: number, u = 0, v = 0, more?: number[]) {
    this.pos.push(x, y, z);
    this.nrm.push(nx, ny, nz);
    this.uv.push(u, v);
    this.col.push(...this.tint);
    if (this.size) for (let i = 0; i < this.size; i++) this.more.push(more?.[i] ?? 0);
    return this.pos.length / 3 - 1;
  }

  triangle(a: number, b: number, c: number) {
    this.idx.push(a, b, c);
  }

  /** Four corners, anticlockwise as seen from the front. `uv` is `[u at a, v at a, u at c, v at c]`. */
  quad(a: V3, b: V3, c: V3, d: V3, uv: [number, number, number, number] = [0, 0, 1, 1], more?: number[]) {
    const [ux, uy, uz, vx, vy, vz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2], d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let [nx, ny, nz] = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    const l = Math.hypot(nx, ny, nz) || 1;
    [nx, ny, nz] = [nx / l, ny / l, nz / l];
    const k = this.corner(...a, nx, ny, nz, uv[0], uv[1], more);
    this.corner(...b, nx, ny, nz, uv[2], uv[1], more);
    this.corner(...c, nx, ny, nz, uv[2], uv[3], more);
    this.corner(...d, nx, ny, nz, uv[0], uv[3], more);
    this.idx.push(k, k + 1, k + 2, k, k + 2, k + 3);
    return k;
  }

  /** A box standing on `y`, turned like a car with `heading`. `w` is across, `d` is along. */
  box(x: number, y: number, z: number, w: number, h: number, d: number, heading = 0, more?: number[]) {
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const at = (a: number, b: number, up: number): V3 => [x + (c * a * w + s * b * d) / 2, y + up * h, z + (c * b * d - s * a * w) / 2];
    this.quad(at(-1, 1, 0), at(1, 1, 0), at(1, 1, 1), at(-1, 1, 1), [0, 0, w, h], more);
    this.quad(at(1, -1, 0), at(-1, -1, 0), at(-1, -1, 1), at(1, -1, 1), [0, 0, w, h], more);
    this.quad(at(1, 1, 0), at(1, -1, 0), at(1, -1, 1), at(1, 1, 1), [0, 0, d, h], more);
    this.quad(at(-1, -1, 0), at(-1, 1, 0), at(-1, 1, 1), at(-1, -1, 1), [0, 0, d, h], more);
    this.quad(at(-1, 1, 1), at(1, 1, 1), at(1, -1, 1), at(-1, -1, 1), [0, 0, w, d], more);
    this.quad(at(-1, -1, 0), at(1, -1, 0), at(1, 1, 0), at(-1, 1, 0), [0, 0, w, d], more);
  }

  /** A straight bar with a square section between two points. */
  bar(a: V3, b: V3, thick: number, more?: number[]) {
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
    const side = new THREE.Vector3(0, 1, 0).cross(dir);
    if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
    side.normalize().multiplyScalar(thick / 2);
    const up = dir.clone().cross(side).normalize().multiplyScalar(thick / 2);
    const at = (p: V3, s: number, u: number): V3 => [p[0] + side.x * s + up.x * u, p[1] + side.y * s + up.y * u, p[2] + side.z * s + up.z * u];
    const ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    for (let i = 0; i < 4; i++) {
      const [p, q] = [ring[i], ring[(i + 1) % 4]];
      this.quad(at(a, p[0], p[1]), at(a, q[0], q[1]), at(b, q[0], q[1]), at(b, p[0], p[1]), [0, 0, 1, 1], more);
    }
  }

  /** A flat, level face over an outline. Texture coordinates are metres. */
  flat(ring: Flat[], y: number, more?: number[]) {
    const contour = ring.map(([x, z]) => new THREE.Vector2(x, z));
    const start = this.pos.length / 3;
    for (const [x, z] of ring) this.corner(x, y, z, 0, 1, 0, x, z, more);
    for (const [a, b, c] of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const [p, q, r] = [ring[a], ring[b], ring[c]];
      const up = (q[1] - p[1]) * (r[0] - p[0]) - (q[0] - p[0]) * (r[1] - p[1]) > 0;
      this.idx.push(start + a, start + (up ? b : c), start + (up ? c : b));
    }
  }

  geometry() {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    if (this.size) g.setAttribute('aMore', new THREE.Float32BufferAttribute(this.more, this.size));
    g.setIndex(this.idx);
    return g;
  }
}

/** Sorts faces into square tiles of ground, so the ones out of sight are not drawn. */
export class Tiles {
  private tiles = new Map<string, Shape>();

  constructor(private size = 260, private extra = 0) {}

  at(x: number, z: number) {
    const key = `${Math.floor(x / this.size)},${Math.floor(z / this.size)}`;
    let shape = this.tiles.get(key);
    if (!shape) this.tiles.set(key, (shape = new Shape(this.extra)));
    return shape;
  }

  addTo(parent: THREE.Object3D, material: THREE.Material, how: Still = {}) {
    for (const shape of this.tiles.values()) if (!shape.empty) parent.add(still(new THREE.Mesh(shape.geometry(), material), how));
  }
}

export interface Still {
  cast?: boolean;
  order?: number;
  depth?: THREE.Material;
  /** Metres away at which it is too small to notice through a normal lens, and is left out. */
  far?: number;
}

/** Marks a mesh as part of the place: it never moves, takes shadows and can throw them. */
export function still<T extends THREE.Mesh>(mesh: T, { cast = false, order = 0, depth, far }: Still = {}) {
  if (far) mesh.userData.far = far;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  mesh.receiveShadow = true;
  mesh.castShadow = cast;
  mesh.renderOrder = order;
  if (depth) mesh.customDepthMaterial = depth;
  if (cast) mesh.layers.enable(PLACE_SHADOW);
  return mesh;
}

/**
 * Leaves out small things that are far away, and swaps detailed trees for simple ones.
 * `userData.far` is where something disappears. `userData.stand` is where a simple stand-in
 * takes over; closer than that it is not drawn, but it still throws the shadow for both.
 * Returns a job to run before each frame.
 */
export function createThinner(scene: THREE.Scene) {
  const list: { mesh: THREE.Mesh; far: number; stand: boolean; x: number; z: number; r: number }[] = [];
  scene.traverse((o) => {
    const far = (o.userData.far ?? o.userData.stand) as number | undefined;
    if (!far || !(o instanceof THREE.Mesh)) return;
    if (o instanceof THREE.InstancedMesh) o.computeBoundingSphere();
    else o.geometry.computeBoundingSphere();
    const ball = (o instanceof THREE.InstancedMesh ? o.boundingSphere : o.geometry.boundingSphere) as THREE.Sphere;
    list.push({ mesh: o, far, stand: !!o.userData.stand, x: ball.center.x, z: ball.center.z, r: ball.radius });
  });
  return (camera: THREE.PerspectiveCamera) => {
    // A long lens brings far things close.
    const zoom = 0.47 / Math.tan((camera.fov * Math.PI) / 360);
    const { x, z } = camera.position;
    for (const o of list) {
      const near = Math.hypot(o.x - x, o.z - z) - o.r < o.far * Math.max(1, zoom);
      if (!o.stand) o.mesh.visible = near;
      else if (near) o.mesh.layers.disable(0);
      else o.mesh.layers.enable(0);
    }
  };
}

/** Area of an outline. Positive when it runs clockwise as seen from above. */
export function area(ring: Flat[]) {
  let sum = 0;
  ring.forEach(([x, z], i) => {
    const [a, b] = ring[(i + 1) % ring.length];
    sum += x * b - a * z;
  });
  return sum / 2;
}

export function inside(ring: Flat[], x: number, z: number) {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [[ax, az], [bx, bz]] = [ring[i], ring[j]];
    if (az > z !== bz > z && x < ((bx - ax) * (z - az)) / (bz - az) + ax) hit = !hit;
  }
  return hit;
}

export function middle(ring: Flat[]): Flat {
  let [x, z] = [0, 0];
  for (const p of ring) {
    x += p[0] / ring.length;
    z += p[1] / ring.length;
  }
  return [x, z];
}
