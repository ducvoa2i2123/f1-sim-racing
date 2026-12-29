import './offscreen';
import * as THREE from 'three';
import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import type { Car } from '../../car';
import { box } from '../../car/geo';
import { Part } from '../../car/part';
import { addDiffuser, addFloor, addFrontWing, addRearWing } from '../../car/parts/aero';
import { addAirboxAndCover, addHalo, addNose, addSurvivalCell } from '../../car/parts/chassis';
import { addGearbox } from '../../car/parts/powertrain';
import { addSidepod } from '../../car/parts/sidepod';
import { addBrake, addSuspension, addWakeDeflector, FRONT_CALIPER, FRONT_WHEEL, REAR_CALIPER, REAR_WHEEL } from '../../car/parts/wheels';
import { HEAD, torso } from '../../driver/fit';
import { PaintedCar } from '../../livery/painted';
import { wheelCover } from '../../livery/unwrap';
import { DRY } from '../../tyres/compounds';
import { FLAPS, STUFF, type Level, type Shapes } from './parts';

/**
 * Builds the full car away from the page, then boils it down to three much lighter
 * copies. Because it starts from the same code as the car the cameras follow, a change
 * to the bodywork there shows up on every rival too.
 */

/** As in `car/index.ts`, but without the engine and the see-through wheels, which paint hides. */
const RECIPE: Record<string, ((part: Part) => void)[]> = {
  frontWing: [addFrontWing],
  nose: [addNose],
  survivalCell: [addSurvivalCell],
  halo: [addHalo],
  airboxAndCover: [addAirboxAndCover],
  sidepod: [addSidepod],
  gearbox: [addGearbox],
  floor: [addFloor],
  diffuser: [addDiffuser],
  rearWing: [addRearWing],
  suspension: [addSuspension],
  brakeDuct: [(p) => addBrake(p, FRONT_WHEEL, FRONT_CALIPER), (p) => addBrake(p, REAR_WHEEL, REAR_CALIPER), (p) => addWakeDeflector(p, FRONT_WHEEL)],
};

/**
 * Triangles in the bodywork, in the flaps of each wing, inside the cockpit and in one wheel
 * at each level, steps round the discs on the wheels, and how large a loose piece has to
 * be to stay, in metres. 0 keeps everything.
 */
const LEVELS = [
  { body: 17_600, rear: 500, front: 900, cabin: 3500, tyre: 2400, round: 36, crumbs: 0 },
  { body: 9700, rear: 250, front: 550, cabin: 900, tyre: 900, round: 24, crumbs: 0 },
  { body: 7100, rear: 100, front: 300, cabin: 240, tyre: 260, round: 12, crumbs: 0.12 },
];

/** How a surface looks, for one piece of the car. */
interface Look {
  stuff: number;
  colour?: THREE.Color;
  roughness?: number;
  metalness?: number;
  coat?: number;
  /** Whether each corner has a tint of its own. */
  tinted?: boolean;
  /** Down inside the cockpit, where little light gets in. */
  sunk?: boolean;
}

/** Corners closer than this in every way are taken for one: a tenth of a millimetre, a few degrees, and three pixels of the sheet. */
const SAME = { place: 1e-4, normal: 0.12, picture: 3 / 2048 };

/** Gathers corners from many shapes into one list, joining the ones that are the same in every way. */
class Heap {
  position: number[] = [];
  /** Normal, then place on the picture. */
  attributes: number[] = [];
  colour: number[] = [];
  part: number[] = [];
  index: number[] = [];
  /** Corners by the small cube of space they are in. */
  private near = new Map<number, number[]>();

