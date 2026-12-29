import { trace, traceAll, traceAll3, type V2, type V3 } from '../frame';
import { box, cyl, loft, openRing, plate, ring, smooth, smooth2, strut, tube } from '../geo';
import type { Part } from '../part';

/** Rounded box section: top height, bottom height, half width. */
const hull = (top: number, bottom: number, w: number): V2[] => {
  const h = top - bottom;
  return [[0, top], [w * 0.5, top - h * 0.02], [w * 0.88, top - h * 0.14], [w, top - h * 0.42], [w * 0.96, bottom + h * 0.22], [w * 0.62, bottom + h * 0.02], [0, bottom]];
};

export function addNose(part: Part) {
  // px along the car, top and bottom edges in the picture, half width in metres.
  const stations: [number, number, number, number][] = [
    [40, 574, 584, 0.045], [52, 566, 585, 0.075], [82, 550, 583, 0.105], [120, 534, 576, 0.125], [167, 516, 564, 0.14],
    [233, 493, 558, 0.16], [310, 476, 555, 0.185], [387, 463, 553, 0.21], [493, 448, 554, 0.25], [560, 443, 562, 0.28], [611, 440, 576, 0.3],
  ];
  const sections = stations.map(([px, top, bottom, w]) => {
    const [z, y] = trace(px, top);
    return ring(z, hull(y, trace(px, bottom)[1], w));
  });
  part.shell('panel', loft(sections, { caps: 'start', per: 5 }));

  // Joint between nose box and chassis, and the small hatches on top.
  const at = (px: number, top: number, bottom: number, w: number) => {
    const [z, y] = trace(px, top);
    return ring(z, hull(y + 0.001, trace(px, bottom)[1], w + 0.001));
  };
  part.line('faint', at(387, 463, 553, 0.21), { closed: true });
  part.line('thin', at(609, 440, 576, 0.3), { closed: true });
  part.shell('carbon', loft([
    ring(trace(497, 442)[0], hull(trace(497, 442)[1], trace(497, 450)[1], 0.05)),
    ring(trace(530, 439)[0], hull(trace(530, 438)[1], trace(530, 448)[1], 0.05)),
  ], { caps: true, per: 2 }));
  // Pitot tube.
  part.metal('steel', cyl(0.0022, 0.12, [0, trace(543, 423)[1], trace(543, 423)[0]], 'y', 8), false, 'thin');

  // Tea tray: the splitter under the driver's legs, and the stay that holds it.
  part.shell('wing', loft([
    ring(1.38, hull(0.122, 0.096, 0.11)), ring(1.3, hull(0.135, 0.084, 0.16)), ring(1.1, hull(0.14, 0.08, 0.2)), ring(0.9, hull(0.14, 0.08, 0.24)),
  ], { caps: true }));
  part.shell('wing', strut([0, 0.29, 1.32], [0, 0.12, 1.24], 0.14, 0.025));

  addFrontMachinery(part);
}

/** Steering rack, dampers and pedal hydraulics, seen through the chassis. */
function addFrontMachinery(part: Part) {
  part.metal('gunmetal', tube(traceAll3([[437, 523], [480, 523], [532, 523]], 0.12), 0.026, 16), true);
  part.metal('steel', cyl(0.033, 0.03, traceAll3([[536, 524]], 0.12)[0], 'z', 20), true, 'thin');
  part.metal('gunmetal', tube(traceAll3([[437, 541], [520, 541], [560, 548]], 0.12), 0.01, 16), true);
  part.metal('gunmetal', tube(traceAll3([[535, 524], [536, 545], [545, 552]], 0.12), 0.012, 12), true);
  part.metal('steel', tube(traceAll3([[556, 527], [606, 526]], 0.14), 0.017, 8), true, 'thin');
  for (const px of [556, 566, 600]) part.metal('cast', cyl(0.025, 0.022, traceAll3([[px, 527]], 0.14)[0], 'z', 20), true, 'thin');
  // Upright damper with spring seats.
  part.metal('gunmetal', cyl(0.011, 0.2, traceAll3([[571, 486]], 0.14)[0], 'y', 16), true);
  for (const py of [457, 470, 503, 512]) part.metal('steel', cyl(0.02, 0.014, traceAll3([[571, py]], 0.14)[0], 'y', 18), true, 'thin');
  part.metal('black', box([0.3, 0.1, 0.03], [0, 0.46, 1.36]));
  part.metal('gunmetal', cyl(0.018, 0.44, [0, 0.47, 1.66], 'x', 16));
  for (const x of [-0.07, 0.07]) part.metal('steel', box([0.055, 0.14, 0.014], [x, 0.42, 1.5], [0.35, 0, 0]));
}

