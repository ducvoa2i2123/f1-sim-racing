import * as THREE from 'three';
import { createOnboard } from '../cockpit/onboard';
import { findDriver } from '../session/driver';
import type { Session, Telemetry } from '../session/session';
import { FENCE_HEIGHT, LEFT, SIDES, sign, type Layout } from './layout';
import type { Box } from './pits/box';
import type { Racer } from './racer';
import './world.css';

export const VIEWS = { chase: 'Chase', cockpit: 'Cockpit', onboard: 'Onboard', trackside: 'Trackside', helicopter: 'Helicopter', pits: 'Pit box' } as const;
export type View = keyof typeof VIEWS;

const { damp, degToRad, radToDeg, clamp } = THREE.MathUtils;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

export interface Director {
  /** The camera for the current view. The cockpit view has its own. */
  readonly camera: THREE.PerspectiveCamera;
  view: View;
  /** True when the map lies over part of the picture, and when a list lies beside the map as well. */
  shared: boolean;
  crowded: boolean;
  /** The fixed cameras round the lap, for checks. */
  readonly posts: Post[];
  update(car: Telemetry, seconds: number, aspect: number): void;
  /** Where the picture is about: the car, or its box when the camera is there. */
  readonly subject: { x: number; z: number; heading: number };
}

/** Chooses where to look from. Every view is worked out from the car, so none can drift away from it. */
export function createDirector(session: Session, layout: Layout, racer: Racer, boxes: Box[]): Director {
  const camera = new THREE.PerspectiveCamera(50, 1, 0.4, 9000);
  const posts = placePosts(layout);
  /** The driver's own eyes, and how their head moves. */
  const eyes = createOnboard();
  const look = new THREE.Vector3();
  const last = { x: Infinity, z: 0, view: null as View | null, post: -1 };
  /** The box of the car being followed. */
  const home = () => boxes.find((b) => b.team === findDriver(session.driver)!.team.id)!;
  let time = 0;

  /**
   * Sets the lens. The narrower the window, the taller the picture, so the car always fits across it.
   * `lift` raises the picture where the map would cover the car, as a share of the height, and `aside` moves it left.
   */
  const lens = (degrees: number, aspect: number, near: number, across = 0, lift = 0, aside = 130) => {
    const tall = across ? radToDeg(2 * Math.atan(Math.tan(degToRad(across) / 2) / aspect)) : 0;
    camera.fov = Math.min(100, Math.max(degrees, tall));
    camera.aspect = aspect;
    camera.near = near;
    // The map covers the lower right corner, and in a narrow window that is where the car would be.
    const narrow = director.shared || director.crowded ? 1 - THREE.MathUtils.smoothstep(aspect, 0.85, 1.35) : 0;
    // With a list next to it, all of the bottom is taken, so the car goes above them both.
    const [over, up] = director.crowded ? [0, Math.max(lift, director.view === 'chase' ? 0.34 : 0.27)] : [aside, lift];
    if (narrow) camera.setViewOffset(1000 * aspect, 1000, over * aspect * narrow, 1000 * up * narrow, 1000 * aspect, 1000);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
  };
  /** Slow wandering between -1 and 1, different for each `k`. */
  const sway = (k: number, pace: number) => (calm.matches ? 0 : Math.sin(time * pace + k * 1.7) * 0.6 + Math.sin(time * pace * 1.73 + k * 4.1) * 0.4);
  /** Puts the camera at a point on the bodywork, `[up, forward]`, and looks `drop` metres down over every 10 ahead. */
  const ride = (up: number, ahead: number, car: Telemetry, drop: number, rough: number) => {
    camera.position.set(0, up, ahead).applyEuler(racer.body.rotation).applyEuler(racer.root.rotation).add(racer.root.position);
    // Looks a little into the corner, as drivers do.
    const yaw = car.heading + clamp(car.steer * 0.35, -0.1, 0.1);
    look.set(Math.sin(yaw) * 10, sway(3, 31) * rough * 10 - drop, Math.cos(yaw) * 10).add(camera.position);
    camera.up.set(0, 1, 0);
    camera.lookAt(look);
  };

  /** Height of the road under the car. */
  const ground = (car: Telemetry) => layout.circuit.rise(car.distance);
  const chase = { yaw: 0, back: 6.4, fov: 50 };
  const heli = { yaw: 0, goal: 0, x: 0, z: 0, wish: 24, height: 24 };
  const seat = new THREE.Vector3();
  const views: Record<View, (car: Telemetry, dt: number, aspect: number, cut: boolean) => void> = {
    chase(car, dt, aspect, cut) {
      const turn = Math.atan2(Math.sin(car.heading - chase.yaw), Math.cos(car.heading - chase.yaw));
      chase.yaw = cut ? car.heading : chase.yaw + turn * (1 - Math.exp(-dt / 0.11));
      const pace = clamp(car.speed / 90, 0, 1);
      const back = 5.7 + 0.9 * pace + clamp(car.pull * 0.022, -0.75, 0.3);
      chase.back = cut ? back : damp(chase.back, back, 4, dt);
      const fov = 43 + 13 * pace;
      chase.fov = cut ? fov : damp(chase.fov, fov, 3, dt);
      const [fx, fz] = [Math.sin(chase.yaw), Math.cos(chase.yaw)];
      const rough = pace * pace * 0.011;
      const up = ground(car);
      camera.position.set(car.x - fx * chase.back, up + 1.72 + sway(1, 23) * rough, car.z - fz * chase.back);
      look.set(car.x + fx * 7, up + 0.72 + sway(2, 19) * rough * 1.4, car.z + fz * 7);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      lens(chase.fov, aspect, 0.4, 50);
    },
    cockpit(car, dt, aspect, cut) {
      eyes.update(racer.body, car, dt, aspect, cut);
    },
    onboard(car, dt, aspect, cut) {
      // This camera sees the helmet, so it has to move as the driver's head does.
      eyes.update(racer.body, car, dt, aspect, cut);
      racer.nod(eyes.head);
      ride(1.13, 0.2, car, 2.0, clamp(car.speed / 90, 0, 1) * 0.0016);
      lens(60, aspect, 0.06, 66);
    },
    trackside(car, _dt, aspect) {
      const post = posts[last.post];
      camera.position.set(post.x, post.y, post.z);
      const far = Math.hypot(car.x - post.x, car.z - post.z);
      look.set(car.x + sway(4, 0.9) * 0.22, ground(car) + 0.75 + sway(5, 1.1) * 0.12, car.z + sway(6, 0.8) * 0.22);
      camera.up.set(0, 1, 0);
      camera.lookAt(look);
      // Zooms so the car keeps much the same size, and widens as it sweeps past.
      const size = 3.1 + far * 0.012;
      const away = Math.hypot(far, post.y);
      lens(clamp(radToDeg(2 * Math.atan(size / away)), 4.5, 46), aspect, 1.5, clamp(radToDeg(2 * Math.atan((size * 1.5) / away)), 6, 62), 0.1);
    },
    // High on the far side of the lane, over the cars that drive past, looking across the car at the garage.
    pits(_car, _dt, aspect) {
      const box = home();
      camera.position.copy(seat.set(-5.4, 3.5 + sway(7, 0.5) * 0.03, 6.4)).applyMatrix4(box.world);
      camera.up.set(0, 1, 0);
      camera.lookAt(seat.set(0.55, 0.75, 0.1).applyMatrix4(box.world));
      lens(48, aspect, 0.4, 52, 0.19, 0);
    },
    helicopter(car, dt, aspect, cut) {
      // Adds up the car's turning, so a half turn that comes quicker than the helicopter can follow never flips it over.
      heli.goal += Math.atan2(Math.sin(car.heading - heli.goal), Math.cos(car.heading - heli.goal));
      if (cut) heli.yaw = heli.goal = car.heading;
      else heli.yaw = damp(heli.yaw, heli.goal, 0.55, dt);
      const lead = clamp(car.speed * 0.14, 0, 12);
      const [tx, tz] = [car.x + Math.sin(car.heading) * lead, car.z + Math.cos(car.heading) * lead];
      // Moves along with the car, then closes the last of the gap gently.
      heli.x = cut ? tx : damp(heli.x + car.x - last.x, tx, 1.6, dt);
      heli.z = cut ? tz : damp(heli.z + car.z - last.z, tz, 1.6, dt);
      const a = heli.yaw + Math.PI - 0.5 + (calm.matches ? 0 : Math.sin(time * 0.07) * 0.35);
      const [ox, oz] = [Math.sin(a) * 37, Math.cos(a) * 37];
      // Climbs when something would come between it and the car, now or in a moment's time.
      const soon = layout.track.line(car.distance + car.speed * 0.9);
      const [mx, mz] = [soon.x - car.x, soon.z - car.z];
      let height = 24;
      while (height < 52 && !(clear(layout, heli.x + ox, height, heli.z + oz, car.x, car.z) && clear(layout, heli.x + ox + mx, height, heli.z + oz + mz, soon.x, soon.z))) height += 5;
      // Eased twice, so it neither starts nor stops climbing with a jerk.
      heli.wish = cut ? height : damp(heli.wish, height, height > heli.wish ? 2.2 : 0.4, dt);
      heli.height = cut ? height : damp(heli.height, heli.wish, 2.5, dt);
      camera.position.set(heli.x + ox, heli.height + sway(7, 0.6) * 0.5, heli.z + oz);
      camera.up.set(0, 1, 0);
      camera.lookAt(look.set(heli.x, ground(car), heli.z));
      lens(34, aspect, 6, 38, 0.2);
    },
  };

  const director: Director = {
    get camera() {
      return director.view === 'cockpit' ? eyes.camera : camera;
    },
    get subject() {
      return director.view === 'pits' ? home() : session.car;
    },
    posts,
    shared: true,
    crowded: false,
    view: 'chase',
    update(car, seconds, aspect) {
      time += seconds;
      const view = director.view;
      racer.show(view === 'cockpit' || view === 'onboard', view !== 'cockpit');
      // Anything the car could not have driven is a jump, so the camera jumps too.
      let cut = view !== last.view || Math.hypot(car.x - last.x, car.z - last.z) > 6 + car.speed * seconds * 2;
      // The cameras round the track cannot see into the lane, so the one at the box takes over while a car is close to it.
      const box = home();
      const stopping = view === 'trackside' && car.pit && Math.hypot(car.x - box.x, car.z - box.z) < 26;
      if (stopping) cut ||= last.post !== -2;
      if (stopping) last.post = -2;
      else if (view === 'trackside') {
        const post = postFor(posts, session.car.distance);
        cut ||= post !== last.post;
        last.post = post;
      }
      views[stopping ? 'pits' : view](car, seconds, aspect, cut);
      last.x = car.x;
      last.z = car.z;
      last.view = view;
    },
  };
  return director;
}

