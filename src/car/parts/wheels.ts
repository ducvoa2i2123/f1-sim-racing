import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Compound } from '../../tyres/compounds';
import { bandOutlines, treadMaps } from '../../tyres/textures';
import { FRONT_AXLE, REAR_AXLE, traceAll, type V2, type V3 } from '../frame';
import { box, cyl, plate, smooth2, strut, tube, turned } from '../geo';
import type { Part } from '../part';

export const TYRE_RADIUS = 0.35;
export const FRONT_WHEEL = { z: FRONT_AXLE, x: 0.835, half: 0.145 };
export const REAR_WHEEL = { z: REAR_AXLE, x: 0.79, half: 0.19 };
type Wheel = typeof FRONT_WHEEL;

const circle = (r: number, x: number, z: number, from = 0, to = Math.PI * 2, n = 96): V3[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / n;
    return [x, TYRE_RADIUS + Math.sin(a) * r, z + Math.cos(a) * r];
  });

export function addWheel(part: Part, { x, z, half }: Wheel) {
  const c: V3 = [x, TYRE_RADIUS, z];
  const R = TYRE_RADIUS;
  const profile: V2[] = [
    [0.234, -0.86], [0.268, -0.97], [0.308, -1], [0.336, -0.95], [R, -0.8], [R, 0],
    [R, 0.8], [0.336, 0.95], [0.308, 1], [0.268, 0.97], [0.234, 0.86],
  ];
  const outline = smooth2(profile.map(([r, h]) => [r, h * half]), 6);
  const tyre = turned(outline, c, 128);
  // Tread coordinates: once round the tyre, and once across the running surface.
  const [pos, uv] = [tyre.getAttribute('position'), tyre.getAttribute('uv')];
  for (let i = 0; i < uv.count; i++) {
    const across = (pos.getX(i) - x) / (2 * half * 0.945);
    // The sidewalls curve back in, so push them outside the 0 to 1 that carries grooves.
    const onTread = Math.hypot(pos.getY(i) - R, pos.getZ(i) - z) > 0.336;
    uv.setXY(i, 1 - uv.getX(i), onTread ? 0.5 + across : 0.5 + Math.sign(across) * 2);
  }
  part.shell('tyre', tyre, true);

  const face = x + half;
  // Compound band, laid on the curve of the sidewall.
  const wall = outline.slice(Math.round(outline.length * 0.62));
  const bulge = (pz: number, py: number) => {
    const r = Math.hypot(pz - z, py - R);
    const i = Math.max(1, wall.findIndex((p) => p[0] <= r));
    const [a, b] = [wall[i - 1], wall[i]];
    return x + a[1] + ((b[1] - a[1]) * (r - a[0])) / (b[0] - a[0]) + 0.0015;
  };
  const band = mergeGeometries(bandOutlines().map((shape) =>
    plate(shape.map(([a, r]): V2 => [z - Math.cos(a) * r, R + Math.sin(a) * r]), bulge, 0.002)));
  part.shell('mark', band);
  // Turned round rather than mirrored, so it reads the same from both sides of the car.
  part.shell('mark', band.clone().translate(0, 0, -z).rotateY(Math.PI).translate(0, 0, z));
  for (const r of [0.276, 0.32, 0.327]) part.line('faint', circle(r, face - (r > 0.31 ? 0.004 : 0.001), z), { both: true });
  part.line('faint', circle(0.262, face - 0.003, z), { both: true });
  part.line('bold', circle(0.236, x + half * 0.87, z), { both: true });
  for (let i = 0; i < 4; i++) {
    const a = (i * Math.PI) / 2;
    const [cz, cy] = [Math.cos(a), Math.sin(a)];
    part.line('thin', [[face - 0.002, R + cy * 0.327, z + cz * 0.327], [face - 0.012, R + cy * 0.336, z + cz * 0.336]], { both: true });
  }

  // Rim: outer lip, barrel, then ten spokes set back from the lip.
  const lip = x + half * 0.88;
  part.metal('black', turned([[0.214, -0.75 * half], [0.21, 0], [0.214, 0.55 * half], [0.226, 0.7 * half], [0.235, 0.88 * half]], c, 96), true, null);
  part.metal('gunmetal', turned([[0.235, 0], [0.237, 0.004], [0.232, 0.008], [0.224, 0.002], [0.222, -0.012]], [lip, R, z], 96), true, null);
  part.line('thin', circle(0.222, lip - 0.008, z), { both: true });
  const spokeX = x + half * 0.62;
  for (let i = 0; i < 10; i++) {
    const a = ((i * 36 + 18) * Math.PI) / 180;
    const [cy, cz] = [Math.sin(a), Math.cos(a)];
    const at = (r: number, dx: number, twist = 0): V3 => [
      spokeX + dx, R + cy * r + cz * twist, z + cz * r - cy * twist,
    ];
    part.metal('gunmetal', tube([at(0.066, 0.004), at(0.12, 0.006), at(0.17, 0.008), at(0.216, 0.02)], (t) => 0.0085 - 0.003 * t, 10, 8), true, null);
    for (const s of [-1, 1]) {
      part.line('thin', [at(0.07, 0.012, s * 0.011), at(0.15, 0.014, s * 0.007), at(0.214, 0.026, s * 0.007)], { both: true });
      part.metal('gunmetal', tube([at(0.19, 0.012), at(0.216, 0.02, s * 0.016)], 0.005, 4, 6), true, null);
    }
  }

  // Hub, wheel nut and drive pegs.
  part.metal('black', turned([[0.0, 0.004], [0.05, 0.006], [0.062, 0.002], [0.062, -0.05]], [spokeX, R, z], 48), true, null);
  part.metal('steel', turned([[0.062, 0.0], [0.066, 0.012], [0.074, 0.012], [0.077, 0.0], [0.074, -0.02]], [spokeX, R, z], 64), true, null);
  part.metal('steel', turned([[0, 0.055], [0.01, 0.055], [0.013, 0.05], [0.014, 0.02], [0.024, 0.016], [0.027, 0.0]], [spokeX, R, z], 32), true, 'thin');
  for (let i = 0; i < 10; i++) {
    const a = (i * 36 * Math.PI) / 180;
    part.metal('steel', cyl(0.0042, 0.014, [spokeX + 0.006, R + Math.sin(a) * 0.042, z + Math.cos(a) * 0.042], 'x', 8), true, null);
  }
  // Drum face closing off the back of the wheel.
  part.metal('black', turned([[0.0, 0], [0.19, 0], [0.205, -0.02]], [x - half * 0.55, R, z], 64), true, null);
}

