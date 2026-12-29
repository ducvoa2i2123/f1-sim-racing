import * as THREE from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

export interface Lens {
  setSize(width: number, height: number, pixelRatio: number): void;
  /** Draws the scene through the lens, onto whatever the renderer was drawing on. */
  render(scene: THREE.Scene, camera: THREE.PerspectiveCamera, seconds: number): void;
  /** Gets the shaders ready in the background, so the first picture does not stutter. Optional. */
  compile(scene: THREE.Scene, camera: THREE.PerspectiveCamera): Promise<void>;
  dispose(): void;
}

export interface LensOptions {
  /** Smoothing samples for each pixel, and points in each soft disc. Lower both for a page with little time to spare. */
  samples?: number;
  taps?: number;
}

const calm = matchMedia('(prefers-reduced-motion: reduce)');

/** The largest blur, as the angle it covers, and how wide the lens is open, in metres. */
const WIDEST = 0.036;
const APERTURE = 0.0145;

const VERTEX = /* glsl */ `
  uniform mat4 unproject;
  varying vec2 at;
  varying vec3 ray;
  void main() {
    at = uv;
    // The way each pixel looks, one metre ahead.
    vec4 p = unproject * vec4(position.xy, -1.0, 1.0);
    ray = p.xyz / -p.z;
    gl_Position = vec4(position.xy, 0.0, 1.0);
  }`;

/** A pixel that is not a number would grow into a white blotch when it is blurred, and one bright glint would hide its neighbours. */
const SOUND = /* glsl */ `
  // Looks at the bits, because compilers are free to drop isnan().
  bool broken(vec3 c) { return any(equal(floatBitsToUint(c) & 0x7f800000u, uvec3(0x7f800000u))); }
  vec3 sound(vec3 c) { return broken(c) ? vec3(0.0) : clamp(c, 0.0, 8.0); }`;

/** Metres from the camera, and how much light is left there: the picture is exposed for the road, so the cockpit is dim. */
const DEPTH = /* glsl */ `
  uniform sampler2D depth;
  uniform vec2 range;
  float metres(vec2 p) { return range.x * range.y / (range.y - texture2D(depth, p).r * (range.y - range.x)); }
  float shade(float reach) { return mix(0.5, 1.0, smoothstep(0.5, 1.0, reach)); }`;

/** Halves the picture, and works out how far out of focus each spot is. */
const MEASURE = /* glsl */ `
  ${SOUND}
  ${DEPTH}
  uniform sampler2D colour;
  uniform vec2 texel;
  uniform vec3 up;
  varying vec2 at;
  varying vec3 ray;
  void main() {
    vec3 colours[4];
    vec4 far;
    for (int k = 0; k < 4; k++) {
      vec2 p = at + texel * (vec2(k & 1, k >> 1) - 0.5);
      colours[k] = sound(texture2D(colour, p).rgb);
      far[k] = metres(p);
    }
    float away = min(min(far.x, far.y), min(far.z, far.w));
    // On the edge of something near, only the pixels that belong to it count.
    vec4 mine = step(far, vec4(away * 1.3)) + 0.001;
    vec3 sum = (colours[0] * mine.x + colours[1] * mine.y + colours[2] * mine.z + colours[3] * mine.w) / dot(mine, vec4(1.0));
    // Focused on the road for things level with the eye, and on the steering wheel for things below it.
    float height = dot(ray, up) * away;
    float focus = mix(0.335, 0.95, smoothstep(-0.1, 0.0, height));
    float blur = clamp(${APERTURE.toFixed(4)} * (1.0 / away - 1.0 / focus) / ${WIDEST.toFixed(4)}, 0.0, 1.0);
    // The foot of the halo's post stands just past the wheel, so it is only a little soft.
    float reach = length(ray) * away;
    float foot = smoothstep(-0.129, -0.113, height) * smoothstep(0.43, 0.48, reach) * (1.0 - smoothstep(0.56, 0.68, reach));
    blur = max(blur, 0.26 * foot);
    // What is out of focus is mostly the halo, seen from below against the sky, so it is darker still.
    sum *= shade(reach) * mix(1.0, 0.45, smoothstep(0.02, 0.4, blur));
    gl_FragColor = vec4(sum, blur);
  }`;

