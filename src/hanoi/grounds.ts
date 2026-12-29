import * as THREE from 'three';
import { ASPECT, layerOf } from './brands';
import { plot, type Land } from './land';
import { LEFT, SIDES, sign, type Layout, type Side } from './layout';
import { dice, inside, Shape, Tiles, type Flat, type V3 } from './shapes';
import { crowdMaterial } from './stands';
import { CROWD_METRES } from './textures';

/** Kinds of surface that `lotMaterial` can draw. */
const SURFACE = { tarmac: 0, bays: 1, paving: 2, rows: 3, flowers: 4, gravel: 5, soil: 6 };
/** Where things start behind the wall: first a strip of planting, then a service road, then everything else. */
const ROAD = { from: 3.5, to: 7.4 };
const BACK = 9.4;

/** The colours tents and cabins come in. */
const CANVAS: V3[] = [[0.6, 0.6, 0.58], [0.6, 0.6, 0.58], [0.5, 0.06, 0.05], [0.07, 0.16, 0.42], [0.55, 0.42, 0.08]];

/**
 * Everything on the open ground beside the track: spectator banks, car parks, a fan zone,
 * television compounds, gardens and hedges. All of it is made up. It works its way along
 * each side of the lap, looks how much room there is, and puts in something that fits.
 */
export function addGrounds(parent: THREE.Object3D, land: Land, grain: THREE.Texture, board: (shape: Shape) => void, time: { value: number }) {
  const { layout } = land;
  const lots = new Tiles(420, 1);
  const things = new Tiles(420);
  const screens = new Shape(1);
  const banks = new Tiles(420);
  const crowd = new Tiles(420);
  const random = dice(77);
  const kit: Kit = { land, layout, lots, things, screens, banks, crowd, random };

  for (const side of SIDES) {
    addServiceRoad(kit, side);
    fillSide(kit, side);
  }

  lots.addTo(parent, lotMaterial(grain), { order: -2.6 });
  things.addTo(parent, new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }), { cast: true, far: 900 });
  banks.addTo(parent, bankMaterial(grain), { cast: true });
  crowd.addTo(parent, crowdMaterial(time), { far: 700 });
  board(screens);
}

interface Kit {
  land: Land;
  layout: Layout;
  lots: Tiles;
  things: Tiles;
  /** Pictures from the sponsors' boards, for screens and banners. */
  screens: Shape;
  banks: Tiles;
  crowd: Tiles;
  random: () => number;
}

const wrap = (i: number, n: number) => ((i % n) + n) % n;

/** A narrow road for marshals and rescue trucks, behind the fence wherever there is room. */
function addServiceRoad({ land, layout, lots, things, random }: Kit, side: Side) {
  const at = (i: number, out: number) => layout.point(i, (layout.reach[side][wrap(i, layout.n)] + out) * sign(side));
  const open = (i: number) => !layout.shared[side][wrap(i, layout.n)] && land.depth(wrap(i, layout.n), side, ROAD.from + 0.4, ROAD.to - ROAD.from) >= ROAD.to - ROAD.from - 0.1;
  const ok = Array.from({ length: layout.n + 1 }, (_, i) => open(i));
  // A few metres of road here and there would only look like patches, so drop anything shorter than about 40 m.
  for (let i = 0; i < ok.length; ) {
    let run = 1;
    while (i + run < ok.length && ok[i + run] === ok[i]) run++;
    if (ok[i] && run < 20) ok.fill(false, i, i + run);
    i += run;
  }
  for (let i = 0; i < layout.n; i++) {
    if (!ok[i] || !ok[i + 1]) continue;
    const [a, b, c, d] = [at(i, ROAD.from), at(i + 1, ROAD.from), at(i + 1, ROAD.to), at(i, ROAD.to)];
    const up = ([x, z]: Flat): V3 => [x, 0, z];
    const uv: [number, number, number, number] = [0, i * layout.step, ROAD.to - ROAD.from, (i + 1) * layout.step];
    const shape = lots.at(...a);
    if (side === LEFT) shape.quad(up(a), up(b), up(c), up(d), uv, [SURFACE.tarmac]);
    else shape.quad(up(d), up(c), up(b), up(a), uv, [SURFACE.tarmac]);
    // Marshals in orange stand by the fence, and now and then there is a truck or a stack of spares.
    if (i % 46 === 7) {
      const [x, z] = at(i, 1.5);
      things.at(x, z).tint = [0.55, 0.55, 0.54];
      things.at(x, z).box(x, 0, z, 1.9, 0.35, 2.4, layout.heading[i]);
      for (let k = 0; k < 2; k++) land.people.push({ x: x + (random() - 0.5) * 0.9, z: z + (random() - 0.5) * 1.4, y: 0.35, figure: 0 });
    }
    if (i % 37 === 20) {
      const [x, z] = at(i, 5.4);
      land.parked.push({ x, z, heading: layout.heading[i], kind: random() < 0.5 ? 'van' : 'car' });
    }
    if (i % 5 === 0 && random() < 0.35) {
      const [x, z] = at(i + random() * 3, 4 + random() * 3);
      land.people.push({ x, z });
    }
  }
  for (let i = 0; i < layout.n; i++) if (ok[i]) for (let d = ROAD.from; d <= ROAD.to + 0.6; d += 1.5) land.mark(...at(i, d));
}

