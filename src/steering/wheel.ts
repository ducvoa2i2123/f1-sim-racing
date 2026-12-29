import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V2 } from '../car/frame';
import { mirrorX } from '../car/geo';
import {
  BUTTONS, CAP, caps, capSpot, dialFace, DIALS, DISPLAY, numbers, polar, PRINTED, SELECTOR, SHIFT, STICKERS, stickers, weave,
} from './prints';
import { screen, type Figures } from './screen';
import { at, band, bead, mirrorPoint, MM, moulded, round, rounded, roundRect, saw, slab, sticker, whole, type Region } from './shapes';

/** The wheel is 28 cm across, which is 1734 pixels in the picture. */
const METRE = 0.28 / 1734;

// Outlines on the left of the picture. The right-hand side mirrors them.
const BODY: V2[] = [
  [1010, 67], [806, 70], [640, 80], [582, 90], [531, 100], [499, 110], [452, 130], [390, 165], [345, 200], [318, 262], [335, 350], [372, 424],
  [393, 409], [415, 398], [440, 393], [465, 397], [488, 410], [506, 432], [521, 460], [530, 490], [533, 520], [529, 546], [515, 570], [490, 583], [466, 588],
  [462, 604], [462, 732], [470, 747], [500, 752], [530, 768], [548, 795], [556, 840], [562, 890], [567, 935], [566, 960], [558, 985], [540, 1010], [514, 1040],
  [540, 1098], [582, 1156], [637, 1145], [700, 1131], [760, 1121], [855, 1110], [930, 1106], [1010, 1104],
];
/** Runs on a little under the parts it meets, so there is no gap at the joints. */
const GRIP: V2[] = [
  [216, 340], [198, 378], [182, 415], [173, 445], [165, 480], [159, 515], [154, 550], [150, 585], [147, 620], [144, 655], [143, 700], [144, 760], [149, 830],
  [159, 900], [175, 970], [198, 1040], [227, 1110], [265, 1180], [291, 1215], [325, 1236], [375, 1245], [430, 1235], [479, 1215], [530, 1195], [574, 1180], [592, 1160],
  [606, 1140], [590, 1085], [556, 1012], [526, 1019], [498, 1026], [470, 1034], [440, 1034], [410, 1022], [387, 997], [372, 970], [360, 935], [352, 900], [344, 865], [339, 830], [335, 800],
  [335, 780], [345, 764], [368, 756], [400, 752], [460, 748], [500, 742], [500, 596], [460, 589], [400, 581], [376, 570], [358, 548], [350, 525], [348, 505], [352, 485], [362, 455],
  [378, 425], [392, 385], [300, 345],
];
const POD: V2[] = [
  [192, 388], [200, 373], [217, 340], [238, 305], [262, 270], [290, 235], [330, 200], [352, 187], [372, 183], [392, 188], [411, 203], [428, 230], [437, 260], [441, 290], [440, 315],
  [430, 340], [415, 360], [400, 385], [386, 410], [376, 430], [362, 457], [352, 486], [348, 512], [300, 530], [220, 520], [160, 505], [165, 480], [173, 445], [182, 415],
];
const PANEL: V2[] = [
  [606, 109], [560, 118], [515, 128], [480, 143], [460, 165], [450, 195], [452, 225], [463, 260], [470, 300], [478, 335], [490, 365], [503, 395], [520, 430], [538, 470], [550, 505], [558, 545],
  [564, 590], [566, 640], [568, 700], [572, 770], [576, 820], [583, 870], [588, 910], [594, 950], [604, 980], [622, 998], [636, 994], [665, 970], [700, 943], [712, 915], [710, 870],
  [706, 820], [700, 760], [699, 690], [698, 640], [697, 595], [690, 570], [680, 550], [680, 520], [680, 400], [680, 355], [674, 336], [655, 320], [640, 300], [637, 280], [637, 160], [632, 142], [620, 120],
];
const CASE: V2[] = [[1010, 93], [851, 96], [739, 100], [717, 110], [707, 135], [706, 200], [706, 480], [712, 497], [729, 505], [1010, 505]];
const SHIFT_PADDLE: V2[] = [[416, 478], [422, 455], [440, 443], [480, 440], [660, 440], [660, 610], [434, 610]];
const CLUTCH_PADDLE: V2[] = [[366, 730], [377, 757], [400, 825], [418, 880], [430, 915], [441, 940], [458, 949], [500, 948], [545, 936], [680, 900], [680, 730]];