/** A fixed camera on a pole behind the fence. It has the picture while the car is between `from` and `to`. */
export interface Post {
  x: number;
  y: number;
  z: number;
  from: number;
  to: number;
}

function postFor(posts: Post[], distance: number) {
  for (let k = 0; k < posts.length; k++) if (distance < posts[k].to) return k;
  return posts.length - 1;
}

/** Whether a straight line from a camera to the car passes over everything on the way. */
function clear(layout: Layout, x: number, y: number, z: number, cx: number, cz: number, ground = 0) {
  const steps = Math.ceil(Math.hypot(cx - x, cz - z) / 1.6);
  for (let k = 0; k < steps; k++) {
    const t = k / steps;
    const h = y + (ground + 0.7 - y) * t;
    if (h < 40 && layout.heights.at(x + (cx - x) * t, z + (cz - z) * t) > h - 0.15) return false;
  }
  return true;
}

/** Whether a line between two places stays between the walls, so there is no fence to look through. */
function unfenced(layout: Layout, x: number, z: number, cx: number, cz: number) {
  const steps = Math.ceil(Math.hypot(cx - x, cz - z) / 3);
  for (let k = 1; k < steps; k++) if (!layout.onCourse(x + ((cx - x) * k) / steps, z + ((cz - z) * k) / steps, -0.35)) return false;
  return true;
}

