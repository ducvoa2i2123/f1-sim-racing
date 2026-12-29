import * as THREE from 'three';
import type { V3 } from '../../car/frame';
import { smooth } from '../../car/geo';
import { TETHER_POST } from '../fit';
import { HALF, webbing } from './belts';
import { TAIL, type Seat } from './fittings';
import { between, strap } from './sheet';
import { TETHER_HEIGHT, type Shell } from './shell';

const WIDTH = 0.0185;
/** The posts stand straight out from the sides of the helmet. The clip sits this far out from `TETHER_POST`, under the head of the post. */
const STANDOFF = 0.002;
/** Rows of the strap between each pair of its stops. */
const PER = 3;

/** A place the strap goes through, and the way it faces there. */
interface Stop {
  at: THREE.Vector3;
  face: THREE.Vector3;
}

export interface Tether {
  geometry: THREE.BufferGeometry;
  /** Where the clip goes. */
  clip: Seat;
  /** Runs the strap to its post, for a head at this place in the car. */
  aim(head: THREE.Matrix4): void;
}

/**
 * The left tether (`side` 1) or the right one (-1). It crosses behind the neck
 * inside the collar, comes out through the slot, lies along the outside of the
 * collar and then runs free to the helmet.
 */
export function buildTether({ shell, centre, slot }: Shell, side: 1 | -1): Tether {
  const fixed: Stop[] = [];
  const put = (at: THREE.Vector3, face: THREE.Vector3) => fixed.push({ at: at.setX(at.x * side), face: face.setX(face.x * side) });
  /** The column where a row of the collar passes the height of the tether. */
  const level = (row: THREE.Vector3[]) => {
    const j = row.findIndex((p) => p.y < TETHER_HEIGHT);
    return j < 1 ? null : j - 1 + (row[j - 1].y - TETHER_HEIGHT) / (row[j - 1].y - row[j].y);
  };
  const gap = HALF + 0.0005;
  const normal = (i: number, j: number) => between(shell.normals, i, j).normalize();
  for (let i = centre; i < slot.row - 1; i += 2) {
    const j = level(shell.under[i])!;
    put(between(shell.under, i, j).addScaledVector(normal(i, j), -gap), normal(i, j));
  }
  put(between(shell.under, slot.row, slot.column).lerp(between(shell.top, slot.row, slot.column), 0.5), normal(slot.row, slot.column));
  for (let i = slot.row + 1; i < shell.top.length; i += 2) {
    const j = level(shell.top[i]);
    if (j === null) break;
    put(between(shell.top, i, j).addScaledVector(normal(i, j), gap), normal(i, j));
  }
  const last = fixed[fixed.length - 1].at;

  const clip: Seat = { at: new THREE.Vector3(), along: new THREE.Vector3(), out: new THREE.Vector3() };
  const turn = new THREE.Matrix3();
  /** The strap for the clip where it is now. */
  const lay = () => {
    // It lies on top of the clip's tail and ends under its clamp.
    const on = (distance: number, height: number): Stop =>
      ({ at: clip.at.clone().addScaledVector(clip.along, distance).addScaledVector(clip.out, height), face: clip.out });
    const stops = [...fixed, on(TAIL + 0.006, 0.0032), on(0.017, 0.0034)];
    const path = smooth(stops.map((s) => s.at.toArray() as V3), PER).map((p) => new THREE.Vector3(...p));
    const faces = path.map((_, i) => {
      const k = Math.min(stops.length - 2, Math.floor(i / PER));
      return stops[k].face.clone().lerp(stops[k + 1].face, i / PER - k).normalize();
    });
    return webbing(strap(path, faces, WIDTH, 3));
  };
  const point = (head: THREE.Matrix4) => {
    clip.out.set(side, 0, 0).applyMatrix3(turn.setFromMatrix4(head)).normalize();
    clip.at.set(TETHER_POST[0] * side, TETHER_POST[1], TETHER_POST[2]).applyMatrix4(head).addScaledVector(clip.out, STANDOFF);
    clip.along.subVectors(last, clip.at);
    clip.along.addScaledVector(clip.out, -clip.along.dot(clip.out)).normalize();
  };

  point(new THREE.Matrix4());
  const geometry = lay();
  return {
    geometry, clip,
    aim(head) {
      point(head);
      const fresh = lay();
      for (const name of ['position', 'normal', 'uv']) {
        const to = geometry.getAttribute(name) as THREE.BufferAttribute;
        to.copyArray(fresh.getAttribute(name).array as Float32Array).needsUpdate = true;
      }
    },
  };
}