/** Disc, caliper and the scoop that feeds them. `caliper` is an outline in the side plane. */
export function addBrake(part: Part, w: Wheel, caliper: V2[]) {
  const c: V3 = [w.x + w.half * 0.12, TYRE_RADIUS, w.z];
  part.metal('gunmetal', turned([[0.074, 0.014], [0.14, 0.014], [0.143, 0.01], [0.143, -0.012], [0.074, -0.012]], c, 72), true, null);
  part.line('thin', circle(0.143, c[0] + 0.015, w.z), { both: true });
  part.line('faint', circle(0.092, c[0] + 0.015, w.z), { both: true });
  for (let i = 0; i < 54; i++) {
    const a = (i / 54) * Math.PI * 2;
    const r = 0.104 + (i % 3) * 0.014;
    part.metal('black', cyl(0.0032, 0.003, [c[0] + 0.015, TYRE_RADIUS + Math.sin(a) * r, w.z + Math.cos(a) * r], 'x', 6), true, null);
  }
  const cx = c[0] + 0.022;
  part.metal('alloy', plate(smooth2(caliper, 5, true), cx, 0.06), true, 'thin');
  const mid = caliper.reduce(([a, b], [z, y]) => [a + z / caliper.length, b + y / caliper.length], [0, 0]);
  for (const s of [-1, 0, 1]) {
    part.metal('steel', cyl(0.012, 0.012, [cx + 0.032, mid[1] + s * 0.037, mid[0]], 'x', 16), true, 'thin');
  }

  // Inboard drum and its forward-facing scoop.
  const inX = w.x - w.half;
  part.shell('clear', turned([[0.09, -0.05], [0.18, -0.045], [0.205, 0.0], [0.205, 0.08]], [inX, TYRE_RADIUS, w.z], 64), true);
  part.shell('carbon', plate([[w.z + 0.2, 0.5], [w.z + 0.23, 0.4], [w.z + 0.2, 0.26], [w.z + 0.05, 0.24], [w.z + 0.05, 0.52]], inX - 0.055, 0.01), true);
}