  /** `wanted` can leave out triangles by how far to the left they are. */
  add(from: THREE.BufferGeometry, look: Look, place = new THREE.Matrix4(), wanted?: (x: number) => boolean) {
    const [p, n, uv] = [from.getAttribute('position'), from.getAttribute('normal'), from.getAttribute('uv')];
    const turn = new THREE.Matrix3().getNormalMatrix(place);
    const flip = place.determinant() < 0;
    const { stuff, colour = new THREE.Color(1, 1, 1), roughness = 0.5, metalness = 0, coat = 0 } = look;
    const pictured = stuff === STUFF.sheet || stuff === STUFF.sidewall || stuff === STUFF.cover || stuff === STUFF.helmet;
    // Some shapes carry a tint for each corner, as the inside of the cockpit does.
    const tint = look.tinted ? from.getAttribute('color') : null;
    const paint = [0, 0, 0, Math.round(coat * 255)];
    const base = colour.toArray();
    const kind = [stuff, 0, Math.round(roughness * 255), Math.round(metalness * 255)];
    const [v, m] = [new THREE.Vector3(), new THREE.Vector3()];
    const first = this.position.length / 3;
    const corner = (i: number) => {
      v.fromBufferAttribute(p, i).applyMatrix4(place);
      m.fromBufferAttribute(n, i).applyMatrix3(turn).normalize();
      // Pictures are stored top row first.
      const [s, t] = pictured ? [uv.getX(i), 1 - uv.getY(i)] : [0, 0];
      // Square roots keep more steps for dark colours, which most of these are.
      // The same falling off of light as in `cockpit/interior.ts`.
      const open = look.sunk ? THREE.MathUtils.lerp(0.14, 1, THREE.MathUtils.smoothstep(v.y, 0.26, 0.8) ** 1.25) : 1;
      for (let k = 0; k < 3; k++) paint[k] = Math.round(Math.sqrt(Math.min(1, base[k] * open * (tint ? tint.getComponent(i, k) : 1))) * 255);
      const key = Math.imul(Math.round(v.x / SAME.place), 73856093) ^ Math.imul(Math.round(v.y / SAME.place), 19349663) ^ Math.imul(Math.round(v.z / SAME.place), 83492791);
      let list = this.near.get(key);
      if (!list) this.near.set(key, (list = []));
      for (const k of list) {
        // Only within one piece, so pieces that merely touch stay apart.
        if (k < first) continue;
        const [a, b] = [k * 3, k * 5];
        const { position, attributes, colour: old } = this;
        if (Math.abs(old[k * 4] - paint[0]) + Math.abs(old[k * 4 + 1] - paint[1]) + Math.abs(old[k * 4 + 2] - paint[2]) > 12) continue;
        if (Math.abs(position[a] - v.x) + Math.abs(position[a + 1] - v.y) + Math.abs(position[a + 2] - v.z) > SAME.place * 3) continue;
        if (Math.abs(attributes[b] - m.x) + Math.abs(attributes[b + 1] - m.y) + Math.abs(attributes[b + 2] - m.z) > SAME.normal) continue;
        if (Math.abs(attributes[b + 3] - s) + Math.abs(attributes[b + 4] - t) < SAME.picture) return k;
      }
      const k = this.position.length / 3;
      list.push(k);
      this.position.push(v.x, v.y, v.z);
      this.attributes.push(m.x, m.y, m.z, s, t);
      this.colour.push(...paint);
      this.part.push(...kind);
      return k;
    };
    const count = from.index ? from.index.count : p.count;
    for (let i = 0; i < count; i += 3) {
      if (wanted && !wanted(v.fromBufferAttribute(p, from.index ? from.index.getX(i) : i).applyMatrix4(place).x)) continue;
      const a = corner(from.index ? from.index.getX(i) : i);
      const b = corner(from.index ? from.index.getX(i + 1) : i + 1);
      const c = corner(from.index ? from.index.getX(i + 2) : i + 2);
      if (a !== b && b !== c && a !== c) this.index.push(a, flip ? c : b, flip ? b : c);
    }
  }
}

/** Steps round each of the tyre's turned shapes, as `tyres/tyre.ts` makes them. */
const ROUND = [256, 192, 160];
/** Uses every fourth step round a turned shape, which saves the simplifier most of its work. */
function thinned(from: THREE.BufferGeometry) {
  const count = from.getAttribute('position').count;
  const round = ROUND.find((n) => count % (n + 1) === 0 && from.index?.count === n * (count / (n + 1) - 1) * 6);
  if (!round) return from;
  const row = count / (round + 1);
  const index: number[] = [];
  for (let i = 0; i < round; i += 4) for (let j = 0; j < row - 1; j++) index.push(i * row + j, i * row + j + 1, (i + 4) * row + j, i * row + j + 1, (i + 4) * row + j + 1, (i + 4) * row + j);
  const g = new THREE.BufferGeometry();
  for (const [name, list] of Object.entries(from.attributes)) g.setAttribute(name, list);
  return g.setIndex(index);
}

