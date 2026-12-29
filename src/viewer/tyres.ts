import * as THREE from 'three';
import { TYRE_RADIUS } from '../car/parts/wheels';
import { COMPOUNDS, LEVEL_NAMES, LEVEL_WORDS, type Compound } from '../tyres/compounds';
import { buildTyre, wearTyre } from '../tyres/tyre';
import { createUsage } from './usage';

const FRONT = 50;
/** Width of each picture for a height of one. */
const ASPECT = 0.98;

let started = false;

export function showTyres() {
  if (started) return;
  started = true;
  const status = document.getElementById('tyre-status')!;
  const list = document.getElementById('tyre-list')!;
  const views = COMPOUNDS.map((c) => addEntry(list, c));
  // Let the text and the "Building" message paint first.
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        start(views);
        status.textContent = '';
      } catch (error) {
        console.error(error);
        status.textContent = 'The tyre pictures need WebGL 2. Turn on hardware acceleration in your browser, then reload the page.';
      }
    }),
  );
}

function addEntry(list: HTMLElement, c: Compound) {
  const item = document.createElement('li');
  const picture = document.createElement('canvas');
  picture.setAttribute('role', 'img');
  picture.setAttribute('aria-label', `${c.name} tyre. ${c.use}.`);
  const name = document.createElement('h2');
  name.textContent = c.name;
  name.style.setProperty('--compound', c.colour);
  const use = document.createElement('p');
  use.className = 'use';
  use.textContent = c.use;
  const summary = document.createElement('p');
  summary.className = 'summary';
  summary.textContent = c.summary;
  const levels = document.createElement('dl');
  for (const [key, label] of Object.entries(LEVEL_NAMES)) {
    const level = c.levels[key as keyof Compound['levels']];
    const row = document.createElement('div');
    const dt = document.createElement('dt');
    dt.textContent = label;
    const dd = document.createElement('dd');
    dd.textContent = LEVEL_WORDS[level];
    const meter = document.createElement('span');
    meter.className = 'meter';
    meter.setAttribute('aria-hidden', 'true');
    for (let i = 1; i <= 5; i++) {
      const step = document.createElement('i');
      if (i <= level) step.className = 'on';
      meter.append(step);
    }
    row.append(dt, dd, meter);
    levels.append(row);
  }
  const live = document.createElement('div');
  item.append(picture, name, use, live, summary, levels);
  list.append(item);
  return { compound: c, picture, live, context: picture.getContext('2d')! };
}

/** Soft overhead light on the tread, with narrow strips for the gloss of the wheel. */
function lighting(renderer: THREE.WebGLRenderer) {
  const scene = new THREE.Scene();
  const add = (w: number, h: number, power: number, at: [number, number, number], tint = 0xffffff) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  scene.add(new THREE.Mesh(new THREE.SphereGeometry(20, 24, 12), new THREE.MeshBasicMaterial({ color: 0x3a3e46, side: THREE.BackSide })));
  add(9, 7, 23, [-5, 8, 4], 0xf4f7ff);
  add(1.2, 7, 12, [9, 3, -5]);
  add(3.4, 7, 3.6, [7, 3, 8]);
  add(6, 0.8, 3, [7, -4, 1], 0xdfe8ff);
  add(2, 6, 2.2, [-7, 1, -7], 0xdfe8ff);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const texture = pmrem.fromScene(scene, 0.02).texture;
  pmrem.dispose();
  scene.traverse((o) => {
    if (!(o instanceof THREE.Mesh)) return;
    o.geometry.dispose();
    o.material.dispose();
  });
  return texture;
}

/** A pool of light on the ground, and the dark patch where the tyre touches it. */
function ground() {
  const disc = (size: [number, number], stops: [number, string][], y: number) => {
    const c = document.createElement('canvas');
    c.width = c.height = 256;
    const g = c.getContext('2d')!;
    const fade = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    for (const [at, colour] of stops) fade.addColorStop(at, colour);
    g.fillStyle = fade;
    g.fillRect(0, 0, 256, 256);
    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const m = new THREE.Mesh(new THREE.PlaneGeometry(...size), new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }));
    m.rotation.x = -Math.PI / 2;
    m.position.y = y;
    return m;
  };
  const group = new THREE.Group();
  const pool = disc([1.02, 0.86], [[0, 'rgba(120,127,140,.8)'], [0.5, 'rgba(84,90,102,.42)'], [1, 'rgba(40,44,52,0)']], -TYRE_RADIUS - 0.001);
  const shadow = disc([0.62, 0.5], [[0, 'rgba(0,0,0,1)'], [0.45, 'rgba(0,0,0,.8)'], [1, 'rgba(0,0,0,0)']], -TYRE_RADIUS);
  pool.renderOrder = -2;
  shadow.renderOrder = -1;
  group.add(pool, shadow);
  return group;
}