/** Where the thumbwheel housing ends and the rubber grip begins, from left to right. */
const JOINT: [V2, V2] = [[192, 389], [355, 453]];

/** Moves a point traced from a raised part to where it really is. */
const square = ([x, y]: V2): V2 => [x - SHIFT, y];

// Depths in picture pixels. The carbon face is at zero, and the driver is on the plus side.
const FACE = 0;
const PANEL_TOP = 24;
const CASE_TOP = 36;
const SCREEN = 12;

type Surface = 'carbon' | 'plastic' | 'rubber' | 'metal' | 'print' | 'sticker' | 'cap' | 'digits' | 'knob' | 'light' | 'screen';

/** Collects shapes, then welds everything made of the same stuff into one mesh. */
class Bench {
  private shapes = new Map<Surface, THREE.BufferGeometry[]>();

  add(kind: Surface, ...shapes: THREE.BufferGeometry[]) {
    for (const g of shapes) {
      const flat = g.index ? g.toNonIndexed() : g;
      const n = flat.getAttribute('position').count;
      if (!flat.getAttribute('uv')) flat.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
      for (const name of Object.keys(flat.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) flat.deleteAttribute(name);
      if (kind !== 'light') flat.deleteAttribute('color');
      flat.clearGroups();
      this.shapes.set(kind, [...(this.shapes.get(kind) ?? []), flat]);
    }
  }

  /** The same shape on both sides. */
  pair(kind: Surface, ...shapes: THREE.BufferGeometry[]) {
    for (const g of shapes) this.add(kind, g, mirrorX(g));
  }

  meshes(materials: Record<Surface, THREE.Material>) {
    return [...this.shapes].map(([kind, list]) => {
      const mesh = new THREE.Mesh(mergeGeometries(list).scale(METRE, METRE, METRE), materials[kind]);
      mesh.name = `steering:${kind}`;
      mesh.castShadow = mesh.receiveShadow = kind !== 'screen' && kind !== 'light';
      return mesh;
    });
  }
}

export interface SteeringWheel {
  /** Turn it about its own Z axis, which is the steering column. */
  wheel: THREE.Group;
  /** Holds the wheel at its place and angle in the cockpit. */
  mount: THREE.Group;
  /** Pulls a gear paddle towards the driver: 0 is at rest, 1 is all the way. The right one changes up, the left one down. */
  pull(side: 'left' | 'right', amount: number): void;
  /** 1 is normal, 0 is invisible. For fading it with the rest of the see-through car. */
  setLevel(level: number): void;
  /** Puts new figures on the screen. Each call sends a picture to the graphics card, so a few times a second is enough. */
  show(figures: Figures): void;
  /** Settles once the lettering on the screen has loaded and been drawn. */
  ready: Promise<unknown>;
}

/** `sharpness` is how many pixels the screen is across. Sending more of them to the graphics card takes longer. */
export function buildSteeringWheel(sharpness: number): SteeringWheel {
  const bench = new Bench();
  addFrame(bench);
  addPods(bench);
  addButtons(bench);
  addDisplay(bench);
  addDials(bench);
  addBack(bench);

  const { map, ready, show } = screen(sharpness);
  const both = { side: THREE.DoubleSide };
  /** Printed parts are lightly backlit, so they read in the shade of the cockpit. */
  const lit = (print: THREE.Texture, power: number) => ({ map: print, emissive: 0xffffff, emissiveMap: print, emissiveIntensity: power });
  const materials: Record<Surface, THREE.MeshPhysicalMaterial | THREE.MeshStandardMaterial | THREE.MeshBasicMaterial> = {
    carbon: new THREE.MeshPhysicalMaterial({ map: weave(), roughness: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.25, ...both }),
    plastic: new THREE.MeshStandardMaterial({ color: 0x2b2c2f, roughness: 0.48, ...both }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x343539, roughness: 0.6, ...both }),
    metal: new THREE.MeshStandardMaterial({ color: 0x63666b, roughness: 0.38, metalness: 0.8, ...both }),
    knob: new THREE.MeshStandardMaterial({ color: 0x3e4044, roughness: 0.42, ...both }),
    cap: new THREE.MeshPhysicalMaterial({ ...lit(caps(), 0.3), roughness: 0.4, clearcoat: 0.4, clearcoatRoughness: 0.3, ...both }),
    digits: new THREE.MeshStandardMaterial({ ...lit(numbers(), 0.25), roughness: 0.5, ...both }),
    print: new THREE.MeshStandardMaterial({ ...lit(dialFace(), 0.25), roughness: 0.55, alphaTest: 0.4, alphaToCoverage: true }),
    sticker: new THREE.MeshStandardMaterial({ ...lit(stickers(), 0.35), roughness: 0.55, alphaTest: 0.25, alphaToCoverage: true }),
    light: new THREE.MeshBasicMaterial({ vertexColors: true }),
    screen: new THREE.MeshBasicMaterial({ map }),
  };
  const own = Object.values(materials).flatMap((m) => ('emissive' in m ? [m.color, m.emissive] : [m.color])).map((c) => ({ c, full: c.clone() }));