/** Walks along one side of the lap and fills each stretch with whatever suits the room there. */
function fillSide(kit: Kit, side: Side) {
  const { land, layout, random } = kit;
  const step = layout.step;
  const makers = [
    { name: 'bank', deep: 17, long: 84 },
    { name: 'belt', deep: 8, long: 60 },
    { name: 'cars', deep: 40, long: 58 },
    { name: 'belt', deep: 8, long: 40 },
    { name: 'tents', deep: 30, long: 54 },
    { name: 'bank', deep: 17, long: 100 },
    { name: 'compound', deep: 32, long: 46 },
    { name: 'belt', deep: 8, long: 60 },
    { name: 'scooters', deep: 24, long: 44 },
    { name: 'fans', deep: 46, long: 72 },
    { name: 'belt', deep: 8, long: 50 },
  ];
  if (!layout.home) {
    // Fewer planted belts, no scooters, and no grass banks in the desert.
    const { ground, trees } = layout.circuit.look;
    const drop = ['scooters', ...(ground === 'sand' ? ['bank'] : []), ...(trees < 0.6 ? ['belt'] : [])];
    makers.splice(0, makers.length, ...makers.filter((m) => !drop.includes(m.name)));
  }
  let turn = side === LEFT ? 0 : 4;
  for (let i = 0; i < layout.n; ) {
    let used = 0;
    // Try the next few ideas in order, and take the first that fits here.
    for (let k = 0; k < makers.length && !used; k++) {
      const idea = makers[(turn + k) % makers.length];
      const count = Math.round(idea.long / step);
      if (i + count > layout.n) continue;
      const depths = [0, 0.25, 0.5, 0.75, 1].map((t) => land.depth(wrap(i + Math.round(count * t), layout.n), side, BACK, idea.deep));
      if (Math.min(...depths) < idea.deep) continue;
      if (idea.name === 'bank' || idea.name === 'belt') {
        if (idea.name === 'bank') addBank(kit, side, i, i + count);
        else addBelt(kit, side, i, i + count, 22);
      } else {
        const m = wrap(i + Math.round(count / 2), layout.n);
        // On a bend the inside corners of a rectangle would run into the road, so it stands further back.
        const back = BACK + (Math.sign(layout.bend[m]) === sign(side) ? 0 : (Math.abs(layout.bend[m]) * idea.long ** 2) / 8);
        const [x, z] = layout.point(m, (layout.reach[side][m] + back + idea.deep / 2) * sign(side));
        const ring = plot(x, z, idea.deep, idea.long - 4, layout.heading[m]);
        if (!land.fits(ring)) continue;
        land.claim(ring, 1);
        const site: Site = { x, z, w: idea.deep, d: idea.long - 4, heading: layout.heading[m], out: sign(side) };
        ({ cars: addCarPark, scooters: addScooters, tents: addMarquees, compound: addCompound, fans: addFanZone })[idea.name as 'cars'](kit, site);
        hedge(kit, side, i, i + count, BACK - 1.1);
      }
      used = count;
      turn = turn + k + 1;
    }
    // No room for anything large: a hedge and a few bushes where even a metre or two is free.
    if (!used) {
      const room = layout.home || random() < layout.circuit.look.trees * 0.35 ? land.depth(i, side, BACK - 1.6, 5) : 0;
      if (room > 2.5) addBelt(kit, side, i, i + 5, room);
    }
    i += used || 5;
  }
}

/** A rectangle of ground, turned like a car. `out` is +1 when away from the track is to its left. */
interface Site {
  x: number;
  z: number;
  w: number;
  d: number;
  heading: number;
  out: number;
}

/** A place on a site: `a` metres away from the track and `b` metres along, from the middle. */
const on = (s: Site, a: number, b: number): Flat => {
  const [c, n] = [Math.cos(s.heading), Math.sin(s.heading)];
  return [s.x + c * a * s.out + n * b, s.z - n * a * s.out + c * b];
};

