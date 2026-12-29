import * as THREE from 'three';
import type { Session } from '../../session/session';
import { PIT_FRONT } from '../landmarks';
import type { Layout } from '../layout';

/**
 * A team's box, and the ways between it and the world. Places in a box are measured from
 * the middle of the car that stops there: x is towards the garage, y is up and z is ahead of
 * the car. Where the garages are on the right, all of it is a mirror image.
 */
export interface Box {
  team: string;
  /** Turns a place in the box into one in the world. */
  world: THREE.Matrix4;
  heading: number;
  x: number;
  z: number;
  /** How far away the front of the garage is. */
  garage: number;
  mirrored: boolean;
}

export function boxesOf(session: Session, { home, track: { half } }: Layout): Box[] {
  const { track, pits } = session.course;
  const { from, to } = PIT_FRONT;
  return session.stops.map(({ team, at }) => {
    const { x, z, heading } = track.at(at + track.length, pits.box * pits.side);
    const world = new THREE.Matrix4().makeRotationY(heading).scale(new THREE.Vector3(pits.side, 1, 1)).setPosition(x, 0, z);
    if (!home) return { team, world, heading, x, z, garage: half + 14.6 - pits.box, mirrored: pits.side < 0 };
    // Where a line to the left of the car meets the building.
    const [lx, lz] = [Math.cos(heading), -Math.sin(heading)];
    const [ux, uz] = [to[0] - from[0], to[1] - from[1]];
    const garage = ((from[0] - x) * uz - (from[1] - z) * ux) / (lx * uz - lz * ux);
    return { team, world, heading, x, z, garage, mirrored: false };
  });
}
