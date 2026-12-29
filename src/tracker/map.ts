import { laneAt } from '../session/pits';
import type { Session, Stretch } from '../session/session';
import type { Circuit } from '../track/circuit';
import { Camera, shortest, type Point } from './camera';
import { Labels, loadFonts, type Label } from './labels';
import { Pack } from './pack';
import { fitView, openArea, openSpot, type Box, type Margin } from './room';

/** `on` keeps the car in the middle. `turn` also turns the map so that the car always drives up the screen. */
export type Follow = 'off' | 'on' | 'turn';

export interface Room {
  width: number;
  height: number;
  /** Panels and buttons that cover part of the map. */
  blocks: Box[];
  large: boolean;
}

export const COLOURS = { fastest: '#b95cff', best: '#2ee84a', slower: '#fff200', now: '#ffffff' };
const ROAD = { shadow: 'rgb(4 4 8 / 0.62)', edge: '#777784', slot: '#17171f', ahead: '#62626f', comb: '#a3a3b0', combGap: '#33333f' };

/** How far the map may be tilted to show a long circuit larger, in steps. */
const TILTS = Array.from({ length: 17 }, (_, k) => ((k * 10 - 80) * Math.PI) / 180);
/** Closest and furthest the map can zoom: metres per pixel, and times the whole-circuit view. */
const CLOSEST = 0.2;
const FURTHEST = 1.25;
/** Metres per pixel when following starts. */
const FOLLOW_AT = 0.6;

/**
 * The road is drawn wider than life so it can be seen, but never more than 21 m: the roads
 * either side of turn 7 are only 25 m apart. Close up it is as wide as the real one.
 */
const roadWidth = (mpp: number) => Math.max(Math.min(22, 21 / mpp), 13 / mpp);

/** True when the computer is set to show less movement. The map then jumps to each new view. */
const calm = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The circuit seen from above, with a dot for every car and a larger one for the car being followed. Everything is drawn from `session`. */
export class CircuitMap {
  readonly camera = new Camera();
  follow: Follow = 'off';
  /** Called when a button's meaning changes. */
  onChange = () => {};

  private ground = document.createElement('canvas');
  private trail = document.createElement('canvas');
  private dot = document.createElement('div');
  private tag = document.createElement('div');
  private onGround = this.ground.getContext('2d')!;
  private onTrail = this.trail.getContext('2d')!;
  private room: Room = { width: 0, height: 0, blocks: [], large: false };
  private area: Box = { left: 0, top: 0, right: 0, bottom: 0 };
  private density = 1;
  /** Showing the whole circuit, so a change of size should fit it again. */
  private whole = true;
  /** The way up the user asked for, or null for whichever shows the circuit larger. */
  private wayUp: number | null = null;
  private fitted = 1;
  private facing = 0;

  private road = new Path2D();
  private pits = new Path2D();
  private zones: Path2D[] = [];
  private pieces: { path: Path2D; length: number }[] = [];
  private outline: { x: number; z: number }[] = [];
  private labels: Labels;
  private pack: Pack;

  /** The tilt that shows this circuit largest. */
  private tilt = 0;
  private stale = true;
  private untidy = false;
  private settled = 1;
  private sinceTidy = 1;
  private drawnStates = '';
  private drawnView = '';
  private drawnAt = '';
  private tagWidth = 0;

  constructor(readonly host: HTMLElement, private session: Session, private circuit: Circuit) {
    this.ground.className = 'ground';
    this.trail.className = 'trail';
    this.dot.className = 'dot';
    this.tag.className = 'tag';
    this.tag.innerHTML = '<i></i><b></b>';
    for (const part of [this.ground, this.trail, this.dot, this.tag]) part.setAttribute('aria-hidden', 'true');
    host.append(this.ground, this.trail, this.dot, this.tag);
    this.labels = new Labels(session.course.track, this.names());
    this.pack = new Pack(session);
    this.trace();
    void loadFonts().then(() => this.resize(this.room));
  }

