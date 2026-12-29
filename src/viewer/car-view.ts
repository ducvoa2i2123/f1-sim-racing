import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { buildCar } from '../car';
import { setFlaps } from '../car/parts/aero';
import { fitTyres } from '../car/parts/wheels';
import type { Lens } from '../cockpit/lens';
import { createOnboard } from '../cockpit/onboard';
import type { Driver } from '../driver';
import { HEAD } from '../driver/fit';
import type { PaintedCar } from '../livery/painted';
import type { Team } from '../livery/teams';
import { DRIVERS, driverOf } from '../session/driver';
import { swingFlap } from '../session/lap';
import { parked } from '../steering/screen';
import { COMPOUNDS, type Compound } from '../tyres/compounds';
import { REF_EYE, REF_FOCAL, REF_FORWARD, REF_HEIGHT, REF_WIDTH } from '../car/frame';
import { Callouts } from './callouts';
import { showroom, showroomEnvironment, studioEnvironment } from './studio';

const $ = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;
const canvas = $<HTMLCanvasElement>('view');
const status = $<HTMLElement>('status');
const reset = $<HTMLButtonElement>('reset');
const sitIn = $<HTMLButtonElement>('cockpit');
const rideAlong = $<HTMLButtonElement>('onboard');
const wings = $<HTMLButtonElement>('wings');
const seat = $<HTMLElement>('seat');
const seatPicker = $<HTMLSelectElement>('driver');

export interface CarView {
  /** Paints the car in a team's colours, or with null goes back to the see-through car. */
  setLivery(team: Team | null): Promise<void>;
  /** Draws a team's car from its right-hand side onto a clear background, for the cards. */
  picture(team: Team, onto: HTMLCanvasElement): Promise<void>;
  /** Call when the view comes back on screen. */
  shown(): void;
}

