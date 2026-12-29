import * as THREE from 'three';
import { TessellateModifier } from 'three/addons/modifiers/TessellateModifier.js';
import type { V2, V3 } from '../car/frame';
import { smooth } from '../car/geo';
import { HALO_HOOP } from '../car/parts/chassis';
import type { SheetZone } from '../car/part';

/**
 * Where each piece of the car sits on a livery sheet.
 *
 * Every team's sheet uses the same 2048 px template: the bodywork cut open and
 * laid flat, seen from above with the nose at the bottom. So the left of the
 * page is the car's right. Pieces that come in pairs mirror each other, and the
 * tables below describe the one on the left of the page. All of them were
 * measured from `data/liveries/islands.png`, in sheet pixels.
 *
 * The real 2026 cars and this model differ a little in shape, so the tables
 * also line up the landmarks: cockpit opening, sidepod inlet, nose tip.
 */
const SHEET = 2048;

/** One corner of a triangle. Positions are metres, as in the rest of the car. */
interface Corner {
  x: number;
  y: number;
  z: number;
  /** Which way the triangle faces. */
  face: THREE.Vector3;
  /** Distance round the cross-section from where it starts, and all the way round. */
  arc: number;
  total: number;
  /** The triangle is on the car's right-hand side. */
  right: boolean;
  /** Height of the triangle's middle, and how far along the car it is. */
  middle: number;
  station: number;
  /** Bounds of the whole piece. */
  piece: THREE.Box3;
  /** Where the corner lies once its section is laid out flat, in metres. See `FLATTEN`. */
  flat: number;
}

/**
 * How a flat picture lies on the car: the point of the sheet that belongs at a
 * point of the car, how far it is turned so its nose end rises, in degrees, and
 * the scale. Being one even scale with no bending, it keeps lettering straight.
 */
interface Lay {
  sheet: V2;
  /** Along the car, then height. */
  car: V2;
  turn: number;
  /** Sheet pixels for a metre, where it is not `SCALE`. */
  scale?: number;
}
/** Sheet pixels for a metre. The template was drawn at about this scale throughout. */
const SCALE = 450;
function lay(z: number, height: number, { sheet, car, turn, scale = SCALE }: Lay): V2 {
  const [dz, dh] = [z - car[0], height - car[1]];
  const a = THREE.MathUtils.degToRad(turn);
  return [sheet[0] + (dh * Math.cos(a) - dz * Math.sin(a)) * scale, sheet[1] + (dz * Math.cos(a) + dh * Math.sin(a)) * scale];
}

/** Straight-line steps between known points, held level past both ends. */
function steps(value: number, knots: V2[]) {
  if (value <= knots[0][0]) return knots[0][1];
  for (let i = 1; i < knots.length; i++) {
    const [[a, fa], [b, fb]] = [knots[i - 1], knots[i]];
    if (value <= b) return fa + ((value - a) / (b - a)) * (fb - fa);
  }
  return knots[knots.length - 1][1];
}
const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;

/** The sheet is plain carbon this far outside a piece, so anything the template leaves out lands there. */
const MOAT = 20;
/** Carbon with nothing near it. */
const PLAIN: V2 = [600, 1300];

// Nose and chassis top: half its width at each height on the page.
const NOSE_HALF: V2[] = [
  [1090, 174], [1106, 335], [1170, 330], [1250, 315], [1330, 313], [1370, 327], [1410, 312], [1450, 299], [1530, 271], [1610, 244],
  [1690, 218], [1770, 189], [1850, 160], [1890, 145], [1930, 128], [1970, 105], [2010, 81],
];
const NOSE_ALONG: V2[] = [[0.985, 1102], [2.98, 2003]];