/** Whether a small thing in the air is on the line between two places, or right beside the camera. */
function snagged(near: Layout['snags'], x: number, y: number, z: number, cx: number, cz: number) {
  const [dx, dy, dz] = [cx - x, 0.7 - y, cz - z];
  const far = dx * dx + dy * dy + dz * dz;
  for (const s of near) {
    const t = Math.min(1, Math.max(0, ((s.x - x) * dx + (s.y - y) * dy + (s.z - z) * dz) / far));
    if (Math.hypot(x + dx * t - s.x, y + dy * t - s.y, z + dz * t - s.z) < s.r + 0.35) return true;
  }
  return false;
}

/** Whether a mast, flag or tree is so close that it would fill the edge of the picture. */
function crowded(layout: Layout, x: number, z: number) {
  for (let a = -3; a <= 3; a += 1.5) for (let b = -3; b <= 3; b += 1.5) if (layout.heights.at(x + a, z + b) > FENCE_HEIGHT + 1) return true;
  return false;
}

/** Height in metres, and metres out from the face of the wall. The lowest looks through a gap in the fence. */
const MOUNTS = [[2.3, -0.62], [5.1, 1.1], [7.5, 1.1], [11, 1.1]];
/** The height each camera in turn would like best, so the lap is not all one kind of picture. */
const TASTE = [2.3, 7.5, 2.3, 5.1, 2.3, 11];

