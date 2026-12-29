import { TEAMS } from '../livery/teams';
import { DRIVERS, driverOf, findDriver } from '../session/driver';
import type { Stop } from '../session/pits';
import type { Session } from '../session/session';
import './stops.css';

export interface StopsPanel {
  setOpen(open: boolean): void;
  readonly open: boolean;
  /** Call once a frame. */
  draw(): void;
}

const SHORT: Record<string, string> = { redbull: 'Red Bull', racingbulls: 'Racing Bulls', haas: 'Haas', astonmartin: 'Aston Martin' };
const WHEELS = ['front left', 'front right', 'rear left', 'rear right'];
const code = (id: string | null) => findDriver(id ?? '')?.code ?? '';
const seconds = (n: number, places: number) => n.toFixed(places);

/**
 * A live list of every team's pit stops. Choosing a team shows its box and follows its car:
 * the one that is stopping, or the one in front in the race. `circuit` is the id that goes in the links.
 */
export function createStops(page: HTMLElement, session: Session, circuit: string, onPick: () => void): StopsPanel {
  const panel = document.createElement('section');
  panel.className = 'panel stops';
  panel.setAttribute('aria-label', 'Pit stops');
  panel.hidden = true;
  panel.innerHTML = `<header><h2>Pit stops</h2><button type="button"></button></header><ol>${session.stops.map((s) => {
    const { name, card } = TEAMS.find((t) => t.id === s.team)!;
    return `<li><a href="#${circuit}/${s.team}" style="--team:${card[1]}"><i></i><b>${SHORT[s.team] ?? name}</b><span class="now"></span><span class="time"></span></a></li>`;
  }).join('')}</ol>`;
  page.append(panel);
  const call = panel.querySelector('button')!;
  call.addEventListener('click', () => {
    session.callIn();
    draw();
  });
  const rows = [...panel.querySelectorAll('li')].map((li) => ({ li, link: li.querySelector('a')!, now: li.querySelector<HTMLElement>('.now')!, time: li.querySelector<HTMLElement>('.time')!, shown: '' }));
  rows.forEach(({ link }) => link.addEventListener('click', onPick));

  const tyre = (colour: string) => `<span class="tyre" style="--tyre:${colour}"></span>`;
  /** What a team is doing, in words and lights. */
  const news = (s: Readonly<Stop>): string => {
    const who = `<em>${code(s.driver)}</em>`;
    if (s.state === 'ready') return `${who} coming in ${tyre(s.fresh.colour)}`;
    if (s.state === 'held') return `${who} waiting for traffic`;
    if (s.state === 'away') return `${who} away on ${tyre(s.fresh.colour)}`;
    if (s.state === 'working') {
      // In steps, so the page is not rewritten for every frame.
      const done = Math.min(1, Math.round((s.time / s.plan!.total) * 25) / 25);
      const lights = s.plan!.corners.map((c, i) => `<span class="${s.time > c.tight ? 'tight' : s.time > c.on ? 'on' : s.time > c.off ? 'off' : ''}" title="${WHEELS[i]}"></span>`).join('');
      return `${who}<span class="wheels">${lights}</span><span class="bar" style="--done:${done}"><span></span></span>`;
    }
    return s.count ? `${s.count} ${s.count === 1 ? 'stop' : 'stops'}, ${who} ${tyre(s.fresh.colour)}` : 'No stops yet';
  };

  let button = '';
  const draw = () => {
    if (panel.hidden) return;
    const { visit } = session;
    const who = code(session.driver);
    const label = visit === 'going' ? `${who} is coming in` : visit === 'asked' ? `Cancel ${who}'s stop` : `Bring ${who} in`;
    if (label !== button) {
      call.textContent = button = label;
      call.disabled = visit === 'going';
      call.setAttribute('aria-pressed', String(visit === 'asked'));
    }
    const quickest = Math.min(...session.stops.map((s) => s.best));
    const order = session.order;
    session.stops.forEach((s, i) => {
      const row = rows[i];
      const words = news(s);
      const live = s.state === 'working' || s.state === 'held';
      const time = live ? `${seconds(s.time, 1)} s` : s.count ? `${seconds(s.state === 'away' ? s.time : s.best, 2)} s` : '';
      // The driver to follow: the one stopping, or whoever is ahead of the other.
      const pick = s.state !== 'idle' && s.driver ? s.driver : order.find((id) => findDriver(id)!.team.id === s.team) ?? driverOf(TEAMS[i]).id;
      const best = !live && s.count > 0 && (s.state === 'away' ? s.time : s.best) <= quickest;
      const key = `${s.state}|${words}|${time}|${pick}|${best}`;
      if (key === row.shown) return;
      row.shown = key;
      row.li.dataset.state = s.state;
      row.now.innerHTML = words;
      row.time.textContent = time;
      row.time.className = `time${live ? ' live' : ''}${best ? ' best' : ''}`;
      row.link.href = `#${circuit}/${pick}`;
      row.link.title = `Show the ${TEAMS[i].name} box and follow ${DRIVERS.find((d) => d.id === pick)!.name}`;
    });
  };
  return {
    get open() {
      return !panel.hidden;
    },
    setOpen(open) {
      panel.hidden = !open;
      draw();
    },
    draw,
  };
}