// The strip beside the cockpit opening: its inner and outer edges.
const TUB_INNER: V2[] = [[690, 921], [750, 944], [800, 944], [815, 921], [1010, 921], [1050, 936], [1090, 956], [1102, 1012]];
/** Its outer edge. `prepare.py` has the same table, and paints the plain colour of the chassis side just past it. */
const TUB_OUTER: V2[] = [
  [690, 890], [710, 878], [730, 865], [750, 848], [770, 844], [790, 846], [810, 853], [850, 861], [885, 867], [895, 879], [1015, 879], [1030, 880], [1050, 862], [1100, 859],
];
const TUB_FRONT: V2 = [0.985, 1102];
/** This car's cockpit is a little wider than the sheet's. */
const TUB_WIDER = 0.03;
/** Plain squares for the chassis side, which the template leaves out. Made by `prepare.py`. */
const FLANK = { upper: [300, 1700], lower: [500, 1700] };
/** Height at which the strip ends. It follows a line of the mesh, which rises with the cockpit rim. */
const TUB_EDGE: V2[] = [[0.06, 0.696], [0.16, 0.694], [0.28, 0.681], [0.36, 0.646], [0.48, 0.599], [0.66, 0.587], [0.84, 0.587], [0.985, 0.593]];

// Engine cover, from the ridge outwards. The shark fin is part of the same piece.
const COVER_RIDGE: V2[] = [[10, 915], [50, 923], [90, 966], [130, 979], [210, 984], [290, 997], [370, 1006], [450, 1015], [530, 1021]];
const COVER_OUTER = 692;
const COVER_FRONT: V2[] = [[690, 580], [712, 645], [722, 645], [772, 604], [799, 604], [806, 640], [862, 662], [900, 662], [950, 645]];
/** Where the sheet's cover ends at the back, for each distance across. */
const COVER_REAR: V2[] = [[694, 22], [766, 22], [802, 32], [820, 40], [838, 46], [892, 44], [910, 42], [920, 70], [928, 84], [964, 104], [979, 150], [990, 234]];
const COVER_LAY: Lay = { sheet: [940, 448], car: [-0.37, 0.905], turn: 7.5 };

// Sidepod: inner and outer edges, and the curved front edge round the inlet.
const POD_INNER: V2[] = [
  [260, 501], [340, 509], [420, 517], [460, 520], [500, 533], [540, 551], [580, 564], [620, 578], [660, 593], [700, 604], [740, 614], [780, 621],
  [820, 641], [860, 660], [900, 664], [1000, 664], [1100, 668],
];
const POD_OUTER: V2[] = [[260, 427], [300, 381], [380, 353], [460, 339], [540, 331], [620, 318], [700, 308], [860, 303], [940, 291], [1020, 278], [1180, 283]];
/** Drawn slightly smaller, because this car's sidepod is shorter and tapers sooner. */
const POD_LAY: Lay = { sheet: [440, 800], car: [-0.2, 0.366], turn: -2.5, scale: 485 };

// Front wing, by distance from its middle: leading edge (bottom of the page) and trailing edge.
const WING_LEAD: V2[] = [[0, 1507], [48, 1500], [72, 1489], [96, 1474], [120, 1460], [144, 1452], [168, 1444], [192, 1437], [216, 1431]];
const WING_TRAIL: V2[] = [[0, 1367], [24, 1363], [48, 1351], [72, 1331], [96, 1308], [120, 1291], [144, 1277], [168, 1268], [216, 1260]];
const WING_LEAD_Z: V2[] = [[0, 3.055], [0.3, 3], [0.55, 2.92], [0.78, 2.82], [0.925, 2.72]];
/** How far behind the leading edge each flap starts, and where the last one ends, in metres. */
const FLAPS = [0.215, 0.335, 0.43, 0.535];
/** Rear wing flap: where its two strips meet, as a share of the way back (the seventh row of `wing` in `car/geo.ts`), and how much they repeat. */
const FLAP_JOIN = 0.5 - 0.5 * Math.cos((6 * Math.PI) / 14);
const FLAP_REPEAT = 32;
/** Where the front strip's colour begins, for each share of the way out from the middle. */
const FLAP_FRONT: V2[] = [[0, 1458], [0.25, 1461], [0.5, 1470], [0.72, 1479], [1, 1482]];

// Front endplate, page left = forward: its top edge.
const FRONT_PLATE_TOP: V2[] = [[5, 606], [19, 578], [48, 565], [80, 550], [100, 536], [238, 536], [255, 566], [269, 607], [282, 622]];