/** Spreads each out-of-focus spot over a disc, and fills in what shows past the edge of it. */
const SPREAD = (taps: number) => /* glsl */ `
  uniform sampler2D soft;
  uniform vec2 texel, reach;
  uniform vec3 disc[${taps}];
  varying vec2 at;
  void main() {
    float own = texture2D(soft, at).a;
    for (int k = 0; k < 4; k++) own = max(own, texture2D(soft, at + texel * (vec2(k & 1, k >> 1) * 2.0 - 1.0)).a);
    vec4 near = vec4(0.0);
    vec4 far = vec4(0.0);
    for (int k = 0; k < ${taps}; k++) {
      vec4 s = texture2D(soft, at + disc[k].xy * reach);
      // The same light over a bigger disc is thinner.
      near += vec4(s.rgb, 1.0) * smoothstep(disc[k].z - 0.1, disc[k].z + 0.02, s.a) / max(s.a * s.a, 0.05);
      far += vec4(s.rgb, 1.0) * (1.0 - smoothstep(0.0, 0.14, s.a)) * (1.0 - smoothstep(own, own + 0.15, disc[k].z));
    }
    near /= ${taps.toFixed(1)};
    vec3 front = near.rgb / max(near.a, 1e-4);
    vec3 behind = far.a > 0.0 ? far.rgb / far.a : front;
    float cover = min(near.a, 1.0);
    // Within the blurred thing the sharp picture is of no use, so the gap is filled with what lies beside it.
    float inside = smoothstep(0.0, 0.16, own);
    gl_FragColor = vec4(front * cover + behind * (1.0 - cover) * inside, cover + (1.0 - cover) * inside);
  }`;

/** Bends the picture as a wide lens does, develops it, and darkens the edges. */
const FINISH = /* glsl */ `
  uniform sampler2D colour, blurred;
  uniform vec2 texel;
  uniform float aspect, time;
  varying vec2 at;
  varying vec3 ray;
  ${SOUND}
  ${DEPTH}
  /** Barrel distortion that keeps the corners in place. Each colour bends a little differently. */
  vec2 bend(vec2 p, float r2, float tint) {
    return 0.5 + (p - 0.5) * (1.0 + 0.1 * r2 + 0.003 * tint * r2 * r2) / 1.103;
  }
  vec3 look(vec2 p, float dim) {
    vec4 b = 0.25 * (texture2D(blurred, p + texel * vec2(0.8, 2.0)) + texture2D(blurred, p + texel * vec2(-2.0, 0.8))
      + texture2D(blurred, p + texel * vec2(-0.8, -2.0)) + texture2D(blurred, p + texel * vec2(2.0, -0.8)));
    vec3 sharp = texture2D(colour, p).rgb;
    if (broken(sharp)) sharp = texture2D(colour, p + texel * 2.5).rgb;
    return sound(sharp) * dim * (1.0 - b.a) + b.rgb;
  }
  float noise(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }

  void main() {
    vec2 q = (at - 0.5) * 2.0 * vec2(aspect, 1.0) / length(vec2(aspect, 1.0));
    float r2 = dot(q, q);
    float dim = shade(length(ray) * metres(bend(at, r2, 0.0)));
    vec3 c = vec3(look(bend(at, r2, 1.0), dim).r, look(bend(at, r2, 0.0), dim).g, look(bend(at, r2, -1.0), dim).b);

    // Soft dark edges, heaviest along the top, where the brow of the helmet is.
    vec2 e = abs(at - 0.5) * 2.0;
    float edge = 1.0 - 0.72 * smoothstep(0.45, 1.15, length(e * vec2(0.92, 0.8)));
    edge *= mix(0.12, 1.0, smoothstep(0.0, 0.24, 1.0 - at.y + 0.05 * e.x * e.x));
    // Warm light, a touch over-exposed.
    gl_FragColor = vec4(c * edge * vec3(1.86, 1.72, 1.5), 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>

    // Film: creamy highlights, and never quite black or white.
    vec3 f = clamp(gl_FragColor.rgb, 0.0, 1.0);
    f = mix(f, f * f * (3.0 - 2.0 * f), 0.5);
    float light = dot(f, vec3(0.299, 0.587, 0.114));
    f = mix(vec3(light), f, 0.92 - 0.2 * light);
    f = mix(vec3(0.056, 0.05, 0.043), vec3(0.935, 0.925, 0.84), f);
    float grain = noise(gl_FragCoord.xy + floor(time * 24.0) * 37.0) + noise(gl_FragCoord.yx + 91.0 + floor(time * 24.0) * 53.0) - 1.0;
    gl_FragColor.rgb = f + grain * mix(0.03, 0.014, light);
  }`;

