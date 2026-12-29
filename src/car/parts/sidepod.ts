import { trace, traceAll3, type V2, type V3 } from '../frame';
import { box, cyl, loft, loop, smooth, strut, tube } from '../geo';
import type { Part } from '../part';

export function addSidepod(part: Part) {
  // px along the car, top edge and bottom edge in the picture, then inner and outer x in metres.
  const stations: [number, number, number, number, number, number][] = [
    // px, top, bottom, inner, outer at the shoulder, outer at the sill
    [764, 458, 540, 0.36, 0.66, 0.5], [785, 456, 556, 0.36, 0.71, 0.54], [830, 457, 578, 0.36, 0.735, 0.6], [880, 461, 590, 0.35, 0.745, 0.65],
    [940, 471, 597, 0.33, 0.74, 0.67], [1000, 487, 601, 0.3, 0.7, 0.65], [1050, 508, 604, 0.27, 0.63, 0.6], [1105, 536, 606, 0.23, 0.53, 0.52],
    [1160, 562, 606, 0.2, 0.43, 0.42], [1225, 583, 607, 0.17, 0.33, 0.32],
  ];
  const sections = stations.map(([px, top, bottom, inner, outer, sill]) => {
    const [z, yt] = trace(px, top, (inner + outer) / 2);
    const yb = trace(px, bottom, sill)[1];
    const h = yt - yb;
    const mid = (inner + outer) / 2;
    const pts: V2[] = [
      [inner, yt - h * 0.06], [mid, yt], [outer - 0.06, yt - h * 0.05], [outer, yt - h * 0.24], [outer - (outer - sill) * 0.25, yt - h * 0.55],
      [sill, yb + h * 0.16], [sill - 0.05, yb], [mid - 0.03, yb], [inner, yb + h * 0.06],
    ];
    return loop(z, pts, 5);
  });
  part.shell('cover', loft(sections, { per: 6, caps: 'end' }), true);
  // Inlet lip, then the shut line where the picture cuts the bodywork away.
  const lip = sections[0];
  part.line('bold', lip, { closed: true, both: true });
  part.line('thin', lip.map(([x, y, z]): V3 => [x + (0.52 - x) * 0.07, y + (0.52 - y) * 0.07, z - 0.012]), { closed: true, both: true });
  part.line('thin', sections[6], { closed: true, both: true });
  part.line('faint', sections[4], { closed: true, both: true });
  part.shell('clear', loft([
    lip.map(([x, y, z]): V3 => [x + (0.52 - x) * 0.08, y + (0.52 - y) * 0.08, z - 0.01]),
    lip.map(([x, y, z]): V3 => [x + (0.53 - x) * 0.2, y + (0.45 - y) * 0.14, z - 0.16]),
    lip.map(([x, y, z]): V3 => [x + (0.54 - x) * 0.1, y + (0.4 - y) * 0.05, z - 0.3]),
  ], { per: 6 }), true);
  part.line('bold', smooth(traceAll3([[767, 458], [782, 474], [785, 500], [777, 522], [758, 546], [733, 570]], 0.6), 6), { both: true });
  part.line('thin', smooth(traceAll3([[776, 458], [791, 476], [794, 502], [784, 526], [764, 552], [742, 572]], 0.6), 6), { both: true });

  addCooling(part);
}

/** Water and oil radiators with their tanks and pipes. */
function addCooling(part: Part) {
  const x = 0.52;
  const place = (px0: number, px1: number, top: number, bottom: number) => {
    const [z0, y0] = trace(px0, top, x);
    const [z1, y1] = trace(px1, bottom, x);
    return { z0, z1, zc: (z0 + z1) / 2, yc: (y0 + y1) / 2, l: z0 - z1, h: y0 - y1, y0, y1 };
  };
  const main = place(866, 946, 508, 579);
  part.metal('black', box([0.09, main.h, main.l], [x, main.yc, main.zc]), true, null);
  const fins = 30;
  for (let i = 0; i <= fins; i++) {
    part.metal(i % 2 ? 'gunmetal' : 'alloy', box([0.1, main.h * 0.97, 0.0032], [x + 0.002, main.yc, main.z0 - (main.l * i) / fins]), true, null);
  }
  for (const y of [main.y0 + 0.008, main.y1 - 0.008]) part.metal('cast', box([0.115, 0.02, main.l + 0.02], [x, y, main.zc]), true, 'thin');

  const oil = place(949, 998, 518, 586);
  part.metal('black', box([0.08, oil.h, oil.l], [x, oil.yc, oil.zc]), true, null);
  for (let i = 0; i <= 20; i++) part.metal(i % 2 ? 'gunmetal' : 'alloy', box([0.088, oil.h * 0.97, 0.003], [x + 0.002, oil.yc, oil.z0 - (oil.l * i) / 20]), true, null);
  for (const f of [0, 0.3, 0.66, 1]) part.metal('steel', box([0.096, 0.007, oil.l + 0.01], [x + 0.002, oil.y1 + oil.h * f, oil.zc]), true, 'thin');

  // End tanks.
  const front = place(853, 865, 505, 582);
  part.metal('gunmetal', box([0.11, front.h, front.l], [x, front.yc, front.zc]), true, 'thin');
  const back = place(1003, 1021, 527, 582);
  part.metal('cast', box([0.1, back.h, back.l], [x, back.yc, back.zc]), true, 'thin');
  for (const f of [0.15, 0.5, 0.85]) part.metal('steel', cyl(0.006, 0.012, [x + 0.054, back.y1 + back.h * f, back.zc], 'x', 10), true, null);

  // Coolant pipes.
  part.metal('steel', tube(traceAll3([[858, 505], [854, 499], [846, 501], [841, 512], [840, 545], [842, 575], [850, 583]], x + 0.02), 0.012, 40), true);
  part.metal('gunmetal', tube(traceAll3([[1022, 576], [1032, 577], [1038, 585], [1040, 598]], x), 0.012, 24), true, 'thin');
  part.metal('steel', cyl(0.024, 0.03, traceAll3([[1031, 592]], x)[0], 'x', 20), true, 'thin');
  part.metal('gunmetal', tube(traceAll3([[1010, 520], [1024, 512], [1034, 520], [1050, 524]], 0.42), 0.013, 24), true);
  // Side-impact spars.
  part.shell('arm', strut([0.36, 0.45, 0.42], traceAll3([[852, 540]], 0.66)[0], 0.07, 0.03), true);
  part.shell('arm', strut([0.36, 0.2, 0.36], traceAll3([[850, 592]], 0.62)[0], 0.06, 0.025), true);
}
