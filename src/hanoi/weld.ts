import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Car } from '../car';

/**
 * The painted bodywork comes as about ninety meshes, and each is sent to the graphics
 * card twice: for the picture and for the shadow. This joins everything made of the same
 * material into one mesh, and hides the originals. Call it after every change of paint,
 * which brings the originals back. A piece that moves by itself is joined up on its own.
 */
export function createWelder(car: Car) {
  const joined: THREE.Mesh[] = [];
  let shapes: string[] = [];
  return () => {
    const lists: { host: THREE.Object3D; material: THREE.Material; shapes: THREE.BufferGeometry[] }[] = [];
    const collect = (host: THREE.Object3D, parts: Iterable<THREE.Object3D>) => {
      const kinds = new Map<THREE.Material, THREE.BufferGeometry[]>();
      for (const part of parts) {
        if (!part.visible) continue;
        for (const o of part.children) {
          if (!(o instanceof THREE.Mesh) || !o.visible || 'isLineSegments2' in o || Array.isArray(o.material) || joined.includes(o)) continue;
          o.visible = false;
          kinds.set(o.material, [...(kinds.get(o.material) ?? []), o.geometry]);
        }
      }
      for (const [material, shapes] of kinds) lists.push({ host, material, shapes });
    };
    collect(car.root, car.parts.values());
    for (const part of car.parts.values()) for (const piece of part.moving.values()) collect(piece, [piece]);
    const key = lists.map((l) => l.shapes.map((g) => g.uuid).join());
    // A new livery is the same shapes in new materials, so there is nothing to join again.
    const same = key.length === shapes.length && key.every((k, i) => k === shapes[i]);
    if (!same) {
      for (const mesh of joined) {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      }
      joined.length = 0;
      for (const { host, material, shapes: list } of lists) {
        const mesh = new THREE.Mesh(mergeGeometries(list.map(alike)), material);
        mesh.castShadow = mesh.receiveShadow = true;
        host.add(mesh);
        joined.push(mesh);
      }
      shapes = key;
    }
    lists.forEach(({ material }, i) => {
      joined[i].material = material;
      // Painting hides everything inside a moving piece that it does not know.
      joined[i].visible = true;
    });
  };
}

/** Joining needs every shape to carry the same lists. */
function alike(from: THREE.BufferGeometry) {
  const g = new THREE.BufferGeometry();
  const n = from.getAttribute('position').count;
  g.setAttribute('position', from.getAttribute('position'));
  g.setAttribute('normal', from.getAttribute('normal'));
  g.setAttribute('uv', from.getAttribute('uv') ?? new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  g.setIndex(from.index ?? Array.from({ length: n }, (_, i) => i));
  return g;
}
