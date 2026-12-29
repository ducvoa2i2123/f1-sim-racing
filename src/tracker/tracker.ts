import '@fontsource/michroma/latin-400.css';
import '@fontsource/titillium-web/latin-400.css';
import '@fontsource/titillium-web/latin-600.css';
import '@fontsource/titillium-web/latin-700.css';
import './tracker.css';
import type { Driver } from '../session/driver';
import type { Session } from '../session/session';
import type { Circuit } from '../track/circuit';
import { Gauge } from './gauge';
import { listen } from './gestures';
import { CircuitMap, type Follow } from './map';
import type { Box } from './room';
import { Standings } from './standings';
import { Times } from './times';

/** The live map: the circuit, the car's dot, its telemetry, its times and where they put it on the grid. */
export interface Tracker {
  setDriver(driver: Driver): void;
  /** Large fills the window, with everything on show. Small sits in a corner of the 3D view. */
  setLarge(large: boolean): void;
  /** Fits the circuit round something of the page's own that lies over the map, or stops doing so. */
  cover(part: HTMLElement | null): void;
  /** Draws one frame. The page has already moved the session on by `seconds`. */
  draw(seconds: number): void;
}

const ICONS = {
  compass: '<circle class="dial" cx="24" cy="24" r="19"/><g class="needle"><path class="north" d="M24 9l7 15H17z"/><path class="south" d="M24 39l-7-15h14z"/></g>',
  reset: '<path d="M14 17a14.5 14.5 0 1 1-3.5 11M13 8v10h10"/>',
  follow: '<path d="M39 9L9 21l13 5 5 13z"/>',
  in: '<circle cx="21" cy="21" r="12"/><path d="M30 30l10 10M21 15.5v11M15.5 21h11"/>',
  out: '<circle cx="21" cy="21" r="12"/><path d="M30 30l10 10M15.5 21h11"/>',
};
const tool = (name: keyof typeof ICONS, label: string) =>
  `<button type="button" data-tool="${name}" aria-label="${label}" title="${label}"><svg viewBox="0 0 48 48" aria-hidden="true">${ICONS[name]}</svg></button>`;

/**
 * Parts marked `data-solid` cover the map, so the circuit is fitted round them. The three empty
 * ones stand for what the page itself puts on top: its links, its buttons and the 3D picture.
 */
const PAGE = `
  <div class="field"></div>
  <i class="keep links" data-solid></i><i class="keep actions" data-solid></i><i class="keep picture" data-solid></i>
  <section class="side" aria-label="Car" data-solid>
    <div class="cars" role="navigation" aria-label="Positions. Choose a driver" data-solid><h2>Position</h2><ol></ol></div>
    <div class="telemetry" data-solid>
      <header><i></i><h2></h2><p></p></header>
      <p class="lap"><span></span> <b></b></p>
      <div class="gauge"></div>
      <dl class="times"></dl>
      <p class="news" role="status"></p>
    </div>
  </section>
  <div class="tools left" data-solid>${tool('compass', '')}${tool('reset', 'Show the whole circuit')}</div>
  <div class="tools right" data-solid>${tool('follow', '')}${tool('in', 'Zoom in')}${tool('out', 'Zoom out')}</div>
  <footer data-solid>
    <p class="key"><span class="fastest">Fastest of all</span><span class="best">Personal best</span><span class="slower">Slower</span><span class="line">Overtake line</span></p>
    <p class="credit">Map data © OpenStreetMap contributors</p>
  </footer>`;

const FOLLOW_LABELS: Record<Follow, string> = { off: 'Follow the car', on: 'Turn the map with the car', turn: 'Stop following the car' };

/** Fills `host`, and keeps up with changes to its size. */
export function createTracker(host: HTMLElement, session: Session, circuit: Circuit): Tracker {
  const root = document.createElement('div');
  root.className = 'tracker';
  root.innerHTML = PAGE;
  host.append(root);
  const find = <T extends Element = HTMLElement>(name: string) => root.querySelector<T>(name)!;
  const field = find('.field');
  const map = new CircuitMap(field, session, circuit);
  const gauge = new Gauge(find('.gauge'));
  const times = new Times(find('.telemetry'), session);
  const standings = new Standings(find('.cars ol'), session, circuit.id);
  const needle = find<SVGElement>('.needle');
  let large = false;
  let turn = NaN;
  let cover: HTMLElement | null = null;

  const measure = () => {
    const all = root.getBoundingClientRect();
    const blocks = [...root.querySelectorAll('[data-solid]'), ...(cover ? [cover] : [])]
      .map((part) => part.getBoundingClientRect())
      .filter((b) => b.width && b.height)
      .map((b): Box => ({ left: b.left - all.left, top: b.top - all.top, right: b.right - all.left, bottom: b.bottom - all.top }));
    map.resize({ width: all.width, height: all.height, blocks, large });
  };
  new ResizeObserver(measure).observe(root);

  const button = (name: keyof typeof ICONS) => find<HTMLButtonElement>(`[data-tool="${name}"]`);
  const name = (part: HTMLElement, label: string) => {
    part.setAttribute('aria-label', label);
    part.title = label;
  };
  button('compass').addEventListener('click', () => map.compass());
  button('reset').addEventListener('click', () => map.reset());
  button('follow').addEventListener('click', () => map.nextFollow());
  button('in').addEventListener('click', () => map.zoom(1.5, true));
  button('out').addEventListener('click', () => map.zoom(1 / 1.5, true));
  map.onChange = () => {
    name(button('compass'), map.northUp ? 'Tilt the map' : 'Put north at the top');
    name(button('follow'), FOLLOW_LABELS[map.follow]);
    button('follow').dataset.state = map.follow;
  };
  listen(map, circuit.id);

  const setLarge = (next: boolean) => {
    large = next;
    root.classList.toggle('large', large);
    root.classList.toggle('small', !large);
    if (large) {
      field.tabIndex = 0;
      field.setAttribute('role', 'application');
      field.setAttribute('aria-label', `Map of the circuit at ${circuit.entry.place}. Arrow keys move it, plus and minus zoom, and 0 shows the whole circuit.`);
    } else {
      for (const attribute of ['tabindex', 'role', 'aria-label']) field.removeAttribute(attribute);
    }
    measure();
    standings.reveal();
  };
  setLarge(false);

  const tracker: Tracker = {
    setLarge,
    cover(part) {
      cover = part;
      measure();
    },
    setDriver({ name: full, code, team }) {
      root.style.setProperty('--team', team.card[1]);
      find('header h2').textContent = code;
      find('header p').innerHTML = `<b>${full}</b> ${team.name}`;
      map.setCar(code);
    },
    draw(seconds) {
      map.draw(seconds);
      gauge.draw(session.car, seconds);
      times.draw();
      standings.draw();
      const next = map.camera.lens.view.turn;
      if (next !== turn) needle.style.transform = `rotate(${(turn = next)}rad)`;
    },
  };
  // For checks in the console, through `race.tracker.map`.
  return import.meta.env.DEV ? Object.assign(tracker, { map }) : tracker;
}
