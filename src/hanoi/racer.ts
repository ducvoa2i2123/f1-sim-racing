import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { buildCar } from '../car';
import { setFlaps } from '../car/parts/aero';
import { TYRE_RADIUS } from '../car/parts/wheels';
import { buildDriver } from '../driver';
import type { Team } from '../livery/teams';
import type { Driver as Entry } from '../session/driver';
import type { Telemetry } from '../session/session';
import type { Tyres } from '../session/tyres';
import type { Figures } from '../steering/screen';
import { COMPOUNDS, type Compound } from '../tyres/compounds';
import { sidewallTexture, treadMaps } from '../tyres/textures';
import { setTread, setUsed } from '../tyres/tread';
import { JACKED } from './rivals/shader';
import { CAR_SHADOW } from './shapes';
import { canvas, picture, shadeTexture } from './textures';
import { createWelder } from './weld';

/** Turns of the steering wheel for each turn of the road wheels. Any more, and an arm covers the wheel in a hairpin. */
const STEERING_RATIO = 6;

export interface Racer {
  root: THREE.Group;
  /** The bodywork, which leans on its springs. Cameras fixed to the car ride on this. */
  body: THREE.Group;
  /** Puts a driver in the car, and the car in their team's colours. */
  setDriver(driver: Entry): Promise<void>;
  /** `height` and `slope` are the road's under the car. */
  update(car: Telemetry, seconds: number, height?: number, slope?: number): void;
  /** Shows only what a camera can see: the steering wheel is costly, and the driver's own eye is inside the helmet. */
  show(steering: boolean, driver: boolean): void;
  /** Pictures of the tyres, to send to the graphics card before they are needed. */
  pictures: THREE.Texture[];
  /** Moves the helmet as the onboard camera says the head has moved. */
  nod(head: THREE.Object3D): void;
}

/** Seconds between new figures on the steering wheel's screen. Any quicker, and the last digit is a blur. */
const REFRESH = 0.1;

