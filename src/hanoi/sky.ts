import * as THREE from 'three';
import type { Layout } from './layout';
import { CAR_SHADOW, PLACE_SHADOW } from './shapes';
import { WET } from './wet';

/** Haze colour at the horizon, as it should look on screen. Fog and sky share it, so the ground fades into the sky. */
const HAZE = new THREE.Color(0xd3dce1);
const ZENITH = new THREE.Color(0x5f97cc);
/** Towards the sun: early afternoon in the south-west, 47 degrees up. */
export const SUN = new THREE.Vector3(-0.42, 0.74, 0.53).normalize();
const FOG = 0.00046;
/** The same places in the sky under rain clouds. */
const GREY = { haze: new THREE.Color(0x9ba4aa), zenith: new THREE.Color(0x77818a) };
/** Light left when no sun gets through, as a share of a fine day's. */
const DULL = 0.74;
const SUNLIGHT = 5.9;

/** How to find a direction's place in the cloud picture. Half its height covers the lowest quarter of the sky. */
const WHERE = /* glsl */ `
  vec2 cloudSpot(vec3 d) { return vec2(atan(d.x, d.z) / 6.2831853 + 0.5, sqrt(clamp(d.y, 0.0, 1.0))); }`;

const SKY = /* glsl */ `
  varying vec3 vDirection;
  uniform vec3 haze, zenith, sun, greyHaze, greyZenith;
  uniform float gloom;
  uniform sampler2D clouds;
  ${WHERE}
  vec3 skyColour(vec3 d) {
    float up = max(d.y, 0.0);
    vec3 c = mix(haze, zenith, pow(smoothstep(0.0, 0.8, up), 0.58));
    float s = max(dot(d, sun), 0.0);
    c += vec3(1.0, 0.95, 0.86) * (pow(s, 7.0) * 0.1 + pow(s, 60.0) * 0.16 + pow(s, 1400.0) * 1.2);
    vec4 cloud = texture2D(clouds, cloudSpot(d));
    vec3 lit = mix(vec3(0.66, 0.72, 0.785), vec3(1.0, 0.99, 0.965), cloud.r) + vec3(1.0, 0.94, 0.84) * pow(s, 12.0) * 0.12;
    // Thin high streaks behind the heaped clouds.
    c = mix(c, vec3(0.95, 0.965, 0.98), cloud.b * 0.42);
    c = mix(c, lit, cloud.g);
    // Rain clouds: one low ceiling, a little lighter and darker from place to place.
    vec3 grey = mix(greyHaze, greyZenith, pow(smoothstep(0.0, 0.7, up), 0.6)) * (0.93 + 0.16 * cloud.r * cloud.g - 0.05 * cloud.b);
    c = mix(c, grey, gloom);
    // Everything far off sinks into the haze.
    return mix(mix(haze, greyHaze, gloom), c, smoothstep(-0.005, 0.13, up) * 0.96 + 0.04 * smoothstep(0.0, 0.04, up));
  }`;

/**
 * Paints the clouds once, when the page loads: it walks through a slab of air for every
 * point of the sky, adding up how thick the cloud is and how much sun gets through.
 * Too slow for every frame, but the finished picture costs next to nothing to show.
 */
