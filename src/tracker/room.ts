import type { Point, View } from './camera';

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Space to leave round the road, in pixels. The top is larger, because the car's name floats above its dot. */
export interface Margin {
  side: number;
  top: number;
}

/** What is left of the window after taking off the panels that run right along one of its edges. */
export function openArea(all: Box, blocks: Box[]): Box {
  const area = { ...all };
  for (const b of blocks) {
    const tall = b.top <= area.top + 1 && b.bottom >= area.bottom - 1;
    const wide = b.left <= area.left + 1 && b.right >= area.right - 1;
    if (tall && b.left <= area.left + 1) area.left = b.right;
    else if (wide && b.top <= area.top + 1) area.top = b.bottom;
    else if (wide && b.bottom >= area.bottom - 1) area.bottom = b.top;
  }
  return area;
}

/** The pixel furthest from every edge and panel. The map turns and zooms about it. */
export function openSpot(area: Box, blocks: Box[]): Point {
  let best = { x: 0, y: 0, room: -Infinity };
  for (let i = 1; i < 24; i++) {
    for (let j = 1; j < 24; j++) {
      const x = area.left + ((area.right - area.left) * i) / 24;
      const y = area.top + ((area.bottom - area.top) * j) / 24;
      const gaps = blocks.map((b) => Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)));
      const room = Math.min(x - area.left, area.right - x, y - area.top, area.bottom - y, ...gaps);
      if (room > best.room) best = { x, y, room };
    }
  }
  return { x: best.x, y: best.y };
}

/**
 * The closest view that shows the whole circuit without any of it going behind a panel.
 * The free space is an odd shape, so this tries the circuit at many places in it, larger and larger.
 */
export function fitView(road: { x: number; z: number }[], area: Box, blocks: Box[], margin: Margin, centre: Point, turn: number): View {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const [us, vs] = [road.map((p) => p.x * cos - p.z * sin), road.map((p) => p.x * sin + p.z * cos)];
  const [u0, v0] = [Math.min(...us), Math.min(...vs)];
  const [wide, high] = [Math.max(...us) - u0, Math.max(...vs) - v0];
  const inner = { left: area.left + margin.side, right: area.right - margin.side, top: area.top + margin.top, bottom: area.bottom - margin.side };
  const solid = blocks.map((b) => ({ left: b.left - margin.side, right: b.right + margin.side, top: b.top - margin.side, bottom: b.bottom + margin.top }));
  const clear = (scale: number, x: number, y: number) =>
    us.every((u, i) => {
      const [px, py] = [x + (u - u0) * scale, y + (vs[i] - v0) * scale];
      return !solid.some((b) => px > b.left && px < b.right && py > b.top && py < b.bottom);
    });
  /** Somewhere the circuit fits at this scale, as close to the middle as there is. */
  const spot = (scale: number) => {
    const [w, h] = [inner.right - inner.left - wide * scale, inner.bottom - inner.top - high * scale];
    const found = SPREAD.find(([i, j]) => clear(scale, inner.left + w * i, inner.top + h * j));
    return found && { x: inner.left + w * found[0], y: inner.top + h * found[1] };
  };
  const most = Math.max(0.01, Math.min((inner.right - inner.left) / wide, (inner.bottom - inner.top) / high));
  let best = { scale: most, at: spot(most) };
  // Too large: halve the gap between a scale that fits and one that does not.
  if (!best.at) {
    for (let i = 0, low = 0, high = most; i < 12; i++) {
      const scale = (low + high) / 2;
      const at = spot(scale);
      if (at) [low, best] = [scale, { scale, at }];
      else high = scale;
    }
  }
  const { scale, at = { x: centre.x - (wide * scale) / 2, y: centre.y - (high * scale) / 2 } } = best;
  const [u, v] = [u0 + (centre.x - at.x) / scale, v0 + (centre.y - at.y) / scale];
  return { x: u * cos + v * sin, z: -u * sin + v * cos, mpp: 1 / scale, turn };
}

/** Places to try, as shares of the spare width and height, from the middle outwards. */
const SPREAD = Array.from({ length: 13 * 13 }, (_, k) => [(k % 13) / 12, Math.floor(k / 13) / 12]).sort(
  ([a, b], [c, d]) => Math.hypot(a - 0.5, b - 0.5) - Math.hypot(c - 0.5, d - 0.5),
);
