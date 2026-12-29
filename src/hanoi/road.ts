import * as THREE from 'three';
import { LEFT, RIGHT, SIDES, sign, type Layout, type Side } from './layout';
import { Shape, still, type V3 } from './shapes';
import { SOAKED, WET } from './wet';

/** The chequered line is just ahead of where the car starts from, so it lines up behind it. */
export const START_LINE = 3.4;
const GRID_SLOTS = 22;
/** Samples per piece of road, so the parts behind the camera are not drawn. */
const PIECE = 120;
const KERB = 1.15;

/** Tarmac from wall to wall, with everything painted on it, and the kerbs. */
export function addRoad(parent: THREE.Object3D, layout: Layout, grain: THREE.Texture) {
  const tarmac = roadMaterial(layout, grain);
  const kerbs = kerbMaterial(grain, layout);
  const planted = vergeMaterial(grain);
  for (let from = 0; from < layout.n; from += PIECE) {
    const to = Math.min(layout.n, from + PIECE);
    parent.add(still(new THREE.Mesh(ribbon(layout, from, to), tarmac), { order: -2 }));
    const verge = vergeShape(layout, from, to);
    if (!verge.empty) parent.add(still(new THREE.Mesh(verge.geometry(), planted), { order: -2.5 }));
    const kerb = kerbShape(layout, from, to);
    if (!kerb.empty) parent.add(still(new THREE.Mesh(kerb.geometry(), kerbs), { far: 700 }));
  }
}

