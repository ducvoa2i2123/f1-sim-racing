import * as THREE from 'three';
import type { Building, Layout } from './layout';
import { TOWN } from './towns';
import { Fronts, type Street } from './fronts';
import { area, dice, middle, Shape, still, Tiles, type Flat, type V3 } from './shapes';
import { FACADE, FACADE_SIZE, rippleTexture } from './textures';

/** Ground, streets, water, parks and every ordinary building. */
export function addCity(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture, time: { value: number }, facade: THREE.Material, board: (shape: Shape) => void) {
  addGround(parent, layout, grain);
  addStreets(parent, layout, grain);
  addWater(parent, layout, time);
  if (layout.home) addBuildings(parent, layout, facade, board);
  else addTown(parent, layout, facade);
}

/** Lets a material mix the shared noise into its colour. `body` can read `place`, metres east and south. */
export function textured(m: THREE.Material, grain: THREE.Texture, body: string, more: Record<string, THREE.IUniform> = {}) {
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { grain: { value: grain } }, more);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 place; varying vec2 vSpan;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nplace = position.xz; vSpan = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 place; varying vec2 vSpan; uniform sampler2D grain;\n${Object.keys(more).map((k) => `uniform sampler2D ${k};`).join('')}`)
      .replace('#include <color_fragment>', `#include <color_fragment>\n${body}`);
  };
  m.customProgramCacheKey = () => body;
  return m;
}

/** How far the drawn ground reaches. Haze hides it long before that. */
const HORIZON = 7000;
const SIZE = 256;

/** The colours of open ground: two that mix in patches, and the dry stalks among them. */
const GROUND = {
  grass: ['vec3(0.066, 0.098, 0.026)', 'vec3(0.125, 0.145, 0.052)', 'vec3(0.2, 0.185, 0.075)', 'vec3(0.21, 0.175, 0.125)'],
  dry: ['vec3(0.12, 0.122, 0.045)', 'vec3(0.2, 0.18, 0.082)', 'vec3(0.27, 0.225, 0.115)', 'vec3(0.25, 0.2, 0.135)'],
  sand: ['vec3(0.32, 0.25, 0.165)', 'vec3(0.41, 0.325, 0.22)', 'vec3(0.46, 0.375, 0.265)', 'vec3(0.35, 0.275, 0.185)'],
};

function addGround(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture) {
  // A small map of how built-up each place is, so streets of houses do not stand in a meadow.
  const MAP = { size: SIZE, half: layout.edge + 40 };
  const [low, high, stalk, soil] = GROUND[layout.circuit.look.ground];
  const built = new Float32Array(MAP.size * MAP.size);
  const cell = (MAP.half * 2) / MAP.size;
  const add = (x: number, z: number, much: number) => {
    const [i, j] = [Math.floor((x + MAP.half) / cell), Math.floor((z + MAP.half) / cell)];
    if (i >= 0 && j >= 0 && i < MAP.size && j < MAP.size) built[j * MAP.size + i] += much / (cell * cell);
  };
  for (const b of layout.city.buildings) add(...middle(b.points), Math.min(400, Math.abs(area(b.points))));
  const data = new Uint8Array(MAP.size * MAP.size * 4);
  for (let j = 0; j < MAP.size; j++) {
    for (let i = 0; i < MAP.size; i++) {
      let sum = 0;
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) sum += built[Math.min(MAP.size - 1, Math.max(0, j + a)) * MAP.size + Math.min(MAP.size - 1, Math.max(0, i + b))];
      data[(j * MAP.size + i) * 4] = Math.min(255, (sum / 25) * 900);
    }
  }
  const map = new THREE.DataTexture(data, MAP.size, MAP.size);
  map.magFilter = map.minFilter = THREE.LinearFilter;
  map.needsUpdate = true;

  const g = new THREE.PlaneGeometry(HORIZON * 2, HORIZON * 2, 28, 28).rotateX(-Math.PI / 2);
  const m = textured(new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 24 }), grain, /* glsl */ `
    vec4 far = texture2D(grain, place * 0.0013);
    vec4 broad = texture2D(grain, place * 0.011);
    vec4 mid = texture2D(grain, place * 0.09);
    float fine = texture2D(grain, place * 0.6).b;
    vec2 where = place / ${(MAP.half * 2).toFixed(1)} + 0.5;
    float town = texture2D(built, where).r * step(abs(where.x - 0.5), 0.5) * step(abs(where.y - 0.5), 0.5);
    vec3 grass = mix(${low}, ${high}, broad.g * 0.6 + far.r * 0.4);
    // Dry stalks among the green, and darker tufts, at arm's length and from the air.
    float tuft = texture2D(grain, place * 0.31).g;
    grass = mix(grass, ${stalk}, smoothstep(0.5, 0.8, texture2D(grain, place * 0.047).g * 0.6 + tuft * 0.4) * 0.6);
    grass *= 0.72 + 0.56 * tuft;
    vec3 earth = ${soil};
    vec3 slab = vec3(0.235, 0.228, 0.212);
    // Two sizes turned against each other, so the pattern is never seen to repeat.
    float bare = smoothstep(0.52, 0.7, broad.r * 0.32 + mid.g * 0.3 + texture2D(grain, place.yx * 0.0037 + 0.2).g * 0.38);
    vec3 c = mix(grass, earth, bare * 0.75);
    c = mix(c, slab, smoothstep(0.12, 0.5, town + (broad.g - 0.5) * 0.3));
    diffuseColor.rgb = c * (0.68 + 0.4 * mid.r + 0.3 * fine);`, { built: { value: map } });
  parent.add(still(new THREE.Mesh(g, m), { order: -6 }));
}

