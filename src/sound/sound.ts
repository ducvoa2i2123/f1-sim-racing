import { findDriver } from '../session/driver';
import type { Session } from '../session/session';
import type { World } from '../hanoi/world';
import { createEars, VOICES, type Ear } from './ears';
import { createEngineer, linesOf, type Call } from './engineer';
import worklet from './engine.worklet.ts?worker&url';
import { createRadio, lengthOf, type Radio } from './radio';
import './sound.css';

export interface Sound {
  setOpen(open: boolean): void;
  readonly open: boolean;
  /** Call once a frame while the race is on the screen. */
  draw(seconds: number): void;
  /** Call when it is not, to go quiet. */
  rest(): void;
}

interface Settings {
  on: boolean;
  /** 0 to 100. */
  engines: number;
  engineer: number;
}
const KEPT = 'race-sound';
function recall(): Settings {
  const usual = { on: true, engines: 70, engineer: 80 };
  try {
    return { ...usual, ...JSON.parse(localStorage.getItem(KEPT) ?? '{}') };
  } catch {
    return usual;
  }
}

/** How far the engines drop while the engineer talks. */
const DUCK = 0.4;
/** Twice as far along the slider sounds about twice as loud. */
const gainOf = (level: number) => (level / 100) ** 1.7;

/** Everything between the engines and the loudspeakers. */
async function connect(context: AudioContext) {
  await context.audioWorklet.addModule(worklet);
  const engines = new AudioWorkletNode(context, 'engines', { numberOfInputs: 0, numberOfOutputs: 2, outputChannelCount: [2, 1], processorOptions: { voices: VOICES } });
  const [cars, talk, duck, master] = [0, 1, 2, 3].map(() => new GainNode(context));
  master.gain.value = 0;
  // Walls and stands on both sides send some of it back.
  const { sampleRate } = context;
  const walls = context.createBuffer(2, sampleRate, sampleRate);
  for (const side of [0, 1]) {
    const echo = walls.getChannelData(side);
    let dull = 0;
    for (let i = Math.round(sampleRate * 0.015); i < echo.length; i++) {
      const t = i / sampleRate;
      dull += (Math.random() * 2 - 1 - dull) * (0.75 * Math.exp(-t * 3) + 0.06);
      echo[i] = dull * Math.exp(-t / 0.17);
    }
    for (const [ms, loud] of side ? [[29, 0.9], [47, 0.6], [83, 0.35]] : [[24, 0.9], [53, 0.6], [76, 0.35]]) echo[Math.round((sampleRate * ms) / 1000)] += loud * 3;
  }
  engines.connect(cars, 0);
  engines.connect(new ConvolverNode(context, { buffer: walls }), 1).connect(cars);
  cars.connect(duck).connect(master);
  talk.connect(master);
  // Many cars at once would be far too loud, so this holds them down.
  const limit = new DynamicsCompressorNode(context, { threshold: -10, knee: 8, ratio: 12, attack: 0.002, release: 0.14 });
  master.connect(limit).connect(context.destination);
  return { engines, cars, talk, duck, master, end: limit, radio: createRadio(context, talk) };
}

/**
 * The sound of the race: the engines from where the camera is, and the engineer of the driver
 * being followed. Browsers only allow sound once the page has been clicked or a key pressed, so
 * it starts then. What the engineer says is written on the page too, with or without sound.
 */
