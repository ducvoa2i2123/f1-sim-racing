import * as THREE from 'three';
import { trace3, traceAll3, type V2, type V3 } from '../frame';
import { box, cyl, loft, ring, seeded, tube, turned, turnedZ } from '../geo';
import type { Part } from '../part';

const BANK = Math.PI / 4;

/** Places geometry built upright at the origin onto a cylinder bank, tilted 45 degrees outward. */
const onBank = (g: THREE.BufferGeometry, up: number, z: number) =>
  g.translate(0, up, 0).rotateZ(-BANK).translate(0, 0.27, z);

export function addPowerUnit(part: Part) {
  const Z0 = -0.46;
  const LENGTH = 0.44;
  const zc = Z0 - LENGTH / 2;
  const rand = seeded(27);

  // Crankcase and sump.
  part.metal('black', loft([Z0, zc, Z0 - LENGTH].map((z) =>
    ring(z, [[0, 0.42], [0.11, 0.4], [0.15, 0.32], [0.14, 0.22], [0.1, 0.15], [0, 0.14]])), { caps: true, per: 3 }));
  for (let i = 0; i < 5; i++) part.metal('gunmetal', box([0.3, 0.2, 0.012], [0, 0.27, Z0 - 0.02 - i * 0.1]));

  // Two banks of three cylinders: block, head and cam cover, with coils and bolts.
  part.metal('gunmetal', onBank(new THREE.BoxGeometry(0.15, 0.2, LENGTH), 0.16, zc), true, 'thin');
  part.metal('cast', onBank(new THREE.BoxGeometry(0.17, 0.075, LENGTH + 0.01), 0.295, zc), true, 'thin');
  part.metal('black', onBank(new THREE.BoxGeometry(0.15, 0.05, LENGTH - 0.03), 0.35, zc), true, 'thin');
  for (let i = 0; i < 3; i++) {
    const z = Z0 - 0.075 - i * 0.145;
    part.metal('steel', onBank(new THREE.CylinderGeometry(0.024, 0.028, 0.03, 20), 0.385, z), true, 'thin');
    part.metal('brass', onBank(new THREE.CylinderGeometry(0.009, 0.009, 0.02, 12), 0.408, z), true, null);
    for (const dx of [-0.06, 0.06]) for (const dz of [-0.05, 0.05]) {
      part.metal('steel', onBank(new THREE.CylinderGeometry(0.0065, 0.0065, 0.014, 6).translate(dx, 0, 0), 0.378, z + dz), true, null);
    }
  }
  for (let i = 0; i < 8; i++) part.metal('gunmetal', onBank(new THREE.BoxGeometry(0.156, 0.012, 0.01), 0.378, Z0 - 0.03 - i * 0.055), true, null);

  // Ribbed covers on the inner walls of the V, which face the overhead light.
  part.metal('matte', onBank(new THREE.BoxGeometry(0.012, 0.3, LENGTH + 0.014).translate(-0.088, 0, 0), 0.205, zc), true);
  for (let i = 0; i < 9; i++) part.metal('black', onBank(new THREE.BoxGeometry(0.01, 0.27, 0.008).translate(-0.097, 0, 0), 0.205, Z0 - 0.02 - i * 0.05), true, null);
  // Timing covers closing the front of each bank, and the crank pulley.
  part.metal('matte', onBank(new THREE.BoxGeometry(0.182, 0.33, 0.018), 0.215, Z0 + 0.012), true, 'thin');
  for (const dx of [-0.08, 0.08]) for (const up of [0.08, 0.16, 0.24, 0.35]) {
    part.metal('steel', onBank(new THREE.CylinderGeometry(0.005, 0.005, 0.01, 8).rotateX(Math.PI / 2).translate(dx, 0, 0), up, Z0 + 0.024), true, null);
  }
  for (const up of [0.17, 0.31]) part.metal('gunmetal', onBank(new THREE.CylinderGeometry(0.036, 0.04, 0.014, 28).rotateX(Math.PI / 2), up, Z0 + 0.026), true, 'thin');
  part.metal('gunmetal', cyl(0.06, 0.03, [0, 0.25, Z0 + 0.018], 'z', 32), false, 'thin');

  // Plenum between the banks, with its runners.
  const plenum = (z: number, w: number, top: number): V3[] => ring(z, [[0, top], [w * 0.7, top - 0.008], [w, top - 0.045], [w * 0.92, top - 0.12], [w * 0.5, top - 0.15], [0, top - 0.155]]);
  // Domed front, because a flat end would mirror the studio lights.
  const dome = (size: number, z: number) => plenum(-0.47, 0.13, 0.8).map(([x, y]): V3 => [x * size, 0.722 + (y - 0.722) * size, z]);
  part.metal('gunmetal', loft([dome(0.06, -0.425), dome(0.6, -0.434), plenum(-0.47, 0.13, 0.8), plenum(-0.52, 0.2, 0.83), plenum(-0.68, 0.21, 0.83), plenum(-0.84, 0.19, 0.815), plenum(-0.9, 0.11, 0.78)], { caps: true, per: 5 }), false, null);
  for (let i = 0; i < 7; i++) {
    const z = -0.52 - i * 0.055;
    part.line('faint', plenum(z, 0.212, 0.832).slice(0, 26), { both: false });
    part.metal('steel', box([0.02, 0.012, 0.012], [0.205, 0.77, z]), true, null);
  }
  for (let i = 0; i < 6; i++) {
    const z = -0.5 - i * 0.07;
    part.metal('gunmetal', tube([[0.1, 0.7, z], [0.15, 0.665, z], [0.17, 0.61, z], [0.2, 0.57, z]], 0.02, 12, 12), true);
  }

  // Outer cover on each side, with its flanges, bolts and etched panel lines.
  const face = 0.262;
  const corner0 = trace3(1041, 408, face);
  const corner1 = trace3(1126, 468, face);
  const [yTop, yLow, zA, zB] = [corner0[1], corner1[1], corner0[2], corner1[2]];
  part.metal('black', box([0.1, yTop - yLow, zA - zB], [face - 0.05, (yTop + yLow) / 2, (zA + zB) / 2]), true, 'thin');
  for (const y of [yLow - 0.004, (yTop + yLow) / 2 + 0.018, yTop + 0.003]) {
    part.metal('gunmetal', box([0.112, 0.011, zA - zB + 0.014], [face - 0.05, y, (zA + zB) / 2]), true, 'faint');
    for (let i = 0; i < 9; i++) part.metal('steel', cyl(0.0038, 0.008, [face + 0.008, y, zA - ((zA - zB) * i) / 8], 'x', 6), true, null);
  }
  for (let i = 0; i < 22; i++) {
    // Short right-angled runs, like the seams on a casting.
    const p: V3 = [face + 0.002, rand(yLow + 0.015, yTop - 0.015), rand(zB + 0.05, zA - 0.01)];
    const q: V3 = [p[0], p[1], p[2] - rand(0.015, 0.05)];
    const r: V3 = [p[0], Math.min(yTop - 0.006, Math.max(yLow + 0.008, p[1] + rand(-0.04, 0.04))), q[2]];
    part.line(i % 3 ? 'faint' : 'thin', [p, q, r, [r[0], r[1], Math.max(zB, r[2] - rand(0.005, 0.03))]], { both: true });
  }
  for (const [py, pz] of [[0.25, 0.2], [0.3, 0.55], [0.25, 0.85], [0.75, 0.3], [0.72, 0.7]]) {
    part.metal('gunmetal', cyl(0.012, 0.016, [face + 0.006, yLow + (yTop - yLow) * py, zA - (zA - zB) * pz], 'x', 18), true, 'thin');
  }

  // Small connectors and fittings. Fixed seed, so always the same.
  const kinds = ['black', 'gunmetal', 'black', 'steel'] as const;
  for (let i = 0; i < 110; i++) {
    const top = i % 2 === 0;
    const at: V3 = top ? [rand(0.05, 0.25), yTop + rand(0, 0.022), rand(zB, zA)] : [rand(0.2, 0.27), rand(0.5, yLow - 0.01), rand(-0.93, -0.46)];
    const g = i % 3
      ? box([rand(0.008, 0.02), rand(0.007, 0.018), rand(0.008, 0.026)], at, [0, 0, rand(-0.3, 0.3)])
      : cyl(rand(0.004, 0.009), rand(0.012, 0.03), at, (['x', 'y', 'z'] as const)[(i / 3) % 3], 10);
    part.metal(kinds[i % 4], g, true, 'faint');
  }
  // Wiring loom, hard lines and hoses, thickest at the bottom of the bundle.
  for (let i = 0; i < 64; i++) {
    const high = i % 3 !== 0;
    const x = high ? rand(0.06, 0.27) : rand(0.27, 0.29);
    const y = high ? yTop + rand(0.004, 0.03) : rand(0.5, yTop);
    const z = rand(-0.72, -0.42);
    const run = rand(0.1, 0.34);
    const sag = high ? rand(-0.01, 0.016) : rand(-0.06, 0.03);
    part.metal(i % 4 === 0 ? 'steel' : i % 4 === 1 ? 'gunmetal' : 'black', tube([
      [x, y - rand(0.01, 0.04), z + 0.012], [x, y, z], [x + rand(-0.01, 0.01), y + sag, z - run * 0.45], [x + rand(-0.02, 0.015), y + rand(-0.02, 0.012), z - run * 0.85], [x - rand(0, 0.03), y - rand(0.02, 0.07), z - run],
    ], rand(0.0018, 0.0052), 22, 6), true, null);
  }

  addTurbo(part, rand);
  addHybrid(part, rand);
  addExhaust(part);
}