  setCar(code: string) {
    this.tag.querySelector('b')!.textContent = code;
    // Glide across to the new car.
    if (this.follow !== 'off') this.aim(this.carView());
  }

  /** The driver of the car under a pixel, if there is one. */
  carAt(point: Point) {
    return this.pack.at(point);
  }

  /** Fits the canvases to the window. Called only when a size changes, never while drawing. */
  resize(room: Room) {
    this.room = room;
    this.density = window.devicePixelRatio;
    const { width, height, blocks, large } = room;
    if (!width || !height) return;
    for (const canvas of [this.ground, this.trail]) {
      canvas.width = Math.round(width * this.density);
      canvas.height = Math.round(height * this.density);
    }
    this.area = openArea({ left: 0, top: 0, right: width, bottom: height }, blocks);
    this.camera.centre = openSpot(this.area, blocks);
    this.tagWidth = this.tag.offsetWidth;
    if (!large) [this.whole, this.follow, this.wayUp] = [true, 'off', null];
    const all = this.fit();
    this.camera.aim(this.whole ? all : {}, false);
    // Larger maps have room for larger labels.
    const size = (least: number, most: number, at: number) => Math.min(most, least + Math.max(0, 1 / this.fitted - 0.23) * at);
    this.labels.measure(this.onGround, { turnSize: size(10.5, 14.5, 8), textSize: size(10, 13, 6) });
    this.tidy();
    this.onChange();
    this.draw(0);
  }

  // The buttons.

  reset() {
    this.wayUp = null;
    this.setFollow('off');
  }

  /** Follow the car, then turn with it, then back to the whole circuit. */
  nextFollow() {
    this.setFollow(this.follow === 'off' ? 'on' : this.follow === 'on' ? 'turn' : 'off');
  }

  /** True when north is at the top. */
  get northUp() {
    return this.follow !== 'turn' && Math.abs(shortest(this.camera.goal.turn)) < 0.01;
  }

  /** Puts north at the top, or tilts the map if it is there already. */
  compass() {
    this.wayUp = this.northUp ? this.tilt || TILTS[2] : 0;
    if (this.follow === 'turn') this.follow = 'on';
    if (this.whole) this.aim(this.fit());
    else this.aim({ turn: this.wayUp });
    this.onChange();
  }

  /** Zooms about a pixel, or about the middle of the map. The car stays put while it is being followed. */
  zoom(times: number, glide: boolean, about: Point = this.camera.centre) {
    const { goal, centre } = this.camera;
    const mpp = Math.max(CLOSEST, Math.min(this.fitted * FURTHEST, goal.mpp / times));
    const lens = this.camera.goalLens;
    const [dx, dy] = this.follow === 'off' ? [about.x - centre.x, about.y - centre.y] : [0, 0];
    const change = goal.mpp - mpp;
    this.whole = false;
    this.aim({ x: goal.x + (dx * lens.cos + dy * lens.sin) * change, z: goal.z + (dy * lens.cos - dx * lens.sin) * change, mpp }, glide);
  }

  /** Slides the map by some pixels, and lets go of the car. */
  pan(dx: number, dy: number, glide = false) {
    const { cos, sin, view } = this.camera.lens;
    if (this.follow !== 'off') {
      this.follow = 'off';
      this.wayUp = view.turn;
      this.onChange();
    }
    this.whole = false;
    const from = glide ? this.camera.goal : view;
    this.aim({ x: from.x - (dx * cos + dy * sin) * view.mpp, z: from.z - (dy * cos - dx * sin) * view.mpp, mpp: from.mpp, turn: from.turn }, glide);
  }

  private setFollow(follow: Follow) {
    this.follow = follow;
    this.whole = follow === 'off';
    this.facing = this.session.car.heading - Math.PI;
    if (this.whole) this.aim(this.fit());
    else this.aim({ ...this.carView(), mpp: Math.min(this.camera.goal.mpp, FOLLOW_AT) });
    this.onChange();
  }