/** The painted car, placed and moved by the session's numbers. `read` gives the figures for the steering wheel's screen, and `tyres` the ones on the car. */
export async function createRacer(read: () => Figures, tyres: () => Readonly<Tyres>): Promise<Racer> {
  const { PaintedCar } = await import('../livery/painted');
  // From the driver's seat the screen is small, and it changes ten times a second.
  const car = buildCar(640);
  const painted = new PaintedCar(car);
  const root = new THREE.Group();
  const body = car.root;
  root.add(body);
  body.rotation.order = 'YXZ';

  const shade = new THREE.Mesh(
    new THREE.PlaneGeometry(2.9, 6.9).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: shadeTexture(), transparent: true, opacity: 0.78, depthWrite: false, fog: false, toneMapped: false, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -24 }),
  );
  shade.position.set(0, 0.004, -0.05);
  shade.renderOrder = 1;
  root.add(shade);

  const driver = buildDriver(car);
  const lamp = addLamp(body);
  const weld = createWelder(car);

  // There is one car, so painting jobs take turns.
  let queue: Promise<unknown> = Promise.resolve();
  let worn: Team | null = null;
  const wear = async (team: Team) => {
    await painted.wear(team, COMPOUNDS[0]);
    worn = team;
    weld();
    if (!wheels) {
      wheels = painted.wheels.children.map((tyre) => simplify(tyre as THREE.Group));
      tread = COMPOUNDS[0].tread;
    }
    body.traverse((o) => {
      if (o.castShadow) o.layers.enable(CAR_SHADOW);
    });
  };

  /** The sides of each tyre, standing still and turning fast. All four wheels share them. */
  const sides = new Map(COMPOUNDS.map((c): [Compound, Side] => {
    const sharp = sidewallTexture(c.colour, TYRE_RADIUS);
    return [c, { sharp, smeared: smear(sharp) }];
  }));
  /** The pattern cut into the rubber now. */
  let tread: Compound['tread'] | null = null;
  let wheels: SpinningWheel[] | null = null;
  let spin = 0;
  let gear = 0;
  /** Where the steering wheel was when the arms were last moved, which takes a while to work out. */
  let held = Infinity;
  let handsSeen = false;
  /** Seconds since the steering wheel's screen last changed. */
  let since = Infinity;
  const lean = new THREE.Vector2();
  return {
    root,
    body,
    setDriver({ id, team }) {
      const run = queue.then(async () => {
        // Team-mates share a livery, but not a helmet.
        if (team !== worn) await wear(team);
        await driver.setDriver(id, team.id);
      });
      queue = run.catch(() => {});
      return run;
    },
    show(steering, showDriver) {
      car.steering.mount.visible = steering;
      driver.show(showDriver, true);
      if (steering && !handsSeen) since = Infinity;
      handsSeen = steering;
    },
    pictures: [...[...sides.values()].flatMap(({ sharp, smeared }) => [sharp, smeared]), ...COMPOUNDS.flatMap((c) => [treadMaps(c.tread).colour, treadMaps(c.tread).normal])],
    nod: driver.nod,
    update(now, seconds, height = 0, slope = 0) {
      root.position.set(now.x, height, now.z);
      root.rotation.set(-Math.atan(slope), now.heading, 0, 'YXZ');
      // Braking dips the nose, and corners roll the body outwards, about a degree at most.
      const k = 1 - Math.exp(-seconds / 0.09);
      const pitch = THREE.MathUtils.clamp(-now.pull * 0.00034, -0.012, 0.017);
      const roll = THREE.MathUtils.clamp(-now.side * 0.0004, -0.018, 0.018);
      lean.x += (pitch - lean.x) * k;
      lean.y += (roll - lean.y) * k;
      body.rotation.set(lean.x, 0, lean.y);
      body.position.y = now.lift * JACKED;
      // The tyres stay flat on the road under it.
      painted.wheels.rotation.set(-lean.x, 0, -lean.y);
      spin = (spin + (now.speed * seconds) / TYRE_RADIUS) % (Math.PI * 2);
      for (const tyre of painted.wheels.children) {
        tyre.rotation.order = 'YXZ';
        tyre.rotation.set(spin, tyre.position.z > 0 ? now.steer : 0, 0);
      }
      const blur = THREE.MathUtils.smoothstep(now.speed, 14, 40);
      const side = sides.get(now.compound)!;
      const { wear: worn, grained, blistered } = tyres();
      wheels?.forEach((wheel, i) => {
        wheel.blur(blur, side);
        if (tread !== now.compound.tread) setTread(wheel.rubber, now.compound.tread);
        setUsed(wheel.rubber, { worn: worn[i], grained, blistered, spun: blur });
        painted.wheels.children[i].visible = !((now.bare >> i) & 1);
      });
      if (wheels) tread = now.compound.tread;
      car.steering.wheel.rotation.z = now.steer * STEERING_RATIO;
      const turned = car.steering.wheel.rotation.z;
      // From outside, only a clear turn is worth moving the sleeves for.
      if (Math.abs(turned - held) > (handsSeen ? 0.002 : 0.05)) {
        held = turned;
        driver.follow();
      }
      // Nobody can read the screen from outside. A new gear shows at once.
      since += seconds;
      if (handsSeen && (since >= REFRESH || now.gear !== gear)) {
        since = 0;
        car.steering.show(read());
      }
      if (gear && now.gear !== gear) driver.shift(now.gear > gear ? 'up' : 'down');
      gear = now.gear;
      driver.animate(seconds);
      setFlaps(car.parts, now.flap, now.tail);
      // On rain tyres the rules want it lit all the time.
      lamp.emissiveIntensity = now.compound.tread !== 'slick' || (now.brake > 0.25 && now.pull < -12) ? 2.4 : 0;
    },
  };
}

interface Side {
  sharp: THREE.Texture;
  smeared: THREE.Texture;
}
interface SpinningWheel {
  /** 0 shows every spoke and letter, 1 shows them smeared round by speed. */
  blur(amount: number, side: Side): void;
  /** The running surface. */
  rubber: THREE.MeshStandardMaterial;
}

/** Steps round each of the tyre's turned shapes, as `tyres/tyre.ts` makes them. */
const ROUND = [256, 192, 160];
/** Uses every fourth step round a turned shape and every second along its outline. From outside the car nobody can tell. */
function thinned(from: THREE.BufferGeometry) {
  const count = from.getAttribute('position').count;
  const round = ROUND.find((n) => count % (n + 1) === 0 && from.index?.count === n * (count / (n + 1) - 1) * 6);
  if (!round) return from;
  const row = count / (round + 1);
  const stops = Array.from({ length: Math.ceil((row + 1) / 2) }, (_, k) => Math.min(row - 1, k * 2));
  const index: number[] = [];
  for (let i = 0; i < round; i += 4) {
    for (let k = 0; k < stops.length - 1; k++) {
      const [a, b] = [i * row + stops[k], i * row + stops[k + 1]];
      if (a !== b) index.push(a, b, a + row * 4, b, b + row * 4, a + row * 4);
    }
  }
  const g = new THREE.BufferGeometry();
  for (const [name, list] of Object.entries(from.attributes)) g.setAttribute(name, list);
  g.setIndex(index);
  return g;
}