/** Lays a surface over a site. `own` from 0 to 1 sets it apart from others of its kind. */
function pave({ lots }: { lots: Tiles }, s: Site, surface: number, own = 0) {
  const { w, d } = s;
  const ring = plot(s.x, s.z, w, d, s.heading);
  const shape = lots.at(s.x, s.z);
  const uv = [[1, 1], [1, -1], [-1, -1], [-1, 1]].reverse();
  const ids = ring.map(([x, z], k) => shape.corner(x, 0, z, 0, 1, 0, ((uv[k][0] + 1) / 2) * w, ((uv[k][1] + 1) / 2) * d, [surface + own * 0.8]));
  // The outline runs clockwise from above, so go round it the other way to face up.
  shape.triangle(ids[0], ids[3], ids[2]);
  shape.triangle(ids[0], ids[2], ids[1]);
}

/** A grassy slope facing the track, with people and parasols on it. */
function addBank({ land, layout, banks, crowd, things, random }: Kit, side: Side, from: number, to: number) {
  const at = (i: number, out: number, y: number): V3 => {
    const [x, z] = layout.point(i, (layout.reach[side][wrap(i, layout.n)] + out) * sign(side));
    return [x, y, z];
  };
  const count = to - from;
  /** The ends run down to the ground instead of stopping short. */
  const size = (i: number) => Math.min(1, Math.sin((Math.PI * (i - from)) / count) * 2.6);
  const profile: [number, number][] = [[0, 0], [1.2, 0.35], [9.5, 3.9], [11.5, 4.2], [13, 3.9], [16.6, 0]];
  const flip = side !== LEFT;
  for (let i = from; i < to; i++) {
    const [p, q] = [size(i), size(i + 1)];
    for (let k = 0; k < profile.length - 1; k++) {
      const [[o, y], [e, h]] = [profile[k], profile[k + 1]];
      const [a, b, c, d] = [at(i, BACK + o, y * p), at(i + 1, BACK + o, y * q), at(i + 1, BACK + e, h * q), at(i, BACK + e, h * p)];
      const shape = banks.at(a[0], a[2]);
      if (flip) shape.quad(d, c, b, a);
      else shape.quad(a, b, c, d);
    }
    for (let d = 0; d < 17; d += 1.5) land.mark(...layout.point(i, (layout.reach[side][wrap(i, layout.n)] + BACK + d) * sign(side)));
    layout.heights.mark(...layout.point(i, (layout.reach[side][wrap(i, layout.n)] + BACK + 10) * sign(side)), 5.5);
  }
  // Rows of people sitting on the slope, in groups with gaps between.
  for (let row = 0; row < 8; row++) {
    const out = 1.6 + row * 1.04;
    const y = 0.35 + ((out - 1.2) / 8.3) * 3.55;
    for (let i = from + 3; i < to - 5; i += 5) {
      if (random() < 0.24 || Math.min(size(i), size(i + 5)) < 0.98) continue;
      const u = random();
      const [a, b] = [at(i, BACK + out, y - 0.12), at(i + 5, BACK + out, y - 0.12)];
      const l = Math.hypot(b[0] - a[0], b[2] - a[2]) / CROWD_METRES;
      const [c, d]: V3[] = [[b[0], b[1] + 1.12, b[2]], [a[0], a[1] + 1.12, a[2]]];
      const shape = crowd.at(a[0], a[2]);
      if (flip) shape.quad(b, a, d, c, [u, 0, u + l, 1]);
      else shape.quad(a, b, c, d, [u, 0, u + l, 1]);
    }
  }
  for (let k = 0; k < count / 5; k++) {
    const i = from + 6 + Math.floor(random() * (count - 12));
    const out = 2 + random() * 9;
    const [x, y, z] = at(i, BACK + out, 0.3 + ((Math.min(out, 9.5) - 1.2) / 8.3) * 3.55);
    parasol(things.at(x, z), x, y, z, CANVAS[Math.floor(random() * CANVAS.length)]);
  }
  for (let k = 0; k < count / 6; k++) {
    const i = from + 4 + Math.floor(random() * (count - 8));
    const [x, y, z] = at(i, BACK + 11.5, 4.15);
    land.people.push({ x, y, z });
  }
}

function parasol(shape: Shape, x: number, y: number, z: number, colour: V3) {
  shape.tint = [0.5, 0.5, 0.5];
  shape.bar([x, y, z], [x, y + 2.1, z], 0.05);
  const n = 8;
  for (let k = 0; k < n; k++) {
    const at = (j: number): V3 => [x + Math.cos((j / n) * 6.2832) * 1.15, y + 1.85, z + Math.sin((j / n) * 6.2832) * 1.15];
    shape.tint = k % 2 ? colour : [colour[0] * 0.78, colour[1] * 0.78, colour[2] * 0.78];
    shape.quad(at(k + 1), at(k), [x, y + 2.35, z], [x, y + 2.35, z]);
  }
}

