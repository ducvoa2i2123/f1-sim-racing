import * as THREE from 'three';
import { createLens } from '../cockpit/lens';
import type { Driver } from '../session/driver';
import type { Session } from '../session/session';
import type { Circuit } from '../track/circuit';
import { stateOf } from '../session/tyres';
import type { Figures } from '../steering/screen';
import { addAdverts } from './adverts';
import { addBarriers } from './barriers';
import { addBoats } from './boats';
import { addBridge } from './bridge';
import { loadFonts, setHost } from './brands';
import { addButtons, createDirector, type View } from './cameras';
import { addCity, facadeMaterial } from './city';
import { addHills, beyond } from './distance';
import { addFields, addGrounds, fillCarParks } from './grounds';
import { addLandmarks } from './landmarks';
import { Layout, loadCity } from './layout';
import { addHouses, sharedFacades } from './houses';
import { Land } from './land';
import { outskirts } from './outskirts';
import { addPaddock } from './paddock';
import { addPeople } from './people';
import { boxesOf } from './pits/box';
import { createCrews, sculptFigures } from './pits/crews';
import { addPitGear } from './pits/gear';
import { createRacer } from './racer';
import { addRain } from './rain';
import { createRivals } from './rivals';
import { addRoad } from './road';
import { addSky, addSun } from './sky';
import { addStands, cutout } from './stands';
import { createThinner } from './shapes';
import { grainTexture } from './textures';
import { addTraffic } from './traffic';
import { addTrees } from './trees';

/** The 3D view of the car on the circuit. */
export interface World {
  /** Puts a driver in the car, and the car in their team's colours. */
  setDriver(driver: Driver): Promise<void>;
  /** Draws one frame. The page has already moved the session on by `seconds`. */
  draw(seconds: number): void;
  /** Changes the camera, as its button does. */
  look(view: View): void;
  /** Says whether a list is open over the picture, so that the car can keep clear of it. */
  crowd(on: boolean): void;
  /** Where the picture is taken from now, and which view that is. */
  readonly camera: THREE.PerspectiveCamera;
  readonly view: View;
}

/** Below this size the view is a small picture beside the map, with no room for buttons. */
const SMALL = { width: 520, height: 320 };

/** What the steering wheel's screen shows of the race. */
const figures = (session: Session): Figures => {
  const { car, time, tyres } = session;
  return {
    speed: Math.round(car.speed * 3.6), gear: time ? car.gear : 0, rpm: Math.round(car.rpm / 50) * 50,
    lap: session.lap, time: session.lapTime, position: session.order.indexOf(session.driver) + 1, ahead: session.ahead,
    tyre: tyres.compound, temps: tyres.temps, wear: tyres.wear, state: stateOf(tyres, session.weather.water), straight: car.open, overtake: car.overtake, limiter: car.pit,
  };
};

