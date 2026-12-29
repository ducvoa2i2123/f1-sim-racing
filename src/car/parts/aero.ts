import * as THREE from 'three';
import { trace, traceAll, traceAll3, type V2, type V3 } from '../frame';
import { loft, mirrorX, plate, ring, smooth, smooth2, tube, wing, type WingStation } from '../geo';
import type { Part } from '../part';

const mirrored = (half: WingStation[]): WingStation[] => [...half.slice(1).reverse().map((s) => ({ ...s, x: -s.x })), ...half];
const lerp = THREE.MathUtils.lerp;

/**
 * On a straight, the flaps behind the front wing's main plane turn as one and lie flatter, as on the
 * 2026 cars. Each side has its own hinge, close to the front edge of its flaps and swept back with them.
 * This is the one on the car's left: a place on it, which way it runs, and how far the flaps turn.
 */
export const FRONT_HINGE = { at: [0.12, 0.196, 2.763] as V3, along: new THREE.Vector3(0.805, -0.007, -0.233).normalize() };
export const FRONT_TRAVEL = THREE.MathUtils.degToRad(22);

export function addFrontWing(part: Part) {
  // Leading edge of the main plane, from the nose out to the endplate.
  const spanX = [0, 0.3, 0.55, 0.78, 0.925];
  const leadZ = [3.055, 3.0, 2.92, 2.82, 2.72];
  const leadY = [0.166, 0.163, 0.16, 0.157, 0.154];
  // Each element sits behind and above the one before it.
  const elements = [
    { back: 0, up: 0, chord: 0.25, angle: 5 },
    { back: 0.215, up: 0.026, chord: 0.155, angle: 15 },
    { back: 0.335, up: 0.07, chord: 0.135, angle: 25 },
    { back: 0.43, up: 0.13, chord: 0.12, angle: 33 },
  ];
  const [left, right] = [part.piece('left'), part.piece('right')];
  elements.forEach((e, k) => {
    const from = k === 0 ? 0 : 1;
    const half = spanX.slice(from).map((x, i): WingStation => {
      const j = i + from;
      const s = lerp(1, 0.78, Math.max(0, (x - 0.5) / 0.43));
      return { x: k === 0 ? x : Math.max(x, 0.15), z: leadZ[j] - e.back * s, y: leadY[j] + e.up * s, chord: e.chord * s, angle: e.angle, thick: k === 0 ? 0.055 : 0.075, camber: 0.05 };
    });
    if (k === 0) part.shell('wing', wing(mirrored(half)));
    else {
      const flap = wing([{ ...half[0], x: 0.12 }, ...half.slice(1)]);
      left.shell('wing', flap);
      right.shell('wing', mirrorX(flap));
    }
  });

  part.line('bold', smooth(spanX.map((sx, i): V3 => [sx, leadY[i], leadZ[i] + 0.002]), 6), { both: true });

  // Endplate, traced from the picture.
  const x = 0.93;
  const outline: V2[] = [
    ...smooth2(traceAll([[45, 612], [67, 567], [84, 543], [100, 528], [120, 519], [140, 514], [166, 508]], x), 6),
    ...traceAll([[167, 580], [171, 590], [177, 604], [152, 607], [128, 610], [93, 613]], x),
  ];
  part.shell('panel', plate(outline, x, 0.008), true);
  part.line('bold', outline.map(([z, y]): V3 => [x + 0.005, y, z]), { closed: true, both: true });
  // The curl along the outside of the endplate.
  part.line('bold', smooth(traceAll3([[52, 584], [75, 584], [100, 578], [130, 565], [160, 549]], x + 0.012), 8), { both: true });
  const curl = traceAll([[52, 584], [75, 584], [100, 578], [130, 565], [160, 549]], x);
  part.shell('wing', loft([
    curl.map(([z, y]): V3 => [x + 0.004, y, z]), curl.map(([z, y]): V3 => [x + 0.028, y - 0.008, z]), curl.map(([z, y]): V3 => [x + 0.035, y - 0.026, z]),
  ], { closed: false, per: 4 }), true, 'carbon');
  for (const [px, top, bottom] of [[91, 593, 613], [116, 596, 611], [146, 586, 607]]) {
    part.line('thin', smooth(traceAll3([[px, top], [px + 2, bottom - 5], [px + 9, bottom]], x + 0.006), 5), { both: true });
  }
  // Small vanes behind the endplate.
  const vane = traceAll([[168, 559], [187, 557], [192, 594], [177, 594], [175, 571], [168, 571]], x - 0.05);
  part.shell('wing', plate(vane, x - 0.05, 0.005), true, 'carbon');
  part.line('thin', vane.map(([z, y]): V3 => [x - 0.047, y, z]), { closed: true, both: true });
}

