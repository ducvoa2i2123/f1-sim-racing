import { MeshoptSimplifier } from 'three/addons/libs/meshopt_simplifier.module.js';
import type { V3 } from '../../shapes';
import { boot, creases, eye, EYES, face, glove, HAND, shell, skin, smooth, suit, trim, visor, type Mesh, type Solid } from './sculpt';
import { BONE, JOINTS as J, STUFF, type Figure, type Figures } from './skeleton';

/** Sculpts the crew member away from the page, and thins copies out for further away. It takes a second or two. */

type Pull = [bone: number, share: number][];

/** How far along a bone a place is, in metres from its start, and how far off its axis. */
function beside(a: V3, b: V3, x: number, y: number, z: number) {
  const [ux, uy, uz] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
  const l = Math.hypot(ux, uy, uz);
  const [px, py, pz] = [x - a[0], y - a[1], z - a[2]];
  const u = (px * ux + py * uy + pz * uz) / l;
  return { u, off: Math.sqrt(Math.max(0, px * px + py * py + pz * pz - u * u)) };
}

/** Which bones the overalls follow at a place. Joints blend over a few centimetres, as cloth does. */
function suitPull(x: number, y: number, z: number): Pull {
  const side = x >= 0 ? 0 : 1;
  const s = Math.abs(x);
  const spine: Pull = [];
  const [low, mid, top] = [smooth(0.98, 1.12, y), smooth(1.1, 1.26, y), smooth(1.45, 1.5, y)];
  spine.push([BONE.pelvis, 1 - low], [BONE.belly, low * (1 - mid)], [BONE.chest, low * mid * (1 - top)], [BONE.neck, low * mid * top]);

  const upper = beside(J.shoulder, J.elbow, s, y, z);
  const armed = smooth(-0.05, 0.07, upper.u) * (1 - smooth(0.085, 0.125, upper.off)) * smooth(0.1, 0.16, s) * (y > 0.9 ? 1 : 0);
  const lower = beside(J.elbow, J.wrist, s, y, z);
  const out = s > 0.27 ? 1 : armed;
  if (out > 0) {
    const elbow = smooth(-0.05, 0.05, lower.u);
    const wrist = smooth(0.225, 0.265, lower.u);
    return [...spine.map(([b, w]): [number, number] => [b, w * (1 - out)]), [BONE.arm[side], out * (1 - elbow)], [BONE.forearm[side], out * elbow * (1 - wrist * 0.6)], [BONE.hand[side], out * elbow * wrist * 0.6]];
  }
  if (y < 1.02) {
    const thigh = beside(J.hip, J.knee, s, y, z);
    // The seat stays with the hips longer than the front of the thigh does.
    const leg = smooth(-0.055, 0.1, thigh.u + z * 0.25);
    const shin = beside(J.knee, J.ankle, s, y, z);
    const knee = smooth(-0.065, 0.06, shin.u - z * 0.12);
    const foot = smooth(0.36, 0.41, shin.u) * 0.55;
    return [...spine.map(([b, w]): [number, number] => [b, w * (1 - leg)]), [BONE.thigh[side], leg * (1 - knee)], [BONE.shin[side], leg * knee * (1 - foot)], [BONE.foot[side], leg * knee * foot]];
  }
  return spine;
}
const glovePull = (side: 0 | 1) => (x: number, y: number, z: number): Pull => {
  const along = [0, 1, 2].reduce((sum, i) => sum + ([Math.abs(x), y, z][i] - J.wrist[i]) * HAND.along[i], 0);
  const thumb = z - J.wrist[2];
  const curl = smooth(0.07, 0.1, along) * (1 - smooth(0.036, 0.046, thumb));
  const cuff = smooth(-0.045, 0.0, along);
  return [[BONE.forearm[side], 1 - cuff], [BONE.hand[side], cuff * (1 - curl)], [BONE.fingers[side], cuff * curl]];
};
const headPull = (_x: number, y: number): Pull => {
  const up = smooth(1.47, 1.545, y);
  return [[BONE.neck, 1 - up], [BONE.head, up]];
};
const only = (bone: number) => (): Pull => [[bone, 1]];

interface Piece {
  mesh: Mesh;
  stuff: number;
  pull: (x: number, y: number, z: number) => Pull;
  /** Triangles at each level of detail. */
  most: [number, number, number];
  solid: Solid;
}

const mirrored = ({ position, normal, index }: Mesh): Mesh => ({
  position: position.map((v, i) => (i % 3 ? v : -v)), normal: normal.map((v, i) => (i % 3 ? v : -v)),
  index: index.map((_, i) => index[i - (i % 3) + [0, 2, 1][i % 3]]),
});