function addTurbo(part: Part, rand: (a?: number, b?: number) => number) {
  const c: V3 = [0, 0.6, -0.985];
  // Scrolls: a tube that tightens as it wraps the shaft.
  for (const [z, r, kind] of [[-0.95, 0.075, 'cast'], [-1.03, 0.07, 'titanium']] as const) {
    const scroll = Array.from({ length: 15 }, (_, i): V3 => {
      const a = (i / 14) * Math.PI * 1.9;
      return [Math.cos(a) * (r + 0.002 * i), c[1] + Math.sin(a) * (r + 0.002 * i), z];
    });
    part.metal(kind, tube(scroll, (t) => 0.018 + 0.017 * t, 60, 14), false, null);
  }
  part.metal('steel', turnedZ([[0.0, -0.09], [0.05, -0.085], [0.055, -0.05], [0.032, -0.02], [0.032, 0.02], [0.055, 0.05], [0.05, 0.1], [0, 0.105]], c), false, 'thin');
  part.metal('gunmetal', tube([[0, 0.72, -0.86], [0, 0.71, -0.94], [0.02, 0.64, -0.94]], 0.04, 20));

  // Wastegate, valve and the warm-coloured plumbing seen above the pipes.
  part.metal('brass', cyl(0.024, 0.05, trace3(1150, 444, 0.2), 'y', 20), true, 'thin');
  part.metal('brass', tube(traceAll3([[1151, 447], [1150, 470], [1148, 488], [1137, 498], [1118, 492], [1095, 483], [1066, 476], [1034, 466], [1014, 462]], 0.24), 0.0105, 50, 12), true, null);
  part.metal('steel', tube(traceAll3([[1130, 445], [1150, 446], [1172, 448], [1192, 451]], 0.21), 0.017, 20), true, 'thin');
  part.metal('gunmetal', cyl(0.03, 0.05, trace3(1140, 445, 0.21), 'z', 20), true, 'thin');
  for (let i = 0; i < 26; i++) {
    const p = trace3(rand(1115, 1190), rand(440, 520), 0.16);
    part.metal(i % 4 ? 'gunmetal' : 'steel', i % 2 ? cyl(rand(0.007, 0.018), rand(0.02, 0.05), p, i % 3 ? 'z' : 'x', 12) : box([0.03, rand(0.015, 0.045), rand(0.015, 0.05)], p), true, i % 2 ? 'thin' : 'faint');
  }
}