/** The closed flap of the rear wing: its leading edge as `[z, y]`, how deep it is, and its angle in degrees. */
const FLAP = { lead: [-2.3, 0.918] as V2, chord: 0.175, angle: 33 };
/** A place on the closed flap: a share of the way back along it, then metres above it. */
const onFlap = (back: number, above = 0): V2 => {
  const a = THREE.MathUtils.degToRad(FLAP.angle);
  const along = back * FLAP.chord;
  return [FLAP.lead[0] - along * Math.cos(a) + above * Math.sin(a), FLAP.lead[1] + along * Math.sin(a) + above * Math.cos(a)];
};
/**
 * On a straight, the rear flap turns about an axle close to its rear edge, so its front edge lifts and
 * leaves a gap over the main plane. Under the old DRS rules that edge could rise 85 mm, which is this many radians.
 */
export const REAR_HINGE = onFlap(0.92);
export const REAR_TRAVEL = THREE.MathUtils.degToRad(32);
/** The rod that pulls the flap open: where it holds the flap, and where it goes into the actuator. */
const ROD = { pin: onFlap(0.12, 0.028), pod: [-2.15, 0.988] as V2 };

/** Swings the flaps of the front and rear wings. 0 is shut, for corners, and 1 is wide open, for straights. In the rain only the front one opens. */
export function setFlaps(parts: Map<string, Part>, open: number, rear = open) {
  const { at, along } = FRONT_HINGE;
  for (const [name, side] of [['left', 1], ['right', -1]] as const) {
    const hinge: V3 = [at[0] * side, at[1], at[2]];
    turn(parts.get('frontWing')!.moving.get(name)!, hinge, hinge, AXIS.set(along.x, along.y * side, along.z * side), open * FRONT_TRAVEL);
  }

  const { moving } = parts.get('rearWing')!;
  const angle = rear * REAR_TRAVEL;
  const hinge: V3 = [0, REAR_HINGE[1], REAR_HINGE[0]];
  AXIS.set(1, 0, 0);
  turn(moving.get('flap')!, hinge, hinge, AXIS, angle);
  // The rod's end goes where the flap takes it, and the rod keeps pointing at the actuator.
  const [z, y] = [ROD.pin[0] - REAR_HINGE[0], ROD.pin[1] - REAR_HINGE[1]];
  const pin: V2 = [REAR_HINGE[0] + z * Math.cos(angle) - y * Math.sin(angle), REAR_HINGE[1] + z * Math.sin(angle) + y * Math.cos(angle)];
  const slope = ([fromZ, fromY]: V2) => Math.atan2(ROD.pod[1] - fromY, ROD.pod[0] - fromZ);
  turn(moving.get('rod')!, [0, ROD.pin[1], ROD.pin[0]], [0, pin[1], pin[0]], AXIS, slope(pin) - slope(ROD.pin));
}
const AXIS = new THREE.Vector3();

/** Carries a piece from one place to another, and turns it about an axis through that place, front up and back down. */
function turn(piece: Part, from: V3, to: V3, axis: THREE.Vector3, angle: number) {
  piece.quaternion.setFromAxisAngle(axis, -angle);
  piece.position.set(-from[0], -from[1], -from[2]).applyQuaternion(piece.quaternion);
  piece.position.x += to[0];
  piece.position.y += to[1];
  piece.position.z += to[2];
}