/** Asks for a clipped hedge along the back of the service road. */
function hedge({ land, layout }: Kit, side: Side, from: number, to: number, out: number) {
  for (let i = from; i < to; i++) {
    const [x, z] = layout.point(i, (layout.reach[side][wrap(i, layout.n)] + out) * sign(side));
    land.plants.push({ x, z, size: 0.95, kind: 'bush' });
  }
}

/** Trees behind bushes behind a hedge: the green wall that lines most of the lap. */
function addBelt(kit: Kit, side: Side, from: number, to: number, deep: number) {
  const { land, layout, random } = kit;
  const { palms } = layout.circuit.look;
  /** Bougainvillea and palms only grow where it is warm. */
  const [flowers, tall] = layout.home ? [0.3, 0.06] : [palms > 0.25 ? 0.25 : 0, palms * 0.5];
  const at = (i: number, out: number): Flat => layout.point(Math.round(i), (layout.reach[side][wrap(Math.round(i), layout.n)] + out) * sign(side));
  hedge(kit, side, from, to, BACK - 1.1);
  for (let i = from; i < to; i += 2) {
    for (let out = BACK + 1; out < BACK + deep; out += 3.6) {
      const [x, z] = at(i + random() * 2, out + random() * 2);
      if (!land.free(x, z)) continue;
      const roll = random();
      if (out > BACK + 2.4 && roll < 0.4 - tall) land.plants.push({ x, z, size: 0.75 + random() * 0.75, kind: 'tree' });
      else if (roll < 0.4 && out > BACK + 3) land.plants.push({ x, z, size: 0.75 + random() * 0.35, kind: 'palm' });
      else if (roll < 0.72) land.plants.push({ x, z, size: 0.8 + random() * 1.1, kind: random() < flowers ? 'flower' : 'bush' });
    }
  }
  for (let i = from; i < to; i++) for (let d = 0; d < deep; d += 1.6) land.mark(...at(i, BACK + d));
}

function addCarPark(kit: Kit, s: Site) {
  const { land, random } = kit;
  pave(kit, s, SURFACE.bays);
  // Two double rows of bays with lanes between, as the painted lines show.
  for (let a = -s.w / 2 + 2.9; a < s.w / 2 - 2; a += 5.5 + (Math.round((a + s.w / 2) / 5.5) % 2 ? 6.4 : 0)) {
    for (let b = -s.d / 2 + 1.7; b < s.d / 2 - 1; b += 2.6) {
      if (random() < 0.24) continue;
      const [x, z] = on(s, a, b);
      land.parked.push({ x, z, heading: s.heading + (random() < 0.5 ? 1 : -1) * (Math.PI / 2), kind: random() < 0.86 ? 'car' : 'van' });
    }
  }
  for (const b of [-1, 1]) for (let a = -s.w / 2 + 4; a < s.w / 2; a += 8) land.plants.push({ x: on(s, a, (b * s.d) / 2)[0], z: on(s, a, (b * s.d) / 2)[1], size: 0.75, kind: 'tree' });
}

/** Real car parks, as full as they would be on race day. */
export function fillCarParks(land: Land) {
  const random = dice(66);
  for (const ring of land.layout.city.parking) {
    // Rows run along the longest side.
    let [long, heading] = [0, 0];
    ring.forEach(([x, z], k) => {
      const [a, b] = ring[(k + 1) % ring.length];
      const l = Math.hypot(a - x, b - z);
      if (l > long) [long, heading] = [l, Math.atan2(a - x, b - z)];
    });
    const [c, s] = [Math.cos(heading), Math.sin(heading)];
    const [us, vs] = [ring.map(([x, z]) => x * c - z * s), ring.map(([x, z]) => x * s + z * c)];
    let count = 0;
    for (let u = Math.min(...us) + 3.5; u < Math.max(...us) - 2; u += Math.round((u - Math.min(...us)) / 8.4) % 2 ? 6 : 10.8) {
      for (let v = Math.min(...vs) + 2; v < Math.max(...vs) - 2 && count < 260; v += 2.7) {
        if (random() < 0.3) continue;
        const [x, z] = [u * c + v * s, -u * s + v * c];
        if (!inside(ring, x + 2.4 * c, z - 2.4 * s) || !inside(ring, x - 2.4 * c, z + 2.4 * s) || land.layout.heights.at(x, z) || land.layout.onCourse(x, z, 8)) continue;
        land.parked.push({ x, z, heading: heading + (random() < 0.5 ? 1 : -1) * (Math.PI / 2), kind: random() < 0.9 ? 'car' : 'van' });
        count++;
      }
    }
  }
}

