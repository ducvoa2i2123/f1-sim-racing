import * as THREE from 'three';
import { TEAMS } from '../../../livery/teams';
import { picture } from '../../textures';
import { EYES } from './sculpt';
import { BONES, STUFF, type Figure } from './skeleton';

/** A crew's colours. */
export interface Kit {
  suit: THREE.Color;
  sleeve: THREE.Color;
  helmet: THREE.Color;
  /** Row of the team's name in the picture of names. */
  row: number;
}

const NAME = { wide: 768, tall: 96 };
let names: THREE.Texture | null = null;
/** Every team's name in white, one above the other, for backs and chests. */
const nameSheet = () => (names ??= picture(NAME.wide, NAME.tall * TEAMS.length, (g) => {
  g.fillStyle = '#000000';
  g.fillRect(0, 0, NAME.wide, NAME.tall * TEAMS.length);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  TEAMS.forEach(({ name }, i) => {
    let size = 78;
    do g.font = `italic 700 ${size}px Bahnschrift, 'DIN Alternate', Barlow, sans-serif`;
    while (g.measureText(name.toUpperCase()).width > NAME.wide - 40 && (size -= 4) > 20);
    g.fillText(name.toUpperCase(), NAME.wide / 2, (i + 0.52) * NAME.tall);
  });
}));

export function geometryOf(f: Figure) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(f.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(f.normal, 4, true));
  g.setAttribute('aBone', new THREE.BufferAttribute(f.bone, 4));
  g.setAttribute('aWeight', new THREE.BufferAttribute(f.weight, 4, true));
  g.setAttribute('aLook', new THREE.BufferAttribute(f.look, 4, true));
  return g.setIndex(new THREE.BufferAttribute(f.index, 1));
}
/** The same shape for one crew, so that each can be left out when it is out of the picture. */
export function forCrew(from: THREE.BufferGeometry) {
  const g = new THREE.InstancedBufferGeometry();
  for (const [name, list] of Object.entries(from.attributes)) g.setAttribute(name, list);
  g.setIndex(from.index);
  g.boundingSphere = new THREE.Sphere(new THREE.Vector3(1.5, 1, 0), 10);
  g.boundingBox = new THREE.Box3(new THREE.Vector3(-8, 0, -10), new THREE.Vector3(12, 2.2, 10));
  return g;
}

/** Where every bone of twenty people is: a row for each of them. */
export const boneSheet = (people: number) => {
  const t = new THREE.DataTexture(new Float32Array(BONES * 12 * people), BONES * 3, people, THREE.RGBAFormat, THREE.FloatType);
  t.needsUpdate = true;
  return t;
};

/** Bends a corner of the sculpture with the bones it follows. */
const BEND = /* glsl */ `
  attribute vec4 aBone, aWeight;
  uniform highp sampler2D bones;
  void follow(inout vec3 p, inout vec3 n) {
    vec4 a = vec4(0.0), b = vec4(0.0), c = vec4(0.0);
    for (int i = 0; i < 4; i++) {
      float w = aWeight[i];
      if (w == 0.0) continue;
      int k = int(aBone[i] + 0.5) * 3;
      a += w * texelFetch(bones, ivec2(k, gl_InstanceID), 0);
      b += w * texelFetch(bones, ivec2(k + 1, gl_InstanceID), 0);
      c += w * texelFetch(bones, ivec2(k + 2, gl_InstanceID), 0);
    }
    vec4 q = vec4(p, 1.0);
    p = vec3(dot(a, q), dot(b, q), dot(c, q));
    n = normalize(vec3(dot(a.xyz, n), dot(b.xyz, n), dot(c.xyz, n)));
  }`;

const colour = (c: THREE.ColorRepresentation) => `vec3(${new THREE.Color(c).toArray().map((v) => v.toFixed(4)).join(', ')})`;

