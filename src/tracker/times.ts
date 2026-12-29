import { DRIVERS } from '../session/driver';
import type { Holder, Mark, Session, Timed } from '../session/session';

/** 77.9041 as 1:17.904, or 36.022 when it is under a minute. */
export function clock(seconds: number, places = 3, minutes = seconds >= 60) {
  // Cut off, not rounded up: a clock never shows a time before it has passed.
  const parts = Math.floor(seconds * 10 ** places + 1e-6);
  const whole = parts / 10 ** places;
  if (!minutes) return whole.toFixed(places);
  return `${Math.floor(whole / 60)}:${(whole % 60).toFixed(places).padStart(places + 3, '0')}`;
}

/** How long a finished lap's sectors stay up, in seconds. */
const LINGER = 8;
const ROWS = ['Sector 1', 'Sector 2', 'Sector 3', 'Last lap', 'Best lap'];
/** For anyone who cannot tell the colours apart. */
const MEANING: Record<Mark, string> = { fastest: 'Fastest of all', best: 'Personal best', slower: 'Slower than this driver’s best' };
const NEWS: Record<Mark, string> = { fastest: ', the fastest of all', best: ', a personal best', slower: '' };

const code = (id: string) => DRIVERS.find((d) => d.id === id)?.code ?? '';

interface Row {
  own: HTMLElement;
  /** The quickest on the grid, and who set it. */
  grid: HTMLElement;
  shown: string;
  held: string;
}

/** The lap clock, and the list of sector and lap times beside the grid's fastest. */
export class Times {
  private lap: HTMLElement;
  private running: HTMLElement;
  private rows: Row[];
  private news: HTMLElement;
  private shownLap = -1;
  private shownClock = '';
  private last: { lap: number; driver: string; time: number; sectors: (Timed | null)[] } = { lap: 1, driver: '', time: 0, sectors: [] };
  private kept: { until: number; sectors: (Timed | null)[] } | null = null;

  constructor(host: HTMLElement, private session: Session) {
    const find = (name: string) => host.querySelector<HTMLElement>(name)!;
    this.lap = find('.lap span');
    this.running = find('.lap b');
    this.news = find('.news');
    const list = find('.times');
    list.innerHTML = `<div class="head" aria-hidden="true"><span>Time</span><span>Fastest</span></div>${ROWS.map((name) => `<div><dt>${name}</dt><dd class="own"></dd><dd class="grid"></dd></div>`).join('')}`;
    this.rows = [...list.querySelectorAll('div:not(.head)')].map((row) => ({ own: row.querySelector('.own')!, grid: row.querySelector('.grid')!, shown: '', held: '' }));
  }

  draw() {
    const { session, rows } = this;
    this.noticeLap();
    if (session.lap !== this.shownLap) this.lap.textContent = `Lap ${(this.shownLap = session.lap)}`;
    const now = clock(session.lapTime, 1, true);
    if (now !== this.shownClock) this.running.textContent = this.shownClock = now;

    const sectors = this.kept && session.time < this.kept.until && session.sectors[0] === null ? this.kept.sectors : session.sectors;
    sectors.forEach((timed, i) => {
      this.show(rows[i], timed);
      this.hold(rows[i], session.holder(i));
    });
    this.show(rows[3], session.lastLap);
    const lap = session.holder();
    this.show(rows[4], session.own.lap === Infinity ? null : { time: session.own.lap, mark: lap?.id === session.driver ? 'fastest' : 'best' });
    this.hold(rows[4], lap);
  }

  /** The session starts a new list of sectors the moment a lap ends, so keep showing the old one for a while. */
  private noticeLap() {
    const { session, last } = this;
    const { lastLap } = session;
    if (session.time < last.time || session.driver !== last.driver) this.kept = null;
    else if (session.lap === last.lap + 1 && lastLap) {
      this.kept = { until: session.time + LINGER, sectors: last.sectors };
      this.news.textContent = `Lap ${last.lap}: ${clock(lastLap.time)}${NEWS[lastLap.mark]}. Position ${session.order.indexOf(session.driver) + 1}.`;
    }
    last.lap = session.lap;
    last.driver = session.driver;
    last.time = session.time;
    last.sectors = session.sectors;
  }

  private show(row: Row, timed: Timed | null) {
    const shown = timed ? clock(timed.time) + timed.mark : '';
    if (row.shown === shown) return;
    row.shown = shown;
    row.own.textContent = timed ? clock(timed.time) : '';
    row.own.className = `own ${timed?.mark ?? ''}`;
    row.own.title = timed ? MEANING[timed.mark] : '';
  }

  private hold(row: Row, best: Holder | null) {
    const held = best ? `${clock(best.time)} <b>${code(best.id)}</b>` : '';
    if (row.held === held) return;
    row.held = held;
    row.grid.innerHTML = held;
    row.grid.title = best ? `Fastest of all: ${DRIVERS.find((d) => d.id === best.id)?.name}` : '';
  }
}
