import * as THREE from 'three';
import { along, LEFT, RIGHT, sign, topOf, type Layout, type Side, type Stand } from './layout';
import { dice, PLACE_SHADOW, Shape, still, type Flat, type V3 } from './shapes';
import { CROWD_METRES, crowdTexture, flagTexture, seatsTexture } from './textures';
import { PIT_FRONT } from './landmarks';

const ROW = { deep: 0.82, rise: 0.44, first: 1.7 };
/** Metres of seats between two flights of steps. */
const BLOCK = 11;
const STEPS = 1.3;

/** Grandstands with people in them, and the country's flag along the straight and behind the stands. */
export function addStands(parent: THREE.Object3D, layout: Layout, time: { value: number }) {
  const plain = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
  const people = crowdMaterial(time);
  const seats = new THREE.MeshLambertMaterial({ map: seatsTexture(), vertexColors: true, side: THREE.DoubleSide });
  const flags: Flag[] = [];
  layout.stands.forEach((stand, k) => {
    const [body, crowd, deck] = [new Shape(), new Shape(), new Shape()];
    addStand(body, crowd, deck, stand, k, flags);
    parent.add(still(new THREE.Mesh(body.geometry(), plain), { cast: true }));
    parent.add(still(new THREE.Mesh(crowd.geometry(), people)));
    parent.add(still(new THREE.Mesh(deck.geometry(), seats), { cast: true }));
  });
  addTrackFlags(layout, flags);
  if (flags.length) parent.add(...flagMeshes(flags, time, flagTexture(layout.circuit.look.flag)));
}

interface Flag {
  x: number;
  y: number;
  z: number;
  /** Metres of pole below the flag's foot. */
  pole: number;
  size: number;
}

function addStand(body: Shape, crowd: Shape, deck: Shape, stand: Stand, k: number, flags: Flag[]) {
  const random = dice(100 + k);
  const ROWS = stand.rows ?? 25;
  const TOP = topOf(stand);
  const long = stand.front.slice(1).reduce((sum, p, i) => sum + Math.hypot(p[0] - stand.front[i][0], p[1] - stand.front[i][1]), 0);
  const blocks = Math.max(1, Math.round(long / (BLOCK + STEPS)));
  /** A place on the stand: `t` along it, `d` metres back from the front, `y` up. */
  const at = (t: number, d: number, y: number): V3 => {
    const [f, b] = [along(stand.front, t), along(stand.back, t)];
    const l = Math.hypot(b[0] - f[0], b[1] - f[1]);
    return [f[0] + ((b[0] - f[0]) * d) / l, y, f[1] + ((b[1] - f[1]) * d) / l];
  };
  // Which way round the outline runs decides which way its faces look.
  const [p, q, r] = [at(0, 0, 0), at(1, 0, 0), at(0, 10, 0)];
  const turned = (q[0] - p[0]) * (r[2] - p[2]) - (q[2] - p[2]) * (r[0] - p[0]) > 0;
  const face = (s: Shape, a: V3, b: V3, c: V3, d: V3, uv: [number, number, number, number] = [0, 0, 1, 1]) =>
    turned ? s.quad(b, a, d, c, [uv[2], uv[1], uv[0], uv[3]]) : s.quad(a, b, c, d, uv);

  const DEEP = ROWS * ROW.deep;
  const seat: V3[] = [[1, 0.72, 0.68], [0.95, 0.95, 0.95], [0.66, 0.78, 1]];
  const steel: V3 = [0.42, 0.43, 0.44];
  const share = STEPS / (BLOCK + STEPS);
  for (let b = 0; b < blocks; b++) {
    const [t0, t1] = [b / blocks, (b + 1) / blocks];
    const t2 = t0 + (t1 - t0) * (1 - share);
    // The slope the seats stand on, then a lighter flight of steps.
    deck.tint = seat[(b + k) % 3];
    const slide = Math.floor(random() * 12) / 12;
    face(deck, at(t0, 0, ROW.first), at(t2, 0, ROW.first), at(t2, DEEP, TOP), at(t0, DEEP, TOP), [slide, 0, slide + BLOCK / 6, ROWS / 12]);
    body.tint = [0.5, 0.5, 0.49];
    face(body, at(t2, 0, ROW.first), at(t1, 0, ROW.first), at(t1, DEEP, TOP), at(t2, DEEP, TOP));
    // Front panel, and the back, closed with cloth in panels.
    body.tint = [0.62, 0.62, 0.61];
    face(body, at(t0, -0.05, 0), at(t1, -0.05, 0), at(t1, -0.05, ROW.first + 0.9), at(t0, -0.05, ROW.first + 0.9));
    body.tint = b % 3 === 1 ? [0.45, 0.04, 0.03] : [0.5, 0.52, 0.54];
    face(body, at(t1, DEEP, 2.6), at(t0, DEEP, 2.6), at(t0, DEEP, TOP + 1.1), at(t1, DEEP, TOP + 1.1));
    body.tint = steel;
    for (const t of [t0, (t0 + t1) / 2]) {
      body.bar(at(t, DEEP + 0.15, 0), at(t, DEEP + 0.15, TOP + 1), 0.16);
      body.bar(at(t, DEEP * 0.55, 0), at(t, DEEP * 0.55, ROW.first + ROWS * 0.55 * ROW.rise), 0.14);
    }
    body.bar(at(t0, DEEP + 0.15, 0.2), at((t0 + t1) / 2, DEEP + 0.15, 2.6), 0.08);

    for (let row = 0; row < ROWS; row++) {
      // Leave a few gaps, so no two rows match.
      const [d, y] = [(row + 0.45) * ROW.deep, ROW.first + (row + 0.35) * ROW.rise];
      const u = random();
      const w = BLOCK / CROWD_METRES;
      face(crowd, at(t0, d, y), at(t2, d, y), at(t2, d + 0.12, y + 1.12), at(t0, d + 0.12, y + 1.12), [u, 0, u + w, 1]);
    }
    if (b % 2 === 0) {
      const [x, y, z] = at(t0, DEEP + 0.15, (stand.roof ? TOP + 6.2 : TOP + 1));
      flags.push({ x, y: y + 2.2, z, pole: 2.2, size: 1.5 });
    }
  }
  // The two ends.
  body.tint = [0.56, 0.57, 0.58];
  for (const t of [0, 1]) {
    const [a, c, d, e] = [at(t, 0, 0), at(t, DEEP, 0), at(t, DEEP, TOP + 1.1), at(t, 0, ROW.first + 0.9)];
    face(body, ...(t ? [a, c, d, e] : [c, a, e, d]) as [V3, V3, V3, V3]);
  }
  if (stand.roof) addRoof(body, at, blocks, ROWS * ROW.deep, TOP);
}