export function createCarView(): CarView {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, powerPreference: 'high-performance' });
  const scene = new THREE.Scene();
  const studio = studioEnvironment(renderer);
  const bright = showroomEnvironment(renderer);
  const room = showroom();
  scene.add(room.group);

  const car = buildCar();
  scene.add(car.root);

  const home = new THREE.Vector3(...REF_EYE);
  const target = home.clone().addScaledVector(new THREE.Vector3(...REF_FORWARD), REF_EYE[0]);
  const camera = new THREE.PerspectiveCamera(20, 1, 0.5, 60);
  camera.position.copy(home);
  const controls = new OrbitControls(camera, canvas);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.56;

  /** The two places the buttons lead to: beside the car, and the driver's seat. `reach` is how near and far you can zoom there. */
  const beside = { eye: home, target, reach: [2.2, 16] };
  const cockpit = { eye: new THREE.Vector3(0, 0.9, 0.27), target: new THREE.Vector3(0, 0.605, 0.83), reach: [0.2, 1.4] };
  let spot = beside;
  const face = new THREE.Vector3(...HEAD);
  let moving = false;
  const settle = () => {
    moving = false;
    [controls.minDistance, controls.maxDistance] = spot.reach;
  };
  settle();
  controls.update();

  const composer = new EffectComposer(renderer, new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 }));
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.09, 0.25, 0.6);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());

  let scale = 1;
  let dirty = true;
  const invalidate = () => (dirty = true);
  void car.steering.ready.then(invalidate);

  // Selecting a name fades every other part.
  const levels = new Map([...car.parts.keys()].map((k) => [k, { now: 1, goal: 1 }]));
  const callouts = new Callouts($<SVGSVGElement>('leaders'), $<HTMLElement>('labels'), (id) => {
    for (const [name, level] of levels) level.goal = id === null || name === id ? 1 : 0.13;
    invalidate();
  });

  let painted: PaintedCar | null = null;
  let driver: Driver | null = null;
  /** The view out of the driver's own eyes, drawn through its own lens instead of the composer. */
  const onboard = createOnboard();
  let eyepiece: Lens | null = null;
  let riding = false;
  let compound = COMPOUNDS[0];
  let wearing: Team | null = null;

  /** How far the wings' flaps have swung, and whether the button has asked for them to be open. */
  const flap = { at: 0, open: false };
  wings.addEventListener('click', () => {
    flap.open = !flap.open;
    wings.textContent = flap.open ? 'Close the wings' : 'Open the wings';
  });

  /** Lighting and colour handling for the see-through car, or for the painted one. */
  const setMood = (paint: boolean) => {
    renderer.toneMapping = paint ? THREE.NeutralToneMapping : THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = paint ? 1 : 1.12;
    renderer.shadowMap.enabled = paint;
    scene.background = new THREE.Color(paint ? 0x17191e : 0x101318);
    scene.environment = paint ? bright : studio;
    scene.environmentIntensity = paint ? 0.72 : 0.85;
    room.group.visible = paint;
    // Against the dark room, the dark halo would hardly show from the driver's seat.
    if (riding) scene.background = new THREE.Color(0x9a9c9e);
  };
  setMood(false);

  const wear = async (team: Team | null) => {
    if (!team) {
      painted?.clear();
      // The see-through car is there to show its parts, and a driver would hide them.
      driver?.show(false, false);
      return;
    }
    if (!painted || !driver) {
      const [{ PaintedCar }, { buildDriver }] = await Promise.all([import('../livery/painted'), import('../driver')]);
      painted = new PaintedCar(car);
      driver = buildDriver(car);
    }
    await painted.wear(team, compound);
    await driver.setDriver(driverOf(team).id, team.id);
    driver.show(true, true);
  };
  /** Lists the team's two drivers, once for each helmet. */
  const fillSeat = async (team: Team | null) => {
    seat.hidden = rideAlong.hidden = team === null;
    if (!team) return;
    const { HELMETS, helmetFor } = await import('../driver/helmet');
    seatPicker.replaceChildren(...DRIVERS.filter((d) => d.team === team).flatMap((d) => {
      const own = HELMETS.filter((h) => h.driver === d.id);
      return (own.length ? own : [helmetFor(d.id, team.id)]).map((h) => new Option(h.note ? `${d.name} (${h.note.toLowerCase()} helmet)` : d.name, `${d.id}/${h.id}`));
    }));
    const now = driverOf(team).id;
    seatPicker.value = `${now}/${helmetFor(now, team.id).id}`;
  };

  addPicker((picked) => {
    compound = picked;
    fitTyres(car.parts.get('wheels')!, compound);
    car.steering.show(parked(compound));
    if (wearing) painted?.fit(compound);
    invalidate();
  });

  /** Field of view for where the camera is, or is heading: the whole reference frame, or the whole steering wheel. */
  const lens = () => {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const half = spot === beside ? h / 2 / (REF_FOCAL * scale) : Math.max(0.17, (0.2 * h) / w) / cockpit.eye.distanceTo(cockpit.target);
    return THREE.MathUtils.radToDeg(2 * Math.atan(half));
  };
  const resize = () => {
    const [w, h] = [window.innerWidth, window.innerHeight];
    const ratio = Math.min(window.devicePixelRatio, 2);
    renderer.setPixelRatio(ratio);
    renderer.setSize(w, h, false);
    composer.setPixelRatio(ratio);
    composer.setSize(w, h);
    eyepiece?.setSize(w, h, ratio);
    // Fit the whole reference frame into the window, whatever its shape.
    scale = Math.min(w / REF_WIDTH, h / REF_HEIGHT);
    camera.aspect = w / h;
    camera.fov = lens();
    camera.updateProjectionMatrix();
    callouts.measure(scale);
    invalidate();
  };
  window.addEventListener('resize', resize);
  document.fonts.ready.then(resize);
  controls.addEventListener('change', invalidate);

  const labels = [$<HTMLElement>('labels'), $<HTMLElement>('leaders')];
  /** The names of the parts, and the glow, belong to the see-through car seen from outside. */
  const nameParts = () => {
    // The glow suits thin lines from a distance, but smears the figures on the wheel's screen.
    bloom.enabled = wearing === null && spot === beside;
    for (const l of labels) l.toggleAttribute('hidden', wearing !== null || spot === cockpit);
  };
  const ride = async (on: boolean) => {
    if (on && !eyepiece) {
      const { createLens } = await import('../cockpit/lens');
      eyepiece = createLens(renderer);
    }
    riding = on;
    controls.enabled = !on;
    moving = false;
    setMood(wearing !== null);
    resize();
  };
  // Taking hold on the way stops there. The wide limits stay, so the view does not jump.
  controls.addEventListener('start', () => (moving = false));
  const goTo = (place: typeof beside) => {
    callouts.select(null);
    if (riding) void ride(false);
    spot = place;
    moving = true;
    [controls.minDistance, controls.maxDistance] = [cockpit.reach[0], beside.reach[1]];
    nameParts();
    invalidate();
  };
  reset.addEventListener('click', () => goTo(beside));
  sitIn.addEventListener('click', () => goTo(cockpit));
  rideAlong.addEventListener('click', () => void ride(true));
  window.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (riding) goTo(beside);
    else callouts.select(null);
  });

  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let before = performance.now();
  const stage = $<HTMLElement>('stage');
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    if (stage.hidden) return;
    const dt = Math.min(0.1, (now - before) / 1000);
    before = now;
    if (moving) {
      const k = reduced ? 1 : 1 - Math.exp(-dt * 6);
      // Swing round the car instead of cutting through it.
      const at = new THREE.Spherical().setFromVector3(camera.position.clone().sub(controls.target));
      const to = new THREE.Spherical().setFromVector3(spot.eye.clone().sub(spot.target));
      const turn = THREE.MathUtils.euclideanModulo(to.theta - at.theta + Math.PI, Math.PI * 2) - Math.PI;
      at.theta += turn * k;
      // Come down into the seat from above, over the engine cover.
      const over = spot === cockpit ? 0.5 * Math.min(1, Math.max(0, at.radius - to.radius)) : 0;
      at.phi += (to.phi - over - at.phi) * k;
      at.radius += (to.radius - at.radius) * k;
      controls.target.lerp(spot.target, k);
      camera.fov += (lens() - camera.fov) * k;
      camera.position.setFromSpherical(at).add(controls.target);
      if (camera.position.distanceTo(spot.eye) < 0.002) {
        camera.position.copy(spot.eye);
        controls.target.copy(spot.target);
        camera.fov = lens();
        settle();
      }
      dirty = true;
    }
    controls.update();
    for (const [name, level] of levels) {
      if (level.now === level.goal) continue;
      level.now = reduced ? level.goal : THREE.MathUtils.damp(level.now, level.goal, 9, dt);
      if (Math.abs(level.now - level.goal) < 0.004) level.now = level.goal;
      car.parts.get(name)!.materials.setLevel(level.now);
      if (name === 'survivalCell') car.steering.setLevel(level.now);
      dirty = true;
    }
    if (flap.at !== Number(flap.open)) {
      flap.at = swingFlap(flap.at, flap.open, reduced ? 1 : dt);
      setFlaps(car.parts, flap.at);
      dirty = true;
    }
    // Draw only when something changed.
    if (dirty && riding && eyepiece) {
      dirty = false;
      reset.hidden = sitIn.hidden = false;
      rideAlong.hidden = true;
      driver?.show(false, true);
      onboard.update(car.root, { speed: 0, steer: 0, pull: 0, side: 0 }, 0, window.innerWidth / window.innerHeight, true);
      room.follow(onboard.camera);
      eyepiece.render(scene, onboard.camera, 0);
    } else if (dirty) {
      dirty = false;
      const moved = camera.position.distanceTo(home);
      const away = THREE.MathUtils.smoothstep(moved, 0.15, 1.4);
      reset.hidden = moved < 0.05;
      sitIn.hidden = camera.position.distanceTo(cockpit.eye) < 0.02;
      rideAlong.hidden = wearing === null;
      // From the seat, the camera is where the driver's head would be.
      if (wearing) driver?.show(camera.position.distanceTo(face) > 0.42, true);
      // Close work needs a nearer cut-off, which would cost precision from further away.
      camera.near = THREE.MathUtils.clamp(camera.position.distanceTo(controls.target) * 0.08, 0.02, 0.5);
      camera.updateProjectionMatrix();
      camera.updateMatrixWorld();
      if (wearing) room.follow(camera);
      else callouts.layout(camera, window.innerWidth, window.innerHeight, scale, away);
      composer.render(dt);
    }
  };
  resize();
  requestAnimationFrame(frame);
  status.textContent = '';

  if (import.meta.env.DEV) devTools(scene, camera, controls, invalidate, renderer, composer);

  const side = new THREE.PerspectiveCamera(20, 1, 0.5, 60);
  // There is one car and one canvas, so painting jobs take turns.
  let queue: Promise<unknown> = Promise.resolve();
  const inTurn = (job: () => Promise<void>) => {
    const run = queue.then(job);
    queue = run.catch(() => {});
    return run;
  };
  /** Set once the cards have repainted or resized the car behind the main view's back. */
  let stale = false;
  seatPicker.addEventListener('change', () => {
    const [who, helmet] = seatPicker.value.split('/');
    const team = wearing;
    void inTurn(async () => {
      if (!team || team !== wearing) return;
      const { HELMETS } = await import('../driver/helmet');
      await driver?.setDriver(who, team.id, HELMETS.find((h) => h.id === helmet));
      invalidate();
    });
  });
  const setLivery = async (team: Team | null) => {
    if (team === wearing && !stale) return;
    callouts.select(null);
    await wear(team);
    await fillSeat(team);
    wearing = team;
    stale = false;
    if (!team && riding) await ride(false);
    setMood(team !== null);
    nameParts();
    resize();
  };

  return {
    setLivery: (team) => inTurn(() => setLivery(team)),
    picture: (team, onto) => inTurn(async () => {
      stale = true;
      await wear(team);
      setMood(true);
      const [w, h] = [onto.width, onto.height];
      // Draw at twice the size and shrink, which smooths the edges.
      renderer.setPixelRatio(1);
      renderer.setSize(w * 2, h * 2, false);
      side.aspect = w / h;
      side.fov = THREE.MathUtils.radToDeg(2 * Math.atan(5.95 / side.aspect / 2 / 11));
      side.position.set(-11.6, 1.15, 0.22);
      side.lookAt(0, 0.6, 0.22);
      side.updateProjectionMatrix();
      side.updateMatrixWorld();
      room.follow(side);
      room.floor.visible = false;
      scene.background = null;
      renderer.setClearColor(0, 0);
      renderer.setRenderTarget(null);
      setFlaps(car.parts, 0);
      renderer.render(scene, side);
      setFlaps(car.parts, flap.at);
      room.floor.visible = true;
      const g = onto.getContext('2d')!;
      g.imageSmoothingQuality = 'high';
      g.clearRect(0, 0, w, h);
      g.drawImage(canvas, 0, 0, w, h);
    }),
    shown: resize,
  };
}

