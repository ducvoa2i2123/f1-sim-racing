import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TYRE_RADIUS } from '../../car/parts/wheels';
import { TEAMS, type Team } from '../../livery/teams';
import type { Stop } from '../../session/pits';
import type { Session } from '../../session/session';
import { CREW, SUITS } from '../rivals/looks';
import { CAR_SHADOW, type V3 } from '../shapes';
import type { Box } from './box';
import { boneSheet, crewMaterial, crewShadow, forCrew, geometryOf, visorMaterial } from './human/look';
import { Person, ROW } from './human/person';
import type { Figures } from './human/skeleton';
import { gunAt, jackAt, JOBS, newWheel, oldWheel, resting } from './jobs';

/** Crews further away than this, through a normal lens, are too small to see. */
const FAR = 230;
/** Metres, through a normal lens, at which each level of detail gives way to the next. */
const REACH = [13, 45, Infinity];
/** Bars for the guns, the jacks, the extinguisher and the release light. */
const BARS = 12 + 8 + 1 + 1;
const WHEELS = 8;
/** Seconds after the car has gone before they walk back. */
const STAY = 1.6;

/** A rounded bar one metre long. */
const barShape = () => new THREE.LatheGeometry([[0.001, 0], [0.62, 0.015], [0.94, 0.07], [1, 0.16], [1, 0.84], [0.94, 0.93], [0.62, 0.985], [0.001, 1]].map(([r, y]) => new THREE.Vector2(r, y)), 9);
function tinted(g: THREE.BufferGeometry, r: number, green = r, b = r) {
  const n = g.getAttribute('position').count;
  g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [r, green, b]).flat(), 3));
  return g;
}
/** A wheel on its own, facing along x. The colour of its tyre comes from the instance, and shows in the band. */
const wheelShape = () => {
  const half = 0.155;
  const turn = (g: THREE.BufferGeometry) => g.rotateZ(Math.PI / 2);
  const ring = (inner: number, outer: number, x: number, shade: number) => tinted(new THREE.RingGeometry(inner, outer, 30, 1).rotateY(x > 0 ? Math.PI / 2 : -Math.PI / 2).translate(x, 0, 0), shade);
  return mergeGeometries([
    tinted(turn(new THREE.CylinderGeometry(TYRE_RADIUS, TYRE_RADIUS, half * 2 - 0.03, 30, 1, true)), 0.022),
    ...[-1, 1].flatMap((s) => [ring(0.225, TYRE_RADIUS, s * half, 0.02), ring(0.268, 0.3, s * (half + 0.003), 0.85), ring(0.06, 0.225, s * (half - 0.05), 0.07), ring(0, 0.06, s * (half - 0.03), 0.3)]),
  ]);
};

/** One team's people and their gear. */
class Crew {
  readonly root = new THREE.Group();
  private people: Person[];
  private bones = boneSheet(JOBS.length);
  private bodies: THREE.Mesh[] = [];
  private visors: THREE.Mesh | null = null;
  private bars: THREE.InstancedMesh;
  private wheels: THREE.InstancedMesh;
  private shades: THREE.InstancedMesh;
  private colours: { suit: THREE.Color; sleeve: THREE.Color; helmet: THREE.Color; row: number };
  private bar = 0;
  /** Seconds since the bones were last worked out. Far crews are done less often. */
  private owed = 0;

