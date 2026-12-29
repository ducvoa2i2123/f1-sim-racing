import * as THREE from 'three';
import { TYRE_RADIUS } from '../car/parts/wheels';
import { TEAMS } from '../livery/teams';
import { DRIVERS } from '../session/driver';
import type { Session, Telemetry } from '../session/session';
import { COMPOUNDS } from '../tyres/compounds';
import { startLamps } from './landmarks';
import helmets from './rivals/helmets.webp?url';
import { HELMETS, SUITS } from './rivals/looks';
import { SHEET_SIZE, TYRE_LAYERS, type Level, type Shapes } from './rivals/parts';
import { casterMaterial, groundMaterial, JACKED, paintMaterial, PER_CAR, SPAN, tileMaterial, TILES, type Uniforms } from './rivals/shader';
import type { Order, Sheet } from './rivals/sheets.worker';
import { CAR_SHADOW } from './shapes';
import { shadeTexture } from './textures';

const SHEETS = import.meta.glob<string>('../livery/sheets/*.webp', { query: '?url', import: 'default', eager: true });

/** Every car but the one the cameras follow, and the start lights. */
export interface Rivals {
  root: THREE.Group;
  /** Call once a frame, after the session and the camera have moved on and before the scene is drawn. */
  update(seconds: number, camera: THREE.PerspectiveCamera): void;
}

const MOST = DRIVERS.length;
/** Metres at which each level of detail gives way to the next, through a normal lens in a picture 900 pixels high. */
const REACH = [9, 42, Infinity];
/** Metres from the middle of a car that it and its shadow can reach. */
const ROUND = 4.5;
/** Further away than this, a car's own shadow is too small to see. */
const SHADED = 180;
/** Cars nearer to the full car than this can throw their shadow on it. */
const CLOSE = 9;
/** Pictures sent to the graphics card in one frame, so that they never hold it up. The first frame is slow anyway and takes all there are. */
const PER_FRAME = 2;

/** One rival, as it was last drawn. */
interface Moving {
  /** Its place in the lists of colours. */
  number: number;
  spin: number;
  pitch: number;
  roll: number;
  car: Telemetry | null;
  /** Height of the road under it, in metres. */
  height: number;
  /** Metres from the camera, as if through a normal lens. */
  away: number;
}

/**
 * Draws the other cars from three lighter copies of the full one. Each level of detail is
 * one drawing, however many cars use it. The shapes and the liveries are prepared by two
 * workers while the rest of the page loads, and the cars appear when both are ready.
 */