/** A light canopy on posts behind the last row, reaching forward over the seats. */
function addRoof(body: Shape, at: (t: number, d: number, y: number) => V3, blocks: number, DEEP: number, TOP: number) {
  const [low, high] = [TOP + 5.2, TOP + 7];
  const n = blocks * 2;
  for (let i = 0; i < n; i++) {
    const [t0, t1] = [i / n, (i + 1) / n];
    const m = (t0 + t1) / 2;
    body.tint = [0.8, 0.8, 0.78];
    // Each bay is a shallow ridge, so the front edge runs in waves.
    for (const [a, b, ya, yb] of [[t0, m, 0, 1], [m, t1, 1, 0]]) {
      body.quad(at(a, 3, high + ya), at(b, 3, high + yb), at(b, DEEP + 1.4, low + yb * 0.6), at(a, DEEP + 1.4, low + ya * 0.6));
    }
    if (i % 2) continue;
    body.tint = [0.36, 0.37, 0.39];
    body.bar(at(t0, DEEP + 0.5, 0), at(t0, DEEP + 0.5, low), 0.3);
    body.bar(at(t0, DEEP + 0.5, low - 0.2), at(t0, 3, high - 0.1), 0.22);
    body.bar(at(t0, DEEP + 0.5, low - 3.4), at(t0, 10, high - 0.6), 0.14);
  }
}