/** Rounds the corners of a path a little, so wide streets do not break at every point. */
function ribbon(shape: Shape, path: Flat[], width: number, y: number) {
  let run = 0;
  const half = width / 2;
  const long = path.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - path[i - 1][0], p[1] - path[i - 1][1]) : 0), 0);
  // Short pieces make up junctions, where lane lines would only cross each other.
  const lined = long > 75 ? width : -width;
  const edges = path.map((p, i) => {
    const [a, b] = [path[Math.max(0, i - 1)], path[Math.min(path.length - 1, i + 1)]];
    let [dx, dz] = [b[0] - a[0], b[1] - a[1]];
    const l = Math.hypot(dx, dz) || 1;
    [dx, dz] = [dx / l, dz / l];
    // Stretch the joint so the street keeps its width round a corner.
    const [ex, ez] = [p[0] - a[0], p[1] - a[1]];
    const el = Math.hypot(ex, ez) || 1;
    const lean = i === 0 || i === path.length - 1 ? 1 : Math.min(1.6, 1 / Math.max(0.3, (ex * dx + ez * dz) / el));
    if (i) run += Math.hypot(ex, ez);
    return { left: [p[0] + dz * half * lean, p[1] - dx * half * lean], right: [p[0] - dz * half * lean, p[1] + dx * half * lean], run };
  });
  edges.forEach((e, i) => {
    const k = shape.corner(e.right[0], y, e.right[1], 0, 1, 0, -half, e.run, [lined]);
    shape.corner(e.left[0], y, e.left[1], 0, 1, 0, half, e.run, [lined]);
    if (i === edges.length - 1) return;
    shape.triangle(k, k + 2, k + 1);
    shape.triangle(k + 1, k + 2, k + 3);
  });
}