/** `aRoad` is distance, metres left, the racing line and wear. `aEdge` is metres to the wall, and paint, or 3 beside the pits, where all of it is tarmac. */
function ribbon(layout: Layout, from: number, to: number) {
  const { track, reach, paint, line, wear, n } = layout;
  const half = track.half;
  const [pos, road, edge, idx]: number[][] = [[], [], [], []];
  const row = 9;
  for (let i = from; i <= to; i++) {
    const k = i % n;
    const [r, l] = [reach[RIGHT][k], reach[LEFT][k]];
    const paved = [LEFT, RIGHT].map((side) => (layout.inPits(k, side as Side) ? 3 : paint[side][k]));
    const across = [-r, -half - (r - half) / 2, -half, -3, 0, 3, half, half + (l - half) / 2, l];
    for (const d of across) {
      const [x, z] = layout.point(k, d);
      pos.push(x, layout.lift[k], z);
      road.push(i * layout.step, d, line[k], wear[k]);
      edge.push(d > 0 ? l - d : r + d, d > 0 ? paved[LEFT] : paved[RIGHT]);
    }
    if (i === to) break;
    for (let c = 0; c < row - 1; c++) {
      const a = (i - from) * row + c;
      idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('aRoad', new THREE.Float32BufferAttribute(road, 4));
  g.setAttribute('aEdge', new THREE.Float32BufferAttribute(edge, 2));
  g.setIndex(idx);
  return g;
}

/** A colour as numbers for a shader, a little darker than on screen, as paint on a road is. */
const paint = (colour: string, much = 0.72) => `vec3(${new THREE.Color(colour).toArray().map((v) => (v * much).toFixed(3)).join(', ')})`;

/**
 * Beside the road in a park: mown grass, then gravel or painted tarmac where cars run wide.
 * `soft` is 1 on what is not tarmac.
 */
const besideRoad = ({ circuit: { look } }: Layout) => /* glsl */ `
        float away = side - halfWidth;
        vec3 lawn = ${look.ground === 'sand' ? 'mix(vec3(0.33, 0.255, 0.165), vec3(0.4, 0.32, 0.215), broad.g)' : look.ground === 'dry' ? 'mix(vec3(0.085, 0.108, 0.03), vec3(0.165, 0.16, 0.062), broad.g * 0.55 + mid.r * 0.45)' : 'mix(vec3(0.05, 0.1, 0.02), vec3(0.1, 0.15, 0.04), broad.g * 0.55 + mid.r * 0.45)'} * (0.62 + 0.62 * grit);
        // The mower leaves bands that run with the road.
        lawn *= 0.92 + 0.16 * step(0.5, fract(away / 6.4));
        float trap = smoothstep(0.12, 0.3, vEdge.y + (mid.g - 0.5) * 0.1) * smoothstep(0.0, 0.5, away - 3.4 - 16.0 * (1.0 - vEdge.y) * (1.0 - vEdge.y) + (mid.r - 0.5) * 1.2) * span(vEdge.x, 0.9, 90.0);
        ${look.trap === 'gravel' ? `
        vec3 stones = vec3(0.35, 0.295, 0.215) * (0.6 + 0.62 * grit) * (0.86 + 0.24 * mid.g);
        // Raked across, so that a car digs in.
        stones *= 0.93 + 0.1 * sin(s * 5.2 + broad.g * 9.0) * (1.0 - smoothstep(0.3, 1.2, fwidth(s) * 5.2));
        float soft = 1.0 - onRoad;` : `
        vec3 stones = mix(vec3(0.125, 0.125, 0.13), vec3(0.17, 0.168, 0.162), broad.g) * (0.66 + 0.55 * grit);
        // Bands in the circuit's colours along the far side.
        float stripe_ = span(fract((away - 5.0) / 7.0) * 7.0, 0.0, 1.5) * step(5.0, away);
        stones = mix(stones, mix(${paint(look.kerbs[0], 0.5)}, ${paint(look.kerbs[1], 0.5)}, step(0.5, fract((away - 5.0) / 14.0))) * (0.75 + 0.4 * grit), stripe_ * 0.85);
        float soft = (1.0 - onRoad) * (1.0 - trap);`}
        soft *= 1.0 - step(1.5, vEdge.y);
        tar = mix(tar, mix(lawn, stones, trap), (1.0 - onRoad) * (1.0 - step(1.5, vEdge.y)));`;

/** Everything flat is painted by the shader, which stays sharp close up and never flickers against the road. */
function roadMaterial(layout: Layout, grain: THREE.Texture) {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -8 });
  const uniforms = { grain: { value: grain }, lap: { value: layout.track.length }, halfWidth: { value: layout.track.half }, wetLine: WET.line, wetRest: WET.rest, rain: WET.rain, clock: WET.clock };
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 aRoad; attribute vec2 aEdge; varying vec4 vRoad; varying vec2 vEdge;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRoad = aRoad; vEdge = aEdge;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying vec4 vRoad; varying vec2 vEdge;
        uniform sampler2D grain; uniform float lap, halfWidth, wetLine, wetRest, rain, clock;
        /** 1 between a and b, with an edge one pixel wide. */
        float span(float v, float a, float b) {
          float w = max(fwidth(v), 1e-4);
          return clamp((v - a) / w + 0.5, 0.0, 1.0) * clamp((b - v) / w + 0.5, 0.0, 1.0);
        }`)
      .replace('#include <map_fragment>', /* glsl */ `
        float s = vRoad.x, l = vRoad.y, side = abs(l);
        vec4 broad = texture2D(grain, vec2(l, s) * 0.021);
        vec4 mid = texture2D(grain, vec2(l, s) * 0.13 + 0.37);
        vec4 close = texture2D(grain, vec2(l, s) * 0.71);
        vec4 drag = texture2D(grain, vec2(l * 0.16, s * 0.0035));
        float grit = close.b * 0.6 + texture2D(grain, vec2(l, s) * 1.9).b * 0.4;
        float onRoad = 1.0 - smoothstep(halfWidth - 0.02, halfWidth + 0.02, side);

        vec3 tar = vec3(0.098, 0.099, 0.104) * (0.72 + 0.34 * broad.r + 0.24 * mid.g);
        // Off the racing surface it is older, paler and dustier.
        tar = mix(vec3(0.158, 0.155, 0.147) * (0.75 + 0.5 * mid.g), tar, onRoad * 0.86 + 0.02);
        tar *= 0.62 + 0.76 * grit;
        // Joints between strips of paving.
        float joint = span(abs(l - 0.4), 1.86, 1.9) + span(side, halfWidth + 0.0, halfWidth + 0.03);
        tar *= 1.0 - 0.3 * joint;

        // Rubber laid down along the racing line: a wide soft stain, two wheel tracks, and streaks where cars brake.
        float off = l - vRoad.z;
        float stain = exp(-off * off / 3.4) * (0.55 + 0.45 * drag.a);
        float tracks = (exp(-pow((off - 0.8) / 0.34, 2.0)) + exp(-pow((off + 0.8) / 0.34, 2.0))) * (0.35 + 0.65 * drag.a);
        float laid = clamp(stain * (0.26 + 0.3 * vRoad.w) + tracks * (0.13 + 0.42 * vRoad.w), 0.0, 0.8) * onRoad;
        tar *= 1.0 - laid;
        float shine = laid;

        ${layout.park ? besideRoad(layout) : 'float soft = 0.0;'}
        // Painted run-off on the outside of tight turns: red and yellow bands.
        float past = side - halfWidth - ${KERB.toFixed(2)};
        float band = span(fract((s + side * 0.7) / 6.0) * 6.0, 0.0, 3.0);
        vec3 painted = mix(${layout.home ? 'vec3(0.60, 0.40, 0.035), vec3(0.42, 0.028, 0.022)' : `${paint(layout.circuit.look.kerbs[1])}, ${paint(layout.circuit.look.kerbs[0])}`}, band) * (0.72 + 0.4 * grit);
        float covered = ${layout.park ? '0.0 *' : 'step(vEdge.y, 1.5) *'} smoothstep(0.35, 0.6, vEdge.y) * span(past, 0.35, 40.0) * span(vEdge.x, 1.2, 40.0);
        tar = mix(tar, painted, covered * (0.74 + 0.2 * mid.g));

        float white = span(side, halfWidth - 0.22, halfWidth - 0.04);
        // The start line, then a box for every car behind it.
        float back = ${START_LINE.toFixed(2)} - (s > lap * 0.5 ? s - lap : s);
        if (abs(back) < 1.6 && side < halfWidth - 0.3) {
          float strip = span(back, -0.8, 0.8);
          vec2 square = floor(vec2(l + 60.0, back + 60.0) / 0.4);
          float dark = mod(square.x + square.y, 2.0);
          tar = mix(tar, vec3(0.012), strip * dark);
          white = max(white, strip * (1.0 - dark));
        }
        if (back > 1.0 && back < ${(GRID_SLOTS * 8 + 3).toFixed(1)} && side < halfWidth - 0.3) {
          float slot = floor((back - 1.6) / 8.0);
          float into = back - 1.6 - slot * 8.0;
          float across = l - (mod(slot, 2.0) < 0.5 ? 2.7 : -2.7);
          float head = span(into, 0.0, 0.14) * span(abs(across), -1.0, 1.32);
          float arms = span(abs(across), 1.18, 1.32) * span(into, 0.0, 1.5);
          white = max(white, max(head, arms) * step(-0.01, into));
        }
        white *= 0.72 + 0.28 * smoothstep(0.2, 0.55, mid.g + grit * 0.4);
        white *= 1.0 - laid * 0.55;
        tar = mix(tar, vec3(0.66, 0.66, 0.64), white);

        // The detection line for overtake mode, which the rules want in solid yellow.
        float yellow = span(s, ${(layout.circuit.overtake.detect - 0.2).toFixed(1)}, ${(layout.circuit.overtake.detect + 0.2).toFixed(1)}) * step(side, halfWidth);
        tar = mix(tar, vec3(0.78, 0.5, 0.015) * (0.75 + 0.35 * grit), yellow * (0.92 - laid * 0.4));

        // Dirt gathers, and light fades, along the foot of the wall.
        float foot = exp(-vEdge.x * 1.7);
        tar *= 1.0 - 0.52 * foot;

        // Water. Cars keep pushing it off the racing line, so that dries first.
        float depth = mix(wetRest, wetLine, exp(-off * off / 5.0) * onRoad);
        // Grass and gravel let it soak away.
        float film = (1.0 - exp(-depth * 9.0)) * (1.0 - soft * 0.9);
        // It gathers in the low places, and against the walls.
        float low = broad.g * 0.62 + mid.r * 0.38 + foot * 0.25 - laid * 0.12;
        float level = 0.8 - 0.36 * (1.0 - exp(-depth * 1.1));
        float pool = smoothstep(level, level + 0.22, low + (grit - 0.5) * 0.05) * smoothstep(0.02, 0.2, depth) * (1.0 - soft);
        tar *= 1.0 - film * mix(0.42, 0.2, white) - pool * 0.12;
        diffuseColor.rgb = tar;`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(0.94 - 0.07 * shine - 0.24 * white - 0.12 * covered - 0.12 * grit, 0.35, 1.0);\n roughnessFactor = mix(roughnessFactor, 0.3 + 0.16 * grit - 0.08 * shine, film); roughnessFactor = mix(roughnessFactor, 0.1 + 0.08 * rain, pool); roughnessFactor = mix(roughnessFactor, 1.0, soft);')
      .replace('#include <lights_fragment_maps>', /* glsl */ `#include <lights_fragment_maps>
        // Low down, a wet road mirrors the walls, fences and trees beside it, and not the sky.
        float upward = inverseTransformDirection(reflect(-geometryViewDir, geometryNormal), viewMatrix).y;
        float hidden = film * (1.0 - smoothstep(0.03, 0.42, upward + (broad.r - 0.5) * 0.14));
        radiance *= mix(vec3(1.0), vec3(0.34, 0.37, 0.35), hidden);`)
      .replace('#include <normal_fragment_maps>', /* glsl */ `#include <normal_fragment_maps>
        // Raindrops keep the water moving, close enough to see.
        float stir = rain * (film * 0.05 + pool * 0.09) * (1.0 - smoothstep(12.0, 60.0, length(vViewPosition)));
        if (stir > 0.001) {
          vec2 ring = texture2D(grain, vec2(l, s) * 0.9 + clock * vec2(0.83, 0.61)).rb + texture2D(grain, vec2(s, l) * 1.3 - clock * vec2(0.71, 0.97)).br - 1.0;
          normal = normalize(normal + mat3(viewMatrix) * vec3(ring.x, 0.0, ring.y) * stir);
        }`);
  };
  return m;
}

/** The strip behind each wall. It hides the real street where the circuit has taken it over. */
function vergeShape(layout: Layout, from: number, to: number) {
  const shape = new Shape(1);
  for (const side of SIDES) {
    const [reach, verge, shared] = [layout.reach[side], layout.verge[side], layout.shared[side]];
    for (let i = from; i < to; i++) {
      const k = (i + 1) % layout.n;
      if (verge[i] <= reach[i] || verge[k] <= reach[k] || layout.lift[i] > 0.02 || layout.lift[k] > 0.02) continue;
      const at = (j: number, out: number): V3 => {
        const [x, z] = layout.point(j, out * sign(side));
        return [x, layout.lift[j % layout.n], z];
      };
      const [a, b, c, d] = [at(i, reach[i] + 0.2), at(i + 1, reach[k] + 0.2), at(i + 1, verge[k]), at(i, verge[i])];
      const lawn = layout.park ? 1 : shared[i];
      if (side === LEFT) shape.quad(a, b, c, d, undefined, [lawn]);
      else shape.quad(d, c, b, a, undefined, [lawn]);
    }
  }
  return shape;
}

function vergeMaterial(grain: THREE.Texture) {
  const m = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -0.3, polygonOffsetUnits: -3 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain };
    shader.uniforms.wetRest = WET.rest;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aMore; varying float vLawn; varying vec2 place;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLawn = aMore; place = position.xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying float vLawn; varying vec2 place; uniform sampler2D grain;\n${SOAKED}`)
      .replace('#include <map_fragment>', /* glsl */ `
        float a = texture2D(grain, place * 0.05).g, b = texture2D(grain, place * 0.31).r, c = texture2D(grain, place * 1.1).b;
        vec3 lawn = mix(vec3(0.052, 0.1, 0.02), vec3(0.11, 0.15, 0.04), a * 0.55 + b * 0.45) * (0.65 + 0.65 * c);
        lawn = mix(lawn, vec3(0.19, 0.175, 0.07), smoothstep(0.45, 0.75, texture2D(grain, place * 0.12).g) * 0.45);
        lawn = mix(lawn, vec3(0.2, 0.165, 0.115) * (0.7 + 0.5 * c), smoothstep(0.66, 0.82, b * 0.6 + a * 0.4) * 0.7);
        vec2 tile = abs(fract(place * 1.6) - 0.5);
        float seam = smoothstep(0.45, 0.5, max(tile.x, tile.y)) * (1.0 - smoothstep(0.15, 0.5, fwidth(place.x) + fwidth(place.y)));
        vec3 paving = vec3(0.31, 0.29, 0.262) * (0.64 + 0.42 * a + 0.26 * c) * (1.0 - 0.3 * seam);
        diffuseColor.rgb = mix(paving, lawn, max(vLawn, smoothstep(0.42, 0.52, texture2D(grain, place * 0.008).r))) * (1.0 - 0.35 * soaked());`);
  };
  return m;
}