const RIM: [number, number, number][] = [
  // z, half width of the opening, height of the rim
  [0.985, 0.03, 0.682], [0.93, 0.13, 0.68], [0.84, 0.205, 0.676], [0.66, 0.25, 0.676], [0.48, 0.262, 0.69], [0.36, 0.258, 0.745], [0.28, 0.25, 0.785], [0.16, 0.225, 0.8], [0.06, 0.16, 0.802], [0.02, 0.04, 0.803],
];
/** Outer half width of the survival cell. */
const cellWidth = (z: number) => 0.3 + 0.075 * Math.min(1, Math.max(0, (1 - z) / 0.6));

export function addSurvivalCell(part: Part) {
  const sections = RIM.map(([z, xr, y]) => {
    const w = cellWidth(z);
    return openRing(z, [[xr, y], [(xr + w) / 2, y - 0.004], [w * 0.96, y - 0.07], [w, 0.5], [w * 0.97, 0.27], [w * 0.7, 0.12], [0, 0.11]]);
  });
  part.shell('body', loft(sections, { closed: false, per: 6 }));

  // Cockpit rim and the liner inside it. A painted car has a full interior instead, in `cockpit/interior.ts`.
  const rim = smooth(RIM.map(([z, x, y]): V3 => [x, y, z]), 6);
  part.line('bold', rim, { both: true });
  part.line('thin', rim.map(([x, y, z]): V3 => [x + 0.022, y - 0.002, z]), { both: true });
  part.shell('dark', loft(RIM.map(([z, xr, y]) => openRing(z, [[xr, y - 0.002], [xr * 0.98, y - 0.12], [xr * 0.95, 0.42], [xr * 0.7, 0.2], [0, 0.17]])), { closed: false, per: 4 }), false, 'hide');

  // Side window of the cutaway: the frame, the weave and the parts behind it.
  const x = 0.379;
  const frame = [...smooth2(traceAll([[611, 446], [700, 446], [766, 452], [789, 480], [784, 515], [764, 541], [734, 568]], x), 8), ...traceAll([[611, 549]], x)];
  const window = smooth2(traceAll([[623, 474], [630, 463], [660, 459], [735, 461], [764, 467], [773, 487], [770, 508], [756, 528], [738, 537], [708, 543], [668, 548], [640, 541], [624, 525]], x), 8, true);
  part.line('thin', frame.map(([z, y]): V3 => [x, y, z]), { closed: true, both: true });
  part.line('bold', window.map(([z, y]): V3 => [x + 0.002, y, z]), { closed: true, both: true });
  part.shell('window', plate(window, x - 0.012, 0.004), true);
  part.line('bold', traceAll3([[611, 442], [611, 549]], 0.34), { both: true });
  part.line('thin', traceAll3([[618, 443], [618, 548]], 0.345), { both: true });

  addCockpitInterior(part);
  addMirror(part);
}

function addCockpitInterior(part: Part) {
  // Seat shell, reclined.
  const seat = (z: number, y: number, w: number, d: number): V3[] =>
    openRing(z, [[w, y + d], [w * 0.95, y + d * 0.4], [w * 0.6, y + 0.02], [0, y]]);
  part.metal('black', loft([seat(0.86, 0.3, 0.13, 0.05), seat(0.7, 0.24, 0.17, 0.1), seat(0.5, 0.25, 0.2, 0.2), seat(0.34, 0.4, 0.2, 0.18), seat(0.22, 0.58, 0.18, 0.12)], { closed: false, per: 5 }), false, null);
  // Control boxes and loom beside the driver, behind the window.
  for (const [px0, px1, py0, py1, d] of [[668, 688, 482, 538, 0.05], [694, 716, 486, 536, 0.035], [719, 764, 480, 532, 0.05]] as const) {
    const [z0, y0] = trace(px0, py0, 0.32);
    const [z1, y1] = trace(px1, py1, 0.32);
    part.metal('black', box([d, y0 - y1, z0 - z1], [0.315, (y0 + y1) / 2, (z0 + z1) / 2]), true, 'thin');
  }
  for (const px of [672, 678, 684, 726, 734, 742, 750, 758]) {
    part.metal('gunmetal', cyl(0.004, 0.16, traceAll3([[px, 507]], 0.345)[0], 'y', 8), true, null);
  }
  part.metal('steel', tube(traceAll3([[680, 538], [684, 545], [705, 545], [735, 536], [758, 520]], 0.35), 0.006, 24, 8), true);
  // Energy store under and behind the seat.
  part.metal('black', box([0.4, 0.13, 0.3], [0, 0.25, 0.12]));
  for (let i = 0; i < 7; i++) part.metal('black', box([0.41, 0.12, 0.008], [0, 0.25, 0.24 - i * 0.04]), false, null);
}