  const wheel = new THREE.Group();
  wheel.name = 'steeringWheel';
  wheel.add(...bench.meshes(materials));
  const [left, right] = shiftPaddles(materials.carbon);
  wheel.add(left, right);
  const mount = new THREE.Group();
  mount.add(wheel);
  return {
    wheel, mount, ready, show,
    pull(side, amount) {
      if (side === 'left') left.rotation.y = amount * PADDLE_TRAVEL;
      else right.rotation.y = -amount * PADDLE_TRAVEL;
    },
    setLevel: (level) => own.forEach(({ c, full }) => c.copy(full).multiplyScalar(level)),
  };
}

/** Lays the weave flat on each face, from whichever direction it is seen square on. */
function woven(g: THREE.BufferGeometry) {
  const p = g.getAttribute('position');
  const uv = new Float32Array(p.count * 2);
  const [a, b, c] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  for (let i = 0; i < p.count; i += 3) {
    [a, b, c].forEach((v, k) => v.fromBufferAttribute(p, i + k));
    const n = b.clone().sub(a).cross(c.clone().sub(a));
    const [nx, ny, nz] = [Math.abs(n.x), Math.abs(n.y), Math.abs(n.z)];
    [a, b, c].forEach((v, k) => uv.set(nz >= nx && nz >= ny ? [v.x, v.y] : ny > nx ? [v.x, v.z] : [v.z, v.y], (i + k) * 2));
  }
  return g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
}

/** The carbon plate, and the moulded grips either side. */
function addFrame(bench: Bench) {
  const plate = slab(rounded(whole(BODY), 3), FACE - 18 * MM, FACE, 13);
  bench.add('carbon', woven(plate));

  const grip = moulded(rounded(GRIP, 3), { z: -9 * MM, rise: 12.5 * MM, back: 13 * MM, round: 13 * MM, step: 7 });
  bench.pair('rubber', saw(grip.geometry, JOINT[1], JOINT[0], -9 * MM));
  bench.add('sticker', sticker([437, 668], 23, 136, 0, STICKERS.bshape, grip.height, 20));
  const right = (p: V2) => grip.height(mirrorPoint(p));
  bench.add('sticker', sticker(mirrorPoint([437, 668]), 23, 136, 0, STICKERS.torque, right, 20));
}