function addStreets(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture) {
  const { city } = layout;
  const layer = (order: number) => ({ polygonOffset: true, polygonOffsetFactor: 1.4 - order * 0.35, polygonOffsetUnits: 18 - order * 5 });

  const lawn = new Shape();
  for (const ring of city.green) lawn.flat(ring, 0);
  for (const ring of city.wood) lawn.flat(ring, 0);
  const grass = textured(new THREE.MeshLambertMaterial(layer(0)), grain, /* glsl */ `
    float a = texture2D(grain, place * 0.03).g, b = texture2D(grain, place * 0.23).r, c = texture2D(grain, place * 0.9).b;
    diffuseColor.rgb = mix(vec3(0.05, 0.095, 0.02), vec3(0.1, 0.145, 0.036), a * 0.6 + b * 0.4) * (0.7 + 0.6 * c);`);
  parent.add(still(new THREE.Mesh(lawn.geometry(), grass), { order: -5 }));

  if (city.sand.length) {
    const sand = new Shape();
    for (const ring of city.sand) sand.flat(ring, 0);
    parent.add(still(new THREE.Mesh(sand.geometry(), textured(new THREE.MeshLambertMaterial(layer(0.6)), grain, /* glsl */ `
      float a = texture2D(grain, place * 0.04).g, c = texture2D(grain, place * 0.7).b;
      diffuseColor.rgb = vec3(0.39, 0.325, 0.23) * (0.66 + 0.34 * a + 0.3 * c);`)), { order: -4.7 }));
  }
  if (city.parking.length) {
    const lots = new Shape();
    for (const ring of city.parking) lots.flat(ring, 0);
    parent.add(still(new THREE.Mesh(lots.geometry(), textured(new THREE.MeshLambertMaterial(layer(1.2)), grain, /* glsl */ `
      float a = texture2D(grain, place * 0.03).g, c = texture2D(grain, place * 0.7).b;
      diffuseColor.rgb = vec3(0.165, 0.165, 0.168) * (0.7 + 0.4 * a + 0.3 * c);`)), { order: -4.4 }));
  }

  const pitches = new Shape();
  for (const p of city.pitch) {
    const court = /tennis|basket|volley|badminton|pickle/.test(p.kind);
    pitches.tint = p.kind === 'pool' ? [0.08, 0.42, 0.55] : court ? [0.06, 0.16, 0.2] : [0.05, 0.15, 0.025];
    pitches.flat(p.points, 0);
  }
  const turf = textured(new THREE.MeshLambertMaterial({ ...layer(1), vertexColors: true }), grain, 'diffuseColor.rgb *= 0.7 + 0.5 * texture2D(grain, place * 0.12).g;');
  parent.add(still(new THREE.Mesh(pitches.geometry(), turf), { order: -4.5 }));

  // Pavements first, then the roads on top of them. Roads that cross just run into each other.
  const [paths, roads] = [new Tiles(1000, 1), new Tiles(1000, 1)];
  for (const r of city.roads) {
    const [x, z] = middle(r.points);
    if (!r.race) ribbon(paths.at(x, z), r.points, r.width + (r.width > 6.5 ? 6 : 2.4), 0);
    ribbon(roads.at(x, z), r.points, r.width, 0);
  }
  const paving = textured(new THREE.MeshLambertMaterial(layer(2)), grain, /* glsl */ `
    float a = texture2D(grain, place * 0.05).g, c = texture2D(grain, place * 0.8).b;
    vec2 tile = abs(fract(place * 0.8) - 0.5);
    float seam = smoothstep(0.47, 0.5, max(tile.x, tile.y)) * (1.0 - smoothstep(0.1, 0.4, fwidth(place.x) + fwidth(place.y)));
    diffuseColor.rgb = vec3(0.3, 0.285, 0.262) * (0.66 + 0.4 * a + 0.24 * c) * (1.0 - 0.25 * seam);`);
  paths.addTo(parent, paving, { order: -4 });
  const tar = textured(new THREE.MeshLambertMaterial(layer(3)), grain, /* glsl */ `
    float a = texture2D(grain, place * 0.03).g, c = texture2D(grain, place * 0.7).b;
    diffuseColor.rgb = vec3(0.135, 0.135, 0.138) * (0.7 + 0.4 * a + 0.3 * c);
    // Lane lines, and a solid line along each edge. Narrow lanes have none.
    float w = max(fwidth(vSpan.x), 0.001);
    float half_ = abs(vWidth) * 0.5;
    float lanes = max(1.0, floor(abs(vWidth) / 3.3 + 0.2));
    float lane = abs(vWidth) / lanes;
    float to = abs(mod(vSpan.x + half_ + lane * 0.5, lane) - lane * 0.5);
    float inner = step(abs(vSpan.x), half_ - lane * 0.5) * step(0.45, fract(vSpan.y / 9.0));
    float line = clamp((0.07 - to) / w + 0.5, 0.0, 1.0) * inner;
    line = max(line, clamp((0.07 - abs(abs(vSpan.x) - half_ + 0.3)) / w + 0.5, 0.0, 1.0));
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55), line * step(6.5, vWidth) * 0.8 * (1.0 - smoothstep(0.1, 0.5, w)));`);
  const base = tar.onBeforeCompile;
  tar.onBeforeCompile = (shader, renderer) => {
    base.call(tar, shader, renderer);
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nattribute float aMore; varying float vWidth;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvWidth = aMore;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying float vWidth;');
  };
  roads.addTo(parent, tar, { order: -3 });
}