/** Reads how a finished material looks, so the light car can copy it. */
function lookOf(m: THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial, stuff: number = STUFF.plain): Look {
  const colour = m.color.clone();
  // A small printed pattern, such as woven carbon, becomes its average colour.
  if (m.map?.image instanceof OffscreenCanvas) {
    const g = new OffscreenCanvas(1, 1).getContext('2d')!;
    g.imageSmoothingQuality = 'high';
    g.drawImage(m.map.image, 0, 0, 1, 1);
    const [r, green, b] = g.getImageData(0, 0, 1, 1).data;
    colour.multiply(new THREE.Color().setRGB(r / 255, green / 255, b / 255, THREE.SRGBColorSpace));
  }
  return { stuff, colour, roughness: m.roughness, metalness: m.metalness, coat: 'clearcoat' in m ? m.clearcoat : 0, tinted: m.vertexColors };
}

function gather() {
  const heap = new Heap();
  const car = { root: new THREE.Group(), parts: new Map<string, Part>() };
  for (const [name, steps] of Object.entries(RECIPE)) {
    const part = new Part(name);
    for (const step of steps) step(part);
    part.done();
    car.parts.set(name, part);
  }
  const painted = new PaintedCar(car as unknown as Car);
  painted.fit(DRY[0]);

  // Dress it in materials that only say which is which.
  const [sheet, haloPost, carbon, dark] = [0, 1, 2, 3].map(() => new THREE.MeshBasicMaterial());
  const plain = (colour: number, roughness: number, coat: number): Look => ({ stuff: STUFF.plain, colour: new THREE.Color(colour), roughness, coat });
  // The same three as in `livery/painted.ts`.
  const looks = new Map<THREE.Material, Look>([
    [sheet, { stuff: STUFF.sheet, roughness: 0.38, metalness: 0.08, coat: 1 }], [haloPost, { stuff: STUFF.post, roughness: 0.36, coat: 0.9 }],
    [carbon, plain(0x0f1012, 0.62, 0.12)], [dark, plain(0x050506, 0.85, 0)],
  ]);
  const dress = (part: Part, into: Heap) => {
    for (const o of part.children) {
      if (!(o instanceof THREE.Mesh) || !o.visible || 'isLineSegments2' in o) continue;
      into.add(o.geometry, looks.get(o.material) ?? lookOf(o.material));
    }
  };
  for (const part of car.parts.values()) {
    part.setPaint({ sheet, plain: { haloPost, carbon, dark } });
    dress(part, heap);
  }
  // The thin rod that pulls the rear one is left out, as nobody could see it from another car.
  const flaps = { rear: new Heap(), front: new Heap() };
  dress(car.parts.get('rearWing')!.moving.get('flap')!, flaps.rear);
  for (const side of car.parts.get('frontWing')!.moving.values()) dress(side, flaps.front);
  const cabin = new Heap();
  for (const group of car.root.children) {
    if (group === painted.wheels) continue;
    group.updateMatrixWorld(true);
    group.traverse((o) => {
      if (!(o instanceof THREE.Mesh)) return;
      const look = lookOf(o.material);
      if (!o.name.startsWith('interior')) return heap.add(o.geometry, look, o.matrixWorld);
      // The backs of the mirrors come with the cockpit, but they are out in the open and small, so they need the body's care.
      cabin.add(o.geometry, { ...look, sunk: true }, o.matrixWorld, (x) => Math.abs(x) < 0.42);
      heap.add(o.geometry, look, o.matrixWorld, (x) => Math.abs(x) >= 0.42);
    });
  }

  const hubs = painted.wheels.children.map((tyre) => ({ hub: tyre.position.toArray(), wide: tyre.scale.x }));
  // All four wheels are one shape, stretched and mirrored.
  const wheel = new Heap();
  const [tread, side, rim] = painted.wheels.children[2].children as [THREE.Mesh, THREE.Mesh, THREE.Group];
  wheel.add(thinned(tread.geometry), { ...lookOf(tread.material as THREE.MeshStandardMaterial), coat: 0 });
  wheel.add(thinned(side.geometry), { stuff: STUFF.sidewall, roughness: 0.62 });
  (rim.children as THREE.Mesh[]).forEach((o, i) => {
    const look = lookOf(o.material as THREE.MeshPhysicalMaterial);
    // The first two are the inner sidewall and the barrel, which look the same at any speed.
    wheel.add(thinned(o.geometry), i < 2 ? look : { ...look, stuff: STUFF.rim });
  });
  addDriver(heap);
  heap.add(box([0.07, 0.13, 0.02], [0, 0.4, -2.2]), { stuff: STUFF.lamp, colour: new THREE.Color(0x3a0606), roughness: 0.4 });
  return { heap, flaps, cabin, wheel, hubs };
}

