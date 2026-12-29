import * as THREE from 'three';
import { mirrorX, tube } from '../car/geo';
import type { SteeringWheel } from '../steering/wheel';
import { CHEST, ELBOW, HEAD, HIPS, NECK, SHOULDER, torso } from './fit';
import { glove, panel, seams, WRIST, WRIST_SIZE } from './glove';

const { smoothstep, clamp } = THREE.MathUtils;

/** Where the glove's cuff begins, as a share of the way from the neck to the hand. It goes over the sleeve. */
const CUFF = 0.913;
/** Places along the arm where the sleeve has a ring of points. The last one turns in, to close the gap round the wrist. */
const ALONG = [...Array.from({ length: 50 }, (_, i) => (i / 49) * (CUFF - 0.003)), CUFF - 0.001, CUFF, CUFF + 0.002, ...Array.from({ length: 13 }, (_, i) => CUFF + 0.006 + (i / 12) * (0.994 - CUFF)), 1];
const RINGS = ALONG.length;
/** Points round a sleeve. */
const ROUND = 30;

export interface Body {
  /** Torso, neck, legs and sleeves, in the car's space. */
  group: THREE.Group;
  /** The gloves, which ride on the steering wheel. */
  hands: THREE.Object3D[];
  /** Colours of the overalls: the main cloth, then the stripes and panels. */
  setColours(cloth: string, accent: string): void;
  /** Keeps the arms on the steering wheel. Call after the wheel has turned. */
  follow(): void;
  /** Changes gear: the fingers of one hand pull their paddle. */
  shift(way: 'up' | 'down'): void;
  /** Moves the fingers on. Call once a frame. */
  animate(seconds: number): void;
}

/**
 * The driver from the neck down. The gloves are fixed to the steering wheel, as
 * a racing driver's hands are, and the arms bend to stay with them.
 */