function addWater(parent: THREE.Object3D, layout: Layout, time: { value: number }) {
  const shape = new Shape();
  for (const ring of layout.city.water) shape.flat(ring, 0);
  const ripple = rippleTexture();
  const m = new THREE.MeshStandardMaterial({ color: 0x4f6259, roughness: 0.16, metalness: 0, envMapIntensity: 1.25, normalMap: ripple, polygonOffset: true, polygonOffsetFactor: 0.7, polygonOffsetUnits: 8 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.time = time;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float time;')
      .replace('#include <normal_fragment_maps>', /* glsl */ `
        vec2 a = texture2D(normalMap, vNormalMapUv * 0.045 + time * vec2(0.011, 0.007)).xy + texture2D(normalMap, vNormalMapUv * 0.16 - time * vec2(0.013, 0.021)).xy - 1.0;
        a *= 0.16;
        normal = normalize((viewMatrix * vec4(a.x, 1.0, a.y, 0.0)).xyz);`);
  };
  parent.add(still(new THREE.Mesh(shape.geometry(), m), { order: -4.2 }));
}

const hex = (list: string[]) => list.map((c) => new THREE.Color(c).toArray() as V3);
/** Paint seen on Hanoi's narrow houses: ochre, cream and pale washes. */
const HOUSE = hex(['#e8c987', '#dcb469', '#efe3c4', '#e9e6dc', '#d9d5c8', '#c3d3cd', '#b9cbd8', '#e3b9a2', '#cfd8b4', '#d8c1a0', '#f0ece2', '#c9c6be', '#d99f6c', '#a9bfae']);
const PLAIN = hex(['#d9d4c8', '#cfc9bb', '#c4bfb2', '#e0dcd2', '#d6c7a8', '#bdbab2']);
const SCHOOL = hex(['#e3b655', '#dcaa4b', '#e8c26c', '#cf8f55']);
const TIN = hex(['#8c3a2c', '#a14a35', '#3f6a8e', '#5b88a6', '#4f7d68', '#9aa3a6', '#7d8589']);
const CONCRETE = hex(['#8b8880', '#96928a', '#7d7a73', '#a09c92']);

type Look = 'house' | 'slab' | 'glass' | 'school' | 'plain' | 'shed';

function lookOf(b: Building, height: number): Look {
  if (/school|college|kindergarten/.test(b.kind)) return 'school';
  if (/commercial|hotel|retail/.test(b.kind) || /Tower|FLC|Hyatt|VFF|Plaza|Bộ Ngoại giao/.test(b.name ?? '')) return 'glass';
  if (height > 24) return 'slab';
  if (/hospital|transportation|sports_hall|museum/.test(b.kind) || area(b.points) > 420) return 'plain';
  return 'house';
}

/** The map rounds most heights to 4, 8 or 12 m. Real streets are never that even, so houses vary by a floor. */
export function heightOf(b: Building, random: () => number) {
  if (b.height !== null && b.height > 20) return b.height;
  if (b.name === 'Pearl Tower') return 60;
  if (/apartments/.test(b.kind)) return b.height ?? 48;
  if (/hospital/.test(b.kind)) return b.height ?? 20;
  const floors = Math.round((b.height ?? 12) / 3.5);
  return 3.8 + Math.max(0, floors - 1 + (area(b.points) < 420 && floors > 1 ? Math.floor(random() * 2.6) - (random() < 0.3 ? 1 : 0) : 0)) * 3.4;
}

function addBuildings(parent: THREE.Object3D, layout: Layout, facade: THREE.Material, board: (shape: Shape) => void) {
  const walls = new Tiles(420, 2);
  const tops = new Tiles(420);
  const tank = new Tiles(420);
  const random = dice(2020);
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  const fronts = new Fronts(dice(7));
  const special = (b: Building) => b.kind === 'stadium' || b.name === 'Pit Building' || b.name === 'Cung hữu nghị Việt Trung';

  for (const b of layout.buildings) {
    if (special(b)) continue;
    const height = heightOf(b, random);
    const look = lookOf(b, height);
    const [x, z] = middle(b.points);
    const [wall, top] = [walls.at(x, z), tops.at(x, z)];
    const flat = look === 'house' && b.points.length === 4;
    const tin = flat ? random() < 0.42 : look === 'plain' && height < 11;
    const parapet = tin ? 0 : 0.9;
    wall.tint = look === 'house' ? pick(HOUSE) : look === 'school' ? pick(SCHOOL) : look === 'glass' ? [0.85, 0.92, 0.96] : pick(PLAIN);
    const fade = 0.82 + random() * 0.22;
    wall.tint = wall.tint.map((c) => c * fade) as V3;
    // Close to the track, whatever sticks out of a wall is really there.
    const close = b.gap < 60 && b.height !== null && b.height < 24;
    raise(wall, b.points, height + parapet, look, random, 0, close && look === 'house' ? (s) => s.long > 2.6 && fronts.house(s) : b.gap < 60 && look === 'school' ? (s) => s.long > 7 && fronts.school(s) : undefined);
    top.tint = tin ? pick(TIN) : pick(CONCRETE);
    if (tin && flat) gable(top, b.points, height, 0.7 + random() * 0.9);
    else top.flat(b.points, height);
    if (!flat || tin) continue;
    crown(wall, top, tank.at(x, z), b.points, height, random);
  }

  fronts.addTo(parent, board);
  walls.addTo(parent, facade, { cast: true });
  const roof = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  tops.addTo(parent, roof, { cast: true });
  tank.addTo(parent, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.28, metalness: 0.85 }), { cast: true });
}