/** A round helmet, whose picture has the visor on it, shoulders, and something to hold. */
function addDriver(heap: Heap) {
  const [x, y, z] = HEAD;
  heap.add(new THREE.SphereGeometry(1, 40, 28).scale(0.127, 0.134, 0.16).translate(x, y, z), { stuff: STUFF.helmet, roughness: 0.32, coat: 1 });
  heap.add(torso(), { stuff: STUFF.suit, roughness: 0.9 });
  for (const s of [-1, 1]) {
    heap.add(new THREE.CapsuleGeometry(0.052, 0.2, 5, 12).rotateX(-0.95).translate(s * 0.188, 0.535, 0.42), { stuff: STUFF.suit, roughness: 0.9 });
    heap.add(new THREE.CapsuleGeometry(0.036, 0.2, 5, 10).rotateX(1.15).translate(s * 0.162, 0.53, 0.66), { stuff: STUFF.suit, roughness: 0.9 });
  }
  heap.add(box([0.27, 0.15, 0.035], [0, 0.585, 0.83], [-0.21, 0, 0]), { stuff: STUFF.plain, colour: new THREE.Color(0x111214), roughness: 0.5 });
}

/** Lists of one level while it is being put together. */
class Pile {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  colour: number[] = [];
  part: number[] = [];
  index: number[] = [];

  /** Adds the corners of `heap` that some triangles still use. `moves` says what they move with, as in `Level.part`, and `wide` stretches a wheel or mirrors it. */
  add(heap: Heap, triangles: ArrayLike<number>, moves = 0, wide = 1) {
    const place = new Map<number, number>();
    const corner = (i: number) => {
      let k = place.get(i);
      if (k !== undefined) return k;
      place.set(i, (k = this.position.length / 3));
      this.position.push(heap.position[i * 3] * wide, heap.position[i * 3 + 1], heap.position[i * 3 + 2]);
      const [nx, ny, nz] = [heap.attributes[i * 5] / wide, heap.attributes[i * 5 + 1], heap.attributes[i * 5 + 2]];
      const l = Math.hypot(nx, ny, nz) / 127;
      this.normal.push(Math.round(nx / l), Math.round(ny / l), Math.round(nz / l), 0);
      this.uv.push(heap.attributes[i * 5 + 3], heap.attributes[i * 5 + 4]);
      this.colour.push(...heap.colour.slice(i * 4, i * 4 + 4));
      this.part.push(heap.part[i * 4], moves, heap.part[i * 4 + 2], heap.part[i * 4 + 3]);
      return k;
    };
    for (let t = 0; t < triangles.length; t += 3) {
      const [a, b, c] = [corner(triangles[t]), corner(triangles[t + 1]), corner(triangles[t + 2])];
      if (wide > 0) this.index.push(a, b, c);
      else this.index.push(a, c, b);
    }
  }

  level(error: number): Level {
    return {
      position: Float32Array.from(this.position), normal: Int8Array.from(this.normal), uv: Float32Array.from(this.uv),
      colour: Uint8Array.from(this.colour), part: Uint8Array.from(this.part), index: Uint32Array.from(this.index), error,
    };
  }
}

/** How much a turn of the surface, and a slip of the picture on it, count against a slip of the shape. */
const WEIGHTS = [0.06, 0.06, 0.06, 0.35, 0.35];
/** Takes away triangles until few enough are left, always the ones that change the look of the shape least. */
function simplify(heap: Heap, triangles: number, crumbs: number) {
  const position = Float32Array.from(heap.position);
  const all = crumbs ? withoutCrumbs(position, heap.index, crumbs) : Uint32Array.from(heap.index);
  return MeshoptSimplifier.simplifyWithAttributes(
    all, position, 3, Float32Array.from(heap.attributes), 5, WEIGHTS, null, Math.min(triangles * 3, all.length), 1,
    ['ErrorAbsolute'],
  );
}

