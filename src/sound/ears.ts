import type { View } from '../hanoi/cameras';
import { findDriver } from '../session/driver';
import type { Entrant, Session, Telemetry } from '../session/session';
import { FIELDS, makerOf, type Order } from './engine';

/** How many engines play at once: the car being followed, and the ones that are loudest from where the camera is. */
export const VOICES = 8;

/** Where the sound is heard from, and which way is right, as a flat direction of length 1. */
export interface Ear {
  x: number;
  y: number;
  z: number;
  right: { x: number; z: number };
  view: View;
}

/** Metres a second. */
const SOUND = 343;
/** Another car has to be this much louder to take a voice away, so that they do not keep swapping. */
const HOLD = 1.35;
const clamp = (x: number, low = 0, high = 1) => Math.min(high, Math.max(low, x));

/** What the engine of a car is doing, whoever hears it. */
function working(car: Telemetry) {
  const kmh = car.speed * 3.6;
  // Standing still, on the grid or in the box.
  if (car.speed < 0.5) return { load: car.rpm > 7000 ? 0.34 : 0.1, pops: car.rpm > 7000 ? 0.45 : 0.04, motor: 0, limiter: 0 };
  const limiter = Number(car.pit && kmh > 77 && kmh < 81.5);
  // The 2026 engines keep running in slow corners and under braking, to charge the battery.
  const charging = 0.24 + 0.2 * clamp(Math.abs(car.side) / 28) + 0.1 * car.brake;
  return {
    load: limiter ? 0.55 : Math.max(car.throttle, charging),
    pops: car.throttle < 0.08 && car.rpm > 8200 ? 0.14 : 0.01,
    // It helps up to 290 km/h, fades by 345, and charges under braking.
    motor: Math.max(car.throttle * clamp((345 - kmh) / 55), car.brake * 0.9),
    limiter,
  };
}

/**
 * Works out what every voice should play, once a frame. Riding along, the car being followed
 * fills the picture and the others come from their own places. From the side of the road, all
 * of them do, and their notes drop as they go past.
 */
export function createEars(session: Session) {
  const list = new Float32Array(VOICES * FIELDS.length).fill(-1);
  /** The car on each voice. The first is always the one being followed. */
  const cars: (string | null)[] = Array.from({ length: VOICES }, () => null);
  const number = new Map(session.field.map((e, i) => [e.id, i]));
  const makers = new Map(session.field.map((e) => [e.id, makerOf(findDriver(e.id)!.team.id)]));

  /** How a car sounds from a place outside it. */
  const from = (ear: Ear, car: Telemetry, own: Telemetry) => {
    const [dx, dy, dz] = [car.x - ear.x, 0.4 - ear.y, car.z - ear.z];
    const far = Math.max(0.5, Math.hypot(dx, dy, dz));
    const roadside = ear.view === 'trackside' || ear.view === 'pits';
    const near = roadside ? 13 : ear.view === 'helicopter' ? 30 : 7;
    let loud = (near / (near + far)) ** 1.2 * (roadside ? 1 : 1.25);
    // The exhaust points back, so a car is louder and brighter once it has gone past.
    const [hx, hz] = [Math.sin(car.heading), Math.cos(car.heading)];
    const behind = (hx * dx + hz * dz) / far;
    loud *= 0.8 + 0.2 * behind;
    let tone = (15_000 / (1 + far / 85)) * (0.8 + 0.2 * behind);
    // How quickly the gap closes. A camera that rides along moves with its own car.
    const [vx, vz] = roadside ? [0, 0] : [Math.sin(own.heading) * own.speed, Math.cos(own.heading) * own.speed];
    const closing = -((hx * car.speed - vx) * dx + (hz * car.speed - vz) * dz) / far;
    if (ear.view === 'cockpit') {
      loud *= 0.8;
      tone = Math.min(tone, 4200);
    }
    const side = ((dx * ear.right.x + dz * ear.right.z) / Math.max(far, 4)) * 0.85;
    const angle = ((side + 1) * Math.PI) / 4;
    return {
      loud, tone, air: 0,
      pitch: SOUND / (SOUND - clamp(closing, -95, 95)),
      left: loud * Math.cos(angle), right: loud * Math.sin(angle),
      mech: 0.7 * clamp(1 - far / 45) * (1 - 0.4 * behind), echo: loud * (0.16 + 0.3 * clamp(far / 70)),
    };
  };
  /** How the car being followed sounds to someone on board. */
  const aboard = (ear: Ear, car: Telemetry) => {
    const inside = ear.view === 'cockpit';
    const loud = inside ? 0.4 : 0.5;
    return { loud, pitch: 1, left: loud, right: loud, tone: inside ? 4800 : 11_000, mech: inside ? 1.5 : 1.1, echo: 0.03, air: (inside ? 0.2 : 0.3) * (car.speed / 90) ** 2 };
  };

  const write = (voice: number, entrant: Entrant | undefined, heard: ReturnType<typeof from> | null) => {
    if (!entrant || !heard) {
      list[voice * FIELDS.length] = -1;
      return;
    }
    const { car, id } = entrant;
    const { loud: _, ...rest } = heard;
    const order: Order = { car: number.get(id)!, maker: makers.get(id)!, rpm: car.rpm, gear: car.gear, speed: car.speed, ...working(car), ...rest };
    FIELDS.forEach((f, i) => (list[voice * FIELDS.length + i] = order[f]));
  };

  /** Fills the list for the sound thread. It is the same list every time. */
  return (ear: Ear) => {
    const own = session.car;
    const riding = ear.view === 'cockpit' || ear.view === 'onboard';
    const others = session.field.filter((e) => e.id !== session.driver).map((entrant) => ({ entrant, heard: from(ear, entrant.car, own) }));
    const rank = (o: (typeof others)[number]) => o.heard.loud * (cars.includes(o.entrant.id) ? HOLD : 1);
    const wanted = others.sort((a, b) => rank(b) - rank(a)).slice(0, VOICES - 1);
    const me = session.field.find((e) => e.id === session.driver)!;
    cars[0] = me.id;
    write(0, me, riding ? aboard(ear, own) : from(ear, own, own));
    // Cars that are still wanted keep their voices, and the rest take what is left.
    for (let v = 1; v < VOICES; v++) if (!wanted.some((o) => o.entrant.id === cars[v])) cars[v] = null;
    for (const o of wanted) if (cars.indexOf(o.entrant.id, 1) < 0) cars[cars.indexOf(null, 1)] = o.entrant.id;
    for (let v = 1; v < VOICES; v++) {
      const o = wanted.find((w) => w.entrant.id === cars[v]);
      write(v, o?.entrant, o?.heard ?? null);
    }
    return list;
  };
}
