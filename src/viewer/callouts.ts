import * as THREE from 'three';
import { CALLOUTS } from '../car';
import { REF_HEIGHT, REF_WIDTH } from '../car/frame';

const SVG = 'http://www.w3.org/2000/svg';

/** Height kept clear for the links at the top and the buttons at the bottom, in pixels. */
const LINKS = 64;
const CONTROLS = 124;

interface Item {
  id: string;
  anchor: THREE.Vector3;
  button: HTMLButtonElement;
  group: SVGGElement;
  line: SVGLineElement;
  dot: SVGCircleElement;
  /** Reference label centre and leader start, in picture pixels. */
  at: THREE.Vector2;
  lead: THREE.Vector2;
  above: boolean;
  width: number;
}

/**
 * Red leader lines and names. From the reference camera, every label sits where
 * it does in the picture. As the car turns, labels slide to rows above and below
 * it, sorted by position, so the lines do not cross.
 */
export class Callouts {
  private items: Item[];
  private fontSize = 20;

  constructor(svg: SVGSVGElement, holder: HTMLElement, private onSelect: (id: string | null) => void) {
    this.items = CALLOUTS.map((c) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = c.label;
      button.setAttribute('aria-pressed', 'false');
      button.addEventListener('click', () => this.select(button.getAttribute('aria-pressed') === 'true' ? null : c.id));
      holder.append(button);
      const group = document.createElementNS(SVG, 'g');
      const line = document.createElementNS(SVG, 'line');
      const dot = document.createElementNS(SVG, 'circle');
      group.append(line, dot);
      svg.append(group);
      return {
        id: c.id, anchor: new THREE.Vector3(...c.anchor), button, group, line, dot,
        at: new THREE.Vector2(...c.at), lead: new THREE.Vector2(...c.lead), above: c.at[1] < REF_HEIGHT / 2, width: 0,
      };
    });
  }

  select(id: string | null) {
    for (const it of this.items) {
      it.button.setAttribute('aria-pressed', String(it.id === id));
      const dim = id !== null && it.id !== id;
      it.button.classList.toggle('dimmed', dim);
      it.group.classList.toggle('dimmed', dim);
    }
    this.onSelect(id);
  }

  measure(scale: number) {
    this.fontSize = Math.max(12, 20.5 * scale);
    document.documentElement.style.setProperty('--label-size', `${this.fontSize}px`);
    for (const it of this.items) it.width = it.button.offsetWidth;
  }

  /** `away` is 0 at the reference view and 1 once the view has clearly changed. */
  layout(camera: THREE.Camera, w: number, h: number, scale: number, away: number) {
    const left = (w - REF_WIDTH * scale) / 2;
    const top = (h - REF_HEIGHT * scale) / 2;
    // On small screens the picture's own spacing would make the names collide.
    const blend = scale * 20.5 < 12 ? 1 : away;
    const dots = this.items.map((it) => {
      const p = it.anchor.clone().project(camera);
      return new THREE.Vector2((p.x * 0.5 + 0.5) * w, (-p.y * 0.5 + 0.5) * h);
    });
    const auto = blend > 0 ? this.rows(dots, w, h) : null;

    this.items.forEach((it, i) => {
      const fixed = new THREE.Vector2(left + it.at.x * scale, top + it.at.y * scale);
      const start = new THREE.Vector2(left + it.lead.x * scale, top + it.lead.y * scale);
      if (auto) {
        fixed.lerp(auto[i], blend);
        // Leave from whichever edge of the label faces the dot.
        const down = dots[i].y > auto[i].y ? 1 : -1;
        start.lerp(new THREE.Vector2(auto[i].x, auto[i].y + down * this.fontSize * 0.85), blend);
      }
      it.button.style.transform = `translate(${fixed.x}px, ${fixed.y}px) translate(-50%, -50%)`;
      const d = dots[i];
      it.line.setAttribute('x1', String(start.x));
      it.line.setAttribute('y1', String(start.y));
      it.line.setAttribute('x2', String(d.x));
      it.line.setAttribute('y2', String(d.y));
      it.dot.setAttribute('cx', String(d.x));
      it.dot.setAttribute('cy', String(d.y));
      it.dot.setAttribute('r', String(Math.max(2.5, 4.2 * scale)));
    });
  }

  /** One row above the car and one below, each label as near its dot as its neighbours allow. */
  private rows(dots: THREE.Vector2[], w: number, h: number) {
    const out: THREE.Vector2[] = [];
    const step = this.fontSize * 1.9;
    const gap = this.fontSize * 0.5;
    const margin = 8;
    for (const above of [true, false]) {
      const set = this.items.map((it, i) => ({ it, i })).filter(({ it }) => it.above === above);
      set.sort((a, b) => dots[a.i].x - dots[b.i].x);
      const total = set.reduce((sum, { it }) => sum + it.width + gap, 0);
      const rows = Math.ceil(total / (w - margin * 2));
      const edge = set.map(({ i }) => dots[i].y);
      const nearest = above
        ? Math.max(LINKS + step * (rows - 0.5), Math.min(h * 0.45, Math.min(...edge) - step * 2.4))
        : Math.max(h * 0.6, Math.min(h - CONTROLS - step * rows, Math.max(...edge) + step * 2.4));
      for (let r = 0; r < rows; r++) {
        // Deal labels out in turn, so each row stays in left-to-right order.
        const row = set.filter((_, k) => k % rows === r);
        const xs = spread(row.map(({ i }) => dots[i].x), row.map(({ it }) => it.width), gap, margin, w - margin);
        row.forEach(({ i }, k) => (out[i] = new THREE.Vector2(xs[k], nearest + (above ? -1 : 1) * r * step)));
      }
    }
    return out;
  }
}

/**
 * Moves sorted centres apart just enough that nothing overlaps, and keeps the
 * total movement as small as possible (isotonic regression, by pooling neighbours).
 */
export function spread(centres: number[], widths: number[], gap: number, lo: number, hi: number): number[] {
  const offset = [0];
  for (let i = 1; i < centres.length; i++) offset[i] = offset[i - 1] + (widths[i - 1] + widths[i]) / 2 + gap;
  const pools: { sum: number; n: number }[] = [];
  centres.forEach((c, i) => {
    pools.push({ sum: c - offset[i], n: 1 });
    while (pools.length > 1) {
      const [b, a] = [pools[pools.length - 1], pools[pools.length - 2]];
      if (a.sum / a.n <= b.sum / b.n) break;
      pools.splice(-2, 2, { sum: a.sum + b.sum, n: a.n + b.n });
    }
  });
  const last = centres.length - 1;
  const min = lo + widths[0] / 2;
  const max = Math.max(min, hi - widths[last] / 2 - offset[last]);
  return pools
    .flatMap(({ sum, n }) => Array<number>(n).fill(sum / n))
    .map((v, i) => Math.min(max, Math.max(min, v)) + offset[i]);
}
