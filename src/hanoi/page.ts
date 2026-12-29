import { DRIVERS, type Driver } from '../session/driver';
import { Session } from '../session/session';
import { createSound } from '../sound/sound';
import { loadCircuit } from '../track/circuit';
import { createTracker } from '../tracker/tracker';
import { createStops } from './stops';
import { createUsage } from './usage';
import { createWorld, type World } from './world';

const page = document.getElementById('race')!;
const button = (name: string) => page.querySelector<HTMLButtonElement>(`[data-do="${name}"]`)!;

/** Opens the race at a circuit, or changes the driver to follow. The car carries on from where it was. */
export const showRace = (() => {
  let opened: Promise<{ seat(driver: Driver): Promise<void> }> | null = null;
  let where = '';
  // Changes take turns, so after several quick clicks the last one wins.
  let queue: Promise<unknown> = Promise.resolve();
  return (circuit: string, driver: Driver) => {
    // A circuit fills most of the graphics card's memory, and a new page is the sure way to get it back.
    if (opened && circuit !== where) return location.reload();
    where = circuit;
    opened ??= open(circuit, driver);
    const seated = queue.then(async () => (await opened!).seat(driver));
    queue = seated.catch(() => {});
    return seated;
  };
})();

async function open(id: string, first: Driver) {
  const status = page.querySelector<HTMLElement>('.status')!;
  const circuit = await loadCircuit(id).catch((error) => {
    status.textContent = 'This circuit did not load. Reload the page to try again.';
    throw error;
  });
  const { entry } = circuit;
  page.setAttribute('aria-label', `The race at ${entry.place}`);
  status.textContent = `Building ${entry.name}…`;
  const session = new Session(circuit, DRIVERS.map((d) => d.id), first.id);
  const [worldHost, mapHost] = [page.querySelector<HTMLElement>('.world')!, page.querySelector<HTMLElement>('.map')!];
  // The clock starts, and the view appears, once there is a painted car to look at.
  session.running = false;
  const tracker = createTracker(mapHost, session, circuit);
  let world: World | null = null;
  try {
    world = await createWorld(worldHost, session, circuit);
  } catch (error) {
    console.error(error);
    status.textContent = 'The 3D view needs WebGL 2. The map still works.';
  }

  const pause = button('pause');
  const setRunning = (running: boolean) => {
    session.running = running;
    pause.textContent = running ? 'Pause' : 'Resume';
    if (!running) sound.rest();
  };
  pause.addEventListener('click', () => setRunning(!session.running));
  button('restart').addEventListener('click', () => {
    session.restart();
    setRunning(true);
  });
  const swap = button('swap');
  const setLarge = (map: boolean) => {
    page.classList.toggle('map-first', map);
    swap.textContent = map ? 'Car' : 'Map';
    swap.title = map ? 'Show the car' : 'Show the map';
    tracker.setLarge(map);
    clear();
  };
  /** Moves the car, or the circuit, out from under an open list. */
  const clear = () => {
    const list = page.querySelector<HTMLElement>('.panel:not([hidden])');
    world?.crowd(list !== null && !page.classList.contains('map-first'));
    tracker.cover(window.innerWidth >= 1000 ? list : null);
  };
  swap.addEventListener('click', () => setLarge(!page.classList.contains('map-first')));
  setLarge(!world);

  const stops = createStops(page, session, id, () => {
    if (page.classList.contains('map-first')) setLarge(false);
    world?.look('pits');
  });
  const usage = createUsage(page, session);
  // Works out the lap times of all the tyres now, so that nothing stops for it once the race is on.
  session.gaps(0);
  const sound = createSound(page, session, button('sound'), world);
  // They share a place on the page, so opening one shuts the others.
  const panels = [{ panel: stops, opener: button('stops') }, { panel: usage, opener: button('tyres') }, { panel: sound, opener: button('sound') }];
  const show = (wanted: (typeof panels)[number]['panel'] | null) => {
    for (const { panel, opener } of panels) {
      panel.setOpen(panel === wanted);
      opener.setAttribute('aria-pressed', String(panel === wanted));
    }
    clear();
  };
  for (const { panel, opener } of panels) opener.addEventListener('click', () => show(panel.open ? null : panel));
  // Open from the start where there is room for it beside the car.
  show(window.innerWidth >= 1100 ? usage : null);

  let before = performance.now();
  const draw = (seconds: number) => {
    session.advance(seconds);
    world?.draw(seconds);
    tracker.draw(seconds);
    stops.draw();
    usage.draw();
    sound.draw(seconds);
  };
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const seconds = Math.min(0.1, (now - before) / 1000);
    before = now;
    if (page.hidden) sound.rest();
    else draw(seconds);
  };
  requestAnimationFrame(frame);

  if (import.meta.env.DEV) {
    // For checks in the console. `run(20)` plays 20 seconds at once, and `jump(3400)` moves the car along the lap.
    const run = (seconds: number) => {
      for (let t = 0; t < seconds; t += 1 / 60) session.advance(1 / 60);
      draw(0);
    };
    const jump = (distance: number) => {
      session.jump(distance);
      draw(0);
    };
    Object.assign(window, { race: { circuit, session, world, tracker, sound, draw, run, jump } });
  }

  let started = false;
  return {
    async seat(driver: Driver) {
      try {
        await world?.setDriver(driver);
      } catch (error) {
        console.error(error);
        status.textContent = `The ${driver.team.name} livery did not load. Reload the page to try again.`;
        return;
      }
      session.change(driver.id);
      tracker.setDriver(driver);
      if (started) return;
      started = true;
      page.classList.remove('loading');
      if (world) status.textContent = '';
      setRunning(true);
    },
  };
}