  /** The view that shows the whole circuit in the space there is. */
  private fit() {
    const { large, blocks, width } = this.room;
    const margin: Margin = !large ? { side: 15, top: 32 } : width <= 700 ? { side: 27, top: 46 } : { side: 36, top: 58 };
    const at = (turn: number) => fitView(this.outline, this.area, blocks, margin, this.camera.centre, turn);
    let view = at(this.wayUp ?? 0);
    if (this.wayUp === null) {
      const best = TILTS.map(at).reduce((a, b) => (b.mpp < a.mpp ? b : a));
      this.tilt = best.turn;
      // North stays up unless a tilt shows the circuit clearly larger.
      if (best.mpp < view.mpp * 0.82) view = best;
    }
    this.fitted = view.mpp;
    return view;
  }

  private aim(next: Parameters<Camera['aim']>[0], glide = true) {
    const { x, z } = this.camera.goal;
    const [xs, zs] = [this.outline.map((p) => p.x), this.outline.map((p) => p.z)];
    const keep = (v: number, list: number[]) => Math.max(Math.min(...list), Math.min(Math.max(...list), v));
    // The middle of the map stays over the circuit, so it can never be lost.
    const held = this.whole ? {} : { x: keep(next.x ?? x, xs), z: keep(next.z ?? z, zs) };
    this.camera.aim({ ...next, ...held }, glide && !calm());
    this.untidy = true;
  }

  private carView() {
    const { x, z } = this.session.car;
    return { x, z, turn: this.follow === 'turn' ? this.facing : (this.wayUp ?? this.camera.goal.turn) };
  }

  // Drawing.

  draw(seconds: number) {
    if (!this.room.width) return;
    if (this.density !== window.devicePixelRatio) return this.resize(this.room);
    if (this.follow === 'turn') this.facing += shortest(this.session.car.heading - Math.PI - this.facing) * (1 - Math.exp(-seconds / 0.35));
    if (this.follow !== 'off') {
      const { x, z, turn } = this.carView();
      this.camera.carry(x, z, turn);
    }
    this.camera.step(seconds);
    this.sinceTidy += seconds;
    this.settled = Math.min(1, this.settled + seconds / 0.18);
    if (this.untidy && this.sinceTidy > 0.12) this.tidy();

    const repaint = this.groundChanged();
    if (repaint) this.paintGround();
    // Compared as text, because either can change without the other.
    const now = `${this.session.time} ${this.session.driver} ${this.session.car.distance}`;
    if (repaint || now !== this.drawnAt || (this.room.large && !this.pack.settled)) this.paintCars(seconds);
    this.drawnAt = now;
  }

  /** Finds the labels clear places for the view the map is heading for. */
  private tidy() {
    const { large, blocks } = this.room;
    const goal = this.camera.goalLens;
    if (large) this.labels.arrange(goal, roadWidth(goal.view.mpp), this.whole ? this.area : null, blocks, this.follow === 'turn');
    this.untidy = false;
    this.sinceTidy = 0;
    this.settled = calm() ? 1 : 0;
    this.stale = true;
  }

  private groundChanged() {
    const { x, z, mpp, turn } = this.camera.lens.view;
    const view = `${x},${z},${mpp},${turn}`;
    const states = this.session.stretches.map((s) => s.state[0]).join('');
    const changed = this.stale || view !== this.drawnView || states !== this.drawnStates;
    // One more once the labels stop, to put them on whole pixels.
    this.stale = this.settled < 1 || view !== this.drawnView;
    this.drawnView = view;
    this.drawnStates = states;
    return changed;
  }