// Rear endplates: edges at each height. The first pair is the outer face, the second the inner face.
const REAR_PLATE_REAR: V2[] = [[1215, 1862], [1255, 1804], [1330, 1812], [1395, 1838], [1486, 1870]];
const REAR_PLATE_FRONT: V2[] = [[1215, 2000], [1235, 2016], [1265, 2032], [1295, 2028], [1335, 2015], [1395, 1995], [1486, 1974]];
const REAR_INNER_REAR: V2[] = [[645, 1850], [680, 1842], [700, 1814], [730, 1778], [760, 1780], [800, 1806], [840, 1834], [880, 1862], [920, 1894]];
const REAR_INNER_FRONT: V2[] = [[645, 2004], [680, 2026], [720, 2036], [760, 2028], [800, 2014], [840, 2000], [880, 1986], [920, 1973]];

// Board ahead of the sidepod: how high it stands along the car. It tapers, so the sheet's picture does too.
const BOARD_TOP: V2[] = [[0.6, 0.165], [0.76, 0.231], [0.907, 0.28], [1.04, 0.31], [1.16, 0.32]];

// Halo, from the middle of the front to the rear mount.
const HALO_PATH: V2[] = [[1873, 38], [1800, 41], [1765, 54], [1748, 82], [1737, 140], [1731, 200], [1727, 260], [1722, 330], [1719, 380], [1722, 425]];
const HALO_MIDDLE = 1873;
const HOOP = smooth(HALO_HOOP, 6);

/** Distance along a line, as a share of its length, at the point nearest to `p`. Also that point, and the way the line runs there. */
function nearest(line: V3[], p: V3) {
  let [best, at, walked] = [Infinity, 0, 0];
  let spot = new THREE.Vector3();
  let dir = new THREE.Vector3();
  const v = new THREE.Vector3(...p);
  for (let i = 1; i < line.length; i++) {
    const seg = new THREE.Line3(new THREE.Vector3(...line[i - 1]), new THREE.Vector3(...line[i]));
    const t = seg.closestPointToPointParameter(v, true);
    const q = seg.at(t, new THREE.Vector3());
    const d = q.distanceTo(v);
    if (d < best) [best, at, spot, dir] = [d, walked + t * seg.distance(), q, seg.delta(new THREE.Vector3()).normalize()];
    walked += seg.distance();
  }
  return { share: at / walked, spot, dir };
}
function along(line: V2[], share: number) {
  const lengths = line.slice(1).map(([x, y], i) => Math.hypot(x - line[i][0], y - line[i][1]));
  let left = share * lengths.reduce((a, b) => a + b, 0);
  let i = 0;
  while (i < lengths.length - 1 && left > lengths[i]) left -= lengths[i++];
  const [[x0, y0], [x1, y1]] = [line[i], line[i + 1]];
  const [dx, dy] = [(x1 - x0) / lengths[i], (y1 - y0) / lengths[i]];
  return { at: [x0 + dx * left, y0 + dy * left] as V2, dir: [dx, dy] as V2 };
}

/** Pairs on the sheet that mirror each other about its middle. */
const paired = (right: boolean, [x, y]: V2): V2 => [right ? x : SHEET - x, y];

/** The engine cover, with the fin standing on top. This car's cover is longer than the sheet's, so the tail carries on in the last colour. */
function coverAt(z: number, height: number, right: boolean): V2 {
  const [x, y] = lay(z, height, COVER_LAY);
  const top = clamp(x, COVER_OUTER, 1018);
  // Behind the sheet's cover, slide down its rear edge to plain paint, or the race number would leave a streak.
  const past = Math.max(0, steps(top, COVER_REAR) - y);
  const across = top > 905 ? Math.max(905, top - past * 4) : top;
  const py = Math.max(y, steps(across, COVER_REAR));
  const px = Math.min(across, steps(py, COVER_RIDGE) - 3);
  return paired(right, [px, Math.min(py, steps(px, COVER_FRONT))]);
}

/**
 * Lays each cross-section of a piece out flat. Where the surface faces the side
 * (or, round the cockpit, faces up), the result is simply the height (or the
 * distance from the middle), so a straight line on the sheet looks straight on
 * the car. Where the surface turns away it follows the surface, so nothing is
 * smeared. The rows come from `loft`.
 */
