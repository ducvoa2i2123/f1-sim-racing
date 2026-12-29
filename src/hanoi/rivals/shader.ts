import * as THREE from 'three';
import { FRONT_HINGE, FRONT_TRAVEL, REAR_HINGE, REAR_TRAVEL } from '../../car/parts/aero';
import { SUN } from '../sky';
import { WET } from '../wet';
import { HELMET_GRID } from './looks';
import { FLAPS, STUFF } from './parts';

/** Numbers for one car in one frame: where it is, how it moves, and how it looks. See `POSE`. */
export const PER_CAR = 16;
/** Metres that the jacks raise a car. */
export const JACKED = 0.09;

/**
 * Every rival's own small shadow map is a tile of one picture, seen from the sun.
 * A tile covers `SPAN` metres each way, which leaves room round a car.
 */
export const TILES = { across: 6, down: 4, size: 384 };
export const SPAN = 6.6;
const DEEP = 8;

/** Two directions across the sunlight, so any place can be measured as the sun sees it. */
const ACROSS = new THREE.Vector3(0, 1, 0).cross(SUN).normalize();
const UP = SUN.clone().cross(ACROSS).normalize();
const vec = (v: THREE.Vector3) => `vec3(${v.toArray().map((n) => n.toFixed(6)).join(', ')})`;

/** Finds a place in a car's own tile: across and up from 0 to 1, then how far from the sun. */
export const SEEN = /* glsl */ `
  vec3 fromSun(vec3 world, vec2 car) {
    vec3 p = world - vec3(car.x, 0.45, car.y);
    return vec3(dot(p, ${vec(ACROSS)}) / ${SPAN.toFixed(2)} + 0.5, dot(p, ${vec(UP)}) / ${SPAN.toFixed(2)} + 0.5, 0.5 - dot(p, ${vec(SUN)}) / ${DEEP.toFixed(1)});
  }
  vec2 inTile(vec2 at, float tile) {
    return (vec2(mod(tile, ${TILES.across.toFixed(1)}), floor(tile / ${TILES.across.toFixed(1)})) + at) / vec2(${TILES.across.toFixed(1)}, ${TILES.down.toFixed(1)});
  }`;

/** Puts one corner of the light car where it belongs on the circuit. */
export const POSE = /* glsl */ `
  /** x, z, then the sine and cosine of its heading. */
  attribute vec4 aPlace;
  /** Turn of the wheels, steering, then the lean forwards and sideways. */
  attribute vec4 aMotion;
  /** Number of the car, brake light, how blurred the wheels are, and its shadow tile. */
  attribute vec4 aLook;
  /** How far open the flaps of the front and rear wings are, in one number, which tyre is on, how far up on the jacks it is, and the wheels that are off, one bit for each. */
  attribute vec4 aMore;
  /** Kind of stuff, what it moves with, roughness, metalness. */
  attribute vec4 aPart;
  uniform vec3 hubs[4];
  uniform vec4 tints[88];
  vec3 turnX(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z); }
  vec3 turnY(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x + s * p.z, p.y, c * p.z - s * p.x); }
  vec3 turnZ(vec3 p, float a) { float c = cos(a), s = sin(a); return vec3(c * p.x - s * p.y, s * p.x + c * p.y, p.z); }
  /** Turns something about the front flaps' hinge. */
  vec3 turnAbout(vec3 p, float a) {
    const vec3 k = ${vec(FRONT_HINGE.along)};
    return p * cos(a) + cross(k, p) * sin(a) + k * dot(k, p) * (1.0 - cos(a));
  }
  void pose(inout vec3 p, inout vec3 n) {
    int wheel = int(aPart.y + 0.5);
    if (wheel > 0 && wheel < ${FLAPS.rear}) {
      int kind = int(aPart.x + 0.5);
      float cover = tints[int(aLook.x + 0.5) * 4 + 1].w;
      // Spokes at a standstill, a grey disc at speed, and neither where the team runs a printed cover.
      bool hidden = kind == ${STUFF.cover} ? cover < 0.5 : kind == ${STUFF.rim} ? aLook.z > 0.5 : kind == ${STUFF.veil} ? aLook.z <= 0.5 || cover > 0.5 : false;
      if (hidden || ((int(aMore.w + 0.5) >> (wheel - 1)) & 1) == 1) p = vec3(0.0);
      p = turnX(p, aMotion.x);
      n = turnX(n, aMotion.x);
      if (wheel < 3) {
        p = turnY(p, aMotion.y);
        n = turnY(n, aMotion.y);
      }
      p += hubs[wheel - 1];
    } else {
      if (wheel == ${FLAPS.rear}) {
        const vec3 hinge = vec3(0.0, ${REAR_HINGE[1].toFixed(4)}, ${REAR_HINGE[0].toFixed(4)});
        float swing = fract(aMore.x) / 0.99 * ${(-REAR_TRAVEL).toFixed(4)};
        p = turnX(p - hinge, swing) + hinge;
        n = turnX(n, swing);
      } else if (wheel == ${FLAPS.front}) {
        // The hinge is given for the left, and the right is its mirror image.
        vec3 side = vec3(p.x < 0.0 ? -1.0 : 1.0, 1.0, 1.0);
        const vec3 hinge = ${vec(new THREE.Vector3(...FRONT_HINGE.at))};
        float swing = floor(aMore.x) * 0.01 * ${(-FRONT_TRAVEL).toFixed(4)};
        p = (turnAbout(p * side - hinge, swing) + hinge) * side;
        n = turnAbout(n * side, swing) * side;
      }
      p = turnX(turnZ(p, aMotion.w), aMotion.z);
      n = turnX(turnZ(n, aMotion.w), aMotion.z);
    }
    p = vec3(aPlace.w * p.x + aPlace.z * p.z + aPlace.x, p.y + aMore.z * ${JACKED}, aPlace.w * p.z - aPlace.z * p.x + aPlace.y);
    n = vec3(aPlace.w * n.x + aPlace.z * n.z, n.y, aPlace.w * n.z - aPlace.z * n.x);
  }`;

