import '@fontsource/barlow/400.css';
import '@fontsource/barlow/500.css';
import './style.css';
// Loaded at once, unlike the page it belongs to, so its buttons never show without their styles.
import '../hanoi/page.css';
import { TEAMS } from '../livery/teams';
import { driverOf, findDriver } from '../session/driver';
import { findEntry, HOME } from '../track/calendar';
import { createCarView, type CarView } from './car-view';

const $ = <T extends Element>(id: string) => document.getElementById(id) as unknown as T;
const picker = $<HTMLSelectElement>('livery');
let car: CarView | null = null;
/** The driver to put on the track. The Race link in the menu carries on with the last one, or with the last team picked on the Car page. */
let chosen = driverOf(TEAMS[0]);
/** The circuit that the Race link goes to. */
let circuit = HOME;

picker.append(new Option('See-through', ''), ...TEAMS.map((t) => new Option(t.name, t.id)));
picker.addEventListener('change', () => (location.hash = picker.value ? `car/${picker.value}` : 'car'));

const PAGES = {
  car: { main: 'stage', title: 'F1 car' },
  race: { main: 'race', title: 'F1 race' },
  tracks: { main: 'tracks', title: 'F1 tracks' },
  tyres: { main: 'tyres', title: 'F1 tyres' },
  teams: { main: 'teams', title: 'F1 teams' },
} as const;

/** `#car`, `#car/ferrari`, `#tracks`, `#tyres`, `#teams`, or a race: `#monaco`, `#monaco/ham` or `#monaco/ferrari`. */
function route() {
  const [name, id] = location.hash.slice(1).split('/');
  const entry = findEntry(name);
  const page = entry ? 'race' : name in PAGES && name !== 'race' ? (name as keyof typeof PAGES) : 'car';
  if (entry) circuit = entry.id;
  for (const [key, { main }] of Object.entries(PAGES)) $<HTMLElement>(main).hidden = key !== page;
  for (const a of document.querySelectorAll<HTMLAnchorElement>('nav a')) {
    if (a.dataset.page === 'race') a.href = `#${circuit}`;
    if ((a.dataset.page ?? a.getAttribute('href')!.slice(1)) === page) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
  const team = page === 'car' ? (TEAMS.find((t) => t.id === id) ?? null) : null;
  if (page === 'race') chosen = findDriver(id) ?? chosen;
  else if (team && team !== chosen.team) chosen = driverOf(team);
  document.title = team ? `${team.name} F1 car` : entry ? `F1 at ${entry.place}` : PAGES[page].title;

  if (page === 'tyres') void import('./tyres').then((m) => m.showTyres());
  if (page === 'tracks') void import('./tracks').then((m) => m.showTracks(circuit, chosen.id));
  if (page === 'race') void import('../hanoi/page').then((m) => m.showRace(circuit, chosen));
  if ((page === 'car' || page === 'teams') && !car) startCar();
  if (!car) return;
  if (page === 'teams') void import('./teams').then((m) => m.showTeams(car!));
  if (page === 'car') {
    picker.value = team?.id ?? '';
    car.shown();
    void car.setLivery(team);
  }
}

let starting = false;
/** Builds the car for the Car and Teams pages, the first time one of them is open. */
function startCar() {
  if (starting) return;
  starting = true;
  // Let the "Building" message paint first.
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        car = createCarView();
        route();
      } catch (error) {
        console.error(error);
        $<HTMLElement>('status').textContent = 'This model needs WebGL 2. Turn on hardware acceleration in your browser, then reload the page.';
      }
    }),
  );
}
window.addEventListener('hashchange', route);
route();
