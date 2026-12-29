import * as THREE from 'three';
import type { Session } from '../session/session';
import { DEPTH } from '../session/weather';
import { dice } from './shapes';
import type { Sky } from './sky';
import { WET } from './wet';

/** Metres each way of the block of falling rain that travels with the camera. */
const BLOCK = { wide: 26, high: 13 };
const DROPS = 9000;
/** Metres a second that drops fall, and seconds that a picture of one is smeared over. */
const FALL = 9;
const SMEAR = 1 / 45;
/** Puffs of spray behind each car, and seconds that one hangs in the air. */
const PUFFS = 40;
const HANG = 1.6;
/** How much of the drag from the car the spray keeps: it is pulled along at first. */
const DRAGGED = 0.16;

/** Makes the place as wet as the session's weather says: the sky, the falling rain, and the spray behind every car. */
export function addRain(parent: THREE.Object3D, session: Session, sky: Sky, rise: (distance: number) => number) {
  const { weather, course: { track } } = session;
  const random = dice(77);

  const drops = new THREE.BufferGeometry();
  const [place, end] = [new Float32Array(DROPS * 6), new Float32Array(DROPS * 2)];
  for (let i = 0; i < DROPS; i++) {
    const at = [random() * BLOCK.wide, random() * BLOCK.high, random() * BLOCK.wide];
    place.set([...at, ...at], i * 6);
    end[i * 2 + 1] = 1;
  }
  drops.setAttribute('position', new THREE.BufferAttribute(place, 3));
  drops.setAttribute('aEnd', new THREE.BufferAttribute(end, 1));
  const falling = {
    eye: { value: new THREE.Vector3() }, streak: { value: new THREE.Vector3() }, fallen: { value: 0 }, strength: { value: 0 }, tint: { value: new THREE.Color() },
  };
  const rain = new THREE.LineSegments(drops, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: falling,
    vertexShader: /* glsl */ `
      attribute float aEnd;
      uniform vec3 eye, streak;
      uniform float fallen;
      varying float vShow;
      void main() {
        const vec3 block = vec3(${BLOCK.wide.toFixed(1)}, ${BLOCK.high.toFixed(1)}, ${BLOCK.wide.toFixed(1)});
        // Drops stay where they are in the world. The block round the camera is filled with the ones that are there.
        vec3 p = position - vec3(0.0, fallen, 0.0);
        p = eye + mod(p - eye, block) - block * 0.5;
        float away = distance(p, eye);
        vShow = smoothstep(0.5, 1.6, away) * (1.0 - smoothstep(6.0, 13.0, away)) * step(0.0, p.y) * (1.0 - 0.75 * aEnd);
        gl_Position = projectionMatrix * viewMatrix * vec4(p + streak * aEnd, 1.0);
      }`,
    fragmentShader: 'uniform vec3 tint; uniform float strength; varying float vShow; void main() { gl_FragColor = vec4(tint, vShow * strength);\n#include <colorspace_fragment>\n}',
  }));
  rain.frustumCulled = false;
  rain.renderOrder = 8;
  rain.visible = false;

  const many = session.field.length * PUFFS;
  const puff = new THREE.InstancedBufferGeometry();
  puff.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0]), 3));
  puff.setIndex([0, 1, 2, 0, 2, 3]);
  const [spots, looks] = [0, 1].map(() => new THREE.InstancedBufferAttribute(new Float32Array(many * 4), 4).setUsage(THREE.DynamicDrawUsage));
  // Middle and size, then how solid it is, its turn, and its own number.
  puff.setAttribute('aSpot', spots);
  puff.setAttribute('aLook', looks);
  const spray = new THREE.Mesh(puff, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, uniforms: { tint: falling.tint },
    vertexShader: /* glsl */ `
      attribute vec4 aSpot, aLook;
      varying vec2 vAt; varying float vSolid, vSeed;
      void main() {
        vec4 middle = viewMatrix * vec4(aSpot.xyz, 1.0);
        float c = cos(aLook.y), s = sin(aLook.y);
        vAt = position.xy;
        vSeed = aLook.z;
        // It thins out right in front of the camera, or it would hide everything.
        vSolid = aLook.x * smoothstep(0.6, 2.5, -middle.z) * mix(0.22, 1.0, smoothstep(4.0, 11.0, -middle.z));
        middle.xy += mat2(c, s, -s, c) * position.xy * aSpot.w;
        gl_Position = projectionMatrix * middle;
      }`,
    fragmentShader: /* glsl */ `
      uniform vec3 tint; varying vec2 vAt; varying float vSolid, vSeed;
      float spot(vec2 p) { return fract(sin(dot(p, vec2(12.99, 78.23)) + vSeed) * 43758.5); }
      float cloud(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(spot(i), spot(i + vec2(1, 0)), f.x), mix(spot(i + vec2(0, 1)), spot(i + vec2(1, 1)), f.x), f.y); }
      void main() {
        float r = dot(vAt, vAt);
        if (r > 1.0) discard;
        float soft = (1.0 - r) * (1.0 - r);
        gl_FragColor = vec4(tint, vSolid * soft * (0.35 + 0.95 * cloud(vAt * 2.2 + 5.0)));
        #include <colorspace_fragment>
      }`,
  }));
  spray.frustumCulled = false;
  spray.renderOrder = 7;
  spray.visible = false;
  parent.add(rain, spray);

  const odds = Array.from({ length: PUFFS }, () => [random(), random(), random(), random()]);
  /** Fills in the spray behind every car. */
  const throwSpray = (clock: number) => {
    const [at, look] = [spots.array, looks.array] as Float32Array[];
    let n = 0;
    session.field.forEach(({ car }, i) => {
      const pace = Math.min(1, car.speed / 85);
      const strength = Math.min(1, weather.water / 0.45) * pace * Math.sqrt(pace) * (car.compound.tread === 'wet' ? 1.15 : 1);
      if (car.pit || strength < 0.03) return;
      odds.forEach(([a, b, c, d], k) => {
        // Closer together near the car, where it is still being thrown up.
        const age = ((clock / HANG + k / PUFFS + i * 0.137) % 1) ** 1.8;
        const old = age * HANG;
        const behind = 2.1 + car.speed * old * (1 - DRAGGED * (1 - age));
        const spread = (a - 0.5) * (1.5 + 2.2 * age);
        const { x, z } = track.at(car.distance - behind + track.length, car.left + spread);
        const o = n++ * 4;
        at[o] = x;
        at[o + 1] = rise(car.distance) + 0.3 + (0.5 + 2.1 * b) * (1 - Math.exp(-old * 3.4)) * (0.3 + 0.7 * pace);
        at[o + 2] = z;
        at[o + 3] = 0.5 + (1.5 + 1.3 * c) * Math.sqrt(age) * (0.5 + pace);
        look[o] = strength * 0.5 * Math.min(1, age * 30) * (1 - age) ** 1.3;
        look[o + 1] = d * 6.3 + old * (d - 0.5);
        look[o + 2] = k + i * 31;
      });
    });
    puff.instanceCount = n;
    spray.visible = n > 0;
    for (const list of [spots, looks]) {
      list.clearUpdateRanges();
      list.addUpdateRange(0, n * 4);
      list.needsUpdate = true;
    }
  };

  const last = new THREE.Vector3(Infinity, 0, 0);
  const speed = new THREE.Vector3();
  let clock = 0;
  return (seconds: number, camera: THREE.Camera) => {
    const { rain: hard, water, rest } = weather;
    WET.line.value = water;
    WET.rest.value = rest;
    WET.rain.value = Math.min(1, hard / DEPTH.light) * 0.5 + Math.min(1, hard / DEPTH.heavy) * 0.5;
    // Clouds come over before the rain is at its hardest.
    const gloom = 1 - Math.exp(-hard * 4);
    sky.darken(gloom, WET.rain.value);
    if (session.running) {
      clock += seconds;
      WET.clock.value = clock;
    }
    rain.visible = hard > 0.01;
    if (rain.visible) {
      const eye = camera.position;
      // How fast the camera moves, which makes the drops come at it. A cut to another camera is not a movement.
      if (session.running) speed.subVectors(eye, last).divideScalar(Math.max(seconds, 1e-3));
      if ((session.running && seconds < 1e-3) || speed.length() > 130) speed.set(0, 0, 0);
      last.copy(eye);
      falling.eye.value.copy(eye);
      falling.fallen.value = (clock * FALL) % BLOCK.high;
      falling.streak.value.set(0.6, -FALL, 0.3).sub(speed).multiplyScalar(-SMEAR);
      falling.strength.value = 0.2 + 0.22 * WET.rain.value;
      drops.setDrawRange(0, Math.round(DROPS * (0.25 + 0.75 * WET.rain.value) * Math.min(1, hard * 8)) * 2);
    }
    // A little brighter than the air behind them, or they would not show.
    falling.tint.value.copy(sky.mist).multiplyScalar(1.4);
    if (water > 0.02 || spray.visible) throwSpray(clock);
  };
}