  constructor(private box: Box, team: Team, shapes: Shapes) {
    const colour = (c: THREE.ColorRepresentation) => new THREE.Color(c);
    const [sleeve, helmet] = CREW[team.id] ?? [team.card[1], team.card[1]];
    this.colours = { suit: colour(SUITS[team.id] ?? '#17191c'), sleeve: colour(sleeve), helmet: colour(helmet), row: TEAMS.indexOf(team) };
    this.people = JOBS.map((_, i) => new Person(resting(i, box.garage, 0), i + this.colours.row * 23));
    const make = (g: THREE.BufferGeometry, m: THREE.Material, n: number) => {
      const mesh = new THREE.InstancedMesh(g, m, n);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.setColorAt(0, this.colours.suit);
      // It is always somewhere round the box, so there is no need to measure it again.
      mesh.boundingSphere = new THREE.Sphere(new THREE.Vector3(1.5, 1, 0), 10);
      mesh.receiveShadow = true;
      this.root.add(mesh);
      return mesh;
    };
    this.bars = make(shapes.bar, shapes.metal, BARS);
    this.wheels = make(shapes.wheel, shapes.rubber, WHEELS);
    this.shades = make(shapes.shade, shapes.dim, JOBS.length + WHEELS);
    for (const m of [this.bars, this.wheels]) {
      m.castShadow = true;
      m.layers.enable(CAR_SHADOW);
    }
    this.root.applyMatrix4(box.world);
    this.root.updateMatrixWorld();
  }

  /** Gives them their bodies, once those are ready. */
  embody(bodies: THREE.BufferGeometry[], visor: THREE.BufferGeometry) {
    const [cloth, shadow] = [crewMaterial(this.colours, this.bones), crewShadow(this.bones)];
    const add = (from: THREE.BufferGeometry, m: THREE.Material) => {
      const g = forCrew(from);
      g.instanceCount = JOBS.length;
      const mesh = new THREE.Mesh(g, m);
      this.root.add(mesh);
      return mesh;
    };
    this.bodies = bodies.map((g) => {
      const mesh = add(g, cloth);
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.customDepthMaterial = shadow;
      mesh.layers.enable(CAR_SHADOW);
      return mesh;
    });
    this.visors = add(visor, visorMaterial(this.bones));
    this.visors.renderOrder = 2;
  }

  private addBar = (a: THREE.Vector3, b: THREE.Vector3, side: THREE.Vector3, rx: number, rz: number, colour: THREE.Color) => {
    y.subVectors(b, a);
    x.copy(side).addScaledVector(y, -side.dot(y) / Math.max(1e-6, y.lengthSq())).normalize();
    z.crossVectors(x, y).normalize();
    m.makeBasis(x.multiplyScalar(rx), y, z.multiplyScalar(rz)).setPosition(a);
    this.bars.setMatrixAt(this.bar, m);
    this.bars.setColorAt(this.bar++, colour);
  };

  /** `time` is seconds since the car stopped here, below zero while it is on its way. `near` is metres from the camera, as if through a normal lens. */
  update(stop: Readonly<Stop>, time: number, clock: number, seconds: number, near: number) {
    this.root.visible = near < FAR && this.bodies.length > 0;
    const home = stop.state === 'idle' || (stop.state === 'away' && time > stop.plan!.total + STAY);
    // Nobody sees a crew that waits far away, and nobody could tell if one down the lane moves ten times a second.
    this.owed += seconds;
    if (home && seconds && this.owed < (near < REACH[0] * 1.6 ? 0 : near < REACH[1] ? 0.03 : near < FAR ? 0.1 : 0.5)) return;
    // Long gaps go in small steps, or the walk would take corners.
    const steps = Math.max(1, Math.ceil(this.owed / 0.034));
    for (let n = 0; n < steps; n++) this.people.forEach((p, i) => p.move(home ? resting(i, this.box.garage, clock) : JOBS[i].at(stop, time), this.owed / steps));
    this.owed = 0;
    if (!this.root.visible) return;
    const level = REACH.findIndex((r) => near < r);
    this.bodies.forEach((b, i) => (b.visible = i === level));
    this.visors!.visible = level === 0;
    this.draw(stop, time, home);
  }

