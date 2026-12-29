import { DRIVERS } from '../session/driver';
import type { Session } from '../session/session';
import type { Lens, Point } from './camera';
import type { Box } from './room';

/** What the rest of the field has to keep clear of, and how large to draw it. */
export interface Setting {
  /** Radius of a dot, in pixels. */
  radius: number;
  /** Names are left out on the small map. */
  names: boolean;
  /** Panels, fixed labels and the name of the car being followed. Asked for only when names are given out. */
  solid: () => Box[];
  /** Turn numbers, which a name covers when it has nowhere else to go. */
  soft: () => Box[];
  density: number;
}

/** A driver's name beside their dot. */
interface Tag {
  code: string;
  colour: string;
  /** Which of `SIDES` it sits on, or -1 when there is no room. */
  side: number;
  /** 0 hidden, 1 shown, and in between while it fades. */
  shown: number;
  x: number;
  y: number;
}

/** Directions from the dot to its name, in order of preference. */
const SIDES: Point[] = [{ x: 1, y: 0 }, { x: -1, y: 0 }, { x: 0, y: -1 }, { x: 0, y: 1 }];
const FONT = "700 10.5px Michroma, 'Titillium Web', sans-serif";
const NAME = { width: 40, height: 17 };
/** Seconds between looks at which names have room. Any quicker, and they flicker. */
const LOOK = 0.3;
const hit = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const around = (x: number, y: number, w: number, h: number): Box => ({ left: x - w, right: x + w, top: y - h, bottom: y + h });

/** The dots of every car but the one being followed. */
export class Pack {
  private tags = new Map<string, Tag>(DRIVERS.map((d) => [d.id, { code: d.code, colour: d.team.card[1], side: -1, shown: 0, x: 0, y: 0 }]));
  private since = LOOK;
  /** Cars have moved since names were last given out. */
  private stale = true;

  constructor(private session: Session) {}

  /** False while names still have to be given out, or are fading. It matters when the race is paused. */
  get settled() {
    return !this.stale && [...this.tags].every(([id, t]) => id === this.session.driver || t.shown === (t.side >= 0 ? 1 : 0));
  }

  /** The driver whose dot is under a pixel. */
  at({ x, y }: Point) {
    let best = { id: null as string | null, far: 16 };
    for (const [id, tag] of this.tags) {
      const far = Math.hypot(tag.x - x, tag.y - y);
      if (id !== this.session.driver && far < best.far) best = { id, far };
    }
    return best.id;
  }

  paint(ctx: CanvasRenderingContext2D, lens: Lens, setting: Setting, seconds: number) {
    const { radius, names, density } = setting;
    const { session, tags } = this;
    for (const { id, car } of session.field) {
      const tag = tags.get(id)!;
      const [x, y] = [lens.x(car.x, car.z), lens.y(car.x, car.z)];
      if (x !== tag.x || y !== tag.y) this.stale = names;
      tag.x = x;
      tag.y = y;
    }
    this.since += seconds;
    if (names && this.since >= LOOK) this.arrange(setting);

    ctx.setTransform(density, 0, 0, density, 0, 0);
    // The leader is drawn last, on top.
    const others = session.order.filter((id) => id !== session.driver).reverse();
    for (const id of others) {
      const tag = tags.get(id)!;
      ctx.beginPath();
      ctx.arc(tag.x, tag.y, radius + 1.5, 0, Math.PI * 2);
      ctx.fillStyle = 'rgb(8 8 12 / 0.85)';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(tag.x, tag.y, radius, 0, Math.PI * 2);
      ctx.fillStyle = tag.colour;
      ctx.fill();
    }
    if (!names) return;
    ctx.font = FONT;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const id of others) {
      const tag = tags.get(id)!;
      tag.shown = Math.max(0, Math.min(1, tag.shown + (tag.side >= 0 ? seconds : -seconds) / 0.18));
      if (tag.shown <= 0) continue;
      const { x, y } = this.nameAt(tag, Math.max(0, tag.side), radius);
      ctx.globalAlpha = tag.shown;
      ctx.fillStyle = 'rgb(12 12 18 / 0.8)';
      ctx.beginPath();
      ctx.roundRect(x - NAME.width / 2, y - NAME.height / 2, NAME.width, NAME.height, NAME.height / 2);
      ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.fillText(tag.code, x, y + 0.5);
    }
    ctx.globalAlpha = 1;
  }

  private nameAt(tag: Tag, side: number, radius: number): Point {
    const { x, y } = SIDES[side];
    return { x: tag.x + x * (radius + 4 + NAME.width / 2), y: tag.y + y * (radius + 3 + NAME.height / 2) };
  }

  /** Gives names to as many cars as there is room for, leaders first. A name that still fits stays where it is. */
  private arrange({ radius, solid, soft }: Setting) {
    this.since = 0;
    this.stale = false;
    const { session, tags } = this;
    const taken = solid();
    const discs = soft();
    for (const { id } of session.field) {
      const { x, y } = tags.get(id)!;
      taken.push(around(x, y, radius, radius));
    }
    for (const id of session.order) {
      if (id === session.driver) continue;
      const tag = tags.get(id)!;
      const box = (side: number) => {
        const { x, y } = this.nameAt(tag, side, radius);
        return around(x, y, NAME.width / 2 + 1, NAME.height / 2 + 1);
      };
      const tries = tag.side >= 0 ? [tag.side, 0, 1, 2, 3] : [0, 1, 2, 3];
      const free = tries.filter((side) => !taken.some((t) => hit(t, box(side))));
      tag.side = free.find((side) => !discs.some((t) => hit(t, box(side)))) ?? free[0] ?? -1;
      if (tag.side >= 0) taken.push(box(tag.side));
    }
  }
}