/** A numbered wheel lying on its side. `turn` is the angle of its axle, and `ribs` is which half is ridged. */
function thumbwheel(bench: Bench, centre: V2, z: number, r: number, half: number, turn: number, ribs: 'first' | 'second', top: number) {
  const place = (g: THREE.BufferGeometry) => g.rotateZ(-turn).translate(...at(centre), z);
  const side = ribs === 'first' ? -1 : 1;
  // Numbers: a drum about the X axis. Its picture is unrolled so `top` faces the driver.
  const drum = new THREE.CylinderGeometry(r, r, half, 48, 1, true);
  drum.rotateZ(-Math.PI / 2).translate((-side * half) / 2, 0, 0);
  const [pos, uv] = [drum.getAttribute('position'), drum.getAttribute('uv')];
  for (let i = 0; i < pos.count; i++) uv.setX(i, (pos.getX(i) + (side > 0 ? half : 0)) / half);
  // Going round, the angle from the driver's side sets the row. The seam at the back is out of sight.
  for (let i = 0; i < pos.count; i++) {
    const angle = Math.atan2(pos.getY(i), pos.getZ(i)) / (Math.PI * 2);
    uv.setY(i, 1 - (top - 0.5) / 12 + angle);
  }
  bench.add('digits', place(drum));

  const teeth = 18;
  const gear = Array.from({ length: teeth * 4 }, (_, i): V2 => {
    const a = ((i + [0.1, -0.05, 0.05, -0.1][i % 4]) / (teeth * 4)) * Math.PI * 2;
    const d = i % 4 < 2 ? r + 2 : r - 9;
    return [Math.cos(a) * d, Math.sin(a) * d];
  });
  const ridged = new THREE.ExtrudeGeometry(new THREE.Shape(gear.map((p) => new THREE.Vector2(...p))), { depth: half, bevelEnabled: false });
  ridged.translate(0, 0, -half / 2).rotateY(Math.PI / 2).translate((side * half) / 2, 0, 0);
  ridged.computeVertexNormals();
  bench.add('knob', place(ridged));
  // Grub screw that locks it to its axle.
  bench.add('metal', round([[0, r + 3], [4, r + 3], [6, r + 1], [7, r - 4]], [centre[0], centre[1]], 14).translate(0, 0, z));
}

/** The four numbered wheels at the thumbs, with their housings, labels and bolts. */
function addPods(bench: Bench) {
  // The upper pair lie at an angle, along the curve of the rim.
  const lean = THREE.MathUtils.degToRad(35);
  const [cos, sin] = [Math.cos(lean), Math.sin(lean)];
  const middle: V2 = [325, 327];
  const window = roundRect(-64, -37, 60, 37, 11).map(([x, y]): V2 => [middle[0] + x * cos - y * sin, middle[1] + x * sin + y * cos]);
  const pod = moulded(rounded(POD, 3), { z: -9 * MM, rise: 16 * MM, back: 12 * MM, round: 50, holes: [window], step: 4.5 });
  bench.pair('plastic', saw(pod.geometry, ...JOINT, -9 * MM));
  bench.pair('plastic', band(window, 36, window, -60));
  // The axle points up and away from the label, so the numbers sit next to it.
  thumbwheel(bench, middle, -28, 78, 35, lean - Math.PI / 2, 'second', 12.6);
  thumbwheel(bench, mirrorPoint(middle), -28, 78, 35, Math.PI / 2 - lean, 'first', 1.6);

  const label: V2 = [283, 373];
  bench.add('sticker', sticker(label, 92, 22, lean - 0.02, STICKERS.entry, pod.height));
  bench.add('sticker', sticker(mirrorPoint(label), 92, 22, 0.02 - lean, STICKERS.mid, (p) => pod.height(mirrorPoint(p))));

  const bolt = (p: V2, z: number) => {
    bench.pair('metal', round([[0, z + 1], [8, z + 1], [9, z + 6], [14, z + 6], [17, z + 3], [17, z - 8]], p, 24));
    bench.pair('plastic', round([[17, z + 1], [19, z + 5], [22, z + 5], [24, z], [24, z - 10]], p, 24));
  };
  bolt([374, 225], pod.height([374, 225]));
  bench.pair('plastic', round([[0, 16], [23, 16], [27, 12], [28, -2]], [446, 345], 28));
  bolt([446, 345], 14);

  // The lower pair stand upright beside the button panels.
  const centre: V2 = [513, 667];
  const oval = Array.from({ length: 28 }, (_, i): V2 => {
    const a = (i / 28) * Math.PI * 2;
    const squash = (v: number) => Math.sign(v) * Math.abs(v) ** 0.7;
    return [centre[0] + squash(Math.cos(a)) * 33, centre[1] + squash(Math.sin(a)) * 48];
  });
  bench.pair('plastic', slab(roundRect(461, 597, 568, 738, 8), -20, 19, 5, [oval]));
  thumbwheel(bench, centre, -32, 57, 32, 0, 'first', 12.7);
  thumbwheel(bench, mirrorPoint(centre), -32, 57, 32, 0, 'second', 12.7);
}