/** People cut out of a painted row. Dividing by alpha undoes the dark edge that shrinking gives a cut-out. */
export function cutout(m: THREE.MeshLambertMaterial, more?: (shader: THREE.WebGLProgramParametersWithUniforms) => void, move = '') {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      vec2 spot = vMapUv;
      ${move}
      vec4 cut = texture2D(map, spot);
      cut.rgb /= max(cut.a, 0.05);
      // Far away, thin shapes would melt into nothing, so count them for more.
      vec2 texels = fwidth(vMapUv) * vec2(textureSize(map, 0));
      cut.a *= 1.0 + 0.24 * max(0.0, log2(max(max(texels.x, texels.y), 1.0)));
      diffuseColor *= vec4(cut.rgb, min(cut.a, 1.0));`);
    more?.(shader);
  };
  // three.js tells programs apart by their source, and does not see what was handed in from outside.
  m.customProgramCacheKey = () => `${move}${more}`;
  return m;
}

export function crowdMaterial(time: { value: number }) {
  const m = new THREE.MeshLambertMaterial({ map: crowdTexture(), alphaTest: 0.42, alphaToCoverage: true, side: THREE.DoubleSide });
  // About one person in three keeps bobbing up out of their seat, each at their own pace.
  return cutout(m, (shader) => {
    shader.uniforms.time = time;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float time;');
  }, /* glsl */ `
      float seat = floor(vMapUv.x * ${(CROWD_METRES * 2).toFixed(1)});
      float own = fract(sin(seat * 12.9898) * 43758.5453);
      spot.y -= step(0.66, own) * 0.075 * pow(max(0.0, sin(time * (2.6 + own * 3.4) + seat * 1.7)), 2.0);`);
}

/** Flags on poles along both sides of the start straight, and on the pit building's roof. */
function addTrackFlags(layout: Layout, flags: Flag[]) {
  const { step, track } = layout;
  const beside = (s: number, side: Side, out: number) => {
    const i = Math.round(s / step);
    const [x, z] = layout.point(i, (layout.reach[side][i % layout.n] + out) * sign(side));
    if (!layout.home && layout.heights.at(x, z) > 5) return;
    flags.push({ x, y: 6.6, z, pole: 6.6, size: 1.5 });
    layout.heights.mark(x, z, 5);
    layout.snags.push({ x: x - 0.8, y: 5.8, z: z - 0.7, r: 1.7 });
  };
  if (!layout.home) {
    const { pit } = layout;
    for (let s = pit.wallFrom - 32; s < pit.wallTo + 60; s += 24) beside(s, pit.side === LEFT ? RIGHT : LEFT, 2.4);
    const front = layout.garageFront(12);
    front.forEach(([x, z], k) => {
      if (k % 2 && k < front.length - 1) flags.push({ x, y: 13.5, z, pole: 3.4, size: 1.8 });
    });
    return;
  }
  for (let s = 5310; s < track.length + 170; s += 24) beside(s, RIGHT, 2.4);
  for (let s = track.length + 24; s < track.length + 200; s += 24) beside(s, LEFT, 2.4);
  for (let s = 2960; s < 3440; s += 40) beside(s, RIGHT, 1.7);
  for (let s = 3560; s < 3920; s += 40) beside(s, RIGHT, 1.7);
  const { from, to } = PIT_FRONT;
  const long = Math.hypot(to[0] - from[0], to[1] - from[1]);
  const back: Flat = [(to[1] - from[1]) / long, -(to[0] - from[0]) / long];
  for (let k = 0; k <= 22; k++) {
    if ([0, 1, 10, 11, 12, 21, 22].includes(k)) continue;
    const t = k / 22;
    flags.push({ x: from[0] + (to[0] - from[0]) * t - back[0] * 2.8, y: 18.6, z: from[1] + (to[1] - from[1]) * t - back[1] * 2.8, pole: 3.4, size: 1.8 });
  }
}

/** All flags are one drawing, and the wind moves them in the shader. */
function flagMeshes(flags: Flag[], time: { value: number }, picture: THREE.Texture) {
  const cloth = new THREE.PlaneGeometry(1.5, 1, 10, 3).translate(0.75, 0.5, 0);
  const wave = (shader: THREE.WebGLProgramParametersWithUniforms) => {
    shader.uniforms.time = time;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float time;')
      .replace('#include <beginnormal_vertex>', /* glsl */ `
        float own = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.21;
        float phase = position.x * 5.2 - time * 7.0 + own;
        float hold = position.x / 1.5;
        vec3 objectNormal = normalize(vec3(-cos(phase) * 5.2 * 0.13 * hold, 0.0, 1.0));`)
      .replace('#include <begin_vertex>', /* glsl */ `
        vec3 transformed = position;
        transformed.z += sin(phase + position.y * 0.9) * 0.13 * hold;
        transformed.y -= hold * hold * 0.1;`);
  };
  const m = new THREE.MeshLambertMaterial({ map: picture, side: THREE.DoubleSide });
  m.onBeforeCompile = wave;
  const mesh = new THREE.InstancedMesh(cloth, m, flags.length);
  const poles = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.035, 0.05, 1, 6).translate(0, 0.5, 0), new THREE.MeshStandardMaterial({ color: 0xd8dadb, roughness: 0.4, metalness: 0.5 }), flags.length);
  const [at, turn, size, place] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3()];
  // A steady south-east breeze, usual for the season.
  const up = new THREE.Vector3(0, 1, 0);
  flags.forEach((f, i) => {
    turn.setFromAxisAngle(up, 2.4 + Math.sin(i * 3.7) * 0.16);
    mesh.setMatrixAt(i, at.compose(place.set(f.x, f.y - f.size, f.z), turn, size.setScalar(f.size)));
    poles.setMatrixAt(i, at.compose(place.set(f.x, f.y - f.pole, f.z), turn, size.set(1, f.pole + 0.12, 1)));
  });
  for (const o of [mesh, poles]) {
    o.castShadow = o.receiveShadow = true;
    o.layers.enable(PLACE_SHADOW);
    o.frustumCulled = false;
  }
  return [mesh, poles];
}
