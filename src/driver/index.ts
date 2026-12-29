import * as THREE from 'three';
import type { Car } from '../car';
import { buildBody } from './body';
import { HEAD } from './fit';
import { buildHans } from './hans';
import { buildHelmet, helmetFor, type HelmetDesign } from './helmet';

/** Overalls for each team: the main cloth, then the stripes and panels. */
const OVERALLS: Record<string, [string, string]> = {
  mercedes: ['#17191c', '#00b9a7'],
  ferrari: ['#c8060f', '#f4f4f2'],
  redbull: ['#101c5e', '#e2132c'],
  mclaren: ['#ff8412', '#1a1b1e'],
  racingbulls: ['#eef0f3', '#1447c9'],
  alpine: ['#1c62ad', '#ff78c8'],
  haas: ['#eceef0', '#e6141e'],
  audi: ['#1a1b1e', '#e0261f'],
  williams: ['#1b30c8', '#e6e8ec'],
  astonmartin: ['#0a5a49', '#d3df22'],
  cadillac: ['#191a1d', '#dcdddf'],
};

export interface Driver {
  /**
   * Dresses the driver. `driver` is a three-letter id such as 'ham', and `team`
   * an id from `livery/teams.ts`. Without a `design`, it is the driver's first helmet.
   */
  setDriver(driver: string, team: string, design?: HelmetDesign): Promise<void>;
  /** Keeps the arms on the steering wheel. Call after the wheel has turned. */
  follow(): void;
  /** Changes gear: the fingers of the right hand pull for a higher gear, and the left for a lower one. */
  shift(way: 'up' | 'down'): void;
  /** Moves the fingers on. Call once a frame. */
  animate(seconds: number): void;
  /** Moves the helmet and the tethers with the head. `head` is in head space, as the onboard camera gives it. */
  nod(head: THREE.Object3D): void;
  /** The head has to be hidden from a camera at the driver's own eye, which would be inside the helmet. */
  show(head: boolean, body: boolean): void;
}

/** Puts a driver in the car: helmet, HANS device, belts, overalls and gloves. */
export function buildDriver(car: Car): Driver {
  const body = buildBody(car.steering);
  const hans = buildHans();
  const helmet = buildHelmet();
  const head = new THREE.Group();
  head.position.set(...HEAD);
  head.add(helmet.group);
  hans.follow(head);
  car.root.add(body.group, hans.group, head);

  return {
    async setDriver(driver, team, design = helmetFor(driver, team)) {
      // The helmet loads first, so the driver changes clothes and helmet together.
      await helmet.setDesign(design);
      body.setColours(...(OVERALLS[team] ?? OVERALLS.cadillac));
    },
    follow: body.follow,
    shift: body.shift,
    animate: body.animate,
    nod(moved) {
      head.position.set(...HEAD).add(moved.position);
      head.quaternion.copy(moved.quaternion);
      hans.follow(head);
    },
    show(showHead, showBody) {
      head.visible = showHead;
      body.group.visible = hans.group.visible = showBody;
      for (const hand of body.hands) hand.visible = showBody;
    },
  };
}