/** The motor-generator housing: the ribbed drum between engine and gearbox. */
function addHybrid(part: Part, rand: (a?: number, b?: number) => number) {
  const y = 0.395;
  const z0 = -1.035;
  const z1 = -1.255;
  const r = 0.188;
  part.metal('black', turnedZ([[0, z1], [r - 0.012, z1], [r - 0.012, z0], [0, z0]], [0, y, 0], 40), false, null);
  for (const z of [z0, z0 - 0.018, -1.145, z1 + 0.018, z1]) {
    part.metal('cast', turnedZ([[r - 0.012, -0.007], [r + 0.006, -0.007], [r + 0.006, 0.007], [r - 0.012, 0.007]], [0, y, z], 48), false, 'thin');
  }
  const ribs = 18;
  for (let i = 0; i < ribs; i++) {
    const a = (i / ribs) * Math.PI * 2;
    const at = (rr: number, z: number): V3 => [Math.cos(a) * rr, y + Math.sin(a) * rr, z];
    part.metal('gunmetal', box([0.014, 0.016, z0 - z1], at(r - 0.002, (z0 + z1) / 2), [0, 0, a]), false, 'thin');
    for (const z of [z0 - 0.009, -1.145, z1 + 0.009]) part.metal('steel', box([0.016, 0.014, 0.018], at(r + 0.008, z), [0, 0, a]), false, 'faint');
    if (i % 2) part.metal('gunmetal', box([0.012, 0.045, 0.055], at(r - 0.004, i % 4 === 1 ? -1.09 : -1.2), [0, 0, a]), false, 'faint');
  }
  // Collar that joins it to the engine.
  part.metal('black', turnedZ([[0.05, 0.1], [0.09, 0.09], [0.075, 0.075], [0.09, 0.06], [0.075, 0.045], [0.09, 0.03], [0.12, 0.012], [0.15, 0]], [0, y, z0], 40), false, null);
  // Cables over the top.
  for (let i = 0; i < 9; i++) {
    const x = rand(0.03, 0.17);
    const h = Math.sqrt(Math.max(0, r * r - x * x));
    part.metal(i % 3 ? 'black' : 'steel', tube([[x, 0.62, -0.95], [x + 0.01, y + h + rand(0.04, 0.1), -1.05], [x, y + h + rand(0.03, 0.08), -1.18], [x * 0.7, y + h * 0.8, -1.32]], rand(0.005, 0.01), 24, 8), true, null);
  }
}

