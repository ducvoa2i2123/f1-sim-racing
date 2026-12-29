import type { Track } from '../track/track';
import { Lens } from './camera';
import type { Box } from './room';

type Kind = 'turn' | 'text' | 'flag' | 'arrow';

/** Where a label sits: beside which point of the lap, on which side of the road, and how many pixels further out than usual. */
interface Place {
  at: number;
  side: 1 | -1;
  extra: number;
}

interface Spot extends Place {
  x: number;
  z: number;
  /** Which way is out from the road, on the ground. */
  outX: number;
  outZ: number;
  heading: number;
}

export interface Label {
  kind: Kind;
  lines: string[];
  /** Metres from the start line of the thing it names. */
  at: number;
  /** How far along the road it may slide from there, in metres. */
  slide: number;
  /** The side to prefer: the outside of a bend, where there is more room. */
  side: 1 | -1;
  /** Half its width and height, in pixels. */
  halfX: number;
  halfY: number;
  spot: Spot | null;
  before: Spot | null;
}

export interface Look {
  turnSize: number;
  textSize: number;
}

/** One place a label could go, with how clear it is once that has been worked out. */
interface Choice {
  spot: Spot;
  box: Box;
  cost: number;
  clear?: number;
}
type Path = { at: number; x: number; y: number }[];

const GAP = 3;
const TRIES = 400;
const LINE = 1.32;
const INK = '#ffffff';
const DISC = '#50515f';
const font = { turn: (px: number) => `600 ${px}px 'Titillium Web', sans-serif`, text: (px: number) => `700 ${px}px Michroma, sans-serif` };
/** The canvas can only use a font that has already loaded. */
export const loadFonts = () => Promise.all([document.fonts.load(font.turn(12)), document.fonts.load(font.text(12))]);

/** The names and numbers beside the road, and the search for a clear place for each. */
export class Labels {
  private look: Look = { turnSize: 12, textSize: 10 };
  /** While the map turns with the car, each label needs a clear circle, not just a clear box. */
  private turning = false;

  constructor(private track: Track, readonly list: Label[]) {}

  /** Works out how large each label is. Call it again once the fonts have loaded. */
  measure(ctx: CanvasRenderingContext2D, look: Look) {
    this.look = look;
    for (const label of this.list) {
      if (label.kind === 'turn') label.halfX = label.halfY = look.turnSize * 0.92;
      else if (label.kind === 'text') {
        ctx.font = font.text(look.textSize);
        label.halfX = Math.max(...label.lines.map((l) => ctx.measureText(l).width)) / 2 + 2;
        label.halfY = (label.lines.length * look.textSize * LINE) / 2;
      } else label.halfX = label.halfY = look.textSize * (label.kind === 'flag' ? 0.75 : 0.6);
      label.spot = label.before = null;
    }
  }

  /** Gives every label the nearest place that touches neither the road nor another label. */
  arrange(lens: Lens, road: number, area: Box | null, blocks: Box[], turning = false) {
    this.turning = turning;
    const { mpp } = lens.view;
    const path: Path = [];
    for (let at = 0; at < this.track.length; at += 5) {
      const { x, z } = this.track.at(at);
      path.push({ at, x: lens.x(x, z), y: lens.y(x, z) });
    }
    const clear = (label: Label, { box, spot }: Choice) => {
      if (area && (box.left < area.left + 4 || box.right > area.right - 4 || box.top < area.top + 4 || box.bottom > area.bottom - 4)) return 0;
      if (area && blocks.some((b) => touch(box, b))) return 0;
      const own = road / 2 + GAP + spot.extra;
      return clearance(path, box, label.kind === 'turn' || turning, road / 2 + 1.5, (at) => Math.abs(this.apart(at, spot.at)) > own * mpp + 60, own + 2);
    };
    const placed = seat(new Map(this.list.map((label) => [label, this.choices(label, lens, road)])), clear);
    for (const label of this.list) {
      label.before = label.spot;
      label.spot = placed.get(label)?.spot ?? null;
    }
  }

  /** Every place to try, best first. The present one gets a head start, so labels do not hop about while zooming. */
  private choices(label: Label, lens: Lens, road: number) {
    const { mpp } = lens.view;
    const spots = this.places(label, mpp).map((place) => ({ spot: this.stand(place), cost: cost(label, place, mpp) }));
    if (label.spot) spots.push({ spot: label.spot, cost: cost(label, label.spot, mpp) - 5 });
    return spots.map((s): Choice => ({ ...s, box: this.box(label, s.spot, lens, road) })).sort((a, b) => a.cost - b.cost);
  }

