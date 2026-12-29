import * as THREE from 'three';
import { LineMaterial } from 'three/addons/lines/LineMaterial.js';
import { TILES } from '../tyres/textures';

/**
 * The bodywork look. Each surface is nearly clear, and is drawn by four things:
 * a thin line where it turns away from the eye, a soft glow near that line,
 * reflections of long studio lights overhead, and optional weave or panel lines.
 *
 * `fill` is how much a surface hides what is behind it. The far wall of a body
 * hides much more than the near wall. That keeps the parts inside clear to see
 * without the other side of the car showing through.
 */
interface ShellLook {
  base: number;
  rim: number;
  glow: number;
  power: number;
  streak: number;
  hatch: number;
  grid: number;
  fill: number;
  backFill: number;
  back: number;
  /** Fine streaks along the car, like brushed glass. */
  etch: number;
}

const look = (o: Partial<ShellLook>): ShellLook => ({
  base: 0.004, rim: 0.78, glow: 0.2, power: 3, streak: 0.36, hatch: 0, grid: 0, fill: 0.14, backFill: 0.82, back: 0.08, etch: 1, ...o,
});

export const SHELLS = {
  body: look({}),
  panel: look({ grid: 0.014, fill: 0.3 }),
  clear: look({ fill: 0.04, backFill: 0.25, glow: 0.1, streak: 0.06, rim: 0.3 }),
  carbon: look({ hatch: 0.085, fill: 0.55, backFill: 0.5, rim: 0.4, streak: 0.05, glow: 0.1 }),
  wing: look({ fill: 0.6, backFill: 0.6, grid: 0.014, streak: 0.36, glow: 0.16 }),
  halo: look({ base: 0.012, fill: 0.93, glow: 0.42, power: 2.4, streak: 0.42 }),
  cover: look({ fill: 0.1, backFill: 0.8, glow: 0.24, power: 2.8, streak: 0.4 }),
  floor: look({ fill: 0.5, backFill: 0.6, glow: 0.05, power: 2.6, streak: 0.16, rim: 0.4 }),
  mark: look({ base: 0.5, fill: 0.2, streak: 0, rim: 0, glow: 0, etch: 0 }),
  window: look({ hatch: 0.06, fill: 0.12, backFill: 0.12, rim: 0, glow: 0.05, streak: 0 }),
  arm: look({ base: 0.004, fill: 0.85, backFill: 0.8, glow: 0.26, power: 2.4, streak: 0.5 }),
  tyre: look({ fill: 0.9, backFill: 0.6, glow: 0.27, power: 3.4, streak: 0.1, base: 0.005, back: 0, etch: 0 }),
  dark: look({ fill: 0.9, backFill: 0.9, glow: 0.05, streak: 0.05, rim: 0.2 }),
} satisfies Record<string, ShellLook>;
export type ShellKind = keyof typeof SHELLS;

export const METALS = {
  steel: { color: 0xb6b7b9, roughness: 0.3, metalness: 1 },
  cast: { color: 0xc2c3c4, roughness: 0.44, metalness: 1 },
  black: { color: 0x232427, roughness: 0.42, metalness: 0.85 },
  gunmetal: { color: 0x626366, roughness: 0.36, metalness: 1 },
  titanium: { color: 0xc4b8a6, roughness: 0.27, metalness: 1 },
  matte: { color: 0x1c1d1f, roughness: 0.8, metalness: 0.1 },
  alloy: { color: 0x929292, roughness: 0.5, metalness: 0.5 },
  brass: { color: 0xa38a63, roughness: 0.36, metalness: 1 },
} as const;
export type MetalKind = keyof typeof METALS;

export const LINES = {
  bold: { linewidth: 1.3, opacity: 0.6 },
  thin: { linewidth: 1.0, opacity: 0.26 },
  faint: { linewidth: 0.8, opacity: 0.1 },
} as const;
export type LineKind = keyof typeof LINES;

const LINE_COLOR = new THREE.Color(0xf2f5fa);