function addMirror(part: Part) {
  const x = 0.52;
  const outline = smooth2(traceAll([[645, 433], [651, 425], [672, 422], [677, 424], [677, 438], [660, 440], [648, 439]], x), 5, true);
  part.shell('wing', plate(outline, x, 0.13), true);
  part.line('bold', outline.map(([z, y]): V3 => [x + 0.066, y, z]), { closed: true, both: true });
  part.shell('arm', strut([0.36, 0.62, 0.73], [0.47, 0.7, 0.72], 0.05, 0.014), true);
}

/** Centreline of the halo's hoop, from the middle of the front round to the left rear mount. */
export const HALO_HOOP: V3[] = [
  [0, 0.892, 0.85], [0.11, 0.901, 0.8], [0.205, 0.905, 0.69], [0.262, 0.888, 0.54], [0.288, 0.848, 0.34], [0.296, 0.8, 0.16], [0.288, 0.755, 0.04], [0.27, 0.7, -0.03],
];

export function addHalo(part: Part) {
  // Front blade, from the tub up to the hoop. Paired front and rear edge points.
  const front = traceAll([[566, 440], [586, 421], [606, 402], [626, 385], [648, 372]]);
  const rear = traceAll([[611, 440], [617, 425], [630, 410], [645, 399], [664, 392]]);
  const blade = front.map((f, i): V3[] => {
    const r = rear[i];
    const half = 0.03 + 0.012 * Math.abs(i / 4 - 0.4);
    return Array.from({ length: 20 }, (_, k): V3 => {
      const t = (k / 20) * Math.PI * 2;
      const u = 0.5 + 0.5 * Math.cos(t);
      return [Math.sin(t) * half, r[1] + (f[1] - r[1]) * u, r[0] + (f[0] - r[0]) * u];
    });
  });
  part.shell('halo', loft(blade, { caps: 'start', per: 6 }), false, 'haloPost');

  // The hoop: a smooth arc between the two rear mounts, split at the front so the
  // halves meet square. Each half runs front to back, so the nearer end draws last.
  const left = HALO_HOOP.slice(1);
  const right = left.map(([x, y, z]): V3 => [-x, y, z]).reverse();
  const half = smooth([...right, HALO_HOOP[0], ...left], 10).slice(left.length * 10);
  part.shell('halo', tube(half, (t) => 0.032 * Math.min(1, 0.25 + (1 - t) * 14), 90, 22), true);
  // Fairing seams.
  part.line('thin', smooth(left.slice(0, 6).map(([x, y, z]): V3 => [x + 0.024, y + 0.022, z]), 8), { both: true });
  part.line('thin', smooth(left.slice(0, 6).map(([x, y, z]): V3 => [x + 0.02, y - 0.027, z]), 8), { both: true });
  // Camera housing under the hoop. A painted car goes without, because it would block the driver's own view.
  part.shell('wing', plate(smooth2(traceAll([[691, 390], [698, 398], [710, 400], [717, 392]], 0), 4, true), 0, 0.05), false, 'hide');
}