  private paintGround() {
    const { onGround: ctx, density } = this;
    const { lens } = this.camera;
    const { mpp } = lens.view;
    const width = roadWidth(mpp);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.ground.width, this.ground.height);
    lens.applyTo(ctx, density);
    ctx.lineJoin = 'round';
    const stroke = (path: Path2D, colour: string, px: number) => {
      ctx.strokeStyle = colour;
      ctx.lineWidth = px * mpp;
      ctx.stroke(path);
    };
    stroke(this.pits, ROAD.edge, Math.max(1.5, width * 0.4));
    stroke(this.road, ROAD.shadow, width + 3);
    stroke(this.road, ROAD.edge, width);
    const tooth = Math.max(1.5, width / 9) * mpp;
    for (const zone of this.zones) {
      stroke(zone, ROAD.comb, width);
      ctx.setLineDash([tooth, tooth]);
      stroke(zone, ROAD.combGap, width);
      ctx.setLineDash([]);
    }
    stroke(this.road, ROAD.slot, this.slot(width));
    this.session.stretches.forEach((s, i) => {
      this.dash(ctx, i, Infinity);
      stroke(this.pieces[i].path, s.state === 'ahead' ? ROAD.ahead : COLOURS[s.state], this.stripe(width));
    });
    ctx.setLineDash([]);
    for (const at of [0, ...this.session.course.sectorEnds]) this.crossLine(ctx, at, (width / 2) * mpp, (at ? 1.5 : 2.5) * mpp);
    // Orange like its light on the dial. The real line is yellow, but here that colour means a slower time.
    this.crossLine(ctx, this.session.course.overtake.detect, (width / 2 + 3) * mpp, 2.5 * mpp, '#ff9a3d');
    if (this.room.large) this.labels.paint(ctx, lens, width, density, this.settled, !this.stale);
  }

  /** The stretch being driven, the speed trap that sits on top of it, and the dots. */
  private paintCars(seconds: number) {
    const { onTrail: ctx, density, session } = this;
    const { lens } = this.camera;
    const { car, stretches, course } = session;
    const width = roadWidth(lens.view.mpp);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.trail.width, this.trail.height);
    lens.applyTo(ctx, density);
    const i = stretches.findIndex((s) => car.distance < s.to);
    if (i >= 0) {
      this.dash(ctx, i, Math.max(0, car.distance - stretches[i].from));
      ctx.strokeStyle = COLOURS.now;
      ctx.lineWidth = this.stripe(width) * lens.view.mpp;
      ctx.stroke(this.pieces[i].path);
      ctx.setLineDash([]);
    }
    const trap = course.track.at(this.circuit.speedTrap);
    ctx.fillStyle = COLOURS.now;
    ctx.beginPath();
    ctx.arc(trap.x, trap.z, Math.max(2, width * 0.3) * lens.view.mpp, 0, Math.PI * 2);
    if (this.room.large) ctx.fill();

    const [x, y] = [lens.x(car.x, car.z), lens.y(car.x, car.z)];
    const lean = this.lean(x, y);
    this.dot.style.transform = `translate(${x}px, ${y}px)`;
    this.tag.style.transform = `translate(${x + lean}px, ${y}px)`;

    const { large, blocks, width: across } = this.room;
    const radius = !large ? 4.5 : across <= 700 ? 6 : 8;
    // The name of the car being followed is a pill above its dot.
    const [half, tall] = [this.tagWidth / 2 + 4, this.tagWidth * 0.36];
    const name = { left: x + lean - half, right: x + lean + half, top: y - radius * 2.6 - tall, bottom: y + radius * 2.4 };
    const labels = (turns: boolean) => this.labels.boxes(lens, width).flatMap(({ kind, box }) => (box && (kind === 'turn') === turns ? [box] : []));
    this.pack.paint(ctx, lens, { radius, names: large, solid: () => [...blocks, name, ...labels(false)], soft: () => labels(true), density }, seconds);
  }

  /**
   * How far right of the dot its name sits. Near the edge of the window, or a panel, it swings over
   * to the left. A panel counts less and less over the 60 pixels above and below it, so the name glides.
   */
  private lean(x: number, y: number) {
    const [reach, rise] = [this.tagWidth * 0.62, this.tagWidth * 0.55];
    let edge = this.area.right;
    for (const b of this.room.blocks) {
      if (b.left <= x) continue;
      const beside = 1 - Math.min(1, Math.max(b.top - y, y - rise - b.bottom, 0) / 60);
      edge = Math.min(edge, this.area.right + (b.left - this.area.right) * beside);
    }
    return Math.max(-reach, Math.min(reach, edge - 8 - this.tagWidth / 2 - x));
  }

  private slot = (width: number) => Math.max(width * 0.6, Math.min(3.4, width * 0.8));
  private stripe = (width: number) => Math.max(width * 0.38, Math.min(2.4, width * 0.6));

  /** Leaves a small gap at each end of a stretch, and stops at `driven` metres. */
  private dash(ctx: CanvasRenderingContext2D, i: number, driven: number) {
    const { mpp } = this.camera.lens.view;
    const gap = Math.max(1.2, roadWidth(mpp) * 0.26) * mpp;
    const { length } = this.pieces[i];
    ctx.setLineDash([0, gap, Math.max(0, Math.min(driven, length - gap) - gap), 1e6]);
  }

  private crossLine(ctx: CanvasRenderingContext2D, at: number, half: number, thick: number, colour = '#ffffff') {
    const { track } = this.session.course;
    const [a, b] = [track.at(at, half), track.at(at, -half)];
    ctx.strokeStyle = colour;
    ctx.lineWidth = thick;
    ctx.beginPath();
    ctx.moveTo(a.x, a.z);
    ctx.lineTo(b.x, b.z);
    ctx.stroke();
  }

  // Set up once.

  /** Turns the circuit into shapes a canvas can draw at any size. */
  private trace() {
    const { track, straights, pits } = this.session.course;
    const path = (from: number, to: number) => {
      const line = new Path2D();
      const steps = Math.ceil((to - from) / 2);
      for (let i = 0; i <= steps; i++) {
        const { x, z } = track.at(from + ((to - from) * i) / steps);
        line.lineTo(x, z);
      }
      return line;
    };
    this.road = path(0, track.length);
    this.road.closePath();
    for (let u = pits.entry; u <= pits.join; u += 4) {
      const { x, z } = track.at(u + track.length, laneAt(pits, u, 4 * pits.side));
      this.pits.lineTo(x, z);
    }
    this.zones = straights.map(({ from, to }) => path(from, to < from ? to + track.length : to));
    this.pieces = this.session.stretches.map(({ from, to }: Stretch) => ({ path: path(from, to), length: to - from }));
    for (let s = 0; s < track.length; s += 24) this.outline.push(track.at(s));
  }

  private names(): Label[] {
    const { track, straights, sectorEnds } = this.session.course;
    const label = (kind: Label['kind'], lines: string[], at: number, slide: number, side: 1 | -1): Label => ({
      kind, lines, at, slide, side, halfX: 0, halfY: 0, spot: null, before: null,
    });
    // The outside of each bend, from which way the road turns there.
    const outside = (at: number) => (shortest(track.at(at + 12).heading - track.at(at - 12).heading) > 0 ? -1 : 1);
    const turns = this.circuit.turns.map((at, i) => label('turn', [String(i + 1).padStart(2, '0')], at, 45, outside(at)));
    const zones = straights.map(({ from, to }, i) => {
      const length = (to - from + track.length) % track.length;
      return label('text', ['STRAIGHT', `MODE ${i + 1}`], from + length / 2, length / 2, 1);
    });
    const ends = [0, ...sectorEnds, track.length];
    const sectors = ends.slice(1).map((end, i) => label('text', [`SECTOR ${i + 1}`], (end + ends[i]) / 2, (end - ends[i]) / 2 - 60, 1));
    return [label('flag', [], 0, 12, 1), label('arrow', [], 60, 60, 1), ...turns, label('text', ['SPEED', 'TRAP'], this.circuit.speedTrap, 60, 1), ...zones, ...sectors];
  }
}