/** Hanoi's own kind of car park: hundreds of scooters under tin roofs. */
function addScooters(kit: Kit, s: Site) {
  const { land, things, random } = kit;
  pave(kit, s, SURFACE.paving);
  const shape = things.at(s.x, s.z);
  for (let a = -s.w / 2 + 2; a < s.w / 2 - 1; a += 4.1) {
    for (let b = -s.d / 2 + 1; b < s.d / 2 - 1; b += 0.72) {
      if (random() < 0.12) continue;
      const [x, z] = on(s, a + (random() - 0.5) * 0.2, b);
      land.parked.push({ x, z, heading: s.heading + Math.PI / 2 + (random() - 0.5) * 0.12, kind: 'scooter' });
    }
    const row = Math.round((a + s.w / 2) / 4.1) % 3;
    if (row === 1) continue;
    const roof: V3 = row ? [0.08, 0.2, 0.36] : [0.36, 0.09, 0.06];
    const corner = (da: number, db: number, y: number): V3 => {
      const [x, z] = on(s, a + da, (db * (s.d - 1)) / 2);
      return [x, y, z];
    };
    shape.tint = roof;
    shape.quad(corner(-1.5, -1, 2.5), corner(-1.5, 1, 2.5), corner(1.5, 1, 3), corner(1.5, -1, 3));
    shape.tint = [0.35, 0.36, 0.38];
    for (let b = -1; b <= 1; b += 0.4) for (const e of [-1.4, 1.4]) shape.bar(corner(e, b, 0), corner(e, b, e < 0 ? 2.5 : 3), 0.08);
  }
}

/** Big white event tents, with cabins and generators beside them. */
function addMarquees(kit: Kit, s: Site) {
  const { land, things, random } = kit;
  pave(kit, s, SURFACE.gravel);
  const shape = things.at(s.x, s.z);
  for (let b = -s.d / 2 + 8; b < s.d / 2 - 6; b += 15) {
    const [x, z] = on(s, 2, b);
    marquee(shape, x, z, 20, 11, s.heading + Math.PI / 2, b < 0 && random() < 0.5 ? [0.5, 0.06, 0.05] : [0.62, 0.62, 0.6]);
    kit.layout.heights.fill(plot(x, z, 20, 11, s.heading), 6);
    for (let k = 0; k < 5; k++) {
      const [px, pz] = on(s, -s.w / 2 + 1.5 + random() * 3, b + (random() - 0.5) * 11);
      land.people.push({ x: px, z: pz });
    }
  }
}

function marquee(shape: Shape, x: number, z: number, long: number, wide: number, heading: number, colour: V3) {
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  const at = (a: number, b: number, y: number): V3 => [x + c * a + s * b, y, z - s * a + c * b];
  const [w, l] = [wide / 2, long / 2];
  shape.tint = colour;
  shape.quad(at(-w, -l, 3), at(-w, l, 3), at(0, l, 5.6), at(0, -l, 5.6));
  shape.quad(at(w, l, 3), at(w, -l, 3), at(0, -l, 5.6), at(0, l, 5.6));
  shape.tint = [colour[0] * 0.86, colour[1] * 0.86, colour[2] * 0.86];
  for (const e of [-1, 1]) {
    shape.quad(at(-w, l * e, 0), at(w, l * e, 0), at(w, l * e, 3), at(-w, l * e, 3));
    shape.quad(at(-w, l * e, 3), at(w, l * e, 3), at(0, l * e, 5.6), at(0, l * e, 5.6));
    for (let b = -l; b < l - 0.1; b += long / 6) shape.quad(at(w * e, b, 0), at(w * e, b + long / 6 - 1.1, 0), at(w * e, b + long / 6 - 1.1, 3), at(w * e, b, 3));
  }
}

/** Where the pictures go out from: stacked cabins, trucks, dishes and a mast. */
function addCompound(kit: Kit, s: Site) {
  const { land, things, random } = kit;
  pave(kit, s, SURFACE.tarmac);
  const shape = things.at(s.x, s.z);
  for (let b = -s.d / 2 + 4; b < s.d / 2 - 3; b += 6.6) {
    const [x, z] = on(s, s.w / 2 - 5, b);
    for (let k = 0; k < (random() < 0.6 ? 2 : 1); k++) {
      shape.tint = random() < 0.7 ? [0.58, 0.58, 0.56] : [0.12, 0.17, 0.24];
      shape.box(x, k * 2.7, z, 2.5, 2.6, 6.1, s.heading);
      shape.tint = [0.04, 0.06, 0.08];
      shape.box(...along3(s, s.w / 2 - 6.28, b, k * 2.7 + 1), 0.06, 0.95, 3.4, s.heading);
    }
    const [tx, tz] = on(s, -2, b);
    if (random() < 0.62) land.parked.push({ x: tx, z: tz, heading: s.heading + Math.PI / 2, kind: 'bus' });
  }
  for (let k = 0; k < 3; k++) dish(shape, ...on(s, -s.w / 2 + 4 + k * 0.6, -s.d / 2 + 6 + k * 7.5), 1.5 + random() * 0.9);
  const [mx, mz] = on(s, -s.w / 2 + 4, s.d / 2 - 5);
  shape.tint = [0.55, 0.56, 0.57];
  const leg = (k: number, y: number): V3 => [mx + Math.cos(k * 2.094) * (0.9 - y * 0.025), y, mz + Math.sin(k * 2.094) * (0.9 - y * 0.025)];
  for (let y = 0; y < 26; y += 2.6) {
    for (let k = 0; k < 3; k++) {
      shape.bar(leg(k, y), leg(k, y + 2.6), 0.1);
      shape.bar(leg(k, y), leg(k + 1, y + 2.6), 0.06);
    }
  }
  kit.layout.heights.fill(plot(mx, mz, 2.4, 2.4, 0), 27);
  kit.layout.heights.fill(plot(...on(s, s.w / 2 - 5, 0), 4, s.d - 4, s.heading), 5.6);
}