const FLATTEN: Partial<Record<SheetZone, (row: THREE.Vector3[]) => number[]>> = {
  cover(row) {
    // From one sill, over the ridge, to the other. The narrow top counts as height too, so the fin joins on.
    const ridge = (row.length - 1) / 2;
    return walk(row, ridge, row[ridge].y, (p, q) => -Math.max(Math.abs(p.y - q.y), Math.abs(q.x) < 0.115 ? 0 : 1.08 * p.distanceTo(q)));
  },
  pod(row) {
    // From the inner top edge, over the shoulder, down the outside and under.
    const widest = row.reduce((best, p, i) => (Math.abs(p.x) > Math.abs(row[best].x) ? i : best), 0);
    return walk(row, widest, row[widest].y, (p, q, way) => -way * along2(Math.abs(p.y - q.y), p.distanceTo(q)));
  },
  tub(row) {
    // From one side of the opening, under the floor, to the other.
    const half = walk(row, 0, Math.abs(row[0].x), (p, q) => along2(Math.abs(q.x) - Math.abs(p.x), p.distanceTo(q)));
    return half.map((v, i) => (i < row.length / 2 ? v : half[row.length - 1 - i]));
  },
};
/** The part of a step that counts: only its share in the direction we look across, until the surface turns away. */
const along2 = (share: number, step: number) => (share > 0.7 * step ? share : 0.95 * step);
/** Adds up steps along a row in both directions from one point. `way` is 1 towards the end of the row. */
function walk(row: THREE.Vector3[], from: number, value: number, step: (p: THREE.Vector3, q: THREE.Vector3, way: number) => number) {
  const out: number[] = [];
  out[from] = value;
  for (const way of [1, -1]) for (let i = from + way; i >= 0 && i < row.length; i += way) out[i] = out[i - way] + step(row[i - way], row[i], way);
  return out;
}
/** Works out `flat` for every corner of a piece. */
function flatten(source: THREE.BufferGeometry, zone: SheetZone) {
  const how = FLATTEN[zone];
  if (!how) return source;
  const [p, section] = [source.getAttribute('position'), source.getAttribute('uv')];
  // Each row starts again at zero.
  let m = 1;
  while (section.getX(m) !== 0) m++;
  const flat = new Float32Array(p.count);
  for (let i = 0; i < p.count; i += m) {
    // An end cap adds one more row, and a point in its middle.
    const row = Array.from({ length: Math.min(m, p.count - i) }, (_, j) => new THREE.Vector3().fromBufferAttribute(p, i + j));
    if (row.length < m) flat[i] = flat[i - 1];
    else flat.set(how(row), i);
  }
  return source.clone().setAttribute('flat', new THREE.BufferAttribute(flat, 1));
}

