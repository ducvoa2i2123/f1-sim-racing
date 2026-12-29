/** A line on a chart. Points go from left to right. */
export interface Line {
  name: string;
  colour: string;
  /** Solid when left out. As in SVG's `stroke-dasharray`. */
  dash?: string;
  points: [x: number, y: number][];
  /** Marks where the line stops before the chart does. */
  ends?: boolean;
}

export interface Plot {
  lines: Line[];
  x: [from: number, to: number];
  y: [from: number, to: number];
  xTicks: number[];
  yTicks: number[];
  /** Steps that the pointer and the arrow keys stop at. */
  steps: number[];
  /** Coloured stretches under the plot. */
  strip?: { from: number; to: number; colour: string; name: string }[];
  xName: string;
  showX(x: number): string;
  showY(y: number): string;
  /** Heading of the box that follows the pointer. */
  title(x: number): string;
}

export interface Chart {
  set(plot: Plot): void;
  /** Puts a line at a place on the x axis that stays when the pointer leaves, or takes it away. */
  mark(x: number | null): void;
}

const SPACE = { left: 52, right: 28, top: 10, bottom: 30, strip: 26 };
const NS = 'http://www.w3.org/2000/svg';
const HEIGHT = 300;

/** Reads a line between its points, or null past its ends. */
export function readLine({ points }: Line, x: number) {
  const i = points.findIndex((p) => p[0] >= x - 1e-9);
  if (i < 0 || x < points[0][0] - 1e-9) return null;
  if (i === 0) return points[0][1];
  const [[a, p], [b, q]] = [points[i - 1], points[i]];
  return p + ((q - p) * (x - a)) / (b - a);
}