const along3 = (s: Site, a: number, b: number, y: number): V3 => {
  const [x, z] = on(s, a, b);
  return [x, y, z];
};

/** A satellite dish on a trailer, looking up to the south. */
function dish(shape: Shape, x: number, z: number, r: number) {
  shape.tint = [0.2, 0.21, 0.23];
  shape.box(x, 0.3, z, 1.6, 0.5, 2.6);
  shape.bar([x, 0.7, z], [x, 1.9, z], 0.2);
  const aim = new THREE.Vector3(-0.25, 0.62, 0.74).normalize();
  const side = new THREE.Vector3(0, 1, 0).cross(aim).normalize();
  const up = aim.clone().cross(side);
  const at = (k: number, d: number): V3 => {
    const [c, s] = [Math.cos((k / 14) * 6.2832) * d, Math.sin((k / 14) * 6.2832) * d];
    const deep = 0.32 * (d / r) ** 2 * r;
    return [x + side.x * c + up.x * s + aim.x * deep, 2 + r * 0.55 + side.y * c + up.y * s + aim.y * deep, z + side.z * c + up.z * s + aim.z * deep];
  };
  shape.tint = [0.6, 0.6, 0.59];
  for (let k = 0; k < 14; k++) {
    shape.quad(at(k, 0), at(k, r / 2), at(k + 1, r / 2), at(k + 1, 0));
    shape.quad(at(k, r / 2), at(k, r), at(k + 1, r), at(k + 1, r / 2));
  }
  const tip: V3 = [x + aim.x * r * 0.9, 2 + r * 0.55 + aim.y * r * 0.9, z + aim.z * r * 0.9];
  shape.tint = [0.3, 0.3, 0.32];
  for (const k of [0, 5, 9]) shape.bar(at(k, r), tip, 0.05);
}

/** A stage with a big screen, food tents and a crowd. */
function addFanZone(kit: Kit, s: Site) {
  const { land, things, screens, random, layout } = kit;
  pave(kit, s, SURFACE.paving);
  const shape = things.at(s.x, s.z);
  // The stage looks back towards the track, so its screen faces the cameras.
  const stage = s.w / 2 - 6;
  shape.tint = [0.07, 0.075, 0.085];
  shape.box(...along3(s, stage, 0, 0), 8, 1.3, 20, s.heading);
  shape.tint = [0.16, 0.17, 0.19];
  for (const b of [-10, 10]) for (const a of [stage - 3.6, stage + 3.6]) shape.bar(along3(s, a, b, 0), along3(s, a, b, 10.4), 0.45);
  shape.quad(along3(s, stage - 4.6, -11, 10), along3(s, stage - 4.6, 11, 10), along3(s, stage + 4.4, 11, 11.4), along3(s, stage + 4.4, -11, 11.4));
  const tall = 2.7;
  const wide = tall * ASPECT;
  for (const [k, id] of ['race', layout.home ? 'vinfast' : 'heineken', 'hanoi'].entries()) {
    const y = 1.9 + k * tall;
    const [a, b] = [along3(s, stage - 1.6, (-wide / 2) * s.out, y), along3(s, stage - 1.6, (wide / 2) * s.out, y)];
    screens.quad(a, b, [b[0], y + tall, b[2]], [a[0], y + tall, a[2]], [0, 0, 1, 1], [layerOf(id)]);
  }
  layout.heights.fill(plot(...on(s, stage, 0), 9, 22, s.heading), 11.5);
  for (let k = 0; k < 150; k++) {
    const [x, z] = on(s, stage - 6 - random() ** 1.5 * 26, (random() - 0.5) * 34);
    land.people.push({ x, z });
  }
  for (const b of [-s.d / 2 + 5, s.d / 2 - 5]) {
    for (let a = -s.w / 2 + 5; a < s.w / 2 - 8; a += 7) {
      const [x, z] = on(s, a, b);
      pagoda(shape, x, z, s.heading, CANVAS[Math.floor(random() * CANVAS.length)]);
      for (let k = 0; k < 4; k++) land.people.push({ x: x + (random() - 0.5) * 6, z: z + (random() - 0.5) * 6 });
    }
  }
}