/** Leaves out loose pieces smaller than `size` metres across, such as vanes and brackets that far cars do not need. */
function withoutCrumbs(position: Float32Array, index: number[], size: number) {
  // Corners at one place belong together, whatever their colours.
  const n = position.length / 3;
  const lead = Int32Array.from({ length: n }, (_, i) => i);
  const find = (i: number) => {
    while (lead[i] !== i) i = lead[i] = lead[lead[i]];
    return i;
  };
  const places = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = [0, 1, 2].map((c) => Math.round(position[i * 3 + c] * 5000)).join();
    const same = places.get(key);
    if (same === undefined) places.set(key, i);
    else lead[find(i)] = find(same);
  }
  for (let t = 0; t < index.length; t += 3) for (const k of [1, 2]) lead[find(index[t + k])] = find(index[t]);
  const boxes = new Map<number, THREE.Box3>();
  const v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const root = find(i);
    let box = boxes.get(root);
    if (!box) boxes.set(root, (box = new THREE.Box3()));
    box.expandByPoint(v.fromArray(position, i * 3));
  }
  const large = new Map([...boxes].map(([root, box]) => [root, box.getSize(v).length() >= size]));
  const out: number[] = [];
  for (let t = 0; t < index.length; t += 3) if (large.get(find(index[t]))) out.push(index[t], index[t + 1], index[t + 2]);
  return Uint32Array.from(out);
}

async function run() {
  const { heap, flaps, cabin, wheel, hubs } = gather();
  await MeshoptSimplifier.ready;
  const levels = LEVELS.map(({ body, rear, front, cabin: inside, tyre, round, crumbs }) => {
    const pile = new Pile();
    const [shape, error] = simplify(heap, body, crumbs);
    pile.add(heap, shape);
    const [behind, slip] = simplify(flaps.rear, rear, crumbs);
    pile.add(flaps.rear, behind, FLAPS.rear);
    const [ahead, slide] = simplify(flaps.front, front, crumbs);
    pile.add(flaps.front, ahead, FLAPS.front);
    pile.add(cabin, simplify(cabin, inside, crumbs * 2 + 0.05)[0]);
    const [turned] = simplify(wheel, tyre, crumbs ? 0.2 : 0);
    hubs.forEach(({ wide }, k) => {
      pile.add(wheel, turned, k + 1, wide);
      const discs = new Heap();
      discs.add(new THREE.RingGeometry(0.03, 0.214, round, 1).rotateY(Math.PI / 2).translate(0.079, 0, 0), { stuff: STUFF.veil, colour: new THREE.Color(0x17191c), roughness: 0.55, metalness: 0.4 });
      // Turned back on the right, as in `livery/painted.ts`, so its lettering is not mirrored.
      const cover = wheelCover(k < 2 ? 'front' : 'rear');
      discs.add(coarser(cover, round), { stuff: STUFF.cover, roughness: 0.4, coat: 0.6 }, new THREE.Matrix4().makeScale(1, 1, wide < 0 ? -1 : 1).setPosition(0.105, 0, 0));
      pile.add(discs, discs.index, k + 1, wide);
    });
    return pile.level(Math.max(error, slip, slide));
  });
  const shapes: Shapes = { levels, hubs: hubs.map(({ hub }) => hub) };
  postMessage(shapes, { transfer: levels.flatMap((l) => [l.position.buffer, l.normal.buffer, l.uv.buffer, l.colour.buffer, l.part.buffer, l.index.buffer]) as ArrayBuffer[] });
}

/** A ring with fewer steps round it, from one with 72. */
function coarser(ring: THREE.BufferGeometry, round: number) {
  const step = 72 / round;
  const index: number[] = [];
  for (let i = 0; i < 72; i += step) index.push(i, i + 73, i + step, i + 73, i + step + 73, i + step);
  const g = new THREE.BufferGeometry();
  for (const [name, list] of Object.entries(ring.attributes)) g.setAttribute(name, list);
  return g.setIndex(index);
}
void run();