const UNWRAP: Record<SheetZone, (c: Corner) => V2> = {
  nose({ z, arc, total, right }) {
    const y = steps(z, NOSE_ALONG);
    const out = Math.min(arc, total - arc) * 430;
    return paired(right, [1024 - Math.min(out, steps(y, NOSE_HALF) + MOAT), y]);
  },
  tub({ z, flat, right, middle, station }) {
    // Whole triangles change over together, along the lines of the mesh, so the edges stay straight.
    if (middle < steps(station, TUB_EDGE)) {
      const [x, y] = middle < 0.5 ? FLANK.lower : FLANK.upper;
      return [right ? x : x + 100, y];
    }
    // Seen from above, the strip is flat.
    const y = Math.max(TUB_FRONT[1] + (z - TUB_FRONT[0]) * SCALE, 724);
    return paired(right, [clamp(1024 - (flat - TUB_WIDER) * SCALE, steps(y, TUB_OUTER) - 7, steps(y, TUB_INNER) - 3), y]);
  },
  cover: ({ z, flat, right }) => coverAt(z, flat, right),
  fin: ({ z, y, right }) => coverAt(z, y, right),
  pod({ z, flat, right }) {
    const [x, y] = lay(z, flat, POD_LAY);
    return paired(right, [clamp(x, steps(y, POD_OUTER) - MOAT, steps(y, POD_INNER) - 3), y]);
  },
  halo({ x, y, z, right }) {
    const { share, spot, dir: run } = nearest(HOOP, [Math.abs(x), y, z]);
    const { at, dir } = along(HALO_PATH, share);
    // The strip covers the top and outside of the tube, with its outer edge on top.
    const out = (z - spot.z) * run.x - (Math.abs(x) - spot.x) * run.z;
    const angle = Math.atan2(y - spot.y, out);
    const side = angle < -2 ? 1 : clamp((angle - Math.PI / 6) / (Math.PI / 2), -1, 1);
    // Walking down the page, outwards is towards the left.
    const [px, py]: V2 = [at[0] - dir[1] * side * 20, at[1] + dir[0] * side * 20];
    return [right ? px : 2 * HALO_MIDDLE - px, py];
  },
  // The spine of the housing, where the name is. From ahead it reads from the car's right to its left.
  mirror({ x, y, right }) {
    const out = clamp((Math.abs(x) - 0.45) / 0.14, 0, 1);
    return [1812 + clamp((y - 0.68) / 0.08, 0, 1) * 40, 170 + (right ? 1 - out : out) * 90];
  },
  frontWing({ x, z, face, piece }) {
    if (face.y < 0) return PLAIN;
    const out = Math.min(Math.abs(x) / 0.93, 1) * 214;
    const shrink = lerp(1, 0.78, Math.max(0, (Math.abs(x) - 0.5) / 0.43));
    // Stop where the next flap starts to cover this one, or the join would show the same strip twice.
    const covered = FLAPS.find((f) => f > 3.05 - piece.max.z) ?? 0.535;
    const back = clamp((steps(Math.abs(x), WING_LEAD_Z) - z) / shrink, 0, covered) / 0.535;
    return [1578.5 + Math.sign(x) * out, lerp(steps(out, WING_LEAD), steps(out, WING_TRAIL), back)];
  },
  frontPlate({ y, z, x, face }) {
    const px = clamp(4 + (2.711 - z) * 640, 5, 278);
    // Upright, as on the car's left. The right-hand plate is upside down on the sheet.
    const upright = clamp(648 - (y - 0.153) * 440, steps(px, FRONT_PLATE_TOP), 643);
    const outside = Math.abs(face.x) < 0.5 || face.x * x > 0;
    if (outside) return [px, x > 0 ? upright : 800 - upright];
    return [px, x > 0 ? 1049 - upright : upright - 248];
  },
  // Seen from ahead, words on the wing run from the car's right to its left, which is down the page.
  rearMain({ x, z, face }) {
    // The flap hides the last few centimetres.
    const back = clamp((-2.09 - z) / 0.212, 0, 1);
    return [face.y > 0 ? lerp(1322, 1414, back) : lerp(1796, 1732, back), 1799 + x * 484];
  },
  rearFlap({ x, y, z, face, station, middle: height }) {
    const back = clamp(((-2.3 - z) * 0.8387 + (y - 0.918) * 0.5446) / 0.175, 0, 1);
    const above = face.y * 0.8387 + face.z * 0.5446 > 0;
    if (!above) return [lerp(1690, 1624, back), 1799 + x * 484];
    // The sheet has two flaps, one tucked under the other, where this car has one. So what is printed
    // near the join is there twice, `FLAP_REPEAT` pixels apart. Change strips once, on a row of the mesh.
    const px = lerp(1497, 1609, back);
    const middle = ((-2.3 - station) * 0.8387 + (height - 0.918) * 0.5446) / 0.175;
    // The strips have curved edges and this flap has straight ones, so colours run on to reach them.
    const out = Math.abs(x) / 0.492;
    return [middle < FLAP_JOIN ? Math.max(px - FLAP_REPEAT, steps(out, FLAP_FRONT)) : clamp(px, lerp(1534, 1546, out * out), 1601), 1799 + x * 484];
  },
  rearPlate({ x, y, z, face }) {
    if (Math.abs(face.x) < 0.5 || face.x * x > 0) {
      const py = clamp(1195 + (1.007 - y) * 520, 1220, 1480);
      const px = clamp(2036 + (z + 2.063) * 478, steps(py, REAR_PLATE_REAR), steps(py, REAR_PLATE_FRONT));
      return x < 0 ? [px, py] : [3836 - px, py + 280];
    }
    const py = clamp(641 + (1.007 - y) * 545, 648, 918);
    const px = clamp(2039 + (z + 2.063) * 536, steps(py, REAR_INNER_REAR), steps(py, REAR_INNER_FRONT));
    return x > 0 ? [px, py] : [3818 - px, py + 286];
  },
  // Carries on in the colour the endplate ends with.
  rearLower: ({ x }) => (x < 0 ? [1922, 1468] : [1914, 1748]),
  board({ x, y, z, face }) {
    if (Math.abs(face.x) < 0.5 || face.x * x < 0) return PLAIN;
    const up = lerp(704, 792, clamp((y - 0.105) / (steps(z, BOARD_TOP) - 0.105), 0, 1));
    // The picture is shorter than this board, so the back end runs off it into plain carbon.
    const py = clamp(1036 - (1.1 - z) * 510, 820, 1050);
    // The sheet's board has a cut corner at the top rear.
    return paired(x < 0, [Math.min(up, 742 + (py - 862) * 0.7), py]);
  },
};

