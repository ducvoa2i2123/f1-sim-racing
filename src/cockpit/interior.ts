import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { trace, type V2, type V3 } from '../car/frame';
import { box, cyl, indexed, loft, mirrorX, openRing, smooth, smooth2, tube } from '../car/geo';
import { CHEST, NECK } from '../driver/fit';
import { weave, WEAVE } from '../steering/prints';
import { roundRect } from '../steering/shapes';

export interface Interior {
  /** In the car's space, ready to add to `car.root`. */
  group: THREE.Group;
}

type Kind = 'carbon' | 'foam' | 'rubber' | 'plastic' | 'metal' | 'print' | 'glass';

const { clamp, lerp } = THREE.MathUtils;
const SIDES = [1, -1];
const vec = (p: V3) => new THREE.Vector3(...p);

/** The edge of the cockpit opening, as in `car/parts/chassis.ts`: distance along the car, half width and height. */
const RIM: V3[] = [
  [0.985, 0.03, 0.682], [0.93, 0.13, 0.68], [0.84, 0.205, 0.676], [0.66, 0.25, 0.676], [0.48, 0.262, 0.69], [0.36, 0.258, 0.745],
  [0.28, 0.25, 0.785], [0.16, 0.225, 0.8], [0.06, 0.16, 0.802], [0.02, 0.04, 0.803],
];
const RIM_LINE = smooth(RIM.map(([z, x, y]): V3 => [x, y, z]), 6);
/** Half width and height of the opening, this far along the car. */
function rim(z: number): V2 {
  let i = 0;
  while (i < RIM_LINE.length - 2 && RIM_LINE[i + 1][2] > z) i++;
  const [[x0, y0, z0], [x1, y1, z1]] = [RIM_LINE[i], RIM_LINE[i + 1]];
  const t = clamp((z - z0) / (z1 - z0), 0, 1);
  return [lerp(x0, x1, t), lerp(y0, y1, t)];
}
/** Outer half width of the tub, as in `chassis.ts`. */
const tub = (z: number) => 0.3 + 0.075 * clamp((1 - z) / 0.6, 0, 1);

/** Height of the cockpit floor. It lies just on top of the car's own floor, which rises towards the front. */
const ground = (z: number) => 0.159 + 0.047 * z + 0.06 * z * z;

/** The left half of the tub's inside, from under the rim down to the middle of the floor. It widens below the rim to leave room for elbows. */
function lining(z: number): V2[] {
  const [x, y] = rim(z);
  const w = tub(z);
  return [
    [x + 0.002, y - 0.005], [x + 0.012, y - 0.019], [Math.min(w - 0.045, x + 0.045), y - 0.048], [w - 0.041, y - 0.12],
    [w - 0.042, 0.46], [w - 0.06, ground(z) + 0.085], [w * 0.76, ground(z) + 0.016], [w * 0.5, ground(z) + 0.007], [0, ground(z)],
  ];
}

/** Smooth outlines of the wall, kept because every fitting asks for a few of them. */
const outlines = new Map<number, V2[]>();
/** How far out the wall is, this far along the car and this high. */
function width(z: number, y: number) {
  let line = outlines.get(z);
  if (!line) outlines.set(z, (line = smooth2(lining(z), 5)));
  let i = 0;
  while (i < line.length - 2 && line[i + 1][1] > y) i++;
  return lerp(line[i][0], line[i + 1][0], (y - line[i][1]) / (line[i + 1][1] - line[i][1]));
}

/** A spot on a side wall at some height: the point, and the way out of the wall. */
function onWall(z: number, y: number, side: number) {
  const x = width(z, y);
  const out = new THREE.Vector3(-1, (width(z, y + 0.004) - width(z, y - 0.004)) / 0.008, (width(z + 0.004, y) - width(z - 0.004, y)) / 0.008).normalize();
  return { p: new THREE.Vector3(x * side, y, z), out: out.setX(out.x * side) };
}