/** One choice of tyre for the whole car. It starts on the hard, whose white band is closest to the picture. */
function addPicker(onPick: (compound: Compound) => void) {
  const fieldset = $<HTMLElement>('fit');
  COMPOUNDS.forEach((c, i) => {
    const label = document.createElement('label');
    label.style.setProperty('--compound', c.colour);
    const input = document.createElement('input');
    input.type = 'radio';
    input.name = 'compound';
    input.value = c.id;
    input.checked = i === 0;
    input.addEventListener('change', () => onPick(c));
    label.append(input, c.name);
    fieldset.append(label);
  });
  onPick(COMPOUNDS[0]);
}

/** Development only: `?ref=0.5` lays the reference picture over the model. */
function devTools(
  scene: THREE.Scene, camera: THREE.PerspectiveCamera, controls: OrbitControls, invalidate: () => void,
  renderer: THREE.WebGLRenderer, composer: EffectComposer,
) {
  Object.assign(window, {
    view: (x: number, y: number, z: number, tx = 0, ty = 0.5, tz = 0) => {
      camera.position.set(x, y, z);
      controls.target.set(tx, ty, tz);
      controls.update();
      invalidate();
    },
    // Checks every mesh for bad numbers, and reports size in metres and cost per frame.
    audit: (frames = 20) => {
      const size = new THREE.Box3();
      let [meshes, triangles, bad] = [0, 0, 0];
      scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        meshes++;
        const g = o.geometry as THREE.BufferGeometry;
        for (const a of Object.values(g.attributes)) for (let i = 0; i < a.count; i++) if (!Number.isFinite(a.getX(i) + a.getY(i))) bad++;
        g.computeBoundingBox();
        size.union(g.boundingBox!);
        if (!('isLineSegments2' in o)) triangles += (g.index ?? g.getAttribute('position')).count / 3;
      });
      const gl = renderer.getContext();
      const pixel = new Uint8Array(4);
      const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      composer.render(0);
      sync();
      const t = performance.now();
      for (let i = 0; i < frames; i++) composer.render(0);
      sync();
      const s = size.getSize(new THREE.Vector3());
      return { meshes, triangles, bad, width: s.x, height: s.y, length: s.z, lowest: size.min.y, msPerFrame: (performance.now() - t) / frames };
    },
    // Draws one frame at `ratio` times the window size and returns it as a PNG.
    shot: (ratio = 2) => {
      const was = renderer.getPixelRatio();
      renderer.setPixelRatio(ratio);
      composer.setPixelRatio(ratio);
      composer.render(0);
      const png = new Promise<Blob | null>((done) => canvas.toBlob(done));
      renderer.setPixelRatio(was);
      composer.setPixelRatio(was);
      invalidate();
      return png;
    },
  });
  const opacity = new URLSearchParams(location.search).get('ref');
  if (!opacity) return;
  const img = new Image();
  img.src = '/docs/reference/xray-car.webp';
  img.id = 'overlay';
  img.style.cssText = `inset:0;width:100%;height:100%;object-fit:contain;opacity:${Number(opacity)}`;
  $<HTMLElement>('stage').append(img);
}