/** A raised kerb: a gentle climb from the road, then a drop at the back. */
function kerbShape(layout: Layout, from: number, to: number) {
  const shape = new Shape();
  const half = layout.track.half;
  const profile: [number, number][] = [[-0.03, -0.02], [0.12, 0.016], [0.75, 0.05], [KERB, 0.058], [KERB + 0.1, -0.02]];
  const at = (side: Side, i: number, out: number, up: number): V3 => {
    const k = i % layout.n;
    const size = layout.kerb[side][k];
    const [x, z] = layout.point(k, (half + out) * sign(side));
    return [x, layout.lift[k] + (up > 0 ? up * size : up), z];
  };
  for (const side of SIDES) {
    for (let i = from; i < to; i++) {
      if (layout.kerb[side][i] < 0.04 || layout.kerb[side][(i + 1) % layout.n] < 0.04) continue;
      for (let p = 0; p < profile.length - 1; p++) {
        const [[a, u], [b, v]] = [profile[p], profile[p + 1]];
        const [w, e, f, g] = [at(side, i, a, u), at(side, i + 1, a, u), at(side, i + 1, b, v), at(side, i, b, v)];
        const uv: [number, number, number, number] = [i * layout.step, a, (i + 1) * layout.step, b];
        if (side === LEFT) shape.quad(w, e, f, g, uv);
        else shape.quad(g, f, e, w, [uv[0], b, uv[2], a]);
      }
    }
  }
  return shape;
}