/** Flat panels have corners far apart, so they are cut finer to follow curves on the sheet. */
const FINE: Partial<Record<SheetZone, number>> = { fin: 0.035, frontPlate: 0.03, rearPlate: 0.03, board: 0.03 };

/** A copy of a piece of bodywork with its place on the sheet worked out for every corner. */
export function unwrap(source: THREE.BufferGeometry, zone: SheetZone) {
  const laid = flatten(source, zone);
  let g = laid.index ? laid.toNonIndexed() : laid.clone();
  const finest = FINE[zone];
  if (finest) g = new TessellateModifier(finest, 8).modify(g);
  const p = g.getAttribute('position');
  const section = g.getAttribute('uv');
  const flats = g.getAttribute('flat');
  const piece = new THREE.Box3().setFromBufferAttribute(p as THREE.BufferAttribute);
  const uv = new Float32Array(p.count * 2);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    a.fromBufferAttribute(p, i);
    b.fromBufferAttribute(p, i + 1);
    c.fromBufferAttribute(p, i + 2);
    const right = a.x + b.x + c.x < 0;
    const face = b.clone().sub(a).cross(c.clone().sub(a)).normalize();
    const total = section ? section.getY(i) : 0;
    const arcs = [0, 1, 2].map((k) => (section ? section.getX(i + k) : 0));
    // A closed section starts again at zero, so the last triangles need the full length instead.
    const flat = [0, 1, 2].map((k) => (flats ? flats.getX(i + k) : 0));
    if (Math.max(...arcs) - Math.min(...arcs) > total / 2) {
      arcs.forEach((v, k) => v < total / 2 && (arcs[k] = section.getY(i + k)));
      flat.fill(Math.min(...flat));
    }
    [a, b, c].forEach((v, k) => {
      const [px, py] = UNWRAP[zone]({ x: v.x, y: v.y, z: v.z, face, arc: arcs[k], total: section ? section.getY(i + k) : 0, right, middle: (a.y + b.y + c.y) / 3, station: (a.z + b.z + c.z) / 3, piece, flat: flat[k] });
      uv.set([px / SHEET, 1 - py / SHEET], (i + k) * 2);
    });
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.deleteAttribute('flat');
  return g;
}

/** Wheel covers on the sheet: centre, and pixels per metre. */
const WHEEL_COVERS = { front: [176.5, 1270.5], rear: [152.5, 1485.5] };
/** A flat ring over the spokes, open in the middle for the wheel nut. Faces along +X. */
export function wheelCover(axle: keyof typeof WHEEL_COVERS) {
  const g = new THREE.RingGeometry(0.05, 0.218, 72, 1);
  const [cx, cy] = WHEEL_COVERS[axle];
  const p = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < p.count; i++) uv.setXY(i, (cx + p.getX(i) * 450) / SHEET, 1 - (cy - p.getY(i) * 450) / SHEET);
  return g.rotateY(Math.PI / 2);
}