function addExhaust(part: Part) {
  const x = 0.3;
  // The two large pipes in the picture that fold back on themselves.
  const upper = traceAll3([[1062, 474], [1066, 490], [1080, 500], [1105, 506], [1128, 516], [1147, 531], [1160, 545], [1174, 553], [1184, 566], [1180, 580], [1164, 588], [1140, 594], [1100, 598], [1055, 601]], x);
  part.metal('titanium', tube(upper, 0.0255, 130, 22), true, null);
  const lower = traceAll3([[1064, 577], [1088, 580], [1113, 579], [1136, 571], [1153, 564], [1160, 555], [1150, 547], [1128, 536], [1096, 520], [1070, 508]], x + 0.03);
  part.metal('titanium', tube(lower, (t) => 0.028 - 0.012 * t, 110, 22), true, null);
  part.metal('titanium', tube(traceAll3([[1090, 494], [1100, 512], [1126, 530], [1150, 552], [1166, 566]], x - 0.06), 0.02, 60, 18), true, null);
  // Weld rings, square to each pipe.
  for (const [path, list, r] of [[upper, [0.14, 0.27, 0.4, 0.55, 0.72, 0.86], 0.0265], [lower, [0.12, 0.3, 0.46], 0.027]] as const) {
    const curve = new THREE.CatmullRomCurve3(path.map((p) => new THREE.Vector3(...p)), false, 'centripetal');
    for (const t of list) {
      const g = new THREE.TorusGeometry(r, 0.0018, 6, 28);
      g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), curve.getTangentAt(t)));
      g.translate(...(curve.getPointAt(t).toArray() as V3));
      part.metal('steel', g, true, null);
    }
  }
  part.metal('gunmetal', cyl(0.036, 0.05, trace3(1062, 578, x + 0.03), 'z', 24), true, 'thin');
  // Tailpipe over the gearbox.
  part.metal('black', tube([[0, 0.6, -1.05], [0, 0.595, -1.2], [0, 0.555, -1.4], [0, 0.54, -1.75], [0, 0.55, -2.15]], 0.042, 70, 24), false, null);
}