/**
 * The buildings of every other circuit: their real outlines, and their heights where the map has
 * them. Paint, roofs and windows are made up to suit the kind of town.
 */
function addTown(parent: THREE.Object3D, layout: Layout, facade: THREE.Material) {
  const [walls, tops] = [new Tiles(420, 2), new Tiles(420)];
  const random = dice(2026);
  const { town, ground } = layout.circuit.look;
  const [paints, roofs] = [hex([...TOWN[town].walls]), hex([...TOWN[town].roofs])];
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)];
  for (const b of layout.buildings) {
    const size = area(b.points);
    if (size < 12) continue;
    if (/sphere/i.test(b.name ?? '') && b.points.length > 7) {
      addSphere(parent, b);
      continue;
    }
    const height = b.height ?? (/apartments|hotel|office|commercial/.test(b.kind) && size > 250 ? 16 + Math.floor(random() * 4) * 3.3 : size > 1500 ? 11 : size > 420 ? 9 : 4.2 + Math.floor(random() * 2.4) * 2.9);
    const tall = height > 38;
    const look: Look = tall || /hotel|office|commercial|retail/.test(b.kind) ? (random() < (tall ? 0.6 : 0.35) * (town === 'warm' ? 0.3 : 1) ? 'glass' : 'slab') : /industrial|warehouse|hangar|garages|garage|shed|grandstand|service/.test(b.kind) || (size > 1500 && height < 14) ? 'shed' : 'slab';
    const [x, z] = middle(b.points);
    const [wall, top] = [walls.at(x, z), tops.at(x, z)];
    const fade = 0.82 + random() * 0.22;
    wall.tint = (look === 'glass' ? [0.85, 0.92, 0.96] : pick(paints)).map((c) => c * fade) as V3;
    // Small houses have pitched roofs, but not in the desert.
    const pitched = b.points.length === 4 && size < 420 && height < 14 && ground !== 'sand';
    raise(wall, b.points, height + (pitched ? 0 : 0.6), look, random, 0, undefined, !layout.park && height > 10 && random() < 0.6);
    // Clay tiles only on roofs small enough to be pitched.
    top.tint = pitched || (height < 14 && size < 700) ? pick(roofs) : pick(CONCRETE);
    if (pitched) gable(top, b.points, height, 1.4 + random() * 1.3);
    else top.flat(b.points, height);
  }
  walls.addTo(parent, facade, { cast: true });
  tops.addTo(parent, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { cast: true });
}