export interface Uniforms {
  hubs: { value: THREE.Vector3[] };
  /** Four for each car: halo post and matte paint, place of the helmet and wheel covers, livery sheet, overalls. */
  tints: { value: THREE.Vector4[] };
  sheets: { value: THREE.Texture };
  /** The sun's view of every car, in tiles. */
  shade: { value: THREE.Texture };
}

/** Reads how much sun reaches a place past its own car. */
const SHADE = /* glsl */ `
  uniform highp sampler2DShadow shade;
  float ownSun(vec3 at, float tile, float bias) {
    if (tile < -0.5 || at.x < 0.01 || at.y < 0.01 || at.x > 0.99 || at.y > 0.99) return 1.0;
    return getShadow(shade, vec2(${(TILES.across * TILES.size).toFixed(1)}, ${(TILES.down * TILES.size).toFixed(1)}), 1.0, -bias, 1.6, vec4(inTile(at.xy, tile), at.z, 1.0));
  }`;

/** One material for everything on the car, so each level of detail is a single drawing. It copies the full car's materials. */
export function paintMaterial(uniforms: Uniforms, printed: number) {
  const m = new THREE.MeshPhysicalMaterial({ clearcoat: 1, clearcoatRoughness: 0.08, side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        ${POSE}
        ${SEEN}
        attribute vec4 aColour;
        varying vec2 vPicture;
        varying vec4 vColour;
        varying vec3 vSeen;
        varying vec3 vWheel;
        flat varying vec4 vStuff;
        flat varying vec4 vCar;`)
      .replace('#include <beginnormal_vertex>', /* glsl */ `
        // On a wheel, where it is round the hub.
        vWheel = aPart.y > 0.5 && aPart.y < 4.5 ? position : vec3(0.0);
        vec3 posed = position;
        vec3 objectNormal = normal;
        pose(posed, objectNormal);
        vPicture = uv;
        vColour = aColour;
        vStuff = vec4(aPart.x, aPart.z / 255.0, aPart.w / 255.0, aLook.y);
        vCar = vec4(aLook.x, aLook.z, aLook.w, aMore.y);
        vSeen = fromSun(posed + objectNormal * 0.02, aPlace.xy);`)
      .replace('#include <begin_vertex>', 'vec3 transformed = posed;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform vec4 tints[88];
        uniform highp sampler2DArray sheets;
        varying vec2 vPicture;
        varying vec4 vColour;
        varying vec3 vSeen;
        varying vec3 vWheel;
        flat varying vec4 vStuff;
        flat varying vec4 vCar;`)
      .replace('#include <map_fragment>', /* glsl */ `
        int stuff = int(vStuff.x + 0.5);
        int car = int(vCar.x + 0.5) * 4;
        vec4 post = tints[car], helmet = tints[car + 1], stripe = tints[car + 2], suit = tints[car + 3];
        float coat = vColour.a, coatRough = 0.2, rough = vStuff.y;
        // Worked out before any branch, or the card would choose the wrong size of picture along the joins.
        vec2 dx = dFdx(vPicture), dy = dFdy(vPicture);
        // Dark colours were stored as square roots, to keep their steps fine.
        vec3 base = vColour.rgb * vColour.rgb;
        vec3 glow = vec3(0.0);
        if (stuff == ${STUFF.sheet}) {
          base = textureGrad(sheets, vec3(vPicture, stripe.w), dx, dy).rgb;
          coatRough = 0.08;
          if (post.w > 0.5) { rough = 0.55; coat = 0.25; coatRough = 0.45; }
          // The inside of a body panel is bare and dark.
          if (!gl_FrontFacing) base = vec3(0.006);
        } else if (stuff == ${STUFF.cover}) base = textureGrad(sheets, vec3(vPicture, stripe.w), dx, dy).rgb;
        else if (stuff == ${STUFF.sidewall}) {
          int side = int(vCar.w * 2.0 + step(0.5, vCar.y) + 0.5);
          vec2 corner = vec2(float(side & 1), float((side >> 1) & 1));
          vec3 printed = textureGrad(sheets, vec3((vPicture + corner) * 0.5, ${printed.toFixed(1)} + float(side >> 2)), dx * 0.5, dy * 0.5).rgb;
          base = printed * 0.323;
          glow = printed * 0.5;
        } else if (stuff == ${STUFF.post}) base = post.rgb;
        else if (stuff == ${STUFF.helmet}) {
          // All the drivers' helmets share the layer before the tyres.
          const vec2 grid = vec2(${HELMET_GRID.map((n) => n.toFixed(1)).join(', ')});
          vec2 cell = vec2(mod(helmet.x, grid.x), floor(helmet.x / grid.x));
          base = textureGrad(sheets, vec3((cell + clamp(vPicture, 0.008, 0.992)) / grid, ${(printed - 1).toFixed(1)}), dx / grid, dy / grid).rgb;
          coatRough = 0.06;
        }
        else if (stuff == ${STUFF.suit}) base = suit.rgb;
        else if (vCar.w > 2.5 && dot(vWheel.yz, vWheel.yz) > 0.1115) {
          // The grooves of a rain tyre: swept lines, which run together at speed.
          float round = atan(vWheel.y, vWheel.z) * 3.8197;
          float sweep = abs(fract(round * (vCar.w > 3.5 ? 1.0 : 0.75) + abs(vWheel.x) * 5.0) - 0.5) * 2.0;
          float edge = fwidth(round) * 1.5 + 0.02;
          float cut = 1.0 - smoothstep(0.2 - edge, 0.2 + edge, sweep);
          if (vCar.w > 3.5) cut = max(cut, 1.0 - smoothstep(0.006, 0.01, abs(abs(vWheel.x) - 0.05)));
          base *= 1.0 - 0.7 * mix(cut, 0.25, max(step(0.5, vCar.y), smoothstep(0.3, 0.8, edge)));
        }
        else if (stuff == ${STUFF.lamp}) glow = vec3(1.0, 0.007, 0.002) * vStuff.w;
        diffuseColor.rgb = base;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vStuff.z;')
      .replace('#include <emissivemap_fragment>', 'totalEmissiveRadiance = glow;')
      .replace('#include <lights_physical_fragment>', /* glsl */ `#include <lights_physical_fragment>
        material.clearcoat = coat;
        material.clearcoatRoughness = min(max(coatRough, 0.045) + geometryRoughness, 1.0);`)
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SEEN}\n${SHADE}`)
      .replace('#include <lights_fragment_begin>', withOwnShade('ownSun(vSeen, vCar.z, 0.0035)'));
  };
  m.customProgramCacheKey = () => 'rivals';
  return m;
}