/** Overalls, gloves, boots, hood, skin and helmet in one material. Places are where they were on the sculpture, so nothing slides when it bends. */
export function crewMaterial(kit: Kit, bones: THREE.Texture) {
  const light = kit.suit.r * 0.3 + kit.suit.g * 0.6 + kit.suit.b * 0.1 > 0.32;
  const m = new THREE.MeshStandardMaterial({ roughness: 0.85 });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      bones: { value: bones }, names: { value: nameSheet() }, row: { value: kit.row },
      suit: { value: kit.suit }, sleeve: { value: kit.sleeve }, helmet: { value: kit.helmet }, ink: { value: new THREE.Color(light ? '#15161a' : '#f4f4f2') },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND}\nattribute vec4 aLook; varying vec3 vRest; varying vec2 vShade; flat varying float vStuff; flat varying float vWho;`)
      .replace('#include <beginnormal_vertex>', 'vec3 bent = position;\nvec3 objectNormal = normal;\nfollow(bent, objectNormal);\nvRest = position; vShade = aLook.yz; vStuff = aLook.x * 255.0; vWho = float(gl_InstanceID);')
      .replace('#include <begin_vertex>', 'vec3 transformed = bent;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec3 vRest; varying vec2 vShade; flat varying float vStuff; flat varying float vWho;
        uniform vec3 suit, sleeve, helmet, ink; uniform sampler2D names; uniform float row;
        /** 1 inside a band, with an edge one pixel wide. */
        float band(float v, float a, float b) {
          float w = max(fwidth(v), 1e-5);
          return clamp((v - a) / w + 0.5, 0.0, 1.0) * clamp((b - v) / w + 0.5, 0.0, 1.0);
        }
        float named(vec2 at) {
          if (at.x < 0.0 || at.x > 1.0 || at.y < 0.0 || at.y > 1.0) return 0.0;
          return texture2D(names, vec2(at.x, 1.0 - (row + 1.0 - at.y) / ${TEAMS.length.toFixed(1)})).r;
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        vec3 r = vRest;
        float s = abs(r.x), rough = 0.88;
        int stuff = int(vStuff + 0.5);
        vec3 c = suit;
        if (stuff == ${STUFF.suit}) {
          // Along the arm, and out from the line of its bone.
          float down = (s - 0.18) * 0.643 - (r.y - 1.405) * 0.766;
          float outward = (s - 0.18) * 0.766 + (r.y - 1.405) * 0.643;
          float arm = step(0.19, s) * step(0.95, r.y);
          // Shoulders in the second colour, down to a slanting seam, and a stripe down the outside of each arm and leg.
          float yoke = band(r.y - 0.16 * s, 1.335, 2.0) * step(down, 0.13);
          float cuffs = arm * band(down, 0.395, 0.45);
          float stripe = arm * band(r.z + 0.022, -0.014, 0.014) * step(0.0, outward) * step(0.13, down);
          float legs = band(r.z, -0.017, 0.017) * step(0.135, s) * step(r.y, 0.86) * step(0.15, r.y);
          c = mix(c, sleeve, max(max(yoke, cuffs), max(stripe, legs)));
          // Belt, zip, and the seams of the yoke, the pockets and the knee pads.
          float dark = band(r.y, 0.985, 1.018) + band(r.x, -0.0025, 0.0025) * step(0.0, r.z) * step(1.018, r.y);
          float seam = band(r.y - 0.16 * s, 1.331, 1.335) * step(down, 0.13) + band(s, 0.045, 0.048) * step(0.03, r.z) * band(r.y, 1.2, 1.3) + band(r.y, 1.297, 1.3) * band(s, 0.045, 0.125) * step(0.03, r.z);
          vec2 knee = max(abs(vec2(s - 0.106, r.y - 0.497)) - vec2(0.022, 0.05), 0.0);
          float pad = band(length(knee), -1.0, 0.024) * step(0.02, r.z);
          float ribs = 0.6 + 0.4 * step(0.35, fract((r.y - 0.42) / 0.022));
          c = mix(c, vec3(0.012), clamp(dark, 0.0, 1.0));
          c = mix(c, c * 0.45, clamp(seam, 0.0, 1.0) * 0.8);
          c = mix(c, vec3(0.03, 0.031, 0.034) * ribs, pad);
          rough = mix(rough, 0.6, pad);
          // The team's name across the back, and small on the chest.
          float print = r.z < -0.03 ? named(vec2(0.5 - r.x / 0.29, (r.y - 1.262) / 0.045)) : named(vec2((r.x - 0.028) / 0.105, (r.y - 1.313) / 0.0165)) * step(0.02, r.z);
          c = mix(c, ink, print * (1.0 - yoke * 0.0));
        } else if (stuff == ${STUFF.boot}) {
          c = mix(vec3(0.016), vec3(0.3), band(r.y, 0.004, 0.021));
          c = mix(c, sleeve * 0.8, band(r.y - r.z * 0.35, 0.062, 0.074) * step(-0.02, r.z));
          rough = 0.55;
        } else if (stuff == ${STUFF.glove}) {
          c = mix(vec3(0.02, 0.021, 0.023), sleeve * 0.85, band(length(r - vec3(sign(r.x) * 0.55, 0.985, 0.0)), 0.0, 0.03));
          rough = 0.7;
        } else if (stuff == ${STUFF.hood}) {
          // Skin shows round the eyes and the nose. The rest is fireproof cloth.
          float open = band(length(vec2(max(0.0, s - 0.036), max(0.0, abs(r.y - 1.612) - 0.012)) / vec2(1.0, 0.9)), 0.0, 0.0245) * step(0.02, r.z);
          float tone = fract(vWho * 0.618 + row * 0.27);
          vec3 flesh = tone < 0.45 ? ${colour('#d9a585')} : tone < 0.7 ? ${colour('#c48a66')} : tone < 0.88 ? ${colour('#a06a45')} : ${colour('#5d3a26')};
          flesh = mix(flesh, flesh * vec3(1.05, 0.72, 0.66), 0.35 * smoothstep(0.03, 0.0, abs(r.y - 1.592)));
          flesh = mix(flesh, flesh * vec3(0.72, 0.6, 0.58), smoothstep(0.02, 0.008, length(vec2((s - ${EYES.x}) * 0.75, r.y - ${EYES.y}))) * 0.7);
          float brow = band(r.y - 0.12 * s + 0.9 * (s - 0.034) * (s - 0.034) * 20.0, 1.6315, 1.6365) * band(s, 0.014, 0.053);
          flesh = mix(flesh, vec3(0.03, 0.02, 0.014), brow * 0.85);
          c = mix(vec3(0.028, 0.029, 0.032), flesh, open);
          rough = mix(0.95, 0.5, open);
        } else if (stuff == ${STUFF.eye}) {
          float far = length(r.xy - vec2(sign(r.x) * ${EYES.x}, ${EYES.y}));
          float who = fract(vWho * 0.381);
          vec3 iris = who < 0.55 ? vec3(0.07, 0.032, 0.014) : who < 0.8 ? vec3(0.05, 0.1, 0.15) : vec3(0.06, 0.08, 0.035);
          c = mix(iris, vec3(0.62, 0.6, 0.57), smoothstep(0.0056, 0.0062, far));
          c = mix(vec3(0.003), c, smoothstep(0.0024, 0.0029, far));
          rough = 0.12;
        } else if (stuff == ${STUFF.helmet}) {
          c = helmet;
          c = mix(c, sleeve, max(band(s, 0.0, 0.019) * step(1.66, r.y), band(r.y + r.z * 0.25, 1.565, 1.585) * step(r.z, 0.05)));
          c = mix(c, vec3(0.012), max(band(s, 0.019, 0.022) * step(1.66, r.y), step(length((r - vec3(sign(r.x) * 0.112, 1.612, 0.02)).yz), 0.021)));
          rough = 0.24;
        } else {
          c = vec3(0.01);
          rough = 0.35;
        }
        c *= mix(0.34, 1.0, smoothstep(0.05, 0.95, vShade.x)) * (1.0 - 0.42 * vShade.y);
        diffuseColor.rgb = c;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;');
  };
  m.customProgramCacheKey = () => 'crew';
  return m;
}

/** The clear visor, which mostly shows what it reflects. */
export function visorMaterial(bones: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ color: 0x0b0d10, roughness: 0.06, metalness: 0, transparent: true, opacity: 0.26, depthWrite: false });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.bones = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND}`)
      .replace('#include <beginnormal_vertex>', 'vec3 bent = position;\nvec3 objectNormal = normal;\nfollow(bent, objectNormal);')
      .replace('#include <begin_vertex>', 'vec3 transformed = bent;');
  };
  m.customProgramCacheKey = () => 'crew-visor';
  return m;
}

/** Draws the crew into the sun's view. */
export function crewShadow(bones: THREE.Texture) {
  const m = new THREE.MeshDepthMaterial();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.bones = { value: bones };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${BEND}`)
      .replace('#include <begin_vertex>', 'vec3 transformed = position;\nvec3 unused = vec3(0.0, 1.0, 0.0);\nfollow(transformed, unused);');
  };
  m.customProgramCacheKey = () => 'crew-shadow';
  return m;
}
