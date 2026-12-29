import * as THREE from 'three';
import { dice, PLACE_SHADOW } from './shapes';
import { FACADE, facadeTexture } from './textures';

export interface House {
  x: number;
  z: number;
  /** Across its front, back from the street, and up. */
  w: number;
  d: number;
  h: number;
  heading: number;
  wall: THREE.ColorRepresentation;
  roof: THREE.ColorRepresentation;
  look: 'house' | 'slab' | 'glass';
}

/**
 * Thousands of plain houses and towers for the middle distance and the horizon. They are
 * all one box, stretched for each building, and the shader fits whole windows to each wall.
 */
export function addHouses(parent: THREE.Object3D, houses: House[], facades: { value: THREE.Texture }, square = 700) {
  const box = new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0).toNonIndexed();
  // Nobody sees the underside.
  const keep = [0, 1, 2, 4, 5];
  const pick = (name: string, size: number) => {
    const from = box.getAttribute(name).array;
    return new THREE.Float32BufferAttribute(keep.flatMap((f) => Array.from(from.slice(f * 6 * size, (f + 1) * 6 * size))), size);
  };
  const shape = () => {
    const g = new THREE.BufferGeometry();
    for (const [name, size] of [['position', 3], ['normal', 3], ['uv', 2]] as const) g.setAttribute(name, pick(name, size));
    return g;
  };
  const material = houseMaterial(facades);
  const squares = new Map<string, House[]>();
  for (const h of houses) {
    const key = `${Math.floor(h.x / square)},${Math.floor(h.z / square)}`;
    const list = squares.get(key);
    if (list) list.push(h);
    else squares.set(key, [h]);
  }
  const random = dice(4);
  const [at, turn, size, place, up, colour] = [new THREE.Matrix4(), new THREE.Quaternion(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(0, 1, 0), new THREE.Color()];
  for (const list of squares.values()) {
    const g = shape();
    const mesh = new THREE.InstancedMesh(g, material, list.length);
    const [kind, roof] = [new Float32Array(list.length * 4), new Float32Array(list.length * 3)];
    list.forEach((h, i) => {
      turn.setFromAxisAngle(up, h.heading);
      mesh.setMatrixAt(i, at.compose(place.set(h.x, 0, h.z), turn, size.set(h.w, h.h, h.d)));
      mesh.setColorAt(i, colour.set(h.wall));
      kind.set([h.look === 'house' ? (random() < 0.5 ? FACADE.tubeA : FACADE.tubeB) : h.look === 'slab' ? FACADE.slab : FACADE.glass, Math.floor(random() * 4) / 4, h.look === 'house' && h.h > 6 ? 1 : 0, h.look === 'house' ? 1 : 0], i * 4);
      colour.set(h.roof).toArray(roof, i * 3);
    });
    g.setAttribute('aKind', new THREE.InstancedBufferAttribute(kind, 4));
    g.setAttribute('aRoof', new THREE.InstancedBufferAttribute(roof, 3));
    mesh.computeBoundingSphere();
    mesh.matrixAutoUpdate = false;
    const near = Math.hypot(mesh.boundingSphere!.center.x, mesh.boundingSphere!.center.z) < 900;
    mesh.receiveShadow = near;
    mesh.castShadow = near;
    if (near) mesh.layers.enable(PLACE_SHADOW);
    parent.add(mesh);
  }
}

function houseMaterial(facades: { value: THREE.Texture }) {
  const m = new THREE.MeshLambertMaterial();
  m.onBeforeCompile = (shader) => {
    shader.uniforms.facades = facades;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', /* glsl */ `#include <common>
        attribute vec4 aKind; attribute vec3 aRoof;
        varying vec4 vWall; varying vec3 vRoof; varying vec2 vLook;`)
      .replace('#include <begin_vertex>', /* glsl */ `#include <begin_vertex>
        vec3 full = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
        float front = step(0.5, abs(normal.z));
        float wide = mix(full.z, full.x, front);
        // The pattern is four windows and four floors to a square. Fit whole windows to the wall.
        vec2 square = aKind.x < 1.5 ? vec2(16.0, 13.6) : aKind.x < 3.5 ? vec2(18.0, 13.2) : vec2(15.0, 13.2);
        vWall = vec4(uv.x * max(1.0, floor(wide / square.x * 4.0 + 0.5)) * 0.25 + aKind.y, uv.y * full.y, square.y, uv.x * max(1.0, floor(wide / 4.0 + 0.5)) * 0.25 + aKind.y);
        // Long narrow houses have bare sides.
        vLook = vec2(aKind.w > 0.5 && front < 0.5 ? ${FACADE.blank.toFixed(1)} : aKind.x, aKind.z * front);
        vRoof = mix(vec3(-1.0), aRoof, step(0.5, normal.y));`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec4 vWall; varying vec3 vRoof; varying vec2 vLook; uniform highp sampler2DArray facades;')
      .replace('#include <color_fragment>', /* glsl */ `
        bool shop = vLook.y > 0.5 && vWall.y < 3.8;
        vec3 spot = shop ? vec3(vWall.w, 1.0 - vWall.y / 3.8, ${FACADE.shops.toFixed(1)}) : vec3(vWall.x, 1.0 - (vWall.y - vLook.y * 3.8) / vWall.z, floor(vLook.x + 0.5));
        // The jump between the shops and the floors above must not confuse the choice of picture size.
        vec4 face = textureGrad(facades, spot, vec2(dFdx(vWall.x), dFdx(vWall.y) / vWall.z), vec2(dFdy(vWall.x), dFdy(vWall.y) / vWall.z));
        float glass = 1.0 - smoothstep(0.05, 0.4, face.a);
        vec3 wall = face.rgb * mix(vec3(1.0), vColor.rgb, smoothstep(0.55, 0.95, face.a)) * mix(0.72, 1.0, smoothstep(0.0, 5.0, vWall.y));
        bool top = vRoof.r >= 0.0;
        if (top) glass = 0.0;
        // Windows this far off show mostly sky.
        diffuseColor.rgb = top ? vRoof : mix(wall, vec3(0.2, 0.25, 0.29), glass * 0.45);`);
  };
  return m;
}

/** One stack of facade pictures for every kind of building. */
export const sharedFacades = () => ({ value: facadeTexture() as THREE.Texture });