  private draw(stop: Readonly<Stop>, time: number, home: boolean) {
    const { people } = this;
    this.bar = 0;
    let wheel = 0;
    let shade = 0;
    const putShade = (sx: number, sz: number, size: number) => {
      m.makeScale(size, 1, size).setPosition(sx, 0.016, sz);
      this.shades.setMatrixAt(shade++, m);
    };
    const putWheel = (at: V3, colour: THREE.ColorRepresentation, yaw = 0) => {
      m.makeRotationY(yaw).setPosition(...at);
      this.wheels.setMatrixAt(wheel, m);
      this.wheels.setColorAt(wheel++, tint.set(colour));
      putShade(at[0], at[2], 0.42);
    };
    /** Turned so it lies flat against whoever carries it. A wheel looks the same from both sides, so half a turn is the most it needs. */
    const carried = (p: Person) => {
      const yaw = p.heading + Math.PI / 2;
      return yaw - Math.PI * Math.round(yaw / Math.PI);
    };
    const loaded = new Set<number>();
    const { plan } = stop;
    for (let c = 0; c < 4 && plan; c++) {
      const [puller, fitter] = [c * 3 + 1, c * 3 + 2];
      const { off, on } = plan.corners[c];
      if (!home && time < on) {
        const p = people[fitter];
        const near = Math.min(1, Math.max(0, (1.1 - p.away) / 0.9));
        const k = near * near * (3 - 2 * near);
        if (k < 0.6) loaded.add(fitter);
        putWheel(blend(p.load(), newWheel(stop, c, time), k), stop.fresh.colour, carried(p) * (1 - k));
      }
      // The old wheel leaves with whoever took it off, until they are back in front of the garage.
      if (time > off - 0.18 && (!home || people[puller].away > 0.4)) {
        const p = people[puller];
        if (home) loaded.add(puller);
        putWheel(home ? p.load() : oldWheel(stop, c, time), stop.worn.colour, home ? carried(p) : 0);
      }
    }
    const bones = this.bones.image.data as Float32Array;
    people.forEach((p, i) => {
      p.write(bones, i * ROW, loaded.has(i));
      putShade(p.x, p.z, 0.36);
    });
    this.bones.needsUpdate = true;
    if (home) this.stow();
    else this.gear(stop, time);
    this.finish(wheel, shade);
  }

  /** Guns, jacks, the extinguisher and the light, where the people using them are. */
  private gear(stop: Readonly<Stop>, time: number) {
    const line = (a: V3, b: V3, rx: number, rz: number, colour: THREE.Color) => this.addBar(p.set(...a), q.set(...b), SIDE, rx, rz, colour);
    for (let c = 0; c < 4; c++) {
      const s = c % 2 ? -1 : 1;
      const person = this.people[c * 3];
      const [gx, gy, gz] = person.away < 0.7 ? gunAt(stop, c, time) : [person.x - s * 0.1, 0.62, person.z + 0.24];
      // A wheel gun: the socket, the body, and a grip under it.
      this.addBar(p.set(gx - s * 0.03, gy, gz), q.set(gx + s * 0.1, gy, gz), UP, 0.034, 0.034, STEEL);
      this.addBar(p.set(gx + s * 0.07, gy, gz), q.set(gx + s * 0.3, gy + 0.01, gz), UP, 0.058, 0.052, this.colours.sleeve);
      this.addBar(p.set(gx + s * 0.19, gy - 0.02, gz), q.set(gx + s * 0.22, gy - 0.2, gz), SIDE, 0.024, 0.032, DARK);
    }
    for (const front of [true, false]) {
      const { x: jx, z: jz, end, up } = jackAt(stop, front, time);
      const owner = this.people[front ? 12 : 13];
      const wait = !front && time < -0.4;
      // It comes and goes with whoever works it.
      const [ox, oz] = owner.away > 0.6 ? [owner.x - 0.05, owner.z - end * 1.28] : wait ? [1.65, -5.38 + 1.28] : [jx, jz];
      const top = 0.12 + up * 0.09;
      const far = oz + end * 0.62;
      line([ox - 0.16, 0.08, oz], [ox - 0.12, 0.1, far], 0.03, 0.03, STEEL);
      line([ox + 0.16, 0.08, oz], [ox + 0.12, 0.1, far], 0.03, 0.03, STEEL);
      line([ox - 0.24, top, oz], [ox + 0.24, top, oz + 0.001], 0.04, 0.05, STEEL);
      line([ox, 0.12, far], [ox, 0.98 - up * 0.48, oz + end * (0.78 + up * 0.12)], 0.018, 0.018, this.colours.sleeve);
    }
    line([2.72, 0.42, -3.32], [2.72, 0.86, -3.32], 0.075, 0.075, RED);
    // Red until the car may go.
    line([-0.17, 2.4, 4.35], [0.17, 2.4, 4.35], 0.07, 0.07, stop.state === 'away' ? GREEN : stop.state === 'idle' ? DARK : RED);
  }
  private stow() {
    this.addBar(p.set(-0.17, 2.4, 4.35), q.set(0.17, 2.4, 4.35), SIDE, 0.07, 0.07, DARK);
  }