export function addGearbox(part: Part) {
  const y = 0.385;
  const drum: V2[] = [[0, -0.165], [0.13, -0.165], [0.148, -0.15], [0.15, -0.09], [0.152, -0.03], [0.162, -0.02], [0.162, 0], [0, 0]];
  part.metal('cast', turnedZ(drum, [0, y, -1.258], 56), false, 'thin');
  for (const z of [-1.3, -1.345, -1.39]) part.metal('steel', turnedZ([[0.149, -0.003], [0.155, -0.002], [0.155, 0.002], [0.149, 0.003]], [0, y, z], 56), false, null);
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    part.metal('steel', cyl(0.0065, 0.018, [Math.cos(a) * 0.153, y + Math.sin(a) * 0.153, -1.262], 'z', 8), false, null);
    part.metal('steel', cyl(0.005, 0.012, [Math.cos(a) * 0.138, y + Math.sin(a) * 0.138, -1.426], 'z', 8), false, null);
  }
  part.metal('gunmetal', box([0.02, 0.05, 0.07], [0.15, 0.43, -1.33]), true, 'thin');
  part.metal('gunmetal', box([0.02, 0.035, 0.05], [0.152, 0.33, -1.36]), true, 'thin');

  // Main case narrowing to the differential, then the crash structure behind it.
  const box8 = (z: number, w: number, top: number, bottom: number) =>
    ring(z, [[0, top], [w * 0.75, top - 0.008], [w, top - 0.05], [w, bottom + 0.05], [w * 0.7, bottom + 0.008], [0, bottom]]);
  part.metal('gunmetal', loft([box8(-1.42, 0.125, 0.51, 0.25), box8(-1.55, 0.115, 0.505, 0.24), box8(-1.7, 0.11, 0.49, 0.23), box8(-1.92, 0.09, 0.47, 0.25)], { caps: true, per: 4 }), false, null);
  for (const z of [-1.48, -1.56, -1.64, -1.88]) part.line('thin', box8(z, 0.121, 0.512, 0.236), { closed: true });
  part.metal('cast', turned([[0, 0.02], [0.05, 0.02], [0.085, 0.005], [0.092, -0.02], [0, -0.02]], [0.11, 0.35, -1.8], 40), true, 'thin');
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    part.metal('steel', cyl(0.005, 0.01, [0.128, 0.35 + Math.sin(a) * 0.07, -1.8 + Math.cos(a) * 0.07], 'x', 8), true, null);
  }
  part.shell('wing', loft([box8(-1.92, 0.085, 0.46, 0.27), box8(-2.1, 0.07, 0.445, 0.29), box8(-2.38, 0.05, 0.43, 0.32)], { caps: true, per: 5 }));

  // Hydraulics and rear dampers along the top.
  part.metal('steel', tube(traceAll3([[1252, 450], [1262, 464], [1276, 477], [1300, 479], [1318, 488], [1340, 505], [1372, 518]], 0.13), 0.012, 50, 12), true, null);
  part.metal('gunmetal', cyl(0.021, 0.16, trace3(1332, 484, 0.12), 'z', 20), true, 'thin');
  for (const px of [1308, 1318, 1346, 1356]) part.metal('steel', cyl(0.025, 0.01, trace3(px, 484, 0.12), 'z', 20), true, 'thin');
  part.metal('black', tube(traceAll3([[1302, 505], [1330, 500], [1372, 498]], 0.16), 0.008, 20, 8), true, null);
  part.metal('steel', tube(traceAll3([[1272, 584], [1276, 570], [1290, 562], [1312, 555], [1330, 545]], 0.18), 0.008, 30, 8), true, null);
}