function paintClouds(renderer: THREE.WebGLRenderer) {
  const target = new THREE.WebGLRenderTarget(4096, 1024, { depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping });
  const material = new THREE.ShaderMaterial({
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    uniforms: { sun: { value: SUN } },
    vertexShader: 'varying vec2 at; void main() { at = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: /* glsl */ `
      varying vec2 at;
      uniform vec3 sun;
      const float BASE = 1000.0, TOP = 2250.0;
      float hash(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
      float noise(vec3 p) {
        vec3 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z);
      }
      float cover(vec3 p) {
        return noise(vec3(p.xz * 0.00034, 2.0)) * 0.6 + noise(vec3(p.xz * 0.00092, 9.0)) * 0.3 + noise(vec3(p.xz * 0.0021, 5.0)) * 0.1;
      }
      float thick(vec3 p, bool fine) {
        float h = (p.y - BASE) / (TOP - BASE);
        if (h < 0.0 || h > 1.0) return 0.0;
        // Flat underneath, heaped on top: only the densest places grow tall.
        float d = cover(p) - mix(0.5, 0.86, pow(h, 0.8));
        d += (noise(p * 0.0031) - 0.5) * 0.24 + (noise(p * 0.0073) - 0.5) * 0.13;
        if (fine) d += (noise(p * 0.0170) - 0.5) * 0.085 + (noise(p * 0.041) - 0.5) * 0.045;
        return clamp(d * 9.0, 0.0, 1.0) * smoothstep(0.0, 0.05, h);
      }
      void main() {
        float up = at.y * at.y;
        float turn = (at.x - 0.5) * 6.2831853;
        vec3 d = vec3(sin(turn) * sqrt(1.0 - up * up), up, cos(turn) * sqrt(1.0 - up * up));
        float near = BASE / max(up, 0.012), far = TOP / max(up, 0.012);
        far = min(far, near + 7000.0);
        float size = (far - near) / 60.0;
        float t = near + size * (0.3 + 0.4 * hash(vec3(gl_FragCoord.xy, 1.0)));
        float through = 1.0, light = 0.0;
        for (int k = 0; k < 60; k++) {
          vec3 p = d * t;
          float density = thick(p, true);
          if (density > 0.01) {
            float shade = 0.0;
            for (int j = 1; j <= 5; j++) shade += thick(p + sun * float(j) * 95.0, false);
            float sunlight = exp(-shade * 0.62) * 0.9 + 0.1 * smoothstep(BASE, TOP, p.y);
            float take = 1.0 - exp(-density * size * 0.0085);
            light += through * take * sunlight;
            through *= 1.0 - take;
            if (through < 0.02) break;
          }
          t += size;
        }
        float solid = 1.0 - through;
        // Clouds thirty kilometres away are lost in the haze.
        float clear = exp(-near / 21000.0);
        vec2 high = d.xz / (up + 0.1) * vec2(1.0, 2.6);
        float streak = noise(vec3(high * 1.6, 1.0)) * 0.5 + noise(vec3(high * 4.1, 3.0)) * 0.3 + noise(vec3(high * 11.0, 7.0)) * 0.2;
        gl_FragColor = vec4(solid > 0.001 ? light / solid : 1.0, solid * clear, smoothstep(0.45, 0.8, streak) * smoothstep(0.03, 0.3, up), 1.0);
      }`,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  const room = new THREE.Scene();
  room.add(quad);
  renderer.setRenderTarget(target);
  renderer.render(room, new THREE.OrthographicCamera());
  renderer.setRenderTarget(null);
  quad.geometry.dispose();
  material.dispose();
  return target.texture;
}

function dome(clouds: THREE.Texture, fragment: string) {
  return new THREE.Mesh(
    new THREE.SphereGeometry(1, 48, 32),
    new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
      uniforms: {
        haze: { value: HAZE.clone().convertLinearToSRGB() }, zenith: { value: ZENITH.clone().convertLinearToSRGB() },
        greyHaze: { value: GREY.haze.clone().convertLinearToSRGB() }, greyZenith: { value: GREY.zenith.clone().convertLinearToSRGB() },
        sun: { value: SUN }, clouds: { value: clouds }, gloom: { value: 0 },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          vec4 p = projectionMatrix * vec4(mat3(modelViewMatrix) * position, 1.0);
          gl_Position = p.xyww;
        }`,
      fragmentShader: `${SKY}\nvoid main() { vec3 d = normalize(vDirection); ${fragment} }`,
    }),
  );
}

export interface Sky {
  /** Brings rain clouds over, from 0 for a fine day to 1. `rain`, from 0 to 1, fills the air and hides what is far away. */
  darken(gloom: number, rain: number): void;
  /** The colour of the air far away, as it is now. */
  mist: THREE.Color;
}

/** Steps from a fine sky to a grey one that reflections are worked out for. */
const STEPS = 5;

/** The sky, and light from every direction worked out from it. */
export function addSky(scene: THREE.Scene, renderer: THREE.WebGLRenderer): Sky {
  const clouds = paintClouds(renderer);
  const sky = dome(clouds, 'gl_FragColor = vec4(skyColour(d), 1.0);');
  sky.frustumCulled = false;
  sky.renderOrder = 5;
  scene.add(sky);
  const fog = (scene.fog = new THREE.FogExp2(HAZE, FOG));

  // For reflections, the same sky in real light levels, over warm grey ground with a dark line of buildings between.
  const round = new THREE.Scene();
  const bounce = dome(clouds, /* glsl */ `
    vec3 c = pow(skyColour(vec3(d.x, max(d.y, 0.0), d.z)), vec3(2.2)) * vec3(1.42, 1.3, 1.18);
    vec3 ground = vec3(0.24, 0.225, 0.2);
    float turn = atan(d.x, d.z);
    float roofs = 0.05 + 0.02 * sin(turn * 23.0) * sin(turn * 57.0);
    c = mix(vec3(0.16, 0.17, 0.16), c, smoothstep(roofs - 0.012, roofs + 0.012, d.y));
    c = mix(ground, c, smoothstep(-0.03, 0.0, d.y));
    // The code turns the whole picture down smoothly, so its steps are all kept equally bright.
    gl_FragColor = vec4(min(c * mix(1.0, 1.9, gloom), vec3(6.0)), 1.0);`);
  bounce.scale.setScalar(20);
  round.add(bounce);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const reflections = Array.from({ length: STEPS }, (_, k) => {
    (bounce.material as THREE.ShaderMaterial).uniforms.gloom.value = k / (STEPS - 1);
    return pmrem.fromScene(round, 0.006).texture;
  });
  scene.environment = reflections[0];
  pmrem.dispose();
  bounce.geometry.dispose();
  bounce.material.dispose();

  const uniforms = (sky.material as THREE.ShaderMaterial).uniforms;
  return {
    mist: fog.color,
    darken(gloom, rain) {
      uniforms.gloom.value = gloom;
      WET.sun.value = 1 - 0.94 * gloom;
      fog.color.copy(HAZE).lerp(GREY.haze, gloom);
      fog.density = FOG * (1 + 1.2 * gloom + 5 * rain);
      scene.environment = reflections[Math.round(gloom * (STEPS - 1))];
      scene.environmentIntensity = 1 + (DULL - 1) * gloom;
    },
  };
}