/** Lays a flat part, drawn with x to the reader's right and z towards them, against a side wall. */
function against(g: THREE.BufferGeometry, z: number, y: number, side: number) {
  const { p, out } = onWall(z, y, side);
  const across = new THREE.Vector3(0, 1, 0).cross(out).normalize();
  const frame = new THREE.Matrix4().makeBasis(across, out.clone().cross(across), out).setPosition(p);
  return g.applyMatrix4(frame);
}

/** Collects shapes, then welds everything made of the same stuff into one mesh. */
class Bench {
  private shapes = new Map<Kind, THREE.BufferGeometry[]>();

  add(kind: Kind, g: THREE.BufferGeometry, colour: THREE.ColorRepresentation = 0xffffff) {
    const n = g.getAttribute('position').count;
    const flat = new THREE.BufferGeometry();
    for (const name of ['position', 'normal']) flat.setAttribute(name, g.getAttribute(name));
    flat.setAttribute('uv', g.getAttribute('uv') ?? new THREE.BufferAttribute(new Float32Array(n * 2), 2));
    const c = new THREE.Color(colour).toArray();
    flat.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3).map((_, i) => c[i % 3]), 3));
    flat.setIndex(g.index);
    this.shapes.set(kind, [...(this.shapes.get(kind) ?? []), indexed(flat)]);
  }

  /** The same shape on both sides. */
  pair(kind: Kind, g: THREE.BufferGeometry, colour?: THREE.ColorRepresentation) {
    this.add(kind, g, colour);
    this.add(kind, mirrorX(g), colour);
  }

  meshes(materials: Record<Kind, THREE.Material>) {
    return [...this.shapes].map(([kind, list]) => {
      const mesh = new THREE.Mesh(mergeGeometries(list), materials[kind]);
      mesh.name = `interior:${kind}`;
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
  }
}

/** A plate with round corners and softened edges, lying in the x-y plane. */
function plate(w: number, h: number, thick: number, corner = 0.004, bevel = 0.0012) {
  const outline = roundRect(-w / 2, -h / 2, w / 2, h / 2, corner, 3).map((p) => new THREE.Vector2(...p));
  return new THREE.ExtrudeGeometry(new THREE.Shape(outline), { depth: thick - bevel, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 1 });
}
/** A body of revolution standing on the x-y plane. Points are `[radius, height]`, from the edge inwards. */
const turned = (profile: V2[], sides = 14) => new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(Math.max(r, 1e-5), h)), sides).rotateX(Math.PI / 2);
const bolt = (r: number) => turned([[r * 1.5, 0], [r * 1.4, 0.0009], [r, 0.0011], [r * 0.95, 0.0026], [r * 0.55, 0.003], [0, 0.0016]], 9);