export function buildBody(steering: SteeringWheel): Body {
  const bump = folds();
  const cloth = new THREE.MeshStandardMaterial({ roughness: 0.88, bumpMap: bump, bumpScale: 5 });
  const stripes = document.createElement('canvas');
  [stripes.width, stripes.height] = [512, 1024];
  const stripe = new THREE.CanvasTexture(stripes);
  stripe.colorSpace = THREE.SRGBColorSpace;
  stripe.wrapS = THREE.RepeatWrapping;
  stripe.anisotropy = 8;
  const sleeve = new THREE.MeshStandardMaterial({ map: stripe, roughness: 0.88 });
  const leather = new THREE.MeshStandardMaterial({ color: 0x17181a, roughness: 0.72 });
  const thread = new THREE.MeshStandardMaterial({ roughness: 0.8 });
  // Both sides, because the mirrored panel on the left hand is seen the other way round.
  const badge = new THREE.MeshStandardMaterial({ roughness: 0.6, side: THREE.DoubleSide });
  const knit = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.95 });
  const group = new THREE.Group();
  group.name = 'driverBody';
  const add = (g: THREE.BufferGeometry, m: THREE.Material, to: THREE.Object3D = group) => {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = mesh.receiveShadow = true;
    to.add(mesh);
    return mesh;
  };

  const trunk = torso();
  // Lay the folds evenly: once round the body is about a metre, and the rest runs down the spine.
  const [p, uv] = [trunk.getAttribute('position'), trunk.getAttribute('uv')];
  const down = new THREE.Vector3(...HIPS).sub(new THREE.Vector3(...NECK)).normalize();
  for (let i = 0; i < p.count; i++) uv.setY(i, (p.getY(i) - NECK[1]) * down.y + (p.getZ(i) - NECK[2]) * down.z);
  add(trunk, cloth);
  // The flameproof hood, between the collar and the helmet.
  add(tube([[0, NECK[1] - 0.02, NECK[2] + 0.002], [0, NECK[1] + 0.03, NECK[2] + 0.028], [0, HEAD[1] - 0.08, HEAD[2] - 0.025]], (t) => 0.066 - 0.006 * t, 16, 28), knit);
  const legs = [1, -1].map((s) => tube([[0.075 * s, 0.32, 0.6], [0.092 * s, 0.345, 0.74], [0.102 * s, 0.405, 0.94], [0.09 * s, 0.385, 1.08], [0.08 * s, 0.37, 1.2]], (t) => 0.083 - 0.036 * t, 30, 22));
  for (const g of legs) add(g, cloth);

  const right = glove();
  const skins = [right, mirrorX(right)];
  const hands = skins.map((g) => add(g, leather, steering.wheel));
  for (const [g, m] of [[seams(), thread], [panel(), badge]] as const) [g, mirrorX(g)].forEach((side, i) => (add(side, m, hands[i]).castShadow = false));

  // Wheel space has x to the driver's right, which is the car's -X.
  const arms = [1, -1].map((s) => {
    const g = new THREE.BufferGeometry();
    const n = RINGS * (ROUND + 1);
    for (const name of ['position', 'normal']) g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: n }, (_, i) => [(i % (ROUND + 1)) / ROUND, ALONG[Math.floor(i / (ROUND + 1))]]).flat(), 2));
    const idx: number[] = [];
    for (let i = 0; i < RINGS - 1; i++) {
      for (let j = 0; j < ROUND; j++) {
        const a = i * (ROUND + 1) + j;
        idx.push(...(s > 0 ? [a, a + 1, a + ROUND + 1, a + 1, a + ROUND + 2, a + ROUND + 1] : [a, a + ROUND + 1, a + 1, a + 1, a + ROUND + 1, a + ROUND + 2]));
      }
    }
    g.setIndex(idx);
    // It changes shape as the wheel turns, so a box worked out once would be wrong.
    add(g, sleeve).frustumCulled = false;
    return { side: s, geometry: g, wrist: new THREE.Vector3(-s * WRIST[0], WRIST[1], WRIST[2]) };
  });

  const [shoulder, elbow, wrist] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const UPPER = new THREE.Vector3(...SHOULDER).distanceTo(new THREE.Vector3(...ELBOW));
  const LOWER = 0.292;

  const follow = () => {
    steering.wheel.updateMatrix();
    steering.mount.updateMatrix();
    for (const { side, geometry, wrist: held } of arms) {
      shoulder.set(SHOULDER[0] * side, SHOULDER[1], SHOULDER[2]);
      wrist.copy(held).applyMatrix4(steering.wheel.matrix).applyMatrix4(steering.mount.matrix);
      bend(shoulder, wrist, elbow.set(ELBOW[0] * side, ELBOW[1], ELBOW[2]), UPPER, LOWER);
      // The walls of the cockpit are close on both sides.
      elbow.x = side * clamp(elbow.x * side, 0.1, 0.2);
      drape(geometry, side, shoulder, elbow, wrist);
    }
  };

  const setColours = (main: string, accent: string) => {
    const b = new THREE.Color(accent);
    cloth.color.set(main);
    badge.color.copy(b);
    thread.color.copy(b).lerp(new THREE.Color(0x55585d), 0.35);
    // A stripe with a thin line either side, along the outside of each arm.
    const pen = stripes.getContext('2d')!;
    const bar = (colour: string, from: number, to: number) => {
      pen.fillStyle = colour;
      pen.fillRect(0, (1 - to) * 1024, 512, (to - from) * 1024);
    };
    bar(main, 0, 1);
    pen.fillStyle = accent;
    for (const [from, to] of [[-30, 30], [36, 41], [-41, -36]]) for (const turn of [0, 512]) pen.fillRect(turn + from, 0, to - from, 1024);
    // The glove's cuff, with a coloured edge and a strap at the wrist.
    bar('#131416', CUFF - 0.0005, 1);
    bar(accent, CUFF + 0.004, CUFF + 0.014);
    bar(accent, CUFF + 0.018, CUFF + 0.0205);
    bar('#26282c', 0.966, 0.984);
    stripe.needsUpdate = true;
  };
  setColours('#202226', '#8a8d92');
  follow();

  // Seconds since each paddle was last pulled. The right hand comes first in `hands`.
  const since = { right: Infinity, left: Infinity };
  const squeeze = (side: 'left' | 'right', amount: number) => {
    steering.pull(side, amount);
    hands[side === 'right' ? 0 : 1].traverse((o) => o instanceof THREE.Mesh && o.morphTargetInfluences && (o.morphTargetInfluences[0] = amount));
  };
  return {
    group, hands, setColours, follow,
    shift(way) {
      since[way === 'up' ? 'right' : 'left'] = 0;
    },
    animate(seconds) {
      for (const side of ['left', 'right'] as const) {
        if (since[side] > 0.3) continue;
        // A quick pull, then a slower release.
        since[side] += seconds;
        squeeze(side, smoothstep(since[side], 0, 0.045) * (1 - smoothstep(since[side], 0.08, 0.2)));
      }
    },
  };
}