export function createSound(page: HTMLElement, session: Session, opener: HTMLButtonElement, world: World | null): Sound {
  const settings = recall();
  const hear = createEars(session);
  const engineer = createEngineer(session);

  const panel = document.createElement('section');
  panel.className = 'panel sound';
  panel.setAttribute('aria-label', 'Sound');
  panel.hidden = true;
  const slider = (name: 'engines' | 'engineer', words: string) => `<label>${words} <input type="range" name="${name}" min="0" max="100" value="${settings[name]}" /></label>`;
  panel.innerHTML = `
    <header><h2>Sound</h2><button type="button"></button></header>
    ${slider('engines', 'Engines')}${slider('engineer', 'Race engineer')}
    <p class="hint">Press M to turn all sound on or off.</p>`;
  const caption = document.createElement('p');
  caption.className = 'radio';
  caption.setAttribute('role', 'status');
  caption.hidden = true;
  page.append(panel, caption);
  const power = panel.querySelector('button')!;
  const hint = panel.querySelector('.hint')!;

  let context: AudioContext | null = null;
  let graph: Awaited<ReturnType<typeof connect>> | null = null;
  let awake = false;
  let sleeping: ReturnType<typeof setTimeout> | undefined;

  const level = (node: GainNode, to: number, seconds = 0.03) => node.gain.setTargetAtTime(to, context!.currentTime, seconds);
  /** Fades everything in or out. When it is out, the sound thread stops working, and the engineer stops mid-word until it is back. */
  const wake = (on: boolean) => {
    if (!context || !graph || on === awake) return;
    awake = on;
    clearTimeout(sleeping);
    if (on) void context.resume();
    level(graph.master, on ? 1 : 0, 0.02);
    if (!on) sleeping = setTimeout(() => void context!.suspend(), 120);
  };
  const apply = () => {
    power.textContent = settings.on ? 'On' : 'Off';
    power.setAttribute('aria-pressed', String(settings.on));
    power.setAttribute('aria-label', 'Sound');
    opener.classList.toggle('off', !settings.on);
    if (graph) {
      level(graph.cars, gainOf(settings.engines));
      level(graph.talk, gainOf(settings.engineer));
    }
    if (!settings.on) wake(false);
  };
  const change = (to: Partial<Settings>) => {
    Object.assign(settings, to);
    try {
      localStorage.setItem(KEPT, JSON.stringify(settings));
    } catch {
      // Private windows may not allow it. The choice still holds until the page closes.
    }
    apply();
    if (settings.on) void start();
  };

  const start = async () => {
    if (context || !settings.on) return;
    if (!window.AudioWorkletNode || !window.isSecureContext) {
      hint.textContent = 'This browser only plays sound here over https or on localhost.';
      return;
    }
    context = new AudioContext({ sampleRate: 48_000, latencyHint: 'interactive' });
    try {
      const made = await connect(context);
      await made.radio.load(session.driver);
      graph = made;
      apply();
    } catch (error) {
      console.error(error);
      hint.textContent = 'The sound did not load. Reload the page to try again.';
    }
  };
  // Coming here by a link counts as a click, so then it can start at once.
  const gestures = ['pointerdown', 'keydown'] as const;
  if (navigator.userActivation?.hasBeenActive) void start();
  for (const g of gestures) {
    window.addEventListener(g, () => {
      void start();
      // The browser may have held it back until now.
      if (awake && context?.state === 'suspended') void context.resume();
    });
  }

  power.addEventListener('click', () => change({ on: !settings.on }));
  for (const input of panel.querySelectorAll('input')) input.addEventListener('input', () => change({ [input.name]: Number(input.value) }));
  window.addEventListener('keydown', (event) => {
    const typing = event.target instanceof HTMLElement && event.target.matches('select, input:not([type=range]):not([type=radio]), textarea');
    if (event.key.toLowerCase() !== 'm' || event.repeat || event.ctrlKey || event.metaKey || event.altKey || typing || page.hidden) return;
    change({ on: !settings.on });
  });
  document.addEventListener('visibilitychange', () => document.hidden && wake(false));

  // The engineer.
  let queue: Call[] = [];
  let left = 0;
  let loaded = session.driver;
  let clock = 0;
  let ducked = false;
  const speak = (radio: Radio | null, call: Call) => {
    const lines = linesOf(call);
    left = lengthOf(lines);
    radio?.say(call.driver, lines);
    const { code, team } = findDriver(call.driver)!;
    caption.style.setProperty('--team', team.card[1]);
    caption.innerHTML = `<b>${code}</b><span>Race engineer</span><i aria-hidden="true"></i><q>${lines.map((l) => l.words).join(' ')}</q>`;
    caption.hidden = false;
  };
  const talk = (seconds: number) => {
    const call = engineer();
    if (call?.urgent) queue = [];
    if (call) queue.push(call);
    left -= seconds;
    // Another driver's radio, or a new race: what was being said no longer matters.
    if (session.driver !== loaded || session.time < clock) {
      loaded = session.driver;
      queue = [];
      if (left > 0) left = 0;
      graph?.radio.stop();
      void graph?.radio.load(loaded);
    }
    clock = session.time;
    if (queue.length && (left <= 0 || queue[0].urgent)) speak(graph && awake ? graph.radio : null, queue.shift()!);
    else if (left <= -0.9) caption.hidden = true;
    const quiet = left > 0 && settings.engineer > 0;
    if (graph && quiet !== ducked) {
      ducked = quiet;
      level(graph.duck, quiet ? DUCK : 1, quiet ? 0.04 : 0.15);
    }
  };

  /** Where the camera is. Without the 3D view, right behind the car. */
  const ear = (): Ear => {
    if (world) {
      const e = world.camera.matrixWorld.elements;
      const flat = Math.hypot(e[0], e[2]) || 1;
      return { x: e[12], y: e[13], z: e[14], right: { x: e[0] / flat, z: e[2] / flat }, view: world.view };
    }
    const { x, z, heading } = session.car;
    return { x: x - Math.sin(heading) * 6.4, y: 1.7, z: z - Math.cos(heading) * 6.4, right: { x: -Math.cos(heading), z: Math.sin(heading) }, view: 'chase' };
  };

  apply();
  const sound: Sound = {
    get open() {
      return !panel.hidden;
    },
    setOpen(open) {
      panel.hidden = !open;
    },
    draw(seconds) {
      if (!session.running || document.hidden) return wake(false);
      if (settings.on) wake(true);
      talk(seconds);
      if (graph && awake) graph.engines.port.postMessage(hear(ear()));
    },
    rest: () => wake(false),
  };
  if (import.meta.env.DEV) Object.assign(sound, { settings, ear, hear, state: () => ({ context, graph, awake, left, queue }) });
  return sound;
}