/** A thin strip along a side wall, slightly raised. `path` lists distance along the car and height. */
function strip(path: V2[], width: number, rise: number, side: number) {
  const spots = path.map(([z, y]) => onWall(z, y, side));
  const pos: number[] = [];
  const idx: number[] = [];
  spots.forEach(({ p, out }, i) => {
    const ahead = spots[Math.min(i + 1, spots.length - 1)].p.clone().sub(spots[Math.max(i - 1, 0)].p);
    const across = ahead.cross(out).normalize();
    for (const [u, h] of [[-0.5, -0.001], [-0.4, rise], [0.4, rise], [0.5, -0.001]]) pos.push(...p.clone().addScaledVector(across, u * width).addScaledVector(out, h).toArray());
    if (i) for (let k = 0; k < 3; k++) {
      const [a, b] = [(i - 1) * 4 + k, i * 4 + k];
      idx.push(a, a + 1, b, a + 1, b + 1, b);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
const between = (a: V2, b: V2, n: number) => Array.from({ length: n + 1 }, (_, i): V2 => [lerp(a[0], b[0], i / n), lerp(a[1], b[1], i / n)]);

/** A foam pad glued to a side wall. */
function cushion([z0, z1]: V2, [y0, y1]: V2, thick: number, side: number) {
  const [n, m] = [18, 10];
  const pos: number[] = [];
  const idx: number[] = [];
  for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) {
    // Closer together near the edges, where the pad curves down.
    const [u, v] = [-Math.cos((i / n) * Math.PI), -Math.cos((j / m) * Math.PI)];
    const { p, out } = onWall(lerp(z0, z1, (u + 1) / 2), lerp(y0, y1, (v + 1) / 2), side);
    pos.push(...p.addScaledVector(out, thick * Math.sqrt((1 - u ** 8) * (1 - v ** 8)) - 0.001).toArray());
    if (i < n && j < m) {
      const a = j * (n + 1) + i;
      idx.push(a, a + n + 1, a + 1, a + 1, a + n + 1, a + n + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(side > 0 ? idx : idx.reverse());
  g.computeVertexNormals();
  return g;
}

/** Floor, walls, and the joints and fasteners that hold them together. */
function addLining(bench: Bench) {
  const zs = [0.972, 0.93, 0.88, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3, 0.2, 0.1, 0.05];
  const walls = loft(zs.map((z) => openRing(z, lining(z), 5)), { closed: false, per: 3 });
  lay(walls);
  bench.add('carbon', walls);
  // The rubber edge on the rim, which also hides how thin the bodywork is. At the back it dives under the padding, below the engine cover.
  const edge = [...RIM_LINE.filter((_, i) => i % 3 === 0).filter(([, , z]) => z > 0.2).map(([x, y, z]): V3 => [x, y + 0.0005, z]), [0.222, 0.782, 0.16] as V3, [0.19, 0.75, 0.13] as V3];
  bench.add('rubber', tube([...edge.slice().reverse(), ...edge.map(([x, y, z]): V3 => [-x, y, z])], 0.0068, 130, 8));

  for (const side of SIDES) {
    bench.add('rubber', strip(between([0.955, 0.455], [0.2, 0.455], 22), 0.0045, 0.0006, side), 0x9a9a9a);
    for (const z of [0.72, 0.44]) bench.add('rubber', strip(between([z, 0.65], [z, 0.27], 12), 0.0045, 0.0006, side), 0x9a9a9a);
    const bolts: V2[] = [
      ...between([0.935, 0.47], [0.735, 0.47], 4), ...between([0.705, 0.44], [0.455, 0.44], 5), ...between([0.735, 0.62], [0.735, 0.5], 2), ...between([0.455, 0.6], [0.455, 0.5], 2),
      ...between([0.92, 0.632], [0.76, 0.632], 3), ...between([0.7, 0.63], [0.5, 0.63], 4),
    ];
    for (const [z, y] of bolts) bench.add('metal', against(bolt(0.0032), z, y, side));
    // Padding beside the knees and forearms.
    bench.add('foam', cushion([0.75, 0.915], [0.485, 0.565], 0.011, side));
    bench.add('foam', cushion([0.47, 0.7], [0.29, 0.425], 0.009, side));
  }
}

/** Texture positions in metres, from the distances that `loft` leaves behind. */
function lay(g: THREE.BufferGeometry) {
  const [p, uv] = [g.getAttribute('position'), g.getAttribute('uv')];
  for (let i = 0; i < p.count; i++) uv.setXY(i, uv.getX(i), p.getZ(i) * 1.15);
}

/** The panel behind the steering wheel, the boot round the column, and the dark space for the legs. */
function addFront(bench: Bench) {
  const z = 0.966;
  const [wide, high] = rim(z);
  const half = [[wide, high] as V2, ...smooth2(lining(z), 5).map(([x, y]): V2 => [x + 0.004, y + 0.003])];
  const outline = [...half, ...half.slice(0, -1).reverse().map(([x, y]): V2 => [-x, y])];
  const shape = new THREE.Shape(outline.map((p) => new THREE.Vector2(...p)));
  const legs = roundRect(-0.205, 0.279, 0.205, 0.458, 0.05, 5);
  shape.holes.push(new THREE.Path(legs.map((p) => new THREE.Vector2(...p))));
  bench.add('carbon', new THREE.ShapeGeometry(shape).rotateY(Math.PI).translate(0, 0, z));
  bench.add('rubber', tube([...legs, legs[0]].map(([x, y]): V3 => [x, y, z - 0.002]), 0.005, 90, 8));

  // The column runs down and forward from the wheel, at this height where it meets the panel.
  const column = 0.585 - 0.216 * (z - 0.83);
  const boot: V2[] = [[0.05, 0], [0.05, 0.006], [0.043, 0.007], [0.043, 0.012], [0.034, 0.016], [0.037, 0.021], [0.027, 0.025], [0.03, 0.03], [0.021, 0.034], [0.024, 0.039], [0.0125, 0.044], [0.0095, 0.048]];
  bench.add('rubber', turned(boot, 28).rotateY(Math.PI).rotateX(0.21).translate(0, column, z), 0xb0b0b0);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    bench.add('metal', bolt(0.0026).rotateY(Math.PI).translate(Math.cos(a) * 0.046, column + Math.sin(a) * 0.046, z - 0.006));
  }
  // Two sockets and their wires.
  for (const x of [0.105, -0.105]) {
    bench.add('plastic', turned([[0.017, 0], [0.017, 0.012], [0.014, 0.013], [0.014, 0.026], [0.0105, 0.028], [0.0105, 0.034], [0, 0.034]], 20).rotateY(Math.PI).translate(x, 0.58, z), 0x33363b);
    bench.add('plastic', tube([[x, 0.58, z - 0.03], [x * 1.05, 0.585, z - 0.055], [x * 1.6, 0.6, z - 0.06], [x * 2.35, 0.598, z - 0.075]], 0.0058, 24, 8), 0x1c1d20);
    bench.add('metal', turned([[0.0185, 0], [0.0185, 0.0035], [0.0165, 0.0045]], 20).rotateY(Math.PI).translate(x, 0.58, z - 0.012));
  }

  // High enough to cover the front of the car's floor, which carries on into the nose.
  const well = loft([[z, 0.205, 0.458, 0.279], [1.14, 0.19, 0.458, 0.29], [1.36, 0.15, 0.455, 0.335]].map(([at, w, top, bottom]) =>
    roundRect(-w, bottom, w, top, 0.05, 4).map(([x, y]): V3 => [x, y, at])), { caps: 'end', per: 2 });
  bench.add('rubber', well);
  for (const x of [0.075, -0.075]) bench.add('metal', box([0.06, 0.085, 0.006], [x, 0.385, 1.33], [0.35, 0, 0]), 0x8a8d92);
}

/** The seat: a thin carbon shell that follows the driver's back and thighs, with a rolled edge. */
function addSeat(bench: Bench) {
  // How far along the car and how high the middle of the shell is, half its width, and how high its sides stand. They are low beside the elbows.
  const stations: [number, number, number, number][] = [
    [0.14, 0.705, 0.17, 0.012], [0.18, 0.622, 0.2, 0.014], [0.24, 0.516, 0.21, 0.02], [0.282, 0.455, 0.208, 0.024], [0.335, 0.398, 0.196, 0.03], [0.42, 0.33, 0.184, 0.038],
    [0.5, 0.264, 0.184, 0.05], [0.575, 0.21, 0.19, 0.072], [0.68, 0.2235, 0.194, 0.092], [0.79, 0.2395, 0.194, 0.085], [0.88, 0.26, 0.188, 0.055], [0.94, 0.288, 0.184, 0.03],
  ];
  const spine = stations.map(([z, y]) => new THREE.Vector3(0, y, z));
  const sections = stations.map(([, , w, h], i) => {
    const along = spine[Math.min(i + 1, spine.length - 1)].clone().sub(spine[Math.max(i - 1, 0)]);
    const up = along.cross(new THREE.Vector3(1, 0, 0)).normalize();
    const half: V2[] = [[w + 0.004, h], [w, h * 0.55], [w * 0.95, Math.min(h * 0.4, 0.024)], [w * 0.62, 0.003], [0, 0]];
    return openRing(0, half, 5).map(([x, y]): V3 => vec([x, 0, 0]).add(spine[i]).addScaledVector(up, y).toArray() as V3);
  });
  const shell = loft(sections, { closed: false, per: 5 });
  lay(shell);
  bench.add('carbon', shell);
  const m = sections[0].length;
  const [left, right] = [0, m - 1].map((j) => sections.map((s) => s[j]));
  bench.add('rubber', tube([...left.slice().reverse(), ...sections[0].slice(1, -1).filter((_, i) => i % 4 === 1), ...right], 0.0042, 150, 8));
  // Two thin pads for the back.
  const back = vec(NECK).addScaledVector(CHEST, -0.118);
  for (const x of [0.05, -0.05]) bench.add('foam', plate(0.075, 0.2, 0.008, 0.02, 0.003).rotateX(-0.841).translate(x, back.y - 0.2, back.z + 0.212));
}

/**
 * The removable padding round the head: one thick horseshoe of foam, from the
 * left of the driver's face round behind the head to the right. Each line is the
 * inner edge (across, along), the outer edge, then the height of the top at both and of the bottom.
 */
const PAD: [V2, V2, number, number, number][] = [
  [[0, 0.126], [0, 0.05], 0.822, 0.849, 0.7], [[0.06, 0.13], [0.075, 0.05], 0.822, 0.847, 0.7], [[0.108, 0.146], [0.142, 0.062], 0.818, 0.82, 0.698], [[0.141, 0.18], [0.193, 0.108], 0.812, 0.796, 0.695],
  [[0.161, 0.235], [0.224, 0.19], 0.806, 0.796, 0.692], [[0.17, 0.3], [0.24, 0.28], 0.8, 0.79, 0.696], [[0.174, 0.365], [0.2465, 0.36], 0.787, 0.772, 0.706],
  // The ends sit high, because the sleeves come up under them.
  [[0.181, 0.425], [0.2495, 0.43], 0.768, 0.748, 0.713], [[0.192, 0.472], [0.2495, 0.482], 0.75, 0.73, 0.71], [[0.206, 0.5], [0.2475, 0.512], 0.737, 0.722, 0.706],
  [[0.217, 0.51], [0.24, 0.518], 0.726, 0.718, 0.712],
];
function addHeadrest(bench: Bench) {
  const block = (grow: number, from: number, to: number) => ([[xi, zi], [xo, zo], high, low, b]: (typeof PAD)[number]) =>
    Array.from({ length: 32 }, (_, k): V3 => {
      const a = (k / 32) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)].map((v) => Math.sign(v) * Math.abs(v) ** 0.42);
      const u = 0.5 + 0.5 * c * (1 + grow);
      const top = lerp(high, low, u);
      const v = lerp(from, to, 0.5 + 0.5 * s);
      return [lerp(xi, xo, u), lerp(b, top, v), lerp(zi, zo, u)];
    });
  const round = (make: (p: (typeof PAD)[number]) => V3[]) => {
    const left = PAD.map(make);
    // The mirror image has to run the same way round, so the points pair up.
    const right = PAD.slice(1).map(([[xi, zi], [xo, zo], ...rest]) => make([[-xi, zi], [-xo, zo], ...rest])).reverse();
    return [...right, ...left];
  };
  const pad = loft(round(block(0, 0.1, 1)), { caps: true, per: 5 });
  bench.add('foam', pad);
  // The carbon tray it is glued to, showing as a line below the foam.
  const tray = loft(round(block(0.035, 0, 0.12)), { caps: true, per: 4 });
  lay(tray);
  bench.add('carbon', tray);

  // Stitched seams: one round the top, and one across each corner where the blocks meet.
  const top = ([[xi, zi], [xo, zo], high, low]: (typeof PAD)[number], u: number, s = 1): V3 => [lerp(xi, xo, u) * s, lerp(high, low, u) + 0.0004, lerp(zi, zo, u)];
  const ringAt = (u: number) => [...PAD.slice(1).map((p) => top(p, u, -1)).reverse(), ...PAD.map((p) => top(p, u))];
  bench.add('rubber', tube(ringAt(0.3).slice(1, -1), 0.0014, 120, 6));
  for (const side of SIDES) {
    for (const i of [3, 6]) bench.add('rubber', tube([0.16, 0.4, 0.65, 0.84].map((u) => top(PAD[i], u, side)), 0.0014, 12, 6));
    // Quarter-turn catches at the front, and a tab to lift it out by.
    const [x, y, z] = top(PAD[8], 0.62, side);
    bench.add('metal', turned([[0.0095, 0], [0.0095, 0.002], [0.0075, 0.003], [0.0025, 0.0032], [0, 0.0016]], 18).rotateX(-Math.PI / 2).rotateX(-0.42).translate(x, y - 0.0005, z));
    const [tx, ty, tz] = top(PAD[4], 0.72, side);
    bench.add('plastic', tube([[tx, ty - 0.004, tz + 0.016], [tx, ty + 0.011, tz + 0.009], [tx, ty + 0.012, tz - 0.009], [tx, ty - 0.004, tz - 0.016]], 0.0028, 16, 8), 0xc4161c);
  }
}

/** Wires, pipes, switches and boxes along the side walls. */
function addFittings(bench: Bench) {
  const run = (path: V2[], lift: number, r: number, side: number, seg = 48) =>
    tube(path.map(([z, y]): V3 => { const { p, out } = onWall(z, y, side); return p.addScaledVector(out, lift).toArray() as V3; }), r, seg, 7);

  // The looms: a bundle of sleeved wires on each side, held by clips.
  const loom: V2[] = [[0.9, 0.598], [0.85, 0.602], [0.78, 0.606], [0.7, 0.604], [0.6, 0.6], [0.52, 0.602], [0.44, 0.615], [0.36, 0.63], [0.28, 0.64]];
  for (const side of SIDES) {
    for (const [dy, lift, r, colour] of [[0, 0.007, 0.0056, 0x17181a], [-0.0105, 0.006, 0.0046, 0x202226], [0.0095, 0.0048, 0.0034, side > 0 ? 0x8a4a12 : 0x23416b]] as const) {
      bench.add('plastic', run(loom.map(([z, y]) => [z, y + dy]), lift, r, side), colour);
    }
    for (const z of [0.87, 0.78, 0.69, 0.61, 0.5, 0.4]) {
      bench.add('plastic', against(plate(0.009, 0.036, 0.0135, 0.0035), z, z < 0.45 ? 0.62 : 0.603, side), 0x0f1011);
      bench.add('metal', against(bolt(0.0024).translate(0, 0.0125, 0.0135), z, z < 0.45 ? 0.62 : 0.603, side));
    }
  }

  // Left: the fire extinguisher's switch, behind its guard, and the ignition.
  const panel = { z: 0.655, y: 0.553 };
  const put = (g: THREE.BufferGeometry, side: number) => against(g, panel.z, panel.y, side);
  for (const side of SIDES) {
    bench.add('plastic', put(plate(0.084, 0.05, 0.007, 0.006, 0.0018), side), 0x242629);
    for (const x of [-0.037, 0.037]) for (const y of [-0.02, 0.02]) bench.add('metal', put(bolt(0.0019).translate(x, y, 0.007), side));
  }
  const knob = (r: number, h: number): V2[] => [[r, 0], [r, h * 0.8], [r * 0.93, h * 0.95], [r * 0.8, h], [0, h * 0.94]];
  bench.add('plastic', put(turned([[0.0125, 0], [0.0125, 0.004], [0.0108, 0.0045], [0.0105, 0.001]], 26).translate(-0.02, 0.003, 0.007), 1), 0xd9b11d);
  bench.add('plastic', put(turned(knob(0.0092, 0.0085), 24).translate(-0.02, 0.003, 0.007), 1), 0xd01218);
  const toggle = (x: number, side: number) => {
    bench.add('metal', put(turned([[0.0062, 0], [0.0062, 0.002], [0.0042, 0.0025], [0.0036, 0.005]], 6).translate(x, 0.002, 0.007), side));
    bench.add('metal', put(turned([[0.0014, 0], [0.0024, 0.015], [0.002, 0.0168], [0, 0.0175]], 10).rotateX(-0.35).translate(x, 0.002, 0.011), side));
  };
  toggle(0.012, 1);
  toggle(0.03, 1);
  bench.add('print', put(label(0, 0.0125, 0.0125).translate(-0.02, -0.0162, 0.0074), 1));
  bench.add('print', put(label(1, 0.036, 0.009).translate(0.02, -0.0165, 0.0074), 1));
  // Right: the drinks pump and the radio socket.
  bench.add('plastic', put(turned(knob(0.008, 0.007), 24).translate(0.02, 0.003, 0.007), -1), 0x1d63c4);
  toggle(-0.026, -1);
  bench.add('metal', put(turned([[0.0085, 0], [0.0085, 0.006], [0.0066, 0.007], [0.006, 0.0015], [0, 0.0015]], 20).translate(-0.004, 0.002, 0.007), -1));
  bench.add('print', put(label(2, 0.036, 0.009).translate(0.018, -0.0165, 0.0074), -1));
  bench.add('print', put(label(3, 0.036, 0.009).translate(-0.02, -0.0165, 0.0074), -1));

  // Drinks tube: up the right wall from under the seat, along below the rim, to the driver's shoulder.
  bench.add('plastic', run([[0.885, 0.29], [0.86, 0.36], [0.83, 0.41], [0.8, 0.455], [0.72, 0.485], [0.62, 0.5], [0.56, 0.53], [0.51, 0.58], [0.45, 0.632], [0.4, 0.655]], 0.0065, 0.0043, -1, 64), 0x9fc3d6);
  for (const [z, y] of [[0.75, 0.476], [0.6, 0.506], [0.48, 0.607]]) bench.add('plastic', against(plate(0.008, 0.021, 0.0115, 0.003), z, y, -1), 0x0f1011);
  // The hose of the extinguisher, with its nozzle.
  bench.add('plastic', run([[0.885, 0.29], [0.865, 0.345], [0.84, 0.4], [0.79, 0.452], [0.72, 0.478], [0.64, 0.488], [0.57, 0.482]], 0.007, 0.0046, 1, 60), 0x7c1114);
  bench.add('metal', against(cyl(0.0062, 0.026, [0, 0, 0.007], 'x', 12), 0.565, 0.482, 1));

  // Electronics on the wall behind the elbow, with finned lids.
  for (const side of SIDES) {
    const [z, y] = [0.36, 0.5];
    bench.add('metal', against(plate(0.1, 0.075, 0.018, 0.006, 0.002), z, y, side), 0x5a5d62);
    for (let i = 0; i < 7; i++) bench.add('metal', against(plate(0.0045, 0.06, 0.006, 0.0015, 0.0008).translate(-0.036 + i * 0.012, 0, 0.018), z, y, side), 0x5a5d62);
  }
}

const LABELS = { w: 256, h: 192 };
/** One of the printed labels, cut from the sheet. The first is square, and the others are strips. */
function label(i: number, w: number, h: number) {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  const [x, y, across, down] = i === 0 ? [0, 0, 128, 128] : [128, (i - 1) * 32, 128, 32];
  for (let k = 0; k < 4; k++) uv.setXY(k, (x + uv.getX(k) * across) / LABELS.w, 1 - (y + (1 - uv.getY(k)) * down) / LABELS.h);
  return g;
}
function labels() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [LABELS.w, LABELS.h];
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#17181a';
  g.fillRect(0, 0, LABELS.w, LABELS.h);
  // The sign the rules ask for: a red E in a white disc with a red edge.
  g.fillStyle = '#d8161b';
  g.beginPath();
  g.arc(64, 64, 60, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#ffffff';
  g.beginPath();
  g.arc(64, 64, 49, 0, Math.PI * 2);
  g.fill();
  const write = (words: string, x: number, y: number, size: number, colour: string) => {
    g.font = `900 ${size}px Arial, Helvetica, sans-serif`;
    g.textAlign = 'center';
    g.fillStyle = colour;
    g.fillText(words, x, y + size * 0.36);
  };
  write('E', 64, 64, 74, '#d8161b');
  ['IGN   PWR', 'DRINK', 'MIC  RAD'].forEach((words, i) => write(words, 192, i * 32 + 16, 21, '#f2f2f2'));
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Real glass in the back of each mirror. `addMirror` in `chassis.ts` makes the housings, which are solid. */
function addMirrors(bench: Bench) {
  const x = 0.52;
  // Just clear of the housing, whose back swells a little.
  const [z, middle] = trace(678.2, 431, x);
  const [w, h] = [0.116, 0.042];
  const glass = new THREE.PlaneGeometry(w, h, 12, 6).rotateY(Math.PI).translate(x, middle, z - 0.0042);
  // A real mirror is turned towards the driver inside its housing. Turning only the way the glass faces gives the same reflection.
  const [p, n] = [glass.getAttribute('position'), glass.getAttribute('normal')];
  for (let i = 0; i < p.count; i++) {
    n.setXYZ(i, ...(new THREE.Vector3(-0.42 + (p.getX(i) - x) * 1.6, 0.04 + (p.getY(i) - middle) * 1.6, -0.9).normalize().toArray() as V3));
  }
  bench.pair('glass', glass);
  const frame = roundRect(x - w / 2, middle - h / 2, x + w / 2, middle + h / 2, 0.01, 5);
  bench.pair('rubber', tube([...frame, frame[0]].map(([px, py]): V3 => [px, py, z - 0.0032]), 0.0032, 80, 8));
}

/** Fine noise, so foam and rubber do not look like polished plastic. */
function grain() {
  const size = 128;
  const data = new Uint8Array(size * size * 4);
  let seed = 7;
  for (let i = 0; i < size * size; i++) {
    seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
    const v = 120 + ((seed >>> 16) % 110);
    data.set([v, v, v, 255], i * 4);
  }
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Makes a surface darker the deeper it lies in the cockpit, or in the nose, where little of the sky can be seen. */
function sunk<T extends THREE.Material>(material: T): T {
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying float vDeep;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvDeep = position.y - max(0.0, position.z - 0.95);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vDeep;')
      .replace('#include <aomap_fragment>', /* glsl */ `#include <aomap_fragment>
        float open = mix(0.14, 1.0, pow(smoothstep(0.26, 0.8, vDeep), 1.25));
        reflectedLight.indirectDiffuse *= open;
        reflectedLight.indirectSpecular *= open;`);
  };
  material.customProgramCacheKey = () => 'cockpit-sunk';
  return material;
}

/** Everything inside the cockpit except the driver and the steering wheel, and the glass in the mirrors. */
export function buildInterior(): Interior {
  const bench = new Bench();
  addLining(bench);
  addFront(bench);
  addSeat(bench);
  addHeadrest(bench);
  addFittings(bench);
  addMirrors(bench);

  const cloth = weave();
  // This weave has eight millimetres to a repeat. The texture was made for the steering wheel's own units.
  cloth.repeat.multiplyScalar(WEAVE / 0.008);
  const rough = grain();
  const both = { vertexColors: true, side: THREE.DoubleSide };
  const materials: Record<Kind, THREE.Material> = {
    carbon: sunk(new THREE.MeshStandardMaterial({ ...both, map: cloth, color: 0x7c7f84, roughness: 0.45 })),
    foam: sunk(new THREE.MeshStandardMaterial({ ...both, color: 0x2c2d30, roughness: 0.93, bumpMap: rough, bumpScale: 0.6 })),
    rubber: sunk(new THREE.MeshStandardMaterial({ ...both, color: 0x121315, roughness: 0.72 })),
    plastic: sunk(new THREE.MeshStandardMaterial({ ...both, roughness: 0.5 })),
    metal: sunk(new THREE.MeshStandardMaterial({ ...both, color: 0xa3a7ad, roughness: 0.34, metalness: 0.85 })),
    print: sunk(new THREE.MeshStandardMaterial({ ...both, map: labels(), roughness: 0.55 })),
    glass: new THREE.MeshStandardMaterial({ color: 0xe8edf2, roughness: 0.02, metalness: 1, side: THREE.DoubleSide }),
  };
  const group = new THREE.Group();
  group.name = 'interior';
  group.add(...bench.meshes(materials));
  return { group };
}