  /** Metres along the lap from one place to another, the shorter way. */
  private apart(a: number, b: number) {
    const { length } = this.track;
    return ((((a - b) % length) + length * 1.5) % length) - length / 2;
  }

  private places(label: Label, mpp: number): Place[] {
    const [steps, extras] = label.kind === 'text' ? [[0, 22, 44, 70, 100, 140, 180], [3, 10, 20, 32, 46]] : [[0, 5, 10, 16, 23, 30], [0, 5, 11, 18, 27]];
    // On a small map 45 m is only a few pixels, so a turn's number may always slide a little more than its own width.
    const slide = label.kind === 'turn' ? Math.max(label.slide, label.halfX * 2.6 * mpp) : label.slide;
    const ways = steps.flatMap((s) => (s ? [s, -s] : [s])).filter((s) => Math.abs(s * mpp) <= slide);
    return ways.flatMap((s) => extras.flatMap((extra) => ([1, -1] as const).map((side): Place => ({ at: label.at + s * mpp, side, extra }))));
  }

  private stand(place: Place): Spot {
    const { x, z, heading } = this.track.at(place.at);
    return { ...place, x, z, heading, outX: Math.cos(heading) * place.side, outZ: -Math.sin(heading) * place.side };
  }

  private middle(label: Label, spot: Spot, lens: Lens, road: number) {
    const outX = spot.outX * lens.cos - spot.outZ * lens.sin;
    const outY = spot.outX * lens.sin + spot.outZ * lens.cos;
    // A flat box needs less room above the road than beside it.
    const flat = Math.abs(outX) * label.halfX + Math.abs(outY) * label.halfY;
    const reach = label.kind === 'turn' ? label.halfX : this.turning ? Math.hypot(label.halfX, label.halfY) : flat;
    const out = road / 2 + GAP + spot.extra + reach;
    return { x: lens.x(spot.x, spot.z) + outX * out, y: lens.y(spot.x, spot.z) + outY * out };
  }

  private box(label: Label, spot: Spot, lens: Lens, road: number): Box {
    const { x, y } = this.middle(label, spot, lens, road);
    const around = this.turning && label.kind !== 'turn' ? Math.hypot(label.halfX, label.halfY) : 0;
    const [halfX, halfY] = [around || label.halfX, around || label.halfY];
    return { left: x - halfX, right: x + halfX, top: y - halfY, bottom: y + halfY };
  }

  /** Every label's box as drawn. */
  boxes(lens: Lens, road: number) {
    return this.list.map((label) => ({ name: label.lines.join(' ') || label.kind, kind: label.kind, box: label.spot && this.box(label, label.spot, lens, road) }));
  }

  /** `settled` runs from 0 to 1 while labels slide from their last places to new ones. */
  paint(ctx: CanvasRenderingContext2D, lens: Lens, road: number, density: number, settled: number, still: boolean) {
    // Text is sharpest on whole pixels, but would tremble there while the map moves.
    const tidy = (v: number) => (still ? Math.round(v * density) / density : v);
    ctx.setTransform(density, 0, 0, density, 0, 0);
    const drawn = this.list.flatMap((label) => {
      if (!label.spot) return [];
      const to = this.middle(label, label.spot, lens, road);
      const from = label.before && settled < 1 ? this.middle(label, label.before, lens, road) : to;
      return [{ label, x: tidy(from.x + (to.x - from.x) * settled), y: tidy(from.y + (to.y - from.y) * settled) }];
    });
    const turns = drawn.filter((d) => d.label.kind === 'turn');
    ctx.fillStyle = DISC;
    ctx.beginPath();
    for (const { label, x, y } of turns) {
      ctx.moveTo(x + label.halfX, y);
      ctx.arc(x, y, label.halfX, 0, Math.PI * 2);
    }
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    ctx.font = font.turn(this.look.turnSize);
    for (const { label, x, y } of turns) ctx.fillText(label.lines[0], x, y + this.look.turnSize * 0.345);
    ctx.textAlign = 'left';
    ctx.font = font.text(this.look.textSize);
    for (const d of drawn) {
      if (d.label.kind === 'text') this.write(ctx, d.label, d.x, d.y);
      if (d.label.kind === 'flag') chequer(ctx, d.x, d.y, d.label.halfX, density);
      if (d.label.kind === 'arrow') arrow(ctx, d.x, d.y, d.label.halfX, d.label.spot!.heading - lens.view.turn);
    }
  }