export function addAirboxAndCover(part: Part) {
  // z, then the half section from ridge to sill.
  const cover: [number, V2[]][] = [
    [0.125, [[0, 1.07], [0.075, 1.06], [0.118, 0.985], [0.112, 0.89], [0.15, 0.815], [0.27, 0.785], [0.365, 0.69], [0.385, 0.56]]],
    [-0.1, [[0, 1.078], [0.07, 1.06], [0.112, 0.98], [0.12, 0.89], [0.17, 0.81], [0.29, 0.755], [0.38, 0.66], [0.4, 0.54]]],
    [-0.35, [[0, 1.074], [0.062, 1.05], [0.1, 0.965], [0.125, 0.87], [0.18, 0.78], [0.29, 0.7], [0.37, 0.6], [0.4, 0.49]]],
    [-0.62, [[0, 0.99], [0.055, 0.965], [0.095, 0.885], [0.13, 0.79], [0.19, 0.7], [0.28, 0.61], [0.34, 0.5], [0.36, 0.4]]],
    [-0.95, [[0, 0.83], [0.05, 0.81], [0.09, 0.745], [0.13, 0.67], [0.18, 0.59], [0.24, 0.5], [0.28, 0.4], [0.29, 0.32]]],
    [-1.3, [[0, 0.68], [0.045, 0.665], [0.08, 0.62], [0.11, 0.56], [0.14, 0.49], [0.17, 0.42], [0.19, 0.35], [0.195, 0.29]]],
    [-1.72, [[0, 0.575], [0.035, 0.565], [0.06, 0.54], [0.08, 0.5], [0.095, 0.46], [0.105, 0.42], [0.11, 0.38], [0.11, 0.34]]],
  ];
  const open = cover.map(([z, half]) => {
    const s = smooth2(half, 5);
    // Run sill to sill over the ridge.
    return [...s.slice(1).reverse().map(([x, y]): V3 => [x, y, z]), ...s.map(([x, y]): V3 => [-x, y, z])];
  });
  part.shell('cover', loft(open, { closed: false, per: 8 }));

  // Air intake above the driver's head, and the duct that feeds the engine.
  const mouth = (s: number, z: number, cy: number): V3[] =>
    ring(z, [[0, cy + 0.105 * s], [0.07 * s, cy + 0.085 * s], [0.1 * s, cy + 0.01 * s], [0.085 * s, cy - 0.075 * s], [0, cy - 0.105 * s]]);
  part.line('bold', mouth(1, 0.13, 0.955), { closed: true });
  part.line('thin', mouth(0.86, 0.126, 0.955), { closed: true });
  part.shell('clear', loft([mouth(0.95, 0.12, 0.955), mouth(0.86, -0.05, 0.95), mouth(0.7, -0.26, 0.92), mouth(0.62, -0.46, 0.85)], { per: 6 }));
  part.line('thin', traceAll3([[864, 400], [872, 386], [893, 386], [896, 394], [890, 402], [872, 402]], 0.1), { closed: true, both: true });

  // Camera on top, and the pods on either side of the intake.
  part.shell('wing', loft([0.13, 0.1, 0, -0.06].map((z, i) => ring(z, hull([1.158, 1.168, 1.168, 1.156][i], [1.142, 1.13, 1.13, 1.142][i], [0.03, 0.05, 0.05, 0.035][i]))), { caps: true }));
  part.shell('wing', strut([0, 1.135, 0.02], [0, 1.065, 0.04], 0.15, 0.035));
  const pod = smooth2(traceAll([[884, 361], [896, 356], [915, 356], [937, 362], [915, 369], [896, 368]], 0.14), 6, true);
  part.shell('wing', plate(pod, 0.135, 0.05), true, 'hide');
  part.line('bold', pod.map(([z, y]): V3 => [0.162, y, z]), { closed: true, both: true });

  // Shark fin.
  const fin: V2[] = traceAll([[1026, 338], [1073, 350], [1123, 366], [1230, 391], [1343, 413], [1343, 466], [1307, 458], [1240, 438], [1173, 411], [1120, 381], [1053, 351]]);
  part.shell('wing', plate(fin, 0, 0.012), false, 'fin');
  part.line('bold', fin.map(([z, y]): V3 => [0.007, y, z]), { closed: true });

  // Headrest surround with its weave insert.
  const pad = smooth2(traceAll([[790, 451], [797, 433], [808, 415], [830, 408], [880, 412], [929, 418], [937, 430], [925, 446], [906, 454], [850, 453]], 0.345), 6, true);
  part.shell('carbon', plate(pad, 0.338, 0.004), true);
  part.line('bold', pad.map(([z, y]): V3 => [0.342, y, z]), { closed: true, both: true });

  // Edge of the cutaway around the engine.
  const cut = smooth(traceAll3([[1013, 484], [1013, 440], [1022, 418], [1046, 402], [1078, 397], [1112, 404], [1142, 416], [1190, 424], [1238, 438]], 0.24), 8);
  part.line('thin', cut, { both: true });
}
