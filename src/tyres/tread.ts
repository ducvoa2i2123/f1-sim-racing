import * as THREE from 'three';
import type { Tread } from './compounds';
import { treadMaps } from './textures';

/** How used a tyre looks. All from 0 to 1. */
export interface Used {
  worn: number;
  grained: number;
  blistered: number;
  /** How much its marks run together because it is turning fast. */
  spun?: number;
}

/** Metres round the running surface, and across the widest one. */
const ROUND = 2.2;
const ACROSS = 0.4;

/**
 * Rubber that can wear. Grooves get shallower, a new slick loses its shine and its moulding
 * marks, cold rubber rolls up into ridges, hot rubber blisters, and at the end the cords show.
 */
export function treadMaterial(tread: Tread) {
  const m = new THREE.MeshStandardMaterial({ metalness: 0 });
  const used = { worn: { value: 0 }, grained: { value: 0 }, blistered: { value: 0 }, spun: { value: 0 } };
  m.userData.used = used;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, used);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aSink; uniform float worn; varying vec2 vTread;')
      // The bottom of a groove stays where it is while the rubber round it goes, so seen from the surface it comes up.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTread = uv;\ntransformed += objectNormal * aSink * min(1.0, worn * 1.15);');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        uniform float worn, grained, blistered, spun;
        varying vec2 vTread;
        float spot(vec2 cell, float round) { cell.x = mod(cell.x, round); vec3 p = fract(vec3(cell.xyx) * 0.1031); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
        /** Smooth noise that joins up after \`round\` cells, once round the tyre. */
        float cloud(vec2 at, float round) {
          vec2 i = floor(at), f = fract(at);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(spot(i, round), spot(i + vec2(1, 0), round), f.x), mix(spot(i + vec2(0, 1), round), spot(i + vec2(1, 1), round), f.x), f.y);
        }
        /** Cells a metre round the tyre and across it. */
        float rough(vec2 per) { float round = floor(${ROUND.toFixed(1)} * per.x); return cloud(vec2(vTread.x * round, vTread.y * ${ACROSS.toFixed(1)} * per.y), round); }
        /** Fades detail too fine for the picture, which would only flicker. */
        float seen(float per) { return clamp(1.6 - per * fwidth(vTread.y) * ${ACROSS.toFixed(1)}, 0.0, 1.0); }
        float relief = 0.0;`)
      .replace('#include <map_fragment>', /* glsl */ `
        float scrubbed = smoothstep(0.0, 0.05, worn);
        float shallow = min(1.0, worn * 1.15);
        diffuseColor.rgb *= mix(mix(texture2D(map, vMapUv).rgb, textureLod(map, vMapUv, 9.0).rgb, spun), vec3(1.0), shallow * shallow);
        float out_ = abs(vTread.y - 0.5) * 2.0;
        float running = 1.0 - smoothstep(0.86, 0.97, out_);
        // Fine scratches round the tyre, over a duller, paler skin.
        float streaks = rough(vec2(2.0, 260.0)) * seen(260.0);
        float patches = rough(vec2(9.0, 26.0));
        diffuseColor.rgb *= 1.0 + running * scrubbed * (0.05 + 0.2 * worn + 0.75 * (streaks - 0.5) + 0.35 * (patches - 0.5));
        diffuseColor.rgb += vec3(0.0022, 0.0014, 0.0006) * running * scrubbed;

        // Ridges of rolled up rubber, across the way the tyre turns and worst towards its shoulders.
        float wave = rough(vec2(150.0, 34.0)) * 0.65 + rough(vec2(320.0, 90.0)) * 0.35;
        float torn = grained * running * smoothstep(0.15, 0.75, out_ + (patches - 0.5) * 0.5);
        float ridge = smoothstep(0.42, 0.62, wave) * torn * seen(150.0);
        diffuseColor.rgb *= 1.0 - 0.45 * torn * (1.0 - smoothstep(0.3, 0.5, wave)) * seen(150.0);
        relief += ridge * 0.0016;

        // Blisters: burnt pits, in a band down the middle.
        float pit = smoothstep(0.66, 0.74, rough(vec2(52.0, 52.0)) * 0.75 + rough(vec2(120.0, 120.0)) * 0.25 + 0.12 * blistered);
        pit *= blistered * running * (1.0 - smoothstep(0.35, 0.7, out_));
        diffuseColor.rgb *= 1.0 - 0.8 * pit;
        relief -= pit * 0.0022;

        // The last of the rubber goes from the shoulders first, and leaves the cords.
        float bare = smoothstep(0.8, 1.0, worn + (patches - 0.5) * 0.14 + (out_ - 0.62) * 0.16) * running;
        vec2 weave = vec2(vTread.x * ${ROUND.toFixed(1)}, vTread.y * ${ACROSS.toFixed(1)}) * 520.0;
        // Too fine to draw from a distance, where it would make rings.
        float fine = clamp(1.5 - 0.9 * (fwidth(weave.x) + fwidth(weave.y)), 0.0, 1.0);
        float cord = 0.5 + 0.5 * sin(weave.x + weave.y) * sin(weave.x - weave.y) * fine;
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.074, 0.062, 0.046) * (0.35 + 0.95 * cord), bare * 0.8);`)
      .replace('#include <roughnessmap_fragment>', /* glsl */ `
        float roughnessFactor = mix(roughness, 0.92, running * scrubbed);
        roughnessFactor = mix(roughnessFactor, 0.6, pit * 0.6);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        if (grained + blistered > 0.01) {
          vec3 dx = dFdx(vViewPosition), dy = dFdy(vViewPosition);
          vec3 r1 = cross(dy, normal), r2 = cross(normal, dx);
          float det = dot(dx, r1);
          vec3 slope = sign(det) * (dFdx(relief) * r1 + dFdy(relief) * r2);
          normal = normalize(abs(det) * normal + slope);
        }`);
  };
  m.customProgramCacheKey = () => 'tread';
  setTread(m, tread);
  return m;
}

/** Cuts another pattern into the rubber. */
export function setTread(m: THREE.MeshStandardMaterial, tread: Tread) {
  const maps = treadMaps(tread);
  const slick = tread === 'slick';
  m.color.set(0x1f2023);
  m.map = maps.colour;
  m.normalMap = maps.normal;
  m.roughness = slick ? 0.5 : 0.56;
  m.userData.slick = slick;
}

/** Shows how used a tyre is. */
export function setUsed(m: THREE.MeshStandardMaterial, { worn, grained, blistered, spun = 0 }: Used) {
  const { used, slick } = m.userData;
  used.worn.value = worn;
  used.grained.value = grained * (1 - spun);
  used.blistered.value = blistered * (1 - spun);
  used.spun.value = spun;
  // The little moulding marks of a new slick are gone within a lap. Grooves last as long as the tread.
  const left = slick ? Math.max(0, 1 - worn * 20) : Math.max(0, 1 - worn * 1.15);
  m.normalScale.setScalar(left * (1 - spun));
}
