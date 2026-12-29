import * as THREE from 'three';
import { EYE, HEAD } from '../driver/fit';

/** What moves the driver's head. The units and signs are the same as in `Telemetry`. */
export interface Motion {
  /** Metres a second. */
  speed: number;
  /** Angle of the front wheels in radians, positive to the left. */
  steer: number;
  /** Speeding up and cornering, in m/s². Positive is forward, and to the left. */
  pull: number;
  side: number;
}

export interface Onboard {
  readonly camera: THREE.PerspectiveCamera;
  /** How the head has moved, in head space. It is at zero when the car stands still, so a helmet can simply copy it. */
  readonly head: THREE.Object3D;
  /** `body` is the car's root, wherever it is in the world. Pass `cut` when the car or the view has jumped. */
  update(body: THREE.Object3D, motion: Motion, seconds: number, aspect: number, cut?: boolean): void;
}

const { clamp, degToRad, lerp, smoothstep } = THREE.MathUtils;
const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** The camera is the right eye, not the bridge of the nose, so the halo's post does not cover the road ahead. */
const RIGHT_EYE = new THREE.Vector3(EYE[0] - 0.032, EYE[1], EYE[2]);
/** The head turns on the top of the neck, a little below and behind its centre. */
const PIVOT = new THREE.Vector3(0, -0.1, -0.03);
const SEAT = new THREE.Vector3(...HEAD);

/** Where the eyes rest, on top of how the head moves: a little to the left, a little down, and not quite level. */
const GLANCE = { left: 14, down: 11, tilt: 3.5 };
/** Height of the picture in degrees, in a wide window and in the narrowest one. */
const TALL = { wide: 58, narrow: 88 };

/** A value that is pulled to its goal without overshooting. The formula is exact, so slow frames cannot upset it. */
class Spring {
  at = 0;
  private pace = 0;
  constructor(private stiffness: number) {}
  move(goal: number, seconds: number, cut: boolean) {
    if (cut) this.pace = 0;
    const gap = cut ? 0 : this.at - goal;
    const run = this.pace + this.stiffness * gap;
    const fade = Math.exp(-this.stiffness * seconds);
    this.at = goal + (gap + run * seconds) * fade;
    this.pace = (this.pace - this.stiffness * run * seconds) * fade;
    return this.at;
  }
}

/** The view out of the driver's own eye. */
export function createOnboard(): Onboard {
  const camera = new THREE.PerspectiveCamera(TALL.wide, 1, 0.05, 9000);
  const head = new THREE.Object3D();
  head.rotation.order = 'YXZ';
  const look = new Spring(7);
  const roll = new Spring(8);
  const nod = new Spring(9);
  const slide = new Spring(9);
  const surge = new Spring(9);
  const eyes = new THREE.Quaternion();
  const turn = new THREE.Euler(0, 0, 0, 'YXZ');
  const spot = new THREE.Vector3();
  let time = 0;
  let started = false;

  /** A quick tremble between about -1 and 1, different for each `k`. */
  const tremble = (k: number) => Math.sin(time * 71 + k * 1.9) * 0.5 + Math.sin(time * 113 + k * 4.3) * 0.32 + Math.sin(time * 167 + k * 2.7) * 0.18;

  return {
    camera,
    head,
    update(body, { speed, steer, pull, side }, seconds, aspect, cut = false) {
      time += seconds;
      cut ||= !started;
      started = true;
      const still = calm.matches;
      const pace = clamp(speed / 90, 0, 1);
      const push = still ? 0 : 1;

      // Drivers look into the corner, and tip the head into it so the cornering force does not bend their neck.
      const yaw = look.move(clamp(steer * 1.15, -0.34, 0.34), seconds, cut);
      const lean = roll.move(clamp(side * 0.0026, -0.12, 0.12) * push, seconds, cut);
      // The force still wins a little: outwards in corners, forward under braking, and back when the car speeds up.
      const out = slide.move(clamp(-side * 0.0004, -0.018, 0.018) * push, seconds, cut);
      const ahead = surge.move(clamp(-pull * 0.0004, -0.008, 0.02) * push, seconds, cut);
      const bow = nod.move(clamp(-pull * 0.0009, -0.015, 0.045) * push, seconds, cut);
      const shake = pace * pace * push;

      head.rotation.set(bow + tremble(1) * shake * 0.0016, yaw + tremble(2) * shake * 0.0009, -lean + tremble(3) * shake * 0.0012);
      head.position.set(out + tremble(4) * shake * 0.0005, tremble(5) * shake * 0.0011, ahead).add(PIVOT);
      head.position.sub(spot.copy(PIVOT).applyQuaternion(head.quaternion));

      // The narrower the window, the taller the picture, so the whole steering wheel still fits across it.
      const wide = smoothstep(aspect, 0.45, 1.5);
      camera.fov = lerp(TALL.narrow, TALL.wide, wide);
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      // Turned by a share of the picture's width, so the road ahead sits in the same place in every window.
      const half = Math.atan(Math.tan(degToRad(camera.fov / 2)) * aspect);
      // It gives way at speed and in right-hand corners, where it would hide where the car is going.
      const left = Math.min(degToRad(GLANCE.left), half * 0.32) * lerp(1, 0.7, smoothstep(speed, 10, 60)) * clamp(1 + yaw / 0.13, 0, 1);
      turn.set(-degToRad(GLANCE.down), Math.PI + left, degToRad(GLANCE.tilt));

      body.updateWorldMatrix(true, false);
      camera.position.copy(RIGHT_EYE).applyQuaternion(head.quaternion).add(head.position).add(SEAT).applyMatrix4(body.matrixWorld);
      camera.quaternion.setFromRotationMatrix(body.matrixWorld).multiply(head.quaternion).multiply(eyes.setFromEuler(turn));
      camera.updateMatrixWorld();
    },
  };
}
