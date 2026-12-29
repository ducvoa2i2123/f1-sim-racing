import type { Telemetry } from '../session/session';

/** Compass bearings, clockwise from the top, in the gauge's own units. */
const SPEED = { radius: 116, from: 208, to: 512, zero: 225, top: 360 };
const THROTTLE = { radius: 86, from: 216, to: 403 };
const BRAKE = { radius: 86, from: 406, to: 504 };
const C = 132;

const spot = (radius: number, bearing: number) => {
  const a = (bearing * Math.PI) / 180;
  return `${(C + radius * Math.sin(a)).toFixed(2)} ${(C - radius * Math.cos(a)).toFixed(2)}`;
};
/** A length of 1 makes a dash as long as the share of the arc to fill. */
const arc = (radius: number, from: number, to: number, more = '') =>
  `<path pathLength="1" d="M${spot(radius, from)}A${radius} ${radius} 0 ${Math.abs(to - from) > 180 ? 1 : 0} ${to > from ? 1 : 0} ${spot(radius, to)}" ${more}/>`;
/** 270 degrees for 360 km/h. */
const bearingOf = (kmh: number) => SPEED.zero + kmh * 0.75;

const numbers = [0, 60, 120, 180, 240, 300, 360]
  .map((kmh) => `<text transform="translate(${spot(SPEED.radius, bearingOf(kmh))}) rotate(${bearingOf(kmh)})" y="4">${kmh}</text>`)
  .join('');

const PICTURE = `
<svg viewBox="0 0 264 250" aria-hidden="true">
  <defs>${arc(81, 225, 330, 'id="throttle-text"')}${arc(81, 45, 135, 'id="brake-text"')}</defs>
  <g class="ring outer">${arc(SPEED.radius, SPEED.from, SPEED.to)}</g>
  <g class="ring inner">${arc(THROTTLE.radius, THROTTLE.from, THROTTLE.to)}${arc(BRAKE.radius, BRAKE.from, BRAKE.to)}</g>
  <g class="fill">
    ${arc(SPEED.radius, SPEED.from, SPEED.to, 'class="outer speed-fill"')}
    ${arc(THROTTLE.radius, THROTTLE.from, THROTTLE.to, 'class="inner throttle-fill"')}
    ${arc(BRAKE.radius, BRAKE.to, BRAKE.from, 'class="inner brake-fill"')}
  </g>
  <g class="numbers">${numbers}</g>
  <g class="names">
    <text><textPath href="#throttle-text" startOffset="43%">THROTTLE</textPath></text>
    <text><textPath href="#brake-text" startOffset="50%">BRAKE</textPath></text>
  </g>
</svg>`;

/** The round dial. Its arcs move every frame, and its figures often enough to read. */
export class Gauge {
  private arcs: { path: SVGPathElement; shown: number }[];
  private speed: (text: string) => void;
  private rpm: (text: string) => void;
  private gear: (text: string) => void;
  private straight: HTMLElement;
  private overtake: HTMLElement;
  private lit = '';
  private wait = 0;

  constructor(host: HTMLElement) {
    host.innerHTML = `${PICTURE}
      <p class="speed"><b></b><span>km/h</span></p>
      <p class="rpm"><b></b><span>rpm</span></p>
      <p class="modes"><span class="straight">Straight</span> <span class="overtake">Overtake</span></p>
      <p class="gear"><span>Gear</span><b></b></p>`;
    const find = <T extends Element>(name: string) => host.querySelector<T>(name)!;
    this.arcs = ['.speed-fill', '.throttle-fill', '.brake-fill'].map((name) => ({ path: find<SVGPathElement>(name), shown: -1 }));
    this.speed = figures(find('.speed b'), 3);
    this.rpm = figures(find('.rpm b'), 5);
    this.gear = figures(find('.gear b'), 1);
    this.straight = find('.straight');
    this.overtake = find('.overtake');
  }

  draw(car: Telemetry, seconds: number) {
    const kmh = car.speed * 3.6;
    const lit = (bearingOf(Math.min(SPEED.top, kmh)) - SPEED.from) / (SPEED.to - SPEED.from);
    [lit, car.throttle, car.brake].forEach((share, i) => this.fill(this.arcs[i], share));
    const modes = `${car.open} ${car.overtake}`;
    if (modes !== this.lit) {
      this.lit = modes;
      this.straight.classList.toggle('on', car.open);
      this.overtake.classList.toggle('on', car.overtake === 'on');
      this.overtake.classList.toggle('ready', car.overtake === 'ready');
    }
    // Figures that change 60 times a second are a blur, so change them 15 times. A step of 0 is a jump, so show it at once.
    this.wait -= seconds;
    if (this.wait > 0 && seconds) return;
    this.wait = 1 / 15;
    this.speed(String(Math.round(kmh)));
    this.rpm(String(Math.round(car.rpm / 10) * 10));
    this.gear(String(car.gear));
  }

  private fill(arc: { path: SVGPathElement; shown: number }, share: number) {
    const next = Math.round(share * 1000) / 1000;
    if (next === arc.shown) return;
    arc.shown = next;
    arc.path.style.strokeDasharray = `${next} 2`;
  }
}

/** Shows a number in `slots` equal boxes, so its digits stay put in a font where some are wider than others. */
export function figures(host: Element, slots: number) {
  const boxes = Array.from({ length: slots }, () => document.createElement('i'));
  host.append(...boxes);
  let shown = '';
  return (text: string) => {
    if (text === shown) return;
    shown = text;
    const padded = text.padStart(slots, ' ');
    boxes.forEach((box, i) => {
      if (box.textContent !== padded[i].trim()) box.textContent = padded[i].trim();
    });
  };
}