export function addRearWing(part: Part) {
  const span = [0, 0.25, 0.42, 0.492];
  const main = span.map((x, i): WingStation => ({ x, z: -2.09 - [0, 0, 0.004, 0.01][i], y: [0.868, 0.872, 0.88, 0.884][i], chord: 0.27, angle: 9, thick: 0.11, camber: 0.13 }));
  part.shell('wing', wing(mirrored(main)), false, 'rearMain');
  const flap = part.piece('flap');
  flap.shell('wing', wing(mirrored(span.map((x): WingStation => ({ x, z: FLAP.lead[0], y: FLAP.lead[1], chord: FLAP.chord, angle: FLAP.angle, thick: 0.08, camber: 0.1 })))), false, 'rearFlap');
  // Slot-gap separators on the flap.
  for (const x of [0, 0.25]) flap.line('thin', smooth([[x, 0.922, -2.31], [x, 0.948, -2.38], [x, 1.014, -2.446]], 6), { both: x > 0 });

  const x = 0.498;
  const outline: V2[] = [
    ...smooth2(traceAll([[1512, 388], [1540, 381], [1575, 372], [1597, 358], [1613, 347]], x), 6),
    ...smooth2(traceAll([[1618, 349], [1628, 368], [1641, 381], [1658, 388]], x), 6),
    ...traceAll([[1645, 440], [1627, 490], [1590, 498], [1560, 503]], x),
    ...smooth2(traceAll([[1557, 499], [1544, 478], [1523, 462], [1510, 453]], x), 5),
    ...traceAll([[1517, 425]], x),
  ];
  part.shell('panel', plate(outline, x, 0.008), true);
  part.line('bold', outline.map(([z, y]): V3 => [x + 0.005, y, z]), { closed: true, both: true });
  part.line('thin', smooth(traceAll3([[1517, 415], [1550, 405], [1585, 394], [1615, 389], [1656, 390]], x + 0.006), 8), { both: true });
  part.line('thin', smooth(traceAll3([[1607, 362], [1618, 378], [1638, 388]], x + 0.006), 6), { both: true });
  // Rolled leading edge, where the main plane turns down into the endplate.
  part.shell('wing', loft([[0.47, 0.886], [0.492, 0.88], [0.503, 0.862], [0.503, 0.72], [0.499, 0.655]].map(([px, y]): V3[] =>
    Array.from({ length: 10 }, (_, k): V3 => {
      const t = (k / 10) * Math.PI * 2;
      return [px + Math.cos(t) * 0.007, y + Math.sin(t) * 0.004, -2.11 + Math.sin(t) * 0.018];
    })), { per: 5, caps: true }), true, 'rearPlate');

  // Swan-neck pylons and the flap actuator.
  const neck: V2[] = [
    ...smooth2(traceAll([[1418, 452], [1436, 402], [1450, 374], [1464, 362], [1484, 356]]), 6),
    ...smooth2(traceAll([[1505, 361], [1486, 374], [1474, 392], [1466, 420], [1459, 452]]), 6),
  ];
  part.shell('wing', plate(neck, 0.055, 0.014), true, 'carbon');
  part.line('bold', neck.map(([z, y]): V3 => [0.063, y, z]), { closed: true, both: true });
  const [zc, yc] = trace(1499, 354);
  part.shell('halo', loft([-0.075, -0.06, 0, 0.055, 0.075].map((dz, i) => {
    const r = [0.012, 0.024, 0.027, 0.024, 0.01][i];
    return ring(zc + dz, [[0, yc + r], [r * 1.5, yc + r * 0.6], [r * 1.7, yc], [r * 1.5, yc - r * 0.6], [0, yc - r]]);
  }), { caps: true }));
  // The bracket on the flap, and the rod from there into the actuator.
  flap.shell('halo', plate([onFlap(0.02), onFlap(0.06, 0.034), onFlap(0.18, 0.034), onFlap(0.34, -0.004)], 0.011, 0.005), true, 'carbon');
  const at = ([z, y]: V2): V3 => [0, y, z];
  part.piece('rod').shell('halo', tube([at(ROD.pin), at(ROD.pod)], 0.0065, 2, 10), false, 'carbon');

  // Beam wing and the lower endplates that carry it.
  for (const [z, y, chord, angle] of [[-2.2, 0.36, 0.17, 12], [-2.33, 0.425, 0.15, 24]]) {
    part.shell('wing', wing(mirrored([0, 0.25, 0.488].map((sx): WingStation => ({ x: sx, z, y, chord, angle, thick: 0.1, camber: 0.1 })))), false, 'carbon');
  }
  const lower = traceAll([[1552, 511], [1600, 508], [1622, 505], [1627, 509], [1626, 547], [1620, 551], [1564, 553], [1552, 535]], x);
  part.shell('panel', plate(lower, x, 0.008), true, 'rearLower');
  part.line('bold', lower.map(([z, y]): V3 => [x + 0.005, y, z]), { closed: true, both: true });
  part.shell('carbon', plate(traceAll([[1609, 512], [1622, 509], [1622, 546], [1612, 549], [1614, 535]], x), x + 0.006, 0.002), true);
}