/** Fills `host` with a canvas, and keeps the canvas the size of `host`. Rejects when WebGL 2 is missing. */
export async function createWorld(host: HTMLElement, session: Session, circuit: Circuit): Promise<World> {
  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1;
  renderer.shadowMap.enabled = true;
  renderer.domElement.setAttribute('aria-hidden', 'true');

  setHost(circuit.entry);
  const sculpted = sculptFigures();
  const [city, racer, rivals] = await Promise.all([loadCity(circuit), createRacer(() => figures(session), () => session.tyres), createRivals(session, renderer, circuit.rise), loadFonts()]);
  for (const picture of racer.pictures) renderer.initTexture(picture);
  const layout = new Layout(circuit, city);
  const scene = new THREE.Scene();
  /** Named groups, so each kind of thing can be found, hidden or measured by itself. */
  const part = (name: string) => {
    const group = new THREE.Group();
    group.name = name;
    scene.add(group);
    return group;
  };
  const time = { value: 0 };
  const grain = grainTexture();
  const facades = sharedFacades();
  const facade = facadeMaterial(facades);
  const sky = addSky(scene, renderer);
  const sun = addSun(scene, layout);
  scene.add(racer.root, rivals.root);
  addRoad(part('road'), layout, grain);
  addBarriers(part('barriers'), layout);
  addBridge(part('bridge'), layout, grain);
  if (circuit.look.boats) addBoats(part('boats'), layout);
  const board = addAdverts(part('adverts'), layout, grain);
  addCity(part('city'), layout, grain, time, facade, board);
  // The graphics card can get on with these shaders while the rest is being built.
  const anywhere = new THREE.PerspectiveCamera();
  renderer.compile(scene, anywhere);
  addLandmarks(part('landmarks'), layout, facade);
  addStands(part('stands'), layout, time);
  addPaddock(part('paddock'), layout, grain);
  const land = new Land(layout);
  addGrounds(part('grounds'), land, grain, board, time);
  if (layout.home) {
    addHouses(part('outskirts'), outskirts(land), facades);
    addFields(part('fields'), land, grain);
  } else {
    addHouses(part('outskirts'), beyond(land), facades);
    addHills(part('hills'), layout);
    fillCarParks(land);
  }
  renderer.compile(scene, anywhere);
  addTrees(part('trees'), land, time);
  addPeople(part('people'), land.people, cutout, layout.home);
  const moveTraffic = addTraffic(part('traffic'), land);

  const boxes = boxesOf(session, layout);
  addPitGear(part('pits'), boxes, session.course.pits, session.course.track, layout.home);
  const crews = createCrews(session, boxes, await sculpted);
  scene.add(crews.root);

  const rain = addRain(part('rain'), session, sky, circuit.rise);

  const director = createDirector(session, layout, racer, boxes);
  const thin = createThinner(scene);
  /** Gives the driver's view the look of a real onboard camera. */
  const eyepiece = createLens(renderer);
  const calm = matchMedia('(prefers-reduced-motion: reduce)');
  const look = (view: View) => {
    director.view = view;
    // `page.css` moves the map out of the way of the steering wheel.
    host.dataset.view = view;
    draw(0);
  };
  const { group, press } = addButtons(host, look);
  host.prepend(renderer.domElement);

  let aspect = 1;
  const resize = () => {
    const [w, h] = [host.clientWidth, host.clientHeight];
    if (!w || !h) return;
    aspect = w / h;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.setSize(w, h, false);
    eyepiece.setSize(w, h, renderer.getPixelRatio());
    const small = w < SMALL.width || h < SMALL.height;
    group.hidden = small;
    director.shared = !small;
  };
  const draw = (seconds: number) => {
    const car = session.car;
    if (!calm.matches) time.value += seconds;
    moveTraffic(time.value);
    const height = circuit.rise(car.distance);
    racer.update(car, seconds, height, (circuit.rise(car.distance + 1.7) - circuit.rise(car.distance - 1.7)) / 3.4);
    director.update(car, seconds, aspect);
    rain(seconds, director.camera);
    const { x, z, heading } = director.subject;
    sun.follow(x, z, heading, director.view === 'pits' ? 0 : height);
    thin(director.camera);
    rivals.update(seconds, director.camera);
    crews.update(seconds, director.camera);
    if (director.view === 'cockpit') eyepiece.render(scene, director.camera, calm.matches ? 0 : seconds);
    else renderer.render(scene, director.camera);
  };
  resize();
  new ResizeObserver(() => {
    resize();
    draw(0);
  }).observe(host);

  // Get the shaders ready now, so the first frames do not stutter.
  await renderer.compileAsync(scene, director.camera);
  await eyepiece.compile(scene, director.camera);
  const world: World = {
    get camera() {
      return director.camera;
    },
    get view() {
      return director.view;
    },
    setDriver: (driver) => racer.setDriver(driver),
    draw,
    crowd(on) {
      director.crowded = on;
    },
    look(view) {
      press(view);
      look(view);
    },
  };
  if (import.meta.env.DEV) {
    // For checks in the console, on `race.world`.
    const cost = (frames = 30) => {
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      draw(0);
      sync();
      const start = performance.now();
      for (let k = 0; k < frames; k++) {
        draw(1 / 60);
        sync();
      }
      return { ms: (performance.now() - start) / frames, calls: renderer.info.render.calls, triangles: renderer.info.render.triangles };
    };
    Object.assign(world, { renderer, scene, director, layout, racer, sun, see: world.look, cost });
  }
  return world;
}