/** A square tent with a pointed roof. */
function pagoda(shape: Shape, x: number, z: number, heading: number, colour: V3) {
  const [c, s] = [Math.cos(heading) * 2.6, Math.sin(heading) * 2.6];
  const at = (k: number, y: number, r = 1): V3 => {
    const [a, b] = [[-1, -1], [-1, 1], [1, 1], [1, -1]][k % 4];
    return [x + (c * a + s * b) * r, y, z + (c * b - s * a) * r];
  };
  for (let k = 0; k < 4; k++) {
    shape.tint = colour;
    shape.quad(at(k, 2.4), at(k + 1, 2.4), at(k + 1, 3.3, 0.38), at(k, 3.3, 0.38));
    shape.quad(at(k, 3.3, 0.38), at(k + 1, 3.3, 0.38), at(k + 1, 5, 0.02), at(k, 5, 0.02));
    shape.tint = [0.42, 0.42, 0.42];
    shape.bar(at(k, 0), at(k, 2.4), 0.09);
  }
}

/** Vegetable plots, flower gardens, orchards and nurseries on whatever ground is left, with paths between them. */
export function addFields(parent: THREE.Object3D, land: Land, grain: THREE.Texture) {
  const lots = new Tiles(1000, 1);
  const things = new Tiles(1000);
  const kit = { land, lots, things };
  const random = dice(78);
  const heading = 0.93;
  const [c, s] = [Math.cos(heading), Math.sin(heading)];
  // Big plots first, then smaller ones in the gaps they leave.
  for (const [w, d] of [[54, 42], [26, 20], [14, 12]]) {
    for (let u = -Math.ceil(1900 / w); u <= 1900 / w; u++) {
      for (let v = -Math.ceil(1900 / d); v <= 1900 / d; v++) {
        const [x, z] = [c * u * (w + 2.4) + s * v * (d + 2.4), -s * u * (w + 2.4) + c * v * (d + 2.4)];
        if (Math.abs(x) > 1400 || Math.abs(z) > 1400) continue;
        const site: Site = { x, z, w, d, heading, out: 1 };
        const ring = plot(x, z, w, d, heading);
        if (!land.fits(ring)) continue;
        land.claim(ring);
        const kind = random();
        const own = random();
        if (kind < 0.56) pave(kit, site, SURFACE.rows, own);
        else if (kind < 0.66) pave(kit, site, SURFACE.flowers, own);
        else if (kind < 0.8) {
          // An orchard in straight rows.
          pave(kit, site, SURFACE.soil, own);
          for (let a = -w / 2 + 3; a < w / 2 - 2; a += 6.2) for (let b = -d / 2 + 3; b < d / 2 - 2; b += 5.4) {
            const [px, pz] = on(site, a, b);
            land.plants.push({ x: px, z: pz, size: 0.44 + random() * 0.2, kind: 'sapling' });
          }
        } else if (kind < 0.86 && w > 20) {
          // Low net houses, where seedlings are raised.
          pave(kit, site, SURFACE.soil, own);
          const shape = things.at(x, z);
          for (let a = -w / 2 + 5; a < w / 2 - 4; a += 9) {
            const [px, pz] = on(site, a, 0);
            shape.tint = own < 0.5 ? [0.42, 0.44, 0.42] : [0.13, 0.17, 0.15];
            shape.box(px, 0, pz, 7, 2.3, d - 4, heading);
          }
        } else {
          for (let n = 0; n < (w * d) / 62; n++) {
            const [px, pz] = on(site, (random() - 0.5) * w, (random() - 0.5) * d);
            land.plants.push({ x: px, z: pz, size: 0.6 + random() * 0.8, kind: random() < 0.75 ? 'tree' : 'bush' });
          }
        }
      }
    }
  }
  lots.addTo(parent, lotMaterial(grain), { order: -2.6 });
  things.addTo(parent, new THREE.MeshLambertMaterial({ vertexColors: true }), { cast: true });
}