/** The two long panels of push buttons. */
function addButtons(bench: Bench) {
  const panel = moulded(rounded(PANEL.map(([x, y]): V2 => [x - 6, y]), 3), { z: FACE - 2, rise: PANEL_TOP + 2, round: 18, step: 5 });
  bench.pair('plastic', panel.geometry);

  BUTTONS.forEach(({ at: spot, wide }, i) => {
    const cap = round([[0, 41], [24, 40.4], [30, 38], [33, 33], [33, 20]], spot, 40);
    const [cx, cy] = at(spot);
    const [pos, uv] = [cap.getAttribute('position'), cap.getAttribute('uv')];
    for (let k = 0; k < pos.count; k++) uv.setXY(k, ...capSpot(i, pos.getX(k) - cx, pos.getY(k) - cy));
    bench.add('cap', cap);
    bench.add('plastic', round(wide
      ? [[CAP + 1, 22], [36, 30], [40, 34], [45, 30], [49, 26], [54, 34], [60, 39], [66, 35], [69, 20], [69, -6]]
      : [[CAP + 1, 22], [36, 30], [40, 32], [45, 29], [49, 22]], spot, 44));
  });

  // Raised creases between neighbours, which let a thumb find its way in gloves.
  const left = BUTTONS.slice(0, 6);
  for (let i = 1; i < 5; i++) {
    const [a, b] = [left[i].at, left[i + 1].at];
    const facing = (Math.atan2(b[0] - a[0], a[1] - b[1]) * 180) / Math.PI;
    for (const [c, way] of [[a, facing], [b, facing + 180]] as const) {
      bench.pair('plastic', bead([-24, -12, 0, 12, 24].map((d) => polar(c, way + d, 61)), PANEL_TOP - 0.5, 3));
    }
  }
  for (const p of [[599, 154], [642, 353]] as V2[]) {
    bench.pair('metal', round([[0, PANEL_TOP + 3], [4, PANEL_TOP + 3], [6, PANEL_TOP + 1], [7, PANEL_TOP - 4]], p, 16));
  }
}

const lamp = (spot: V2, z: number, colour: string) => {
  const g = round([[0, z + 5], [6, z + 4], [10, z + 2], [12, z - 1]], spot, 20);
  const c = new THREE.Color(colour);
  const n = g.getAttribute('position').count;
  return g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat()), 3));
};

/** The screen in its case, the shift lights over it, and the marshalling lights beside it. */
function addDisplay(bench: Bench) {
  const opening = roundRect(712, 151, 1308, 500, 24);
  const [x0, x1] = [DISPLAY[0] - SHIFT + 2, DISPLAY[2] - SHIFT + 2];
  const [y0, y1] = [DISPLAY[1], DISPLAY[3]];
  bench.add('plastic', slab(rounded(whole(CASE), 3), FACE - 4, CASE_TOP, 2, [opening]));
  // Sloping sides down to the glass.
  bench.add('plastic', band(opening, CASE_TOP - 2, roundRect(x0, y0, x1, y1, 13), SCREEN));

  const glass = new THREE.ShapeGeometry(new THREE.Shape(roundRect(x0, y0, x1, y1, 13).map((p) => new THREE.Vector2(...at(p)))));
  const [pos, uv] = [glass.getAttribute('position'), glass.getAttribute('uv')];
  const [left, top] = at([x0, y0]);
  for (let i = 0; i < pos.count; i++) uv.setXY(i, (pos.getX(i) - left) / (x1 - x0), 1 - (top - pos.getY(i)) / (y1 - y0));
  bench.add('screen', glass.translate(0, 0, SCREEN + 0.5));

  for (let i = 0; i < 15; i++) {
    const t = (i - 7) / 7;
    bench.add('light', lamp([1010 + t * 256, 105 + 6 * t * t], CASE_TOP, ['#fbf100', '#8fc400', '#f3101f'][Math.floor(i / 5)]));
  }
  bench.pair('plastic', slab(roundRect(643, 154, 679, 267, 17.9), FACE - 4, 6, 2));
  for (const y of [172, 210, 249]) for (const x of [661, 1359]) bench.add('light', lamp([x, y], 6, '#ffffff'));
}

/** Turns an outline drawn with its window facing up to face `degrees` clockwise, about `centre`. */
const facing = (points: V2[], centre: V2, degrees: number): V2[] =>
  points.map(([x, y]) => polar(centre, degrees + (Math.atan2(x, y) * 180) / Math.PI, Math.hypot(x, y)));