/**
 * One sun with three shadow maps: a sharp one round the car, a middling one for
 * the 200 m round it, and a coarse one for the whole lap. three.js would add up
 * three suns, so this makes it light things once and combine the shadows.
 * Only a scene with exactly three shadow-casting sun lights is affected.
 */
function shareOneSun() {
  const mark = '// one sun, three shadow maps';
  const chunk = THREE.ShaderChunk.lights_fragment_begin;
  if (chunk.includes(mark)) return;
  const start = chunk.indexOf('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
  const end = chunk.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
  if (start < 0 || end < 0) throw new Error('This version of three.js lights its scenes differently');
  const read = (i: number) => `getShadow( directionalShadowMap[ ${i} ], directionalLightShadows[ ${i} ].shadowMapSize, 1.0, directionalLightShadows[ ${i} ].shadowBias, directionalLightShadows[ ${i} ].shadowRadius, vDirectionalShadowCoord[ ${i} ] )`;
  THREE.ShaderChunk.lights_fragment_begin = `${chunk.slice(0, start)}
    ${mark}
    #if NUM_DIR_LIGHT_SHADOWS == 3 && defined( RE_Direct ) && defined( USE_SHADOWMAP )
      getDirectionalLightInfo( directionalLights[ 0 ], directLight );
      if ( receiveShadow ) {
        vec2 off = abs( vDirectionalShadowCoord[ 1 ].xy - 0.5 ) * 2.0;
        float edge = smoothstep( 0.86, 0.98, max( off.x, off.y ) );
        float shade = 1.0;
        if ( edge < 1.0 ) shade = ${read(1)};
        if ( edge > 0.0 ) shade = mix( shade, ${read(2)}, edge );
        shade = min( shade, ${read(0)} );
        directLight.color *= shade;
      }
      RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
    #else
      ${chunk.slice(start, end)}
    #endif
    ${chunk.slice(end)}`;
}

export interface Sun {
  /** Moves the sharp shadows to the car, and redraws the middling ones when it has gone far enough. */
  follow(x: number, z: number, heading: number, height?: number): void;
}

export function addSun(scene: THREE.Scene, layout: Layout): Sun {
  shareOneSun();
  const make = (size: number, half: number, far: number, layer: number) => {
    const light = new THREE.DirectionalLight(0xfff1de, SUNLIGHT);
    light.castShadow = true;
    light.shadow.mapSize.set(size, size);
    Object.assign(light.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 1, far });
    light.shadow.camera.layers.set(layer);
    scene.add(light, light.target);
    return light;
  };
  const aim = (light: THREE.DirectionalLight, x: number, z: number, away: number, y = 0) => {
    light.target.position.set(x, y, z);
    light.position.copy(SUN).multiplyScalar(away).add(light.target.position);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();
  };
  const car = make(1024, 3.6, 30, CAR_SHADOW);
  car.shadow.bias = -0.0004;
  car.shadow.normalBias = 0.012;
  car.shadow.radius = 2.4;

  const HALF = 105;
  const near = make(2048, HALF, 520, PLACE_SHADOW);
  near.shadow.normalBias = 0.12;
  near.shadow.bias = -0.0003;
  near.shadow.radius = 1.4;
  near.shadow.autoUpdate = false;

  const [xs, zs] = [layout.x, layout.z];
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const lap = make(4096, Math.hypot(x1 - x0, z1 - z0) / 2 + 60, 2600, PLACE_SHADOW);
  lap.shadow.normalBias = 0.5;
  lap.shadow.bias = -0.0004;
  lap.shadow.radius = 1;
  lap.shadow.autoUpdate = false;
  lap.shadow.needsUpdate = true;
  aim(lap, (x0 + x1) / 2, (z0 + z1) / 2, 1300);

  let [cx, cz] = [Infinity, Infinity];
  return {
    follow(x, z, heading, height = 0) {
      for (const light of [car, near, lap]) light.intensity = SUNLIGHT * WET.sun.value;
      aim(car, x, z, 14, height);
      const [ax, az] = [x + Math.sin(heading) * 34, z + Math.cos(heading) * 34];
      if (Math.hypot(ax - cx, az - cz) < 32) return;
      [cx, cz] = [ax, az];
      aim(near, ax, az, 260);
      near.shadow.needsUpdate = true;
    },
  };
}