const vertexShader = /* glsl */ `
  varying vec3 vNormalW;
  varying vec3 vPosW;
  varying vec3 vPosO;
  varying vec2 vTread;
  void main() {
    #ifdef TREAD
      vTread = uv;
    #endif
    vPosO = position;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vPosW = w.xyz;
    vNormalW = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const fragmentShader = /* glsl */ `
  uniform float uBase, uRim, uGlow, uPower, uStreak, uHatch, uGrid, uFill, uBackFill, uBack, uLevel, uEtch;
  uniform vec3 uTint;
  #ifdef TREAD
    uniform sampler2D uTread;
    uniform float uTreadOn, uTiles;
    varying vec2 vTread;
  #endif
  varying vec3 vNormalW;
  varying vec3 vPosW;
  varying vec3 vPosO;

  float band(float v, float centre, float halfWidth, float soft) {
    return 1.0 - smoothstep(halfWidth, halfWidth + soft, abs(v - centre));
  }
  // An anti-aliased line at every whole number, which fades out when too fine to draw.
  float rule(float v, float px) {
    float w = fwidth(v);
    float d = abs(fract(v - 0.5) - 0.5);
    return (1.0 - smoothstep(w * px * 0.5, w * (px * 0.5 + 1.0), d)) * (1.0 - smoothstep(0.25, 0.5, w));
  }

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }

  void main() {
    vec3 N = normalize(vNormalW);
    vec3 V = normalize(cameraPosition - vPosW);
    float facing = abs(dot(N, V));
    if (dot(N, V) < 0.0) N = -N;

    float rim = 1.0 - smoothstep(0.0, max(fwidth(facing) * 1.8, 0.02), facing);
    float glow = pow(1.0 - facing, uPower);

    // Where the reflection meets a ceiling one metre up, measured across the car.
    vec3 R = reflect(-V, N);
    float over = R.x / max(R.y, 1e-3);
    float up = step(0.0, R.y);
    float streak = up * (band(over, 0.42, 0.05, 0.16) + 0.55 * band(over, -0.75, 0.03, 0.2) + 0.35 * band(over, 1.9, 0.12, 0.5));
    streak *= 0.45 + 0.55 * glow;

    float hatch = rule((vPosO.z + vPosO.y) * 96.0, 0.7);
    float grid = max(rule(vPosO.z * 15.0, 0.5), rule(vPosO.y * 15.0, 0.5)) * smoothstep(0.3, 0.7, facing);

    float light = uBase + uRim * rim + uGlow * glow + uStreak * streak + uHatch * hatch + uGrid * grid;
    vec2 q = vec2(vPosO.z * 2.2, (vPosO.y + vPosO.x * 0.6) * 48.0);
    float brushed = 0.6 * noise(q) + 0.4 * noise(q * vec2(2.3, 2.9) + 7.0);
    light *= mix(1.0, 0.45 + 1.1 * brushed, min(uEtch, 1.0));
    light += uEtch * 0.028 * smoothstep(0.62, 0.95, brushed);
    #ifdef TREAD
      // Grooves go dark, with a bright line along each edge.
      float inside = step(0.0, vTread.y) * step(vTread.y, 1.0);
      float groove = uTreadOn * inside * smoothstep(0.15, 0.7, 1.0 - texture2D(uTread, vec2(vTread.x * uTiles, vTread.y)).r);
      float edge = clamp(length(vec2(dFdx(groove), dFdy(groove))) * 1.4, 0.0, 1.0);
      light = light * (1.0 - 0.85 * groove) + 0.11 * edge;
    #endif
    float fill = uFill;
    if (!gl_FrontFacing) {
      light *= uBack;
      fill = uBackFill;
    }
    gl_FragColor = vec4(uTint * light * uLevel, fill);
  }
`;

function shellMaterial(kind: ShellKind) {
  const s = SHELLS[kind];
  const m = new THREE.ShaderMaterial({
    vertexShader,
    fragmentShader,
    uniforms: {
      uBase: { value: s.base }, uRim: { value: s.rim }, uGlow: { value: s.glow }, uPower: { value: s.power },
      uStreak: { value: s.streak }, uHatch: { value: s.hatch }, uGrid: { value: s.grid },
      uFill: { value: s.fill }, uBackFill: { value: s.backFill }, uBack: { value: s.back }, uLevel: { value: 1 }, uEtch: { value: s.etch }, uTint: { value: new THREE.Color(0.93, 0.965, 1) },
      ...(kind === 'tyre' && { uTread: { value: null }, uTreadOn: { value: 0 }, uTiles: { value: TILES } }),
    },
    defines: kind === 'tyre' ? { TREAD: '' } : {},
    transparent: true,
    premultipliedAlpha: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  // Draw the far wall first and the near wall second.
  m.forceSinglePass = false;
  return m;
}

/** One set of materials per labelled part, so a part can be dimmed on its own. */
export class PartMaterials {
  private shells = new Map<ShellKind, THREE.ShaderMaterial>();
  private metals = new Map<MetalKind, THREE.MeshStandardMaterial>();
  private lines = new Map<LineKind, LineMaterial>();

  shell(kind: ShellKind) {
    let m = this.shells.get(kind);
    if (!m) this.shells.set(kind, (m = shellMaterial(kind)));
    return m;
  }

  metal(kind: MetalKind) {
    let m = this.metals.get(kind);
    if (!m) this.metals.set(kind, (m = new THREE.MeshStandardMaterial({ ...METALS[kind], side: THREE.DoubleSide })));
    return m;
  }

  line(kind: LineKind) {
    let m = this.lines.get(kind);
    if (!m) {
      m = new LineMaterial({
        linewidth: LINES[kind].linewidth, transparent: true, depthWrite: false,
        // Keep the brighter of line and background. Adding them would leave a dot at every joint.
        blending: THREE.CustomBlending, blendEquation: THREE.MaxEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor,
      });
      m.color.copy(LINE_COLOR).multiplyScalar(LINES[kind].opacity);
      this.lines.set(kind, m);
    }
    return m;
  }

  /** 1 is normal, 0 is invisible. */
  setLevel(level: number) {
    for (const m of this.shells.values()) m.uniforms.uLevel.value = level;
    for (const [kind, m] of this.metals) m.color.set(METALS[kind].color).multiplyScalar(level);
    for (const [kind, m] of this.lines) m.color.copy(LINE_COLOR).multiplyScalar(LINES[kind].opacity * level);
  }
}