/** A line chart that fills `host`, with a legend, a readout for the pointer and the arrow keys, and its numbers in a table. */
export function createChart(host: HTMLElement, label: string, onPick?: (x: number) => void): Chart {
  host.classList.add('chart');
  const legend = document.createElement('ul');
  legend.className = 'legend';
  const frame = document.createElement('div');
  frame.className = 'plot';
  frame.tabIndex = 0;
  frame.setAttribute('role', 'img');
  frame.setAttribute('aria-label', `${label}. The numbers are in the table below.`);
  const svg = document.createElementNS(NS, 'svg');
  const tip = document.createElement('div');
  tip.className = 'tip';
  tip.hidden = true;
  frame.append(svg, tip);
  const numbers = document.createElement('details');
  const summary = document.createElement('summary');
  summary.textContent = 'Show the numbers';
  const table = document.createElement('table');
  numbers.append(summary, table);
  host.append(legend, frame, numbers);

  let plot: Plot | null = null;
  let marked: number | null = null;
  let hovered: number | null = null;
  let width = 0;
  const make = (name: string, attributes: Record<string, string | number>, text?: string) => {
    const e = document.createElementNS(NS, name);
    for (const [k, v] of Object.entries(attributes)) e.setAttribute(k, String(v));
    if (text !== undefined) e.textContent = text;
    return e;
  };
  const inner = () => ({ w: width - SPACE.left - SPACE.right, h: HEIGHT - SPACE.top - SPACE.bottom - (plot!.strip ? SPACE.strip : 0) });
  const px = (x: number) => SPACE.left + ((x - plot!.x[0]) / (plot!.x[1] - plot!.x[0])) * inner().w;
  const py = (y: number) => SPACE.top + (1 - (y - plot!.y[0]) / (plot!.y[1] - plot!.y[0])) * inner().h;
  const cursor = make('g', {});

  const draw = () => {
    if (!plot || !width) return;
    const { w, h } = inner();
    svg.setAttribute('viewBox', `0 0 ${width} ${HEIGHT}`);
    const clip = `clip-${label.replace(/\W+/g, '-')}`;
    const base = SPACE.top + h;
    const parts: SVGElement[] = [];
    const area = make('clipPath', { id: clip });
    area.append(make('rect', { x: SPACE.left, y: SPACE.top, width: w + 8, height: h }));
    parts.push(area);
    for (const y of plot.yTicks) {
      parts.push(make('line', { class: 'grid', x1: SPACE.left, x2: SPACE.left + w, y1: py(y), y2: py(y) }));
      parts.push(make('text', { class: 'tick', x: SPACE.left - 8, y: py(y) + 4, 'text-anchor': 'end' }, plot.showY(y)));
    }
    const below = base + (plot.strip ? SPACE.strip : 0);
    for (const x of plot.xTicks) parts.push(make('text', { class: 'tick', x: px(x), y: below + 18, 'text-anchor': 'middle' }, plot.showX(x)));
    for (const { from, to, colour, name } of plot.strip ?? []) {
      const [a, b] = [px(from) + (from > plot.x[0] ? 1 : 0), px(to) - (to < plot.x[1] ? 1 : 0)];
      parts.push(make('rect', { x: a, y: base + 6, width: Math.max(1, b - a), height: 5, rx: 2, fill: colour }));
      if (b - a > name.length * 7.4) parts.push(make('text', { class: 'zone', x: (a + b) / 2, y: base + 24, 'text-anchor': 'middle' }, name));
    }
    const lines = make('g', { 'clip-path': `url(#${clip})` });
    for (const { points, colour, dash, ends } of plot.lines) {
      const d = points.map(([x, y], i) => `${i ? 'L' : 'M'}${px(x).toFixed(1)} ${py(y).toFixed(1)}`).join('');
      lines.append(make('path', { d, class: 'line', stroke: colour, ...(dash && { 'stroke-dasharray': dash }) }));
      const last = points[points.length - 1];
      if (ends && last[0] < plot.x[1] - 0.5) lines.append(make('circle', { cx: px(last[0]), cy: py(last[1]), r: 5, fill: colour, class: 'dot' }));
    }
    parts.push(lines, cursor);
    svg.replaceChildren(...parts);
    point();
  };

  /** The upright line, its dots, and the box with the figures. */
  const point = () => {
    if (!plot || !width) return;
    const x = hovered ?? marked;
    tip.hidden = hovered === null;
    if (x === null) {
      cursor.replaceChildren();
      return;
    }
    const { h } = inner();
    const at = px(x);
    const seen = plot.lines.map((line) => ({ line, y: readLine(line, x) }));
    cursor.replaceChildren(
      make('line', { class: 'cursor', x1: at, x2: at, y1: SPACE.top, y2: SPACE.top + h }),
      ...seen.filter(({ y }) => y !== null && y <= plot!.y[1] && y >= plot!.y[0]).map(({ line, y }) => make('circle', { cx: at, cy: py(y!), r: 5, fill: line.colour, class: 'dot' })),
    );
    if (hovered === null) return;
    const title = document.createElement('b');
    title.textContent = plot.title(x);
    const rows = seen.filter(({ y }) => y !== null).sort((a, b) => a.y! - b.y!).map(({ line, y }) => {
      const row = document.createElement('span');
      const key = document.createElement('i');
      key.style.background = line.colour;
      const value = document.createElement('strong');
      value.textContent = plot!.showY(y!);
      row.append(key, value, line.name);
      return row;
    });
    tip.replaceChildren(title, ...rows);
    const right = at > width * 0.55;
    tip.style.left = right ? '' : `${at + 14}px`;
    tip.style.right = right ? `${width - at + 14}px` : '';
  };
  const nearest = (x: number) => plot!.steps.reduce((a, b) => (Math.abs(b - x) < Math.abs(a - x) ? b : a));
  const reach = (e: PointerEvent) => {
    if (!plot) return;
    const at = e.clientX - frame.getBoundingClientRect().left;
    hovered = nearest(plot.x[0] + ((at - SPACE.left) / inner().w) * (plot.x[1] - plot.x[0]));
    point();
  };
  frame.addEventListener('pointermove', reach);
  frame.addEventListener('pointerdown', (e) => {
    reach(e);
    if (hovered !== null) onPick?.(hovered);
  });
  const leave = () => {
    hovered = null;
    point();
  };
  frame.addEventListener('pointerleave', leave);
  frame.addEventListener('blur', leave);
  frame.addEventListener('keydown', (e) => {
    const by = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!plot || !by) return;
    e.preventDefault();
    const { steps } = plot;
    const from = steps.indexOf(nearest(hovered ?? marked ?? steps[0]));
    hovered = steps[Math.min(steps.length - 1, Math.max(0, from + by))];
    point();
    onPick?.(hovered);
  });
  new ResizeObserver(() => {
    if (frame.clientWidth === width) return;
    width = frame.clientWidth;
    draw();
  }).observe(frame);

  const list = () => {
    const { lines, y, steps, xName, showX, showY } = plot!;
    legend.replaceChildren(...lines.map((line) => {
      const item = document.createElement('li');
      const key = make('svg', { width: 26, height: 8, 'aria-hidden': 'true' });
      key.append(make('line', { x1: 1, x2: 25, y1: 4, y2: 4, class: 'line', stroke: line.colour, ...(line.dash && { 'stroke-dasharray': line.dash }) }));
      const least = Math.min(...line.points.map((p) => p[1]));
      item.append(key, least > y[1] ? `${line.name}: off the chart, ${showY(least)} at best` : line.name);
      return item;
    }));
    const row = (kind: 'th' | 'td', cells: string[]) => {
      const tr = document.createElement('tr');
      cells.forEach((words, i) => {
        const cell = document.createElement(i ? kind : 'th');
        cell.textContent = words;
        tr.append(cell);
      });
      return tr;
    };
    table.replaceChildren(row('th', [xName, ...lines.map((l) => l.name)]), ...steps.map((x) => row('td', [showX(x), ...lines.map((l) => {
      const y = readLine(l, x);
      return y === null ? '–' : showY(y);
    })])));
  };
  return {
    set(next) {
      plot = next;
      list();
      draw();
    },
    mark(x) {
      marked = x;
      point();
    },
  };
}
