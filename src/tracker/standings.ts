import { DRIVERS, type Driver } from '../session/driver';
import type { Session } from '../session/session';

const entry = (circuit: string) => ({ id, code, name, team }: Driver) =>
  `<li data-id="${id}"><a href="#${circuit}/${id}" style="--team:${team.card[1]}" title="${name}, ${team.name}"><span></span><i></i>${code}<b></b></a></li>`;

/** The whole grid in race order, with the tyres each car is on. Each name is a link that follows that driver. */
export class Standings {
  private items: Map<string, HTMLElement>;
  private shown = '';

  /** `circuit` is the id that goes in the links. */
  constructor(private list: HTMLElement, private session: Session, circuit: string) {
    list.innerHTML = DRIVERS.map(entry(circuit)).join('');
    this.items = new Map([...list.querySelectorAll<HTMLElement>('li')].map((li) => [li.dataset.id!, li]));
  }

  draw() {
    const { list, items, session } = this;
    const { order } = session;
    const pits = new Set(session.field.filter((e) => e.car.pit).map((e) => e.id));
    const tyres = new Map(session.field.map((e) => [e.id, e.car.compound]));
    const key = `${session.driver} ${order.map((id) => id + tyres.get(id)!.id).join()} ${[...pits].join()}`;
    if (key === this.shown) return;
    this.shown = key;
    const focused = document.activeElement as HTMLElement | null;
    order.forEach((id, i) => {
      const item = items.get(id)!;
      const { name, team } = DRIVERS.find((d) => d.id === id)!;
      const link = item.firstElementChild!;
      link.querySelector('span')!.textContent = String(i + 1);
      item.classList.toggle('pit', pits.has(id));
      const compound = tyres.get(id)!;
      item.style.setProperty('--tyre', compound.colour);
      link.setAttribute('aria-label', `Position ${i + 1}, ${name}, ${team.name}, ${compound.name.toLowerCase()} tyres${pits.has(id) ? ', in the pits' : ''}`);
      if (id === session.driver) link.setAttribute('aria-current', 'true');
      else link.removeAttribute('aria-current');
      list.append(item);
    });
    // Moving a link in the list takes the keyboard off it.
    if (focused && list.contains(focused)) focused.focus({ preventScroll: true });
    this.reveal();
  }

  /** Scrolls the list, which runs across the top in narrow windows, to the driver on the track. */
  reveal() {
    const { list, items, session } = this;
    const item = items.get(session.driver)!;
    list.scrollTo({ left: item.offsetLeft - (list.clientWidth - item.clientWidth) / 2, top: item.offsetTop - (list.clientHeight - item.clientHeight) / 2 });
  }
}