/** The Sphere in Las Vegas: 157 m across and 112 m tall, and covered in lamps. */
function addSphere(parent: THREE.Object3D, b: Building) {
  const [xs, zs] = [b.points.map((p) => p[0]), b.points.map((p) => p[1])];
  const r = (Math.max(...xs) - Math.min(...xs)) / 2;
  const ball = new THREE.SphereGeometry(r, 72, 48).translate((Math.max(...xs) + Math.min(...xs)) / 2, 112 - r, (Math.max(...zs) + Math.min(...zs)) / 2);
  const m = new THREE.MeshStandardMaterial({ color: 0x10131c, roughness: 0.35, metalness: 0.4 });
  m.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvSpot = uv;');
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSpot;').replace('#include <emissivemap_fragment>', /* glsl */ `
      // Bands of colour that run round it, as it might show on race day.
      float wave = sin(vSpot.x * 37.7 + vSpot.y * 22.0) * 0.5 + 0.5;
      vec3 show = mix(vec3(0.75, 0.02, 0.04), vec3(0.08, 0.1, 0.55), smoothstep(0.35, 0.65, wave));
      show = mix(show, vec3(0.9), smoothstep(0.47, 0.5, abs(fract(vSpot.x * 6.0 + vSpot.y * 3.5) - 0.5)));
      totalEmissiveRadiance += show * 0.55;`);
  };
  parent.add(still(new THREE.Mesh(ball, m), { cast: true }));
}

/** Walls all the way round an outline. Narrow street fronts get shops and balconies, and the long sides stay bare. */
export function raise(shape: Shape, ring: Flat[], height: number, look: Look, random: () => number, from = 0, onStreet?: (s: Street) => void, shops = true) {
  const shift = Math.floor(random() * 4) * 0.25;
  const front = random() < 0.5 ? FACADE.tubeA : FACADE.tubeB;
  const sizes = ring.map((p, i) => Math.hypot(ring[(i + 1) % ring.length][0] - p[0], ring[(i + 1) % ring.length][1] - p[1]));
  const narrow = Math.max(7, Math.min(...sizes) * 1.25);
  const base = shape.tint;
  const low: V3 = [base[0] * 0.62, base[1] * 0.62, base[2] * 0.62];
  ring.forEach((p, i) => {
    const q = ring[(i + 1) % ring.length];
    const long = sizes[i];
    if (long < 0.05) return;
    const face = (layer: number, y0: number, y1: number, tall: number) => {
      const [w, h] = FACADE_SIZE[layer];
      // Whole windows only: stretch the pattern to fit the wall.
      const bays = Math.max(1, Math.round((long / w) * 4)) / 4;
      const [u0, u1] = [shift, shift + bays];
      const [v0, v1] = [1 - (y0 - tall) / h, 1 - (y1 - tall) / h];
      const n = Math.hypot(q[1] - p[1], q[0] - p[0]);
      const [nx, nz] = [(q[1] - p[1]) / n, -(q[0] - p[0]) / n];
      shape.tint = y0 <= from ? low : base;
      const k = shape.corner(q[0], y0, q[1], nx, 0, nz, u0, v0, [layer, long]);
      shape.corner(p[0], y0, p[1], nx, 0, nz, u1, v0, [layer, long]);
      shape.tint = base;
      shape.corner(p[0], y1, p[1], nx, 0, nz, u1, v1, [layer, long]);
      shape.corner(q[0], y1, q[1], nx, 0, nz, u0, v1, [layer, long]);
      shape.triangle(k, k + 1, k + 2);
      shape.triangle(k, k + 2, k + 3);
    };
    const street = look === 'house' ? long <= narrow : true;
    if (!street) return face(FACADE.blank, from, height, from);
    const upper = look === 'house' ? front : { slab: FACADE.slab, glass: FACADE.glass, school: FACADE.school, plain: FACADE.blank, shed: FACADE.bare }[look];
    const shop = shops && (look === 'house' || look === 'slab') && from === 0 && height > 6;
    if (shop) face(FACADE.shops, 0, 3.8, 0);
    face(upper, shop ? 3.8 : from, height, shop ? 3.8 : from);
    onStreet?.({ p, q, long, height, layer: upper, shift, shop, tint: base });
  });
  shape.tint = base;
}

/** A low pitched roof of corrugated tin over a four-cornered house. */
function gable(shape: Shape, ring: Flat[], y: number, rise: number) {
  const long = (i: number) => Math.hypot(ring[(i + 1) % 4][0] - ring[i][0], ring[(i + 1) % 4][1] - ring[i][1]);
  const r = long(0) + long(2) > long(1) + long(3) ? ring : [ring[1], ring[2], ring[3], ring[0]];
  const mid = (a: Flat, b: Flat): V3 => [(a[0] + b[0]) / 2, y + rise, (a[1] + b[1]) / 2];
  const [a, b, c, d] = r.map(([x, z]): V3 => [x, y, z]);
  const [e, f] = [mid(r[0], r[3]), mid(r[1], r[2])];
  shape.quad(b, a, e, f);
  shape.quad(d, c, f, e);
  // The two triangular ends.
  shape.quad(a, d, e, e);
  shape.quad(c, b, f, f);
}

/** Stair head and steel water tank, which stand on nearly every flat roof in Hanoi. */
function crown(wall: Shape, top: Shape, tank: Shape, ring: Flat[], y: number, random: () => number) {
  const t = 0.18 + random() * 0.18;
  const spot = (u: number, v: number): Flat => {
    const [a, b, c, d] = ring;
    const p = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
    const q = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u];
    return [p[0] + (q[0] - p[0]) * v, p[1] + (q[1] - p[1]) * v];
  };
  const size = Math.min(Math.hypot(ring[1][0] - ring[0][0], ring[1][1] - ring[0][1]), Math.hypot(ring[2][0] - ring[1][0], ring[2][1] - ring[1][1]));
  if (size < 3) return;
  if (random() < 0.6) {
    const box = [spot(t, 0.12), spot(t + 0.3, 0.12), spot(t + 0.3, 0.62), spot(t, 0.62)];
    if (area(box) > 0) {
      raise(wall, box, y + 2.9, 'plain', random, y);
      top.flat(box, y + 2.9);
    }
  }
  if (random() < 0.7) {
    const [x, z] = spot(0.72, 0.3 + random() * 0.4);
    drum(tank, x, y + 0.7, z, 0.55, 1.7, random() * 3);
  }
}

/** A steel drum lying on its side. */
function drum(shape: Shape, x: number, y: number, z: number, r: number, long: number, turn: number) {
  shape.tint = [0.62, 0.64, 0.66];
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const n = 8;
  const at = (i: number, end: number): V3 => {
    const a = (i / n) * Math.PI * 2;
    const [w, h] = [Math.cos(a) * r, Math.sin(a) * r];
    return [x + c * w + (s * long * end) / 2, y + r + h, z - s * w + (c * long * end) / 2];
  };
  for (let i = 0; i < n; i++) shape.quad(at(i + 1, 1), at(i, 1), at(i, -1), at(i + 1, -1));
  for (const end of [1, -1]) for (let i = 1; i < n - 1; i += 2) shape.quad(at(0, end), at(end > 0 ? i : i + 2, end), at(i + 1, end), at(end > 0 ? i + 2 : i, end));
}

export function facadeMaterial(facades: { value: THREE.Texture }) {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.86 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.facades = facades;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec2 aMore; varying vec3 vFacade;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvFacade = vec3(uv, aMore.x);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vFacade; uniform highp sampler2DArray facades;')
      .replace('#include <color_fragment>', /* glsl */ `
        vec4 front = texture(facades, vec3(vFacade.xy, floor(vFacade.z + 0.5)));
        float glass = 1.0 - smoothstep(0.05, 0.4, front.a);
        diffuseColor.rgb = front.rgb * mix(vec3(1.0), vColor.rgb, smoothstep(0.55, 0.95, front.a));`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(0.88, 0.14, glass);');
  };
  return m;
}