/** Moves `elbow` from where it would like to be to where two bones of fixed length allow. */
function bend(shoulder: THREE.Vector3, wrist: THREE.Vector3, elbow: THREE.Vector3, upper: number, lower: number) {
  const line = wrist.clone().sub(shoulder);
  const reach = clamp(line.length(), Math.abs(upper - lower) + 0.01, upper + lower - 0.004);
  line.normalize();
  const along = (upper * upper + reach * reach - lower * lower) / (2 * reach);
  // A copy, because `elbow` itself is about to be overwritten.
  const out = elbow.clone().sub(shoulder);
  out.addScaledVector(line, -out.dot(line)).normalize();
  elbow.copy(shoulder).addScaledVector(line, along).addScaledVector(out, Math.sqrt(Math.max(0, upper * upper - along * along)));
}

/** Rises from 0 to 1 and back to 0 around `middle`. */
const hump = (t: number, middle: number, width: number) => Math.exp(-(((t - middle) / width) ** 2));

/**
 * The shape of the sleeve and the cuff of the glove, as a radius for every point,
 * worked out once. Loose cloth gathers in the bend of the elbow and above the cuff.
 * `crease` is the part that depends on which way the elbow bends.
 */
const SLEEVE = (() => {
  const n = RINGS * ROUND;
  const [radius, crease] = [new Float32Array(n), new Float32Array(n)];
  const turn = Array.from({ length: ROUND }, (_, j) => (j / ROUND) * Math.PI * 2);
  ALONG.forEach((t, i) => {
    const hem = i === RINGS - 1;
    const gloved = t >= CUFF;
    // The cuff flares out over the sleeve, and is drawn in at the wrist.
    const plain = gloved
      ? THREE.MathUtils.lerp(0.0395, WRIST_SIZE + 0.0026, smoothstep(t, CUFF, 0.972)) + 0.0012 * smoothstep(t, 0.982, 1)
      : THREE.MathUtils.lerp(0.06, 0.0345, smoothstep(t, 0.24, 0.9)) + 0.004 * hump(t, 0.45, 0.12) + 0.002 * hump(t, 0.84, 0.05);
    turn.forEach((a, j) => {
      const k = i * ROUND + j;
      const gather = 0.0022 * hump(t, 0.85, 0.06) * Math.sin(t * 190 + Math.sin(a * 2) * 1.8);
      const slack = 0.0028 * Math.sin(a * 2 + t * 26 + Math.sin(t * 17) * 2) + 0.0014 * Math.sin(a * 5 - t * 41);
      const pucker = 0.0007 * hump(t, 0.972, 0.012) * Math.sin(a * 17) + 0.0009 * Math.sin(a * 3 + 1);
      radius[k] = hem ? WRIST_SIZE - 0.004 : plain + (gloved ? pucker : gather + slack);
      if (!gloved) crease[k] = 0.0052 * hump(t, 0.6, 0.085) * Math.sin(t * 118 + Math.cos(a) * 1.5);
    });
  });
  return { radius, crease, cos: turn.map(Math.cos), sin: turn.map(Math.sin) };
})();

const spots = Array.from({ length: 6 }, () => new THREE.Vector3());
const path = new THREE.CatmullRomCurve3(spots, false, 'centripetal');
const [at, ahead, along, across, up, fold, outside] = Array.from({ length: 7 }, () => new THREE.Vector3());