const both = (right: V2[]): V2[] => [...right, ...right.map(([x, y]): V2 => [-x, y]).reverse()];
const arc = (r: number, from: number, to: number, n: number): V2[] =>
  Array.from({ length: n + 1 }, (_, i) => {
    const a = THREE.MathUtils.degToRad(from + ((to - from) * i) / n);
    return [Math.sin(a) * r, Math.cos(a) * r];
  });

/** The four numbered dials and the big selector, each standing on its printed scale. */
function addDials(bench: Bench) {
  const [px, py, w, h] = PRINTED;
  bench.add('print', sticker(square([px + w / 2, py + h / 2]), w, h, 0, [0, 0, 1, 1] as Region, FACE, 1));

  // Drawn with the window at the top. Two shoulders frame it, and the tail points the other way.
  const base = both([[20, 50], ...arc(88, 20, 72, 9), ...arc(65, 82, 166, 12), [8, -71]]);
  const handle = both([[17, 47], [30, 80], [45, 71], [37, 40], [30, 14], [26, -10], [19, -42], [10, -66]]);
  for (const { at: traced, window } of DIALS) {
    const spot = square(traced);
    bench.add('knob', slab(facing([...base, [-20, 50], [0, 28]], spot, window), 2, 27, 4));
    bench.add('knob', slab(facing([...handle, [0, 30]], spot, window), 20, 54, 6));
    bench.add('plastic', bead(facing(arc(24, 0, 345, 23), spot, 0), 54, 1.5, true));
  }

  const spot = square(SELECTOR.at);
  bench.add('knob', round([[0, 20], [74, 20], [80, 17], [83, 12], [83, 0]], spot, 64));
  bench.add('plastic', round([[78, 19], [81, 21], [85, 18], [86, 0]], spot, 64));
  const bar = both([[14, 82], [20, 72], [20, 50], [34, 32], [38, 8], [36, -16], [25, -38], [25, -66], [16, -80]]);
  bench.add('knob', slab(facing(bar, spot, 32), 14, 60, 8));
  const pointer = both([[4, 16], [15, -56], [11, -70]]);
  bench.add('plastic', bead(facing(rounded(pointer.map(([x, y]): V2 => [x, y]), 4), spot, 32), 60, 1.6, true));

  // The joint in the carbon below the panels.
  bench.add('plastic', bead(whole([[1010, 1068], [860, 1064], [740, 1050], [680, 1035], [650, 1016], [634, 1000]]).slice(0, 6), FACE, 1));
  bench.add('plastic', bead(whole([[1010, 1068], [860, 1064], [740, 1050], [680, 1035], [650, 1016], [634, 1000]]).slice(0, 6).map(mirrorPoint), FACE, 1));
}

/** How far a gear paddle swings, in radians. That is about 4 mm at its outer edge. */
const PADDLE_TRAVEL = 0.11;
/** The two gear paddles, each hinged at its inner edge. */
function shiftPaddles(carbon: THREE.Material) {
  const paddle = woven(slab(rounded(SHIFT_PADDLE, 3), -29 * MM, -26 * MM, 4)).scale(METRE, METRE, METRE);
  const [hinge, depth] = [at([660, 0])[0] * METRE, -27.5 * MM * METRE];
  return [paddle, mirrorX(paddle)].map((g, i) => {
    const x = i === 0 ? hinge : -hinge;
    const mesh = new THREE.Mesh(g.translate(-x, 0, -depth), carbon);
    mesh.name = `steering:paddle:${i === 0 ? 'left' : 'right'}`;
    mesh.position.set(x, 0, depth);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  });
}

/** Clutch paddles, and the column. */
function addBack(bench: Bench) {
  bench.pair('rubber', moulded(rounded(CLUTCH_PADDLE, 3), { z: -30 * MM, rise: 7 * MM, back: 5 * MM, round: 60, step: 9 }).geometry);
  // Quick-release hub, then the column running forward into the nose.
  const hub: V2 = [1010, 660];
  bench.add('metal', round([[0, -40 * MM], [16 * MM, -40 * MM], [22 * MM, -38 * MM], [24 * MM, -32 * MM], [24 * MM, -28 * MM], [30 * MM, -26 * MM], [30 * MM, -16 * MM]].map(([r, z]): V2 => [r, z]), hub, 48));
  bench.add('metal', new THREE.CylinderGeometry(9 * MM, 9 * MM, 470 * MM, 24, 1, true).rotateX(Math.PI / 2).translate(0, 0, -270 * MM));
}