/** Curved deflector above the inner shoulder of the front tyre. */
export function addWakeDeflector(part: Part, w: Wheel) {
  const x0 = w.x - w.half - 0.02;
  const outline: V2[] = traceAll([[310, 446], [318, 436], [330, 431], [352, 432], [369, 434], [376, 447], [372, 458], [345, 446], [325, 447]], x0);
  part.shell('wing', plate(smooth2(outline, 5, true), x0, 0.008), true);
  part.line('bold', smooth2(outline, 5, true).map(([z, y]): V3 => [x0 + 0.006, y, z]), { closed: true, both: true });
}

export const FRONT_CALIPER: V2[] = traceAll([
  [365, 509], [374, 516], [379, 530], [380, 547], [378, 573], [369, 596], [360, 599], [358, 590], [361, 577],
  [355, 566], [354, 541], [361, 532], [358, 519],
], 0.87);
/** The rear caliper sits ahead of the axle, as in the reference. */
export const REAR_CALIPER: V2[] = traceAll([
  [1419, 516], [1428, 512], [1432, 520], [1424, 532], [1424, 552], [1428, 570], [1420, 580], [1411, 570], [1408, 550], [1410, 530],
], 0.83);

/** Wishbones, push rods, steering arm and driveshafts. */
export function addSuspension(part: Part) {
  const arm = (a: V3, b: V3, chord?: number, thick?: number) => part.shell('arm', strut(a, b, chord, thick), true);
  const f = FRONT_AXLE;
  const fx = 0.68;
  arm([fx, 0.49, f], [0.19, 0.55, f + 0.26], 0.055);
  arm([fx, 0.49, f - 0.01], [0.24, 0.55, f - 0.36], 0.055);
  arm([fx, 0.21, f], [0.16, 0.3, f + 0.22], 0.06);
  arm([fx, 0.21, f - 0.01], [0.22, 0.3, f - 0.42], 0.06);
  arm([fx - 0.03, 0.25, f - 0.02], [0.2, 0.585, f - 0.1], 0.04);
  arm([fx - 0.02, 0.41, f - 0.13], [0.18, 0.47, f - 0.16], 0.045);

  const r = REAR_AXLE;
  const rx = 0.6;
  arm([rx, 0.5, r + 0.02], [0.13, 0.53, r + 0.44], 0.06);
  arm([rx, 0.5, r - 0.01], [0.09, 0.5, r - 0.22], 0.05);
  arm([rx, 0.21, r + 0.02], [0.14, 0.27, r + 0.4], 0.065);
  arm([rx, 0.21, r - 0.01], [0.09, 0.24, r - 0.26], 0.055);
  arm([rx, 0.24, r - 0.12], [0.1, 0.28, r - 0.16], 0.04);
  arm([rx - 0.02, 0.45, r + 0.04], [0.15, 0.24, r + 0.3], 0.035);
  part.metal('steel', cyl(0.02, 0.5, [0.36, 0.35, r], 'x', 16), true);
  for (const x of [0.15, 0.57]) {
    part.metal('black', turned([[0.02, -0.05], [0.05, -0.04], [0.042, -0.02], [0.05, 0], [0.042, 0.02], [0.05, 0.04], [0.02, 0.05]], [x, 0.35, r], 24), true, null);
  }

  // Uprights.
  part.metal('gunmetal', box([0.05, 0.32, 0.09], [fx + 0.01, 0.35, f]), true);
  part.metal('gunmetal', box([0.05, 0.32, 0.1], [rx + 0.01, 0.35, r]), true);
}

/** Dresses the car's wheels as one of the five tyres. */
export function fitTyres(wheels: Part, compound: Compound) {
  const band = wheels.materials.shell('mark').uniforms;
  const { r, g, b } = band.uTint.value.set(compound.colour);
  // Pale colours need less light than deep ones to look equally strong.
  band.uBase.value = Math.min(0.5, 0.24 / (0.2126 * r + 0.7152 * g + 0.0722 * b));
  const tyre = wheels.materials.shell('tyre').uniforms;
  tyre.uTreadOn.value = compound.tread === 'slick' ? 0 : 1;
  if (compound.tread !== 'slick') tyre.uTread.value = treadMaps(compound.tread).colour;
}