/**
 * Finds places round the lap that see the car coming, passing and leaving. Each
 * camera takes over where the last one ends, and nothing stands in its way.
 */
function placePosts(layout: Layout): Post[] {
  const { track, step } = layout;
  const L = track.length;
  const posts: Post[] = [];
  let from = 0;
  let before: number = LEFT;
  while (from < L - 40) {
    let best: (Post & { score: number; side: number }) | null = null;
    for (let ahead = 30; ahead <= 190; ahead += 10) {
      const s = from + ahead;
      const i = Math.round((s % L) / step) % layout.n;
      for (const side of SIDES) {
        if (layout.atGarages(i, side)) continue;
        for (const [tall, out] of MOUNTS) {
          const y = tall + layout.lift[i];
          const [x, z] = layout.point(i, (layout.reach[side][i] + out) * sign(side));
          if ((out > 0 && layout.heights.at(x, z) > y - 0.4) || crowded(layout, x, z)) continue;
          const near = layout.snags.filter((n) => Math.hypot(n.x - x, n.z - z) < 60);
          if (near.some((n) => Math.hypot(n.x - x, n.y - y, n.z - z) < 4)) continue;
          // A camera down at the wall would have the backs of these along one side of its picture.
          if (out < 0 && near.some((n) => n.board?.side === side && n.board.i < i)) continue;
          // On a fast stretch the car would flash past a close camera in an instant, so cut just before it does.
          const pass = track.line(s);
          const flash = Math.hypot(pass.x - x, pass.z - z, y);
          const fast = flash < 12.5 && layout.turns.every((t) => Math.abs(t.bend) < 1 / 90 || Math.abs(layout.along(i, t.at)) > 75);
          const last = fast ? s - 13 : s + 70;
          let to = from;
          while (to < Math.min(L, last)) {
            const spot = track.line(to);
            if (snagged(near, x, y, z, spot.x, spot.z)) break;
            if (out > 0 ? !clear(layout, x, y, z, spot.x, spot.z, layout.circuit.rise(to)) : !unfenced(layout, x, z, spot.x, spot.z)) break;
            to += 7;
          }
          if (to < (fast ? last : s + 14) && to < L) continue;
          // The car's own line must not run right under the camera either.
          const tight = fast ? 0 : Math.max(0, 8 - flash);
          const score = to - from + (fast ? 85 : 0) - tight * 25 - Math.abs(ahead - 115) * 0.35 - (side === before ? 22 : 0) - Math.abs(tall - TASTE[posts.length % TASTE.length]) * 8;
          if (!best || score > best.score) best = { x, y, z, from, to: Math.min(L, to), score, side };
        }
      }
    }
    if (!best) {
      // Nowhere sees far enough, so look down from high above the road for a moment.
      const [x, z] = layout.point(Math.round((from + 60) / step), 0);
      best = { x, y: 16, z, from, to: from + 90, score: 0, side: before };
    }
    posts.push({ x: best.x, y: best.y, z: best.z, from: best.from, to: best.to });
    before = best.side;
    from = best.to;
  }
  posts[posts.length - 1].to = L + 1;
  return posts;
}

/** The buttons that switch view. */
export function addButtons(host: HTMLElement, onPick: (view: View) => void) {
  const group = document.createElement('div');
  group.className = 'cameras';
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', 'Camera');
  const buttons = (Object.keys(VIEWS) as View[]).map((view) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.textContent = VIEWS[view];
    b.addEventListener('click', () => {
      press(view);
      onPick(view);
    });
    group.append(b);
    return { view, b };
  });
  const press = (view: View) => {
    for (const { view: own, b } of buttons) b.setAttribute('aria-pressed', String(own === view));
  };
  press('chase');
  host.append(group);
  return { group, press };
}