export async function createRivals(session: Session, renderer: THREE.WebGLRenderer, rise: (distance: number) => number): Promise<Rivals> {
  const root = new THREE.Group();
  root.name = 'rivals';
  // The liveries, then all the helmets on one, then the tyres.
  const layers = TEAMS.length + 1 + TYRE_LAYERS;
  const sheets = new THREE.DataArrayTexture(new Uint8Array(SHEET_SIZE * SHEET_SIZE * 4 * layers), SHEET_SIZE, SHEET_SIZE, layers);
  Object.assign(sheets, { colorSpace: THREE.SRGBColorSpace, magFilter: THREE.LinearFilter, minFilter: THREE.LinearMipmapLinearFilter, generateMipmaps: true, anisotropy: 8 });
  const tiles = new THREE.WebGLRenderTarget(TILES.across * TILES.size, TILES.down * TILES.size, { format: THREE.RedFormat, generateMipmaps: false });
  const depth = new THREE.DepthTexture(tiles.width, tiles.height, THREE.UnsignedIntType);
  depth.compareFunction = THREE.LessEqualCompare;
  depth.minFilter = depth.magFilter = THREE.LinearFilter;
  tiles.depthTexture = depth;
  const uniforms: Uniforms = {
    hubs: { value: [0, 1, 2, 3].map(() => new THREE.Vector3()) }, tints: { value: tints() }, sheets: { value: sheets }, shade: { value: depth },
  };

  const cars = new Map<string, Moving>(DRIVERS.map((d, number) => [d.id, { number, spin: number, pitch: 0, roll: 0, car: null, height: 0, away: 0 }]));
  const paint = paintMaterial(uniforms, TEAMS.length + 1);
  const levels = REACH.map(() => new Crowd(root, paint, 0.6));
  // The simplest shape that still has the right outline will do for shadows.
  const tiled = new THREE.Scene();
  const caster = new Crowd(tiled, tileMaterial(uniforms));
  const near = new Crowd(root, new THREE.MeshBasicMaterial());
  near.mesh.layers.set(CAR_SHADOW);
  near.mesh.castShadow = true;
  near.mesh.customDepthMaterial = casterMaterial(uniforms);
  const ground = new Crowd(root, groundMaterial(uniforms, shadeTexture()), 0.5);
  ground.setShape(new THREE.PlaneGeometry(SPAN + 1.6, SPAN + 1.6).rotateX(-Math.PI / 2));
  ground.mesh.receiveShadow = true;
  for (const level of levels) level.mesh.receiveShadow = true;

  const waiting: Sheet[] = [];
  let missing = layers + 1;
  let first = true;
  const everything = [...levels, near, ground];
  const show = (on: boolean) => everything.forEach((c) => (c.mesh.visible = on));
  show(false);

  /** Sends the pictures that have arrived to the graphics card. */
  const hang = () => {
    for (const { layer, data } of waiting.splice(0, first ? layers : PER_FRAME)) {
      (sheets.image.data as Uint8Array).set(data, layer * data.length);
      sheets.addLayerUpdate(layer);
      missing--;
    }
    sheets.needsUpdate = true;
    renderer.initTexture(sheets);
    first = false;
    // The card has its own copy now.
    if (!missing) sheets.image.data = null as unknown as Uint8Array<ArrayBuffer>;
  };
  const flat = new THREE.OrthographicCamera();
  /** Draws every car's shadow map. */
  const shade = () => {
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(tiles);
    renderer.render(tiled, flat);
    renderer.setRenderTarget(before);
  };

  const builder = new Worker(new URL('./rivals/shapes.worker.ts', import.meta.url), { type: 'module' });
  builder.onmessage = ({ data }: MessageEvent<Shapes>) => {
    data.hubs.forEach((hub, k) => uniforms.hubs.value[k].set(...hub));
    const shapes = data.levels.map(shapeOf);
    levels.forEach((level, k) => level.setShape(shapes[k]));
    near.setShape(shapes[1]);
    caster.setShape(shapes[2]);
    missing--;
    builder.terminate();
  };
  const painter = new Worker(new URL('./rivals/sheets.worker.ts', import.meta.url), { type: 'module' });
  let read = 0;
  painter.onmessage = ({ data }: MessageEvent<Sheet>) => {
    waiting.push(data);
    if (++read === layers) painter.terminate();
  };
  painter.postMessage(TEAMS.map((t): Order => ({ url: new URL(SHEETS[`../livery/sheets/${t.id}.webp`], location.href).href, colour: t.card[0] })).concat({ url: new URL(helmets, location.href).href, colour: '#d8dadc' }));

  const order: Moving[] = [];
  const seen = new THREE.Frustum();
  const view = new THREE.Matrix4();
  const place = new THREE.Sphere(new THREE.Vector3(0, 0.5, 0), ROUND);
  let shown = false;
  return {
    root,
    update(seconds, camera) {
      startLamps.value = session.lights;
      if (waiting.length) hang();
      if (missing) return;
      if (!shown) show((shown = true));
      camera.updateMatrixWorld();
      seen.setFromProjectionMatrix(view.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
      const eye = camera.position;
      const zoom = (Math.tan((camera.fov * Math.PI) / 360) / 0.466) * (900 / renderer.domElement.height);
      const mine = session.car;
      for (const c of everything) c.count = 0;
      caster.count = 0;
      let count = 0;
      for (const { id, car } of session.field) {
        const moving = cars.get(id);
        // The cameras' own car is drawn in full by `racer.ts`.
        if (!moving || id === session.driver) continue;
        settle(moving, car, seconds);
        // Even a car out of the picture can throw its shadow on the full one.
        if (Math.hypot(car.x - mine.x, car.z - mine.z) < CLOSE) near.put(moving, car, -1);
        moving.height = rise(car.distance);
        place.center.y = 0.5 + moving.height;
        place.center.x = car.x;
        place.center.z = car.z;
        if (!seen.intersectsSphere(place)) continue;
        moving.car = car;
        moving.away = Math.hypot(car.x - eye.x, eye.y - 0.5, car.z - eye.z) * zoom;
        // Nearest first, so that what they hide is never painted.
        let k = count++;
        for (; k > 0 && order[k - 1].away > moving.away; k--) order[k] = order[k - 1];
        order[k] = moving;
      }
      for (let k = 0; k < count; k++) {
        const { car, away } = order[k];
        if (!car) continue;
        const tile = away < SHADED ? k : -1;
        levels[away < REACH[0] ? 0 : away < REACH[1] ? 1 : 2].put(order[k], car, tile);
        ground.put(order[k], car, tile);
        if (tile >= 0) caster.put(order[k], car, tile);
      }
      for (const c of everything) c.send();
      caster.send();
      if (caster.count) shade();
    },
  };
}

/** Turns the wheels and leans the body, by the same rules as the full car in `racer.ts`. */
function settle(m: Moving, car: Telemetry, seconds: number) {
  const k = 1 - Math.exp(-seconds / 0.09);
  m.pitch += (THREE.MathUtils.clamp(-car.pull * 0.00034, -0.012, 0.017) - m.pitch) * k;
  m.roll += (THREE.MathUtils.clamp(-car.side * 0.0004, -0.018, 0.018) - m.roll) * k;
  m.spin = (m.spin + (car.speed * seconds) / TYRE_RADIUS) % (Math.PI * 2);
}

/** Any number of cars that share one shape, in one drawing. */
class Crowd {
  readonly mesh: THREE.Mesh<THREE.InstancedBufferGeometry>;
  count = 0;
  private list = new Float32Array(MOST * PER_CAR);
  private buffer = new THREE.InstancedInterleavedBuffer(this.list, PER_CAR);

  constructor(parent: THREE.Object3D, material: THREE.Material, order = 0) {
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry();
    g.instanceCount = 0;
    ['aPlace', 'aMotion', 'aLook', 'aMore'].forEach((name, k) => g.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, 4, k * 4)));
    this.mesh = new THREE.Mesh(g, material);
    // Its cars are all over the circuit, so its own box means nothing.
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    this.mesh.renderOrder = order;
    // Something to stand on until the real shape arrives, so the shader can be made ready.
    this.setShape(new THREE.PlaneGeometry(0.01, 0.01));
    parent.add(this.mesh);
  }

  setShape(from: THREE.BufferGeometry) {
    const g = this.mesh.geometry;
    for (const [name, list] of Object.entries(from.attributes)) g.setAttribute(name, list);
    g.setIndex(from.index);
  }

  put(m: Moving, car: Telemetry, tile: number) {
    const to = this.list;
    const o = this.count++ * PER_CAR;
    to[o] = car.x;
    to[o + 1] = car.z;
    to[o + 2] = Math.sin(car.heading);
    to[o + 3] = Math.cos(car.heading);
    to[o + 4] = m.spin;
    to[o + 5] = car.steer;
    to[o + 6] = m.pitch;
    to[o + 7] = m.roll;
    to[o + 8] = m.number;
    // On rain tyres the rules want it lit all the time.
    to[o + 9] = car.compound.tread !== 'slick' || (car.brake > 0.25 && car.pull < -12) ? 2.4 : 0;
    to[o + 10] = car.speed > 27 ? 1 : 0;
    to[o + 11] = tile;
    // Two numbers in one: the front wing in whole hundredths, and the rear one after the point.
    to[o + 12] = Math.round(car.flap * 100) + car.tail * 0.99;
    to[o + 13] = COMPOUNDS.indexOf(car.compound);
    // Lifts the whole car: a little on its jacks, or a lot on a bridge.
    to[o + 14] = car.lift + m.height / JACKED;
    to[o + 15] = car.bare;
  }

  send() {
    this.mesh.geometry.instanceCount = this.count;
    if (this.count) this.buffer.needsUpdate = true;
  }
}

function shapeOf(level: Level) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(level.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(level.normal, 4, true));
  g.setAttribute('uv', new THREE.BufferAttribute(level.uv, 2));
  g.setAttribute('aColour', new THREE.BufferAttribute(level.colour, 4, true));
  g.setAttribute('aPart', new THREE.BufferAttribute(level.part, 4));
  return g.setIndex(new THREE.BufferAttribute(level.index, 1));
}

/** Everything that differs between cars of the same shape. See `Uniforms.tints`. */
function tints() {
  const four = (colour: THREE.ColorRepresentation, w: number) => {
    const c = new THREE.Color(colour);
    return new THREE.Vector4(c.r, c.g, c.b, w);
  };
  return DRIVERS.flatMap(({ id, team }) => {
    const helmet = HELMETS.includes(id) ? HELMETS.indexOf(id) : HELMETS.length;
    return [four(team.haloPost, team.matte ? 1 : 0), new THREE.Vector4(helmet, 0, 0, team.wheelCovers ? 1 : 0), new THREE.Vector4(0, 0, 0, TEAMS.indexOf(team)), four(SUITS[team.id] ?? '#17191c', 0)];
  });
}