/** Lays a sleeve along the arm. This runs whenever the steering wheel turns, so it writes plain numbers and makes no new objects. */
function drape(g: THREE.BufferGeometry, side: number, shoulder: THREE.Vector3, elbow: THREE.Vector3, wrist: THREE.Vector3) {
  spots[0].set(...NECK).addScaledVector(CHEST, 0.01).lerp(shoulder, 0.72);
  spots[1].copy(shoulder);
  spots[2].copy(shoulder).lerp(elbow, 0.55);
  spots[3].copy(elbow);
  spots[4].copy(elbow).lerp(wrist, 0.5);
  // The cuff reaches a little past the wrist, over the end of the glove.
  spots[5].copy(wrist).sub(elbow).setLength(0.011).add(wrist);
  // The side of the elbow that faces into the bend.
  fold.copy(shoulder).lerp(wrist, 0.5).sub(elbow).normalize();
  outside.set(side, 0.25, 0);

  const [p, n] = [g.getAttribute('position'), g.getAttribute('normal')] as THREE.BufferAttribute[];
  const [pos, nrm] = [p.array, n.array];
  const { radius, crease, cos, sin } = SLEEVE;
  const row = (ROUND + 1) * 3;
  for (let i = 0; i < RINGS; i++) {
    const t = ALONG[i];
    path.getPoint(t, at);
    path.getPoint(t > 0.99 ? t - 0.01 : t + 0.01, ahead);
    along.copy(ahead).sub(at).multiplyScalar(t > 0.99 ? -1 : 1).normalize();
    across.copy(outside).addScaledVector(along, -outside.dot(along)).normalize();
    up.copy(along).cross(across).multiplyScalar(side);
    const [bendAcross, bendUp] = [across.dot(fold), up.dot(fold)];
    for (let j = 0; j <= ROUND; j++) {
      // The last point of a ring is the first one again.
      const m = j === ROUND ? 0 : j;
      const c = cos[m];
      const s = sin[m];
      const r = radius[i * ROUND + m] + crease[i * ROUND + m] * Math.max(0, bendAcross * c + bendUp * s);
      const k = i * row + j * 3;
      pos[k] = at.x + (across.x * c + up.x * s) * r;
      pos[k + 1] = at.y + (across.y * c + up.y * s) * r;
      pos[k + 2] = at.z + (across.z * c + up.z * s) * r;
    }
  }
  // Which way each point faces, from its four neighbours. Going round, they wrap past the seam.
  for (let i = 0; i < RINGS; i++) {
    const [before, after] = [Math.max(0, i - 1) * row, Math.min(RINGS - 1, i + 1) * row];
    for (let j = 0; j <= ROUND; j++) {
      const m = j === ROUND ? 0 : j;
      const l = i * row + (m === 0 ? ROUND - 1 : m - 1) * 3;
      const r = i * row + (m + 1) * 3;
      const ax = pos[r] - pos[l], ay = pos[r + 1] - pos[l + 1], az = pos[r + 2] - pos[l + 2];
      const bx = pos[after + m * 3] - pos[before + m * 3], by = pos[after + m * 3 + 1] - pos[before + m * 3 + 1], bz = pos[after + m * 3 + 2] - pos[before + m * 3 + 2];
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
      const scale = side / (Math.sqrt(nx * nx + ny * ny + nz * nz) || 1);
      const k = i * row + j * 3;
      nrm[k] = nx * scale;
      nrm[k + 1] = ny * scale;
      nrm[k + 2] = nz * scale;
    }
  }
  p.needsUpdate = n.needsUpdate = true;
}

/** Soft, random folds for the cloth of the overalls. */
function folds() {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#808080';
  g.fillRect(0, 0, 256, 256);
  let seed = 7;
  const next = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.filter = 'blur(4px)';
  for (let i = 0; i < 60; i++) {
    g.strokeStyle = next() > 0.5 ? 'rgba(255,255,255,.4)' : 'rgba(0,0,0,.4)';
    g.lineWidth = 4 + next() * 8;
    const [x, y, l, h] = [next() * 256, next() * 256, 40 + next() * 80, next() * 40 - 20];
    // Drawn again one tile over, so the pattern repeats without a seam.
    for (const dx of [-256, 0]) {
      for (const dy of [-256, 0, 256]) {
        g.beginPath();
        g.moveTo(x + dx, y + dy);
        g.quadraticCurveTo(x + dx + l * 0.5, y + dy + h * 1.6, x + dx + l, y + dy + h);
        g.stroke();
      }
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}