function start(views: ReturnType<typeof addEntry>[]) {
  // One hidden renderer draws the tyres side by side, and each is copied to its own picture. A picture at a time would take far longer.
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  scene.environment = lighting(renderer);
  const sun = new THREE.DirectionalLight(0xfff4e6, 1.9);
  sun.position.set(-2, 5, 3.5);
  const tyres = views.map(({ compound }) => buildTyre(compound));
  const turntable = new THREE.Group();
  turntable.add(...tyres, ground());
  scene.add(turntable, sun);

  const camera = new THREE.PerspectiveCamera(22, ASPECT, 0.1, 20);
  camera.position.set(0, 0.95, 2.35);
  camera.lookAt(0, -0.02, 0);

  const slider = document.querySelector<HTMLInputElement>('#turn input')!;
  slider.value = '0';
  let angle = 0;

  let queued = false;
  /** Which pictures are on screen. The rain tyres take a while to draw, so the others wait until they are. */
  const seen = new Set<Element>();
  const watch = new IntersectionObserver((entries) => {
    for (const { target, isIntersecting } of entries) {
      if (isIntersecting) seen.add(target);
      else seen.delete(target);
    }
    redraw();
  });
  for (const { picture } of views) watch.observe(picture);
  const draw = () => {
    queued = false;
    // The tread faces left and the sidewall right, as in the photo.
    turntable.rotation.y = THREE.MathUtils.degToRad(angle - FRONT);
    const { width, height } = views[0].picture;
    const shown = views.map((view, i) => ({ ...view, i })).filter(({ picture }) => seen.has(picture));
    for (const { i } of shown) {
      tyres.forEach((t, k) => (t.visible = k === i));
      renderer.setViewport(i * width, 0, width, height);
      renderer.setScissor(i * width, 0, width, height);
      renderer.render(scene, camera);
    }
    for (const { context, i } of shown) {
      context.clearRect(0, 0, width, height);
      context.drawImage(renderer.domElement, i * width, 0, width, height, 0, 0, width, height);
    }
  };
  // For checks in the console.
  if (import.meta.env.DEV) Object.assign(window, { drawTyres: draw });
  const redraw = () => {
    if (!queued) requestAnimationFrame(draw);
    queued = true;
  };
  const resize = () => {
    const width = views[0].picture.clientWidth;
    if (!width) return;
    const ratio = Math.min(devicePixelRatio, 2);
    const [w, h] = [Math.round(width * ratio), Math.round((width / ASPECT) * ratio)];
    if (renderer.domElement.width === w * views.length && renderer.domElement.height === h) return;
    renderer.setSize(w * views.length, h, false);
    renderer.setScissorTest(true);
    for (const { picture } of views) {
      picture.width = w;
      picture.height = h;
    }
    draw();
  };
  new ResizeObserver(resize).observe(views[0].picture);

  const turnTo = (a: number) => {
    angle = THREE.MathUtils.euclideanModulo(a + 180, 360) - 180;
    slider.value = String(Math.round(angle));
    redraw();
  };
  slider.addEventListener('input', () => turnTo(Number(slider.value)));
  for (const { picture } of views) {
    picture.addEventListener('pointerdown', (e) => picture.setPointerCapture(e.pointerId));
    picture.addEventListener('pointermove', (e) => {
      if (picture.hasPointerCapture(e.pointerId)) turnTo(angle + (e.movementX / picture.clientWidth) * 150);
    });
  }
  resize();

  createUsage(document.getElementById('usage')!, views.map((v) => v.live), document.getElementById('usage-charts')!, (used, lap) => {
    tyres.forEach((tyre, i) => {
      wearTyre(tyre, used[i]);
      // Rolls a little with every lap, to show the tread all the way round.
      tyre.rotation.x = lap * 0.6;
    });
    redraw();
  });
}