/** Puts pieces into one list, each thinned to its share of triangles. */
function assemble(pieces: Piece[], level: 0 | 1 | 2): Figure {
  const position: number[] = [];
  const normal: number[] = [];
  const bone: number[] = [];
  const weight: number[] = [];
  const look: number[] = [];
  const index: number[] = [];
  for (const { mesh, stuff, pull, most, solid } of pieces) {
    if (!most[level]) continue;
    const from = Float32Array.from(mesh.position);
    const [kept] = MeshoptSimplifier.simplifyWithAttributes(Uint32Array.from(mesh.index), from, 3, Float32Array.from(mesh.normal), 3, [0.035, 0.035, 0.035], null, Math.min(mesh.index.length, most[level] * 3), 1, ['ErrorAbsolute']);
    const place = new Map<number, number>();
    for (const i of kept) {
      let k = place.get(i);
      if (k === undefined) {
        place.set(i, (k = position.length / 3));
        const [x, y, z] = [mesh.position[i * 3], mesh.position[i * 3 + 1], mesh.position[i * 3 + 2]];
        const [nx, ny, nz] = [mesh.normal[i * 3], mesh.normal[i * 3 + 1], mesh.normal[i * 3 + 2]];
        position.push(x, y, z);
        normal.push(Math.round(nx * 127), Math.round(ny * 127), Math.round(nz * 127), 0);
        const pulls = pull(x, y, z).filter(([, w]) => w > 0.004).sort((a, b) => b[1] - a[1]).slice(0, 4);
        const sum = pulls.reduce((a, [, w]) => a + w, 0);
        for (let n = 0; n < 4; n++) {
          bone.push(pulls[n]?.[0] ?? 0);
          weight.push(Math.round(((pulls[n]?.[1] ?? 0) / sum) * 255));
        }
        // How much of the sky reaches it: the room there is straight out from the surface, near and further.
        const open = Math.min(1, solid(x + nx * 0.035, y + ny * 0.035, z + nz * 0.035) / 0.035) * 0.5 + Math.min(1, Math.max(0, solid(x + nx * 0.1, y + ny * 0.1, z + nz * 0.1)) / 0.1) * 0.5;
        const fold = stuff === STUFF.suit ? Math.min(1, Math.max(0, -creases(x, y, z) / 0.006)) : 0;
        look.push(stuff, Math.round(Math.max(0, open) * 255), Math.round(fold * 255), 0);
      }
      index.push(k);
    }
  }
  return { position: Float32Array.from(position), normal: Int8Array.from(normal), bone: Uint8Array.from(bone), weight: Uint8Array.from(weight), look: Uint8Array.from(look), index: Uint32Array.from(index) };
}

async function run() {
  await MeshoptSimplifier.ready;
  const cloth = skin(suit, [-0.6, 0.08, -0.2], [0.6, 1.56, 0.2], 0.0085);
  const foot = skin(boot, [0.04, -0.02, -0.13], [0.2, 0.23, 0.22], 0.006);
  const hand = skin(glove, [0.44, 0.78, -0.08], [0.68, 1.08, 0.09], 0.0034);
  const { x, y, z, r } = EYES;
  const ball = skin(eye, [x - r - 0.004, y - r - 0.004, z - r - 0.006], [x + r + 0.004, y + r + 0.004, z + r + 0.004], 0.0028);
  const glass = skin(visor, [-0.14, 1.55, -0.02], [0.14, 1.7, 0.17], 0.005);
  const both = (mesh: Mesh, stuff: number, pull: (side: 0 | 1) => Piece['pull'], most: Piece['most'], solid: Solid): Piece[] => [
    { mesh, stuff, pull: pull(0), most, solid }, { mesh: mirrored(mesh), stuff, pull: pull(1), most, solid: (a, b, c) => solid(-a, b, c) },
  ];
  const pieces: Piece[] = [
    { mesh: cloth, stuff: STUFF.suit, pull: suitPull, most: [6400, 1700, 430], solid: suit },
    ...both(foot, STUFF.boot, (s) => only(BONE.foot[s]), [420, 110, 30], boot),
    ...both(hand, STUFF.glove, glovePull, [900, 200, 34], glove),
    { mesh: skin(face, [-0.1, 1.42, -0.13], [0.1, 1.76, 0.13], 0.005), stuff: STUFF.hood, pull: headPull, most: [1700, 320, 40], solid: face },
    ...both(ball, STUFF.eye, () => only(BONE.head), [90, 0, 0], () => 1),
    { mesh: skin(shell, [-0.14, 1.49, -0.18], [0.14, 1.8, 0.17], 0.006), stuff: STUFF.helmet, pull: only(BONE.head), most: [1500, 420, 90], solid: shell },
    { mesh: skin(trim, [-0.14, 1.5, -0.18], [0.14, 1.7, 0.17], 0.0045), stuff: STUFF.trim, pull: only(BONE.head), most: [500, 90, 0], solid: () => 1 },
    // From far away the visor is simply dark.
    { mesh: glass, stuff: STUFF.trim, pull: only(BONE.head), most: [0, 0, 40], solid: () => 1 },
  ];
  const figures: Figures = {
    bodies: ([0, 1, 2] as const).map((level) => assemble(pieces, level)),
    visor: assemble([{ mesh: glass, stuff: STUFF.trim, pull: only(BONE.head), most: [420, 0, 0], solid: () => 1 }], 0),
  };
  const lists = [...figures.bodies, figures.visor].flatMap((f) => [f.position, f.normal, f.bone, f.weight, f.look, f.index]);
  postMessage(figures, { transfer: lists.map((l) => l.buffer) as ArrayBuffer[] });
}
void run();