/** Half width of the floor along the car. */
const floorEdge = (z: number) => {
  if (z > 0.4) return lerp(0.77, 0.6, (z - 0.4) / 0.75);
  if (z > -1.0) return 0.77;
  return lerp(0.77, 0.56, Math.min(1, (-1.0 - z) / 0.45));
};

export function addFloor(part: Part) {
  // The floor is one skin, with tunnels rising either side of the plank.
  const zs = [1.12, 0.95, 0.7, 0.4, 0.1, -0.3, -0.7, -1.05, -1.35];
  const sections = zs.map((z, i) => {
    const e = floorEdge(z);
    const roof = [0.27, 0.25, 0.215, 0.18, 0.16, 0.15, 0.145, 0.14, 0.15][i];
    const lip = [0.2, 0.16, 0.115, 0.093, 0.09, 0.09, 0.09, 0.092, 0.1][i];
    return ring(z, [[0, roof], [e * 0.45, roof], [e * 0.72, (roof + lip) / 2 + 0.012], [e * 0.93, lip + 0.006], [e, lip], [e * 0.93, lip - 0.016], [e * 0.6, 0.07], [0.16, 0.045], [0, 0.045]]);
  });
  part.shell('floor', loft(sections, { caps: true, per: 6 }));

  // Raised edge wing along the side of the floor, and its brackets.
  const edge = smooth(traceAll3([[716, 612], [745, 622], [775, 628], [840, 630], [912, 630], [930, 634], [1007, 634], [1080, 633], [1180, 632], [1262, 631]], 0.775), 6);
  part.line('bold', edge, { both: true });
  part.line('thin', edge.map(([x, y, z]): V3 => [x - 0.02, y + 0.02, z]), { both: true });
  part.shell('wing', loft([[0.735, 0.012], [0.76, 0.002], [0.778, 0.006]].map(([x, dy]) => edge.map(([, y, z]): V3 => [x, y + dy, z])), { closed: false, per: 4 }), true);
  for (const px of [860, 905, 950, 1007, 1080, 1150, 1230]) part.line('thin', traceAll3([[px, 621], [px + 1, 633]], 0.77), { both: true });

  // Sweep lines where the sidepod undercut meets the floor.
  for (const pts of [
    [[640, 558], [700, 566], [760, 580], [840, 602], [930, 612], [1050, 614], [1140, 604]],
    [[655, 563], [720, 575], [790, 594], [870, 610], [960, 616], [1060, 616]],
    [[735, 580], [800, 604], [880, 617], [980, 620], [1100, 616]],
  ] as V2[][]) part.line('thin', smooth(traceAll3(pts, 0.6), 8), { both: true });

  // Large outer fence at the mouth of the tunnel.
  const x = 0.7;
  const fence: V2[] = [
    ...smooth2(traceAll([[538, 556], [575, 559], [615, 568], [660, 583], [703, 602]], x), 5),
    ...smooth2(traceAll([[709, 606], [715, 616], [712, 629]], x), 4),
    ...traceAll([[640, 626], [566, 621], [555, 588]], x),
  ];
  const bend = (z: number) => x + 0.05 * Math.sin(Math.max(0, Math.min(1, (z - 0.55) / 0.65)) * Math.PI) - 0.04 * Math.max(0, z - 0.9);
  part.shell('carbon', plate(fence, bend, 0.007), true);
  part.line('bold', fence.map(([z, y]): V3 => [bend(z) + 0.005, y, z]), { closed: true, both: true });
  part.line('faint', traceAll3([[552, 587], [610, 592], [705, 607]], x).map(([, y, z]): V3 => [bend(z) + 0.006, y, z]), { both: true });
  part.line('bold', smooth(traceAll3([[703, 600], [725, 608], [748, 619], [766, 628]], 0.74), 6), { both: true });
  for (const [k, fx] of [0.58, 0.46, 0.34].entries()) {
    const f: V2[] = [[1.1 - k * 0.02, 0.235], [0.85, 0.215], [0.5, 0.15], [0.45, 0.06], [0.95, 0.055], [1.12 - k * 0.02, 0.09]];
    part.shell('clear', plate(smooth2(f, 4, true), fx, 0.005), true);
  }
  // Plank.
  part.shell('dark', loft([1.1, 0, -1.3].map((z) => ring(z, [[0, 0.046], [0.14, 0.046], [0.15, 0.04], [0.14, 0.034], [0, 0.034]])), { caps: true, per: 3 }));
}

