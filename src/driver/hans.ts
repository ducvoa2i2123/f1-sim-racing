import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { indexed, mirrorX } from '../car/geo';
import { weave } from '../steering/prints';
import { HEAD } from './fit';
import { buildBelts } from './hans/belts';
import { clip, seatMatrix } from './hans/fittings';
import { buildShell } from './hans/shell';
import { trunk } from './hans/surface';
import { buildTether } from './hans/tether';
import { weaveOfBelt } from './hans/textures';

/**
 * The HANS device (head and neck support) and the belts, drawn after
 * `docs/reference/hans.webp`. A stiff collar rests on the shoulders, held down by
 * the belts. In a crash its two tethers stop the head from being thrown forward.
 */
export interface Hans {
  /** In the car's space, ready to add to `car.root`. */
  group: THREE.Group;
  /** 'carbon' is woven black carbon, as in real F1. 'diagram' is the light blue of the reference picture. */
  setFinish(finish: 'carbon' | 'diagram'): void;
  /** Keeps both tethers on the helmet. `head` is a group with its origin at `HEAD`. Call after it has turned. */
  follow(head: THREE.Object3D): void;
}

/** Size of one repeat of the carbon weave, in metres. */
const TOW = 0.007;

export function buildHans(): Hans {
  const body = trunk();
  const shell = buildShell(body);
  const belts = buildBelts(body, shell);
  const tethers = [buildTether(shell, 1), buildTether(shell, -1)];

  const twill = weave();
  twill.repeat.set(1 / TOW, 1 / TOW);
  const webbing = weaveOfBelt();
  const cloth = (color: number) => new THREE.MeshStandardMaterial({ color, map: webbing, bumpMap: webbing, bumpScale: 1.2, roughness: 0.82, side: THREE.DoubleSide });
  const finishes = {
    carbon: {
      shell: new THREE.MeshPhysicalMaterial({ color: 0xb9bcc2, map: twill, roughness: 0.42, clearcoat: 0.7, clearcoatRoughness: 0.24 }),
      pad: new THREE.MeshStandardMaterial({ color: 0x1d1e21, roughness: 0.95 }),
      tether: cloth(0x62656c),
      clip: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.36, metalness: 0.55 }),
    },
    diagram: {
      shell: new THREE.MeshPhysicalMaterial({ color: 0x5fbaf2, roughness: 0.38, clearcoat: 0.4, clearcoatRoughness: 0.3 }),
      pad: new THREE.MeshStandardMaterial({ color: 0x55b0ec, roughness: 0.6 }),
      tether: cloth(0x6cc4f8),
      clip: new THREE.MeshStandardMaterial({ color: 0x5cb8f2, roughness: 0.4 }),
    },
  };

  const group = new THREE.Group();
  group.name = 'hans';
  const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material) => {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `hans:${name}`;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const weld = (list: THREE.BufferGeometry[]) => mergeGeometries(list.map(indexed));

  const fitting = weld(clip(new THREE.Color(0x24262a), new THREE.Color(0xa9adb4)));
  const dressed = {
    shell: [add('shell', shell.shell.geometry, finishes.carbon.shell)],
    pad: [add('pads', weld([shell.pad, mirrorX(shell.pad)]), finishes.carbon.pad)],
    tether: tethers.map((t) => add('tether', t.geometry, finishes.carbon.tether)),
    clip: tethers.map(() => add('clip', fitting, finishes.carbon.clip)),
  };
  add('belts', weld(belts.webbing), cloth(0xc2c3c6));
  add('metal', weld(belts.metal), new THREE.MeshStandardMaterial({ color: 0xa4a8ae, roughness: 0.32, metalness: 0.85 }));
  add('black', weld([...belts.plastic, shell.lining, mirrorX(shell.lining)]), new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.4 }));
  // These move with the head, so a box worked out once would be wrong.
  for (const mesh of [...dressed.tether, ...dressed.clip]) mesh.frustumCulled = false;
  for (const mesh of dressed.clip) mesh.matrixAutoUpdate = false;

  const place = (head: THREE.Matrix4) => tethers.forEach((t, i) => {
    t.aim(head);
    seatMatrix(t.clip, dressed.clip[i].matrix);
    dressed.clip[i].matrixWorldNeedsUpdate = true;
  });
  const now = new THREE.Matrix4().makeTranslation(...HEAD);
  const next = new THREE.Matrix4();
  place(now);

  return {
    group,
    setFinish(finish) {
      for (const part of ['shell', 'pad', 'tether', 'clip'] as const) {
        for (const mesh of dressed[part]) mesh.material = finishes[finish][part];
      }
    },
    follow(head) {
      head.updateWorldMatrix(true, false);
      group.updateWorldMatrix(true, false);
      next.copy(group.matrixWorld).invert().multiply(head.matrixWorld);
      // In most frames the head has hardly moved.
      if (next.elements.every((v, i) => Math.abs(v - now.elements[i]) < 1e-5)) return;
      place(now.copy(next));
    },
  };
}
