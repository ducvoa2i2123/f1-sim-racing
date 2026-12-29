import * as THREE from 'three';
import type { V3 } from '../car/frame';
import { loft } from '../car/geo';

/**
 * How the driver sits. The helmet, the HANS device, the body, the cockpit and the
 * onboard camera all take their places from here, so they fit each other.
 *
 * Everything is in the car's own space, in metres: +X is the car's left, +Y is up,
 * +Z is forward. "Head space" has the same axes, with its origin at `HEAD`.
 */

/** Centre of the head, which is the origin of head space. */
export const HEAD: V3 = [0, 0.79, 0.36];
/** Between the driver's eyes, in head space. */
export const EYE: V3 = [0, 0.018, 0.095];
/** Outside of the helmet shell, measured from `HEAD`. */
export const HELMET = { side: 0.127, top: 0.135, bottom: 0.13, front: 0.165, back: 0.155 };
/** The post on the left of the helmet that a HANS tether clips to, in head space. The right one mirrors it. */
export const TETHER_POST: V3 = [0.121, -0.012, -0.045];

/** The spine, from the base of the neck to the hips. The driver lies back at about 45 degrees. */
export const NECK: V3 = [0, 0.635, 0.265];
export const HIPS: V3 = [0, 0.3, 0.64];
/** Left shoulder and elbow. The right ones mirror them. The shoulder is the middle of the joint. */
export const SHOULDER: V3 = [0.178, 0.585, 0.315];
export const ELBOW: V3 = [0.196, 0.45, 0.53];

const spine = new THREE.Vector3(...HIPS).sub(new THREE.Vector3(...NECK));
const down = spine.clone().normalize();
/** Out of the chest. */
export const CHEST = new THREE.Vector3(1, 0, 0).cross(down).multiplyScalar(-1).normalize();

/** Distance along the spine, then half the width and half the depth of the body there. */
const BODY: V3[] = [
  [-0.03, 0.058, 0.055], [0.0, 0.088, 0.066], [0.03, 0.142, 0.08], [0.065, 0.184, 0.092], [0.11, 0.196, 0.104], [0.2, 0.18, 0.114],
  [0.32, 0.16, 0.11], [0.43, 0.166, 0.106], [0.52, 0.172, 0.1],
];

/** The driver's torso in overalls, without arms. The HANS device and the belts lie on this. */
export function torso() {
  const sections = BODY.map(([along, w, d]) => {
    const centre = new THREE.Vector3(...NECK).addScaledVector(down, along);
    return Array.from({ length: 48 }, (_, i): V3 => {
      const a = (i / 48) * Math.PI * 2;
      // Between an ellipse and a box, as a chest is.
      const [c, s] = [Math.cos(a), Math.sin(a)].map((v) => Math.sign(v) * Math.abs(v) ** 0.8);
      return centre.clone().addScaledVector(CHEST, s * d).add(new THREE.Vector3(c * w, 0, 0)).toArray() as V3;
    });
  });
  return loft(sections, { caps: true, per: 6 });
}