/** The scene's sun light, dimmed as well by a shadow of our own. `sky.ts` has put its three shadow maps together by now. */
function withOwnShade(sun: string) {
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  const mark = 'directLight.color *= shade;';
  if (!chunk.includes(mark)) throw new Error('The sun light in sky.ts has changed, and the rivals need to follow it');
  return chunk.replace(mark, `directLight.color *= shade * ${sun};`);
}

/** Draws the light car into the sun's view, for the full car's own shadow map. */
export function casterMaterial(uniforms: Uniforms) {
  const m = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${POSE}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position;\nvec3 unused = vec3(0.0, 1.0, 0.0);\npose(transformed, unused);');
  };
  return m;
}

/** Draws every car at once, each into its own tile. */
export function tileMaterial(uniforms: Uniforms) {
  return new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    uniforms: { hubs: uniforms.hubs, tints: uniforms.tints },
    vertexShader: /* glsl */ `
      ${POSE}
      ${SEEN}
      void main() {
        vec3 p = position, n = vec3(0.0, 1.0, 0.0);
        pose(p, n);
        vec3 at = fromSun(p, aPlace.xy);
        gl_Position = aLook.w < -0.5 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(inTile(at.xy, aLook.w) * 2.0 - 1.0, at.z * 2.0 - 1.0, 1.0);
      }`,
    fragmentShader: 'void main() { gl_FragColor = vec4(1.0); }',
  });
}

