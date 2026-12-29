/** What the map shows: the place at its centre, metres per pixel, and how far it is turned clockwise from north up. */
export interface View {
  x: number;
  z: number;
  mpp: number;
  turn: number;
}

export interface Point {
  x: number;
  y: number;
}

/** The shorter way round from one direction to another. */
export const shortest = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

/** Turns places on the ground into pixels for one view. `centre` is the pixel that shows `view.x`, `view.z`. */
export class Lens {
  readonly cos: number;
  readonly sin: number;

  constructor(readonly view: View, readonly centre: Point) {
    this.cos = Math.cos(view.turn);
    this.sin = Math.sin(view.turn);
  }

  x(x: number, z: number) {
    return this.centre.x + ((x - this.view.x) * this.cos - (z - this.view.z) * this.sin) / this.view.mpp;
  }

  y(x: number, z: number) {
    return this.centre.y + ((x - this.view.x) * this.sin + (z - this.view.z) * this.cos) / this.view.mpp;
  }

  /** The place on the ground under a pixel. */
  ground(px: number, py: number) {
    const [dx, dy] = [(px - this.centre.x) * this.view.mpp, (py - this.centre.y) * this.view.mpp];
    return { x: this.view.x + dx * this.cos + dy * this.sin, z: this.view.z - dx * this.sin + dy * this.cos };
  }

  /** Lets a canvas be drawn on in metres. `density` is its pixels per CSS pixel. */
  applyTo(ctx: CanvasRenderingContext2D, density: number) {
    const k = density / this.view.mpp;
    ctx.setTransform(k * this.cos, k * this.sin, -k * this.sin, k * this.cos, this.x(0, 0) * density, this.y(0, 0) * density);
  }
}

const GLIDE = 0.13;

/**
 * Glides from view to view. `goal` is where it is heading, and `off` is how far from it the
 * map still is. Following the car only moves the goal, so the car never lags or shakes.
 */
export class Camera {
  centre: Point = { x: 0, y: 0 };
  goal: View = { x: 0, z: 0, mpp: 1, turn: 0 };
  lens = new Lens(this.goal, this.centre);
  private off: View = { x: 0, z: 0, mpp: 0, turn: 0 };
  private left = 0;

  /** The view it will show once it has stopped gliding. */
  get goalLens() {
    return new Lens(this.goal, this.centre);
  }

  /** Heads for a new view, or jumps straight there. */
  aim(next: Partial<View>, glide: boolean) {
    const from = this.lens.view;
    this.goal = { ...this.goal, ...next };
    const { x, z, mpp, turn } = this.goal;
    this.off = { x: from.x - x, z: from.z - z, mpp: from.mpp - mpp, turn: shortest(from.turn - turn) };
    this.left = glide ? 1 : 0;
    this.look();
  }

  /** Moves the goal along with the car, without starting a new glide. */
  carry(x: number, z: number, turn: number) {
    this.goal = { ...this.goal, x, z, turn };
  }

  step(seconds: number) {
    this.left *= Math.exp(-seconds / GLIDE);
    if (this.left < 0.0005) this.left = 0;
    this.look();
  }

  /** Metres per pixel and place ease together, which holds the spot under the pointer still while zooming. */
  private look() {
    const { goal, off, left } = this;
    const view = { x: goal.x + off.x * left, z: goal.z + off.z * left, mpp: goal.mpp + off.mpp * left, turn: goal.turn + off.turn * left };
    this.lens = new Lens(view, this.centre);
  }
}