/** A tyre comes as about twenty meshes. This welds the still parts together and adds the blur of a fast wheel. */
function simplify(tyre: THREE.Group): SpinningWheel {
  const [tread, side, rim] = tyre.children as [THREE.Mesh, THREE.Mesh, THREE.Group];
  tread.geometry = thinned(tread.geometry);
  side.geometry = thinned(side.geometry);
  const kinds = new Map<THREE.Material, THREE.BufferGeometry[]>();
  for (const o of rim.children as THREE.Mesh[]) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', o.geometry.getAttribute('position'));
    g.setAttribute('normal', o.geometry.getAttribute('normal'));
    const index = thinned(o.geometry).index;
    if (index) g.setIndex(index);
    const m = o.material as THREE.Material;
    kinds.set(m, [...(kinds.get(m) ?? []), g.index ? g.toNonIndexed() : g]);
  }
  rim.clear();
  for (const [material, list] of kinds) {
    const mesh = new THREE.Mesh(mergeGeometries(list), material);
    mesh.castShadow = mesh.receiveShadow = true;
    rim.add(mesh);
  }

  // The shadow of a wheel is that of a plain drum, so its eighty thousand triangles need not be drawn twice.
  tyre.traverse((o) => (o.castShadow = false));
  const drum = new THREE.Mesh(new THREE.CylinderGeometry(0.345, 0.345, 0.36, 28).rotateZ(Math.PI / 2), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }));
  drum.castShadow = true;
  tyre.add(drum);

  const face = side.material as THREE.MeshStandardMaterial;
  // `Racer` hands out shared ones instead.
  face.map!.dispose();
  // Spokes at speed look like a thin grey disc.
  const veil = new THREE.MeshStandardMaterial({ color: 0x1d1f23, roughness: 0.5, metalness: 0.4, transparent: true, depthWrite: false });
  const disc = new THREE.Mesh(new THREE.RingGeometry(0.056, 0.214, 48, 1).rotateY(Math.PI / 2), veil);
  disc.position.x = 0.082;
  tyre.add(disc);
  return {
    rubber: tread.material as THREE.MeshStandardMaterial,
    blur(amount, { sharp, smeared }) {
      const map = amount > 0.5 ? smeared : sharp;
      if (face.map !== map) face.map = face.emissiveMap = map;
      veil.opacity = amount * 0.72;
      disc.visible = amount > 0.02;
    },
  };
}

/** A round picture averaged over a whole turn, so every mark on it becomes a ring. */
function smear(sharp: THREE.Texture) {
  const size = 256;
  const g = canvas(size, size, (paint) => paint.drawImage(sharp.image as HTMLCanvasElement, 0, 0, size, size)).getContext('2d')!;
  const { data } = g.getImageData(0, 0, size, size);
  const rings = 96;
  const sums = Array.from({ length: rings }, () => [0, 0, 0, 0]);
  for (let i = 0; i < size * size; i++) {
    const r = Math.hypot((i % size) - size / 2 + 0.5, Math.floor(i / size) - size / 2 + 0.5) / (size / 2);
    const sum = sums[Math.min(rings - 1, Math.floor(r * rings))];
    for (let k = 0; k < 3; k++) sum[k] += data[i * 4 + k];
    sum[3]++;
  }
  const t = picture(size, size, (paint) => {
    const fill = paint.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    sums.forEach(([r, b, c, n], i) => n && fill.addColorStop((i + 0.5) / rings, `rgb(${r / n},${b / n},${c / n})`));
    paint.fillStyle = fill;
    paint.fillRect(0, 0, size, size);
  });
  return t;
}

/** The red light at the back of the gearbox. */
function addLamp(body: THREE.Object3D) {
  const m = new THREE.MeshStandardMaterial({ color: 0x3a0606, emissive: 0xff1408, emissiveIntensity: 0, roughness: 0.4 });
  const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.13, 0.02), m);
  lamp.position.set(0, 0.4, -2.2);
  body.add(lamp);
  return m;
}