  private finish(wheels: number, shades: number) {
    this.bars.count = this.bar;
    this.wheels.count = wheels;
    this.shades.count = shades;
    for (const mesh of [this.bars, this.wheels, this.shades]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }
}

const [x, y, z, p, q] = Array.from({ length: 5 }, () => new THREE.Vector3());
const m = new THREE.Matrix4();
const tint = new THREE.Color();
const UP = new THREE.Vector3(0, 1, 0);
const SIDE = new THREE.Vector3(0.3, 0.1, 0.95).normalize();
const [STEEL, RED, GREEN, DARK] = ['#a9adb3', '#e01818', '#14e03c', '#121316'].map((c) => new THREE.Color(c));
const blend = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];

interface Shapes {
  bar: THREE.BufferGeometry;
  wheel: THREE.BufferGeometry;
  shade: THREE.BufferGeometry;
  metal: THREE.Material;
  rubber: THREE.Material;
  dim: THREE.Material;
}

export interface Crews {
  root: THREE.Group;
  /** Call once a frame, after the camera has moved. */
  update(seconds: number, camera: THREE.PerspectiveCamera): void;
}

/** Sculpts the bodies away from the page. Start it early, as it takes a few seconds. */
export const sculptFigures = () => new Promise<Figures>((done, fail) => {
  const sculptor = new Worker(new URL('./human/figure.worker.ts', import.meta.url), { type: 'module' });
  sculptor.onmessage = ({ data }: MessageEvent<Figures>) => {
    done(data);
    sculptor.terminate();
  };
  sculptor.onerror = (e) => fail(new Error(`The crews could not be made: ${e.message}`));
});

/** A crew of twenty for every team, in front of its garage or at work on its car. */
export function createCrews(session: Session, boxes: Box[], figures: Figures): Crews {
  const root = new THREE.Group();
  const shapes: Shapes = {
    bar: barShape(), wheel: wheelShape(), shade: new THREE.CircleGeometry(1, 14).rotateX(-Math.PI / 2),
    metal: new THREE.MeshStandardMaterial({ roughness: 0.38, metalness: 0.25 }),
    rubber: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, side: THREE.DoubleSide }),
    dim: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.3, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -12 }),
  };
  const crews = boxes.map((box) => new Crew(box, TEAMS.find((t) => t.id === box.team)!, shapes));
  root.add(...crews.map((c) => c.root));
  const [bodies, visor] = [figures.bodies.map(geometryOf), geometryOf(figures.visor)];
  for (const c of crews) c.embody(bodies, visor);
  const { length } = session.course.track;
  /** Seconds until the car stops in its box, from how far off it is. */
  const until = (stop: Readonly<Stop>) => {
    const car = session.field.find((e) => e.id === stop.driver)!.car;
    const far = Math.max(0, stop.at - (car.distance > length / 2 ? car.distance - length : car.distance));
    const braking = Math.min(far, (car.speed * car.speed) / 18);
    return (far - braking) / Math.max(car.speed, 8) + Math.sqrt((2 * braking) / 9);
  };
  return {
    root,
    update(seconds, camera) {
      const zoom = 0.47 / Math.tan((camera.fov * Math.PI) / 360);
      session.stops.forEach((stop, i) => {
        const time = stop.state === 'ready' ? -until(stop) : stop.state === 'away' ? stop.plan!.total + session.time - stop.since : stop.time;
        const box = boxes[i];
        crews[i].update(stop, time, session.time, seconds, Math.hypot(box.x - camera.position.x, box.z - camera.position.z) / Math.max(1, zoom));
      });
    },
  };
}