/**
 * Some skies are written in screen colours, and would turn pale here, where the
 * picture is still in real light levels. This makes them write whichever the
 * renderer asks for. On the screen itself they look the same as before.
 */
function useRealLight(scene: THREE.Scene) {
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (!(m instanceof THREE.ShaderMaterial) || m.toneMapped || m.fragmentShader.includes('colorspace_fragment')) return;
    m.fragmentShader = m.fragmentShader.replace(/}\s*$/, 'gl_FragColor = sRGBTransferEOTF(gl_FragColor);\n#include <colorspace_fragment>\n}');
    m.needsUpdate = true;
  });
}

/** Even points over a disc: x, y and distance from the middle. */
const disc = (n: number) => Array.from({ length: n }, (_, i) => {
  const [r, a] = [Math.sqrt((i + 0.5) / n), i * 2.39996];
  return new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r, r);
});

/** The look of a small camera at the driver's eye. */
export function createLens(renderer: THREE.WebGLRenderer, { samples = 4, taps = 44 }: LensOptions = {}): Lens {
  const picture = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples, depthTexture: new THREE.DepthTexture(1, 1) });
  const small = () => new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false });
  const [measured, blurred] = [small(), small()];
  const texel = { value: new THREE.Vector2() };
  const half = { value: new THREE.Vector2() };
  const unproject = { value: new THREE.Matrix4() };
  const range = { value: new THREE.Vector2() };
  const up = { value: new THREE.Vector3() };
  const reach = { value: new THREE.Vector2() };
  const aspect = { value: 1 };
  const time = { value: 0 };

  const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, toneMapped = false) =>
    new FullScreenQuad(new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, uniforms: { unproject, ...uniforms }, toneMapped, depthTest: false, depthWrite: false }));
  const measure = pass(MEASURE, { colour: { value: picture.texture }, depth: { value: picture.depthTexture }, texel, range, up });
  const spread = pass(SPREAD(taps), { soft: { value: measured.texture }, texel: half, reach, disc: { value: disc(taps) } });
  const finish = pass(FINISH, { colour: { value: picture.texture }, blurred: { value: blurred.texture }, depth: { value: picture.depthTexture }, range, texel, aspect, time }, true);
  const known = new WeakSet<THREE.Scene>();
  const learn = (scene: THREE.Scene) => {
    if (known.has(scene)) return;
    known.add(scene);
    useRealLight(scene);
  };

  return {
    setSize(width, height, pixelRatio) {
      const [w, h] = [Math.max(2, Math.floor(width * pixelRatio)), Math.max(2, Math.floor(height * pixelRatio))];
      picture.setSize(w, h);
      const [sw, sh] = [Math.ceil(w / 2), Math.ceil(h / 2)];
      measured.setSize(sw, sh);
      blurred.setSize(sw, sh);
      texel.value.set(1 / w, 1 / h);
      half.value.set(1 / sw, 1 / sh);
      aspect.value = w / h;
    },
    render(scene, camera, seconds) {
      learn(scene);
      const screen = renderer.getRenderTarget();
      // The grain stands still for people who asked for less movement.
      if (!calm.matches) time.value = (time.value + seconds) % 100;
      renderer.setRenderTarget(picture);
      renderer.render(scene, camera);
      unproject.value.copy(camera.projectionMatrixInverse);
      range.value.set(camera.near, camera.far);
      // Which way is up, as the camera sees it.
      up.value.setFromMatrixColumn(camera.matrixWorldInverse, 1);
      const tall = camera.projectionMatrix.elements[5] / 2;
      reach.value.set((WIDEST * tall) / aspect.value, WIDEST * tall);
      renderer.setRenderTarget(measured);
      measure.render(renderer);
      renderer.setRenderTarget(blurred);
      spread.render(renderer);
      renderer.setRenderTarget(screen);
      finish.render(renderer);
    },
    async compile(scene, camera) {
      learn(scene);
      const screen = renderer.getRenderTarget();
      renderer.setRenderTarget(picture);
      const ready = renderer.compileAsync(scene, camera);
      renderer.setRenderTarget(screen);
      await ready;
    },
    dispose() {
      picture.depthTexture?.dispose();
      for (const t of [picture, measured, blurred]) t.dispose();
      for (const q of [measure, spread, finish]) {
        q.material.dispose();
        q.dispose();
      }
    },
  };
}