export function addDiffuser(part: Part) {
  // Expansion ramp behind the floor.
  const rows: [number, number, number][] = [
    // z, roof height, half width
    [-1.32, 0.12, 0.5], [-1.5, 0.15, 0.5], [-1.7, 0.2, 0.5], [-1.9, 0.26, 0.5], [-2.1, 0.32, 0.5], [-2.26, 0.355, 0.5],
  ];
  const roof = rows.map(([z, y, w]) => ring(z, [[0, y], [w * 0.5, y], [w * 0.9, y - 0.004], [w, y - 0.02], [w * 0.9, y - 0.022], [w * 0.5, y - 0.014], [0, y - 0.014]]));
  part.shell('floor', loft(roof, { caps: true, per: 5 }));

  const side: V2[] = [[-1.32, 0.11], [-1.6, 0.17], [-1.9, 0.255], [-2.26, 0.345], [-2.27, 0.19], [-1.9, 0.09], [-1.45, 0.06], [-1.32, 0.06]];
  part.shell('panel', plate(side, 0.5, 0.007), true);
  part.line('bold', side.map(([z, y]): V3 => [0.505, y, z]), { closed: true, both: true });
  for (const x of [0.13, 0.26, 0.38]) {
    const s: V2[] = [[-1.42, 0.13], [-1.7, 0.195], [-2.0, 0.285], [-2.24, 0.34], [-2.24, 0.17], [-1.9, 0.08], [-1.5, 0.055]];
    part.shell('carbon', plate(s, x, 0.005), true);
    part.line('thin', s.map(([z, y]): V3 => [x + 0.003, y, z]), { closed: true, both: true });
  }

  // The kicked-up corner ahead of the rear tyre.
  const x = 0.66;
  const corner: V2[] = traceAll([[1147, 604], [1210, 594], [1290, 584], [1346, 579], [1342, 588], [1336, 607], [1330, 612], [1343, 629], [1275, 630], [1180, 624]], x);
  part.shell('wing', plate(corner, x, 0.01), true);
  part.line('bold', corner.map(([z, y]): V3 => [x + 0.006, y, z]), { closed: true, both: true });
  // The bright curved blade that rises towards the tyre.
  const blade = smooth(traceAll3([[1128, 607], [1180, 604], [1240, 596], [1295, 586], [1344, 578]], x + 0.02), 5);
  part.shell('halo', loft([[0, 0], [0.03, -0.004], [0.045, -0.016], [0.04, -0.032], [0.015, -0.036]].map(([dx, dy]) =>
    blade.map(([bx, y, z], i): V3 => [bx + dx, y + dy * (0.35 + 0.65 * Math.sin((i / (blade.length - 1)) * Math.PI * 0.75)), z])), { closed: false, per: 4 }), true);
  part.line('thin', smooth(traceAll3([[1265, 612], [1300, 604], [1336, 594]], x + 0.01), 6), { both: true });
  part.line('thin', smooth(traceAll3([[1180, 622], [1240, 617], [1330, 612]], x + 0.01), 6), { both: true });
  part.line('thin', traceAll3([[1206, 616], [1214, 608], [1222, 608], [1231, 617]], x + 0.012), { closed: true, both: true });
}