function kerbMaterial(grain: THREE.Texture, layout: Layout) {
  const [one, two] = layout.circuit.look.kerbs;
  const m = new THREE.MeshLambertMaterial({ polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -16 });
  m.onBeforeCompile = (shader) => {
    shader.uniforms.grain = { value: grain };
    shader.uniforms.wetRest = WET.rest;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vPlace;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPlace = uv;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec2 vPlace; uniform sampler2D grain;\n${SOAKED}`)
      .replace('#include <map_fragment>', /* glsl */ `
        float t = fract(vPlace.x / 3.0) * 3.0;
        float w = max(fwidth(vPlace.x), 1e-4);
        float red = clamp((t - 0.0) / w + 0.5, 0.0, 1.0) * clamp((1.5 - t) / w + 0.5, 0.0, 1.0) + clamp((t - 3.0) / w + 0.5, 0.0, 1.0);
        red = mix(red, 0.5, smoothstep(0.8, 3.0, w));
        float worn = texture2D(grain, vPlace.yx * vec2(0.5, 0.23)).g;
        diffuseColor.rgb = mix(${layout.home ? 'vec3(0.6, 0.41, 0.05), vec3(0.4, 0.028, 0.02)' : `${paint(two)}, ${paint(one)}`}, red) * (0.66 + 0.46 * worn);
        // Tyres leave the road side of the kerb darkest.
        diffuseColor.rgb *= (1.0 - 0.42 * smoothstep(0.75, 0.0, vPlace.y) * worn) * (1.0 - 0.3 * soaked());`);
  };
  return m;
}