/**
 * What a car takes away from the road under it: the sun, and close in, the sky. It
 * darkens the finished road by multiplying it, and leaves alone what is already in shade.
 */
export function groundMaterial(uniforms: Uniforms, contact: THREE.Texture) {
  const m = new THREE.MeshLambertMaterial({ depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.ZeroFactor, blendDst: THREE.SrcColorFactor, blendEquation: THREE.AddEquation });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { shade: uniforms.shade, contact: { value: contact }, sunshine: WET.sun });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec4 aPlace; attribute vec4 aLook; attribute vec4 aMore;
        varying vec3 vGround; flat varying vec4 vPlace; flat varying float vTile;`)
      .replace('#include <begin_vertex>', /* glsl */ `
        vec3 transformed = vec3(position.x + aPlace.x, 0.012 + (aMore.z > 1.0 ? aMore.z * ${JACKED} : 0.0), position.z + aPlace.y);
        vGround = transformed;
        vPlace = aPlace;
        vTile = aLook.w;`)
      .replace('#include <project_vertex>', /* glsl */ `#include <project_vertex>
        // Kerbs stand a little higher than the road, so count as nearer than they are.
        vec3 nearer = mvPosition.xyz - normalize(mvPosition.xyz) * min(0.35, length(mvPosition.xyz) * 0.04);
        vec4 pulled = projectionMatrix * vec4(nearer, 1.0);
        if (pulled.w > 0.0 && gl_Position.w > 0.0) gl_Position.z = pulled.z / pulled.w * gl_Position.w;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vGround; flat varying vec4 vPlace; flat varying float vTile; uniform sampler2D contact; uniform float sunshine;')
      .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SEEN}\n${SHADE}`)
      .replace('#include <opaque_fragment>', /* glsl */ `
        // What the scene's own shadows have left of the sun here.
        float open = directLight.color.g / max(directionalLights[0].color.g, 1e-4);
        float lost = sunshine * open * (1.0 - ownSun(fromSun(vGround, vPlace.xy), vTile, 0.002));
        vec3 left_ = mix(vec3(1.0), vec3(0.47, 0.5, 0.545), lost);
        vec2 off = vGround.xz - vPlace.xy;
        // Across and along the car, on the same patch as under the full one.
        vec2 under = vec2(vPlace.w * off.x - vPlace.z * off.y, vPlace.z * off.x + vPlace.w * off.y);
        vec2 at = vec2(under.x / 2.9, (under.y + 0.05) / 6.9) + 0.5;
        if (all(greaterThan(at, vec2(0.0))) && all(lessThan(at, vec2(1.0)))) left_ *= 1.0 - 0.78 * textureLod(contact, at, 0.0).a;
        gl_FragColor = vec4(left_, 1.0);`)
      .replace('#include <tonemapping_fragment>', '')
      // These are shares of a finished picture. The cockpit's lens asks for real light levels instead, so this answers in either.
      .replace('#include <colorspace_fragment>', 'gl_FragColor = linearToOutputTexel(sRGBTransferEOTF(gl_FragColor));')
      .replace('#include <fog_fragment>', /* glsl */ `
        float veil = 1.0 - exp(-fogDensity * fogDensity * vFogDepth * vFogDepth);
        gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(1.0), veil);`);
  };
  return m;
}