/** Draws every kind of prepared ground. `aMore` is the kind, and `uv` is metres across and along the plot. */
function lotMaterial(grain: THREE.Texture) {
  const m = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: 0.1, polygonOffsetUnits: 0 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMore; varying vec3 vLot; varying vec2 place;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLot = vec3(uv, aMore); place = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vLot; varying vec2 place; uniform sampler2D grain;
        /** A line this wide, centred on zero, that fades out when it gets too thin to see. */
        float stripe(float at, float wide) {
          float w = max(fwidth(at), 0.001);
          return clamp((wide * 0.5 - abs(at)) / w + 0.5, 0.0, 1.0) * min(1.0, wide / w * 1.5);
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        float a = texture2D(grain, place * 0.045).g, b = texture2D(grain, place * 0.013).r, c = texture2D(grain, place * 0.8).b;
        float mottled = 0.62 + 0.34 * a + 0.28 * b + 0.24 * c;
        // The whole part is the kind of ground, and the rest tells one plot from the next.
        int kind = int(floor(vLot.z + 0.05));
        float own = clamp((vLot.z - float(kind)) / 0.8, 0.0, 1.0);
        vec3 lot = vec3(0.16, 0.16, 0.163) * mottled;
        if (kind == 1) {
          // Bays 2.6 m wide in rows 5.5 m deep, two rows back to back between lanes.
          float along = mod(vLot.y + 0.4, 2.6) - 1.3;
          float deep = mod(vLot.x, 17.4);
          float inBay = step(deep, 5.5) + step(11.9, deep);
          lot = mix(lot, vec3(0.5), (stripe(along, 0.12) * inBay) * 0.85);
        } else if (kind == 2) {
          vec2 slab = abs(fract(vLot.xy * 0.5) - 0.5);
          float seam = smoothstep(0.475, 0.495, max(slab.x, slab.y)) * (1.0 - smoothstep(0.1, 0.5, fwidth(vLot.x) + fwidth(vLot.y)));
          lot = mix(vec3(0.29, 0.27, 0.245), vec3(0.25, 0.17, 0.135), step(0.5, fract(floor(vLot.x * 0.125) * 0.5 + floor(vLot.y * 0.125) * 0.5))) * mottled * (1.0 - 0.28 * seam);
        } else if (kind == 3) {
          // Beds of vegetables 1.5 m wide. Each plot has its own crop.
          float bed = abs(fract(vLot.x / 1.5) - 0.5) * 2.0;
          float seen = 1.0 - smoothstep(0.3, 1.2, fwidth(vLot.x));
          vec3 crop = (own < 0.25 ? vec3(0.075, 0.135, 0.03) : own < 0.5 ? vec3(0.17, 0.19, 0.045) : own < 0.7 ? vec3(0.05, 0.1, 0.04) : own < 0.85 ? vec3(0.12, 0.155, 0.075) : vec3(0.2, 0.15, 0.09)) * (0.6 + 0.8 * texture2D(grain, place * 0.33).r);
          vec3 soil = vec3(0.17, 0.125, 0.085) * mottled;
          lot = mix(mix(crop, soil, 0.22), mix(crop, soil, smoothstep(0.7, 0.86, bed + (c - 0.5) * 0.3)), seen);
        } else if (kind == 4) {
          float bed = abs(fract(vLot.x / 2.4) - 0.5) * 2.0;
          float row = floor(vLot.x / 2.4);
          float bed_ = fract(sin(row * 91.7 + own * 50.0) * 43.7);
          vec3 bloom = bed_ < 0.25 ? vec3(0.42, 0.05, 0.12) : bed_ < 0.5 ? vec3(0.5, 0.34, 0.03) : bed_ < 0.75 ? vec3(0.55, 0.5, 0.5) : vec3(0.42, 0.1, 0.38);
          vec3 leaf = vec3(0.07, 0.13, 0.03);
          float spot = smoothstep(0.45, 0.6, texture2D(grain, place * 0.9).g * 0.6 + c * 0.4);
          lot = mix(mix(leaf, bloom, spot * 0.75), vec3(0.17, 0.125, 0.085) * mottled, smoothstep(0.7, 0.9, bed));
        } else if (kind == 5) lot = vec3(0.27, 0.25, 0.215) * mottled * (0.8 + 0.4 * c);
        else if (kind == 6) lot = mix(vec3(0.17, 0.125, 0.085), vec3(0.09, 0.13, 0.035), smoothstep(0.4, 0.62, a * 0.6 + c * 0.4)) * mottled;
        diffuseColor.rgb = lot;`);
  };
  return m;
}

/** Trodden grass. */
function bankMaterial(grain: THREE.Texture) {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain };
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 place;').replace('#include <begin_vertex>', '#include <begin_vertex>\nplace = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec2 place; uniform sampler2D grain;')
      .replace('#include <map_fragment>', /* glsl */ `
        float a = texture2D(grain, place * 0.05).g, b = texture2D(grain, place * 0.27).r, c = texture2D(grain, place * 1.2).b;
        vec3 lawn = mix(vec3(0.058, 0.1, 0.02), vec3(0.125, 0.155, 0.045), a * 0.5 + b * 0.5) * (0.6 + 0.75 * c);
        diffuseColor.rgb = mix(lawn, vec3(0.2, 0.16, 0.105) * (0.7 + 0.5 * c), smoothstep(0.6, 0.78, b * 0.6 + a * 0.4) * 0.65);`);
  };
  return m;
}