  private write(ctx: CanvasRenderingContext2D, label: Label, x: number, y: number) {
    const size = this.look.textSize;
    ctx.fillStyle = INK;
    const first = y - label.halfY + size * (LINE / 2 + 0.36);
    label.lines.forEach((line, i) => ctx.fillText(line, x - label.halfX + 2, first + i * size * LINE));
  }
}

/** How far a place is from the ideal one, in pixels or so. */
function cost(label: Label, place: Place, mpp: number) {
  const along = Math.abs(place.at - label.at) / mpp;
  return along * (label.kind === 'text' ? 0.35 : 1.3) + place.extra + (place.side === label.side ? 0 : 6);
}

/**
 * Shares out the places. Each label takes the cheapest it can, and may push others out of it: those
 * then look again. Being pushed out makes a label dearer to push next time, which stops two of them
 * from trading the same place for ever. `clear` says how clear a choice is, and is asked once for each.
 */
function seat(choices: Map<Label, Choice[]>, clear: (label: Label, choice: Choice) => number) {
  const placed = new Map<Label, Choice>();
  const pushed = new Map<Label, number>();
  const settle = (label: Label, enough: number, mayPush: boolean) => {
    let best: { choice: Choice; cost: number; out: Label[] } | null = null;
    for (const choice of choices.get(label)!) {
      if (best && choice.cost >= best.cost) break;
      const out = [...placed].filter(([, other]) => touch(choice.box, other.box)).map(([other]) => other);
      if (out.length && !mayPush) continue;
      const cost = out.reduce((sum, other) => sum + 12 + 6 * (pushed.get(other) ?? 0), choice.cost);
      if ((!best || cost < best.cost) && (choice.clear ??= clear(label, choice)) >= enough) best = { choice, cost, out };
    }
    if (!best) return [];
    for (const other of best.out) {
      placed.delete(other);
      pushed.set(other, (pushed.get(other) ?? 0) + 1);
    }
    placed.set(label, best.choice);
    return best.out;
  };
  const queue = [...choices.keys()];
  for (let i = 0; queue.length && i < TRIES; i++) queue.push(...settle(queue.shift()!, 2, true));
  // Better a turn's number beside the wrong road than none. Text is left out instead, as it would mislead.
  for (const label of choices.keys()) if (label.kind !== 'text' && !placed.has(label)) settle(label, 1, false);
  return placed;
}

const touch = (a: Box, b: Box) => a.left < b.right + 2 && a.right > b.left - 2 && a.top < b.bottom + 2 && a.bottom > b.top - 2;

/**
 * 0 when the box, or the disc inside it, comes within `room` pixels of the road. 1 when it is within
 * `far` pixels of some `other` part of the lap, which it would seem to belong to. Otherwise 2.
 */
function clearance(path: Path, box: Box, round: boolean, room: number, other: (at: number) => boolean, far: number) {
  const [x, y, r] = [(box.left + box.right) / 2, (box.top + box.bottom) / 2, (box.right - box.left) / 2];
  const [reachX, reachY] = [r + far, (box.bottom - box.top) / 2 + far];
  let result = 2;
  for (const p of path) {
    if (Math.abs(p.x - x) > reachX || Math.abs(p.y - y) > reachY) continue;
    const gap = round ? Math.hypot(p.x - x, p.y - y) - r : Math.hypot(Math.max(box.left - p.x, 0, p.x - box.right), Math.max(box.top - p.y, 0, p.y - box.bottom));
    if (gap < room) return 0;
    if (gap < far && other(p.at)) result = 1;
  }
  return result;
}

function chequer(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, density: number) {
  // Whole pixels, or the squares come out uneven.
  const cell = Math.max(1, Math.round((half * density) / 2)) / density;
  ctx.fillStyle = '#0b0b10';
  ctx.fillRect(x - cell * 2, y - cell * 2, cell * 4, cell * 4);
  ctx.fillStyle = INK;
  for (let i = 0; i < 16; i++) if ((i + (i >> 2)) % 2 === 0) ctx.fillRect(x + ((i % 4) - 2) * cell, y + ((i >> 2) - 2) * cell, cell, cell);
}

/** Points along the direction of travel. */
function arrow(ctx: CanvasRenderingContext2D, x: number, y: number, half: number, heading: number) {
  const [dx, dy] = [Math.sin(heading), Math.cos(heading)];
  ctx.fillStyle = '#b9bac6';
  ctx.beginPath();
  ctx.moveTo(x + dx * half, y + dy * half);
  ctx.lineTo(x - dx * half + dy * half * 0.6, y - dy * half - dx * half * 0.6);
  ctx.lineTo(x - dx * half - dy * half * 0.6, y - dy * half + dx * half * 0.6);
  ctx.fill();
}
