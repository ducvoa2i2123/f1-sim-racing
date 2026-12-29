import { findDriver } from '../session/driver';
import type { Session } from '../session/session';
import { floatOf, stateOf } from '../session/tyres';
import type { Sky } from '../session/weather';
import { COMPOUNDS } from '../tyres/compounds';
import { STATES } from '../viewer/states';
import './usage.css';

export interface UsagePanel {
  setOpen(open: boolean): void;
  readonly open: boolean;
  /** Call once a frame. */
  draw(): void;
}

const SKIES: { id: Sky; name: string }[] = [{ id: 'dry', name: 'Dry' }, { id: 'light', name: 'Light rain' }, { id: 'heavy', name: 'Heavy rain' }];
const WHEELS = ['Front left', 'Front right', 'Rear left', 'Rear right'];
/** Seconds between new figures. Any quicker, and they are hard to read. */
const REFRESH = 0.2;

/**
 * The weather, and what every kind of tyre is doing in the race: which one is right for the road
 * as it is, how many cars are on each, and how the four on the car being followed are holding up.
 */
export function createUsage(page: HTMLElement, session: Session): UsagePanel {
  const panel = document.createElement('section');
  panel.className = 'panel usage';
  panel.setAttribute('aria-label', 'Tyres and weather');
  panel.hidden = true;
  panel.innerHTML = `
    <header><h2>Tyres</h2><fieldset><legend>Weather</legend>${SKIES.map((s) => `<label><input type="radio" name="sky" value="${s.id}"${s.id === session.weather.sky ? ' checked' : ''} />${s.name}</label>`).join('')}</fieldset></header>
    <p class="road" role="status"></p>
    <ul class="kinds">${COMPOUNDS.map((c) => `<li><button type="button"><i style="--tyre:${c.colour}"></i><b>${c.name}</b><span class="cars"></span><span class="gap"></span></button></li>`).join('')}</ul>
    <p class="hint"></p>
    <div class="mine"><h3></h3><p class="state"></p><ul>${WHEELS.map((w) => `<li aria-label="${w}"><b></b><span></span><i><i></i></i></li>`).join('')}</ul></div>`;
  page.append(panel);
  const find = <T extends HTMLElement>(selector: string) => panel.querySelector<T>(selector)!;
  const [road, hint, title, state] = [find('.road'), find('.hint'), find('h3'), find('.state')];
  for (const input of panel.querySelectorAll('input')) {
    input.addEventListener('change', () => {
      session.weather.sky = input.value as Sky;
      draw(true);
    });
  }
  const kinds = [...panel.querySelectorAll('.kinds button')].map((button, i) => {
    button.addEventListener('click', () => {
      session.callIn(COMPOUNDS[i]);
      draw(true);
    });
    return { button, cars: button.querySelector('.cars')!, gap: button.querySelector<HTMLElement>('.gap')! };
  });
  const wheels = [...panel.querySelectorAll('.mine li')].map((li) => ({ left: li.querySelector('b')!, heat: li.querySelector('span')!, bar: li.querySelector<HTMLElement>('i i')! }));

  /** The road in words: how much water, and which way it is going. */
  const describe = () => {
    const { water, rain } = session.weather;
    if (water < 0.005) return rain > 0.01 ? 'It is starting to rain.' : 'The road is dry.';
    const way = Math.abs(rain - water) < 0.04 ? 'steady' : rain > water ? 'and rising' : 'and drying';
    return `${water < 0.1 ? 'Under 0.1' : water.toFixed(1)} mm of water on the road, ${way}.`;
  };

  let shownAt = -Infinity;
  const draw = (now = false) => {
    if (panel.hidden || (!now && performance.now() - shownAt < REFRESH * 1000)) return;
    shownAt = performance.now();
    const { weather, tyres, visit, wish, field, driver, car } = session;
    const { water } = weather;
    const { code } = findDriver(driver)!;
    const gaps = session.gaps(water);
    road.textContent = describe();
    kinds.forEach(({ button, cars, gap }, i) => {
      const compound = COMPOUNDS[i];
      const on = field.filter((e) => e.car.compound === compound);
      cars.textContent = on.length ? `${on.length} ${on.length === 1 ? 'car' : 'cars'}` : '';
      gap.textContent = gaps[i] < 0.05 ? 'Quickest now' : `+${gaps[i].toFixed(1)} s a lap`;
      gap.classList.toggle('best', gaps[i] < 0.05);
      const asked = visit === 'asked' && wish === compound;
      button.setAttribute('aria-pressed', String(asked));
      button.toggleAttribute('disabled', visit === 'going');
      button.setAttribute('title', asked ? `Tell ${code} to stay out` : `Bring ${code} in for the ${compound.name.toLowerCase()}`);
    });
    const next = wish && visit === 'asked' ? `${code} comes in for the ${wish.name.toLowerCase()} at the end of this lap.` : visit === 'going' ? `${code} is coming in.` : visit === 'asked' ? `${code} comes in at the end of this lap.` : `Choose a tyre to bring ${code} in for it.`;
    if (hint.textContent !== next) hint.textContent = next;
    title.textContent = `${code}: ${tyres.compound.name.toLowerCase()}, ${car.age === 1 ? '1 lap' : `${car.age} laps`} old`;
    const { words, mood } = STATES[stateOf(tyres, water)];
    const float = floatOf(tyres, water) * 3.6;
    state.textContent = mood === 'bad' && float < 200 ? `${words} above ${Math.round(float / 10) * 10} km/h` : words;
    state.dataset.mood = mood;
    wheels.forEach(({ left, heat, bar }, i) => {
      const share = 1 - tyres.wear[i];
      left.textContent = `${Math.round(share * 100)}%`;
      heat.textContent = `${Math.round(tyres.temps[i])} °C`;
      bar.style.transform = `scaleX(${share})`;
    });
  };
  return {
    get open() {
      return !panel.hidden;
    },
    setOpen(open) {
      panel.hidden = !open;
      draw(true);
    },
    draw,
  };
}
