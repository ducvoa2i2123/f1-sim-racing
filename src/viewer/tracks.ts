import { CALENDAR, HOME, type Entry } from '../track/calendar';
import './tracks.css';

const list = document.getElementById('track-list')!;

/** The circuit's shape with north up, and a line across the road where laps start. */
function drawing({ outline }: Entry) {
  const [xs, ys] = [outline.map((p) => p[0]), outline.map((p) => p[1])];
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  // One scale for all of them, so that long circuits look long.
  const size = 2300;
  const [mx, my] = [(x0 + x1) / 2, (y0 + y1) / 2];
  const at = ([x, y]: number[]) => `${Math.round(x - mx)} ${Math.round(my - y)}`;
  const [p, q] = [outline[0], outline[1]];
  const long = Math.hypot(q[0] - p[0], q[1] - p[1]);
  const [ux, uy] = [(-(q[1] - p[1]) / long) * 75, ((q[0] - p[0]) / long) * 75];
  return `<svg viewBox="${-size / 2} ${-size / 2} ${size} ${size}" aria-hidden="true"><path class="road" d="M${outline.map(at).join('L')}Z"/><path class="line" d="M${at([p[0] - ux, p[1] - uy])}L${at([p[0] + ux, p[1] + uy])}"/></svg>`;
}

const card = (entry: Entry, i: number) => {
  const { id, name, place, country, length, turns } = entry;
  return `<li><a href="#${id}" data-id="${id}">${drawing(entry)}<h2><span>${id === HOME ? '' : i + 1}</span>${place}</h2><p>${name}${country === place ? '' : `, ${country}`}</p><p class="facts">${(length / 1000).toFixed(3)} km <span>${turns} turns</span></p></a></li>`;
};

/** Lists every circuit there is to race on. Choosing one opens the race there, with the same driver to follow. `current` is the one that is open now. */
export function showTracks(current: string, driver: string) {
  if (!list.childElementCount) {
    const [season, extra] = [CALENDAR.filter((c) => c.id !== HOME), CALENDAR.filter((c) => c.id === HOME)];
    list.innerHTML = `<h1>2026 season</h1><ol>${season.map(card).join('')}</ol><h1>Never raced</h1><ol>${extra.map(card).join('')}</ol>`;
  }
  for (const a of list.querySelectorAll('a')) {
    a.href = `#${a.dataset.id}/${driver}`;
    a.classList.toggle('open', a.dataset.id === current);
  }
}
