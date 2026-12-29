import * as THREE from 'three';
import { TEAMS } from '../livery/teams';
import { helmetShapes, weld, type Stuff } from './helmet/parts';

/** One paint scheme. The artwork is `helmets/<id>.webp`. */
export interface HelmetDesign {
  id: string;
  /** The driver's full name, or "Plain". */
  name: string;
  /** Three letters, or empty for a plain design. */
  driver: string;
  /** Id in `src/livery/teams.ts`. */
  team: string;
  /** Tells apart two designs of one driver. */
  note?: string;
}

/** Made by `data/helmets/prepare.py`: some from sheets, and the rest painted by `data/helmets/designs.py`. */
const SHEETS = import.meta.glob<string>('./helmets/*.webp', { query: '?url', import: 'default', eager: true });

export const HELMETS: HelmetDesign[] = [
  { id: 'russell', name: 'George Russell', driver: 'rus', team: 'mercedes' },
  { id: 'antonelli', name: 'Kimi Antonelli', driver: 'ant', team: 'mercedes' },
  { id: 'leclerc', name: 'Charles Leclerc', driver: 'lec', team: 'ferrari' },
  { id: 'hamilton-black', name: 'Lewis Hamilton', driver: 'ham', team: 'ferrari', note: 'Black' },
  { id: 'hamilton-blue', name: 'Lewis Hamilton', driver: 'ham', team: 'ferrari', note: 'Blue' },
  { id: 'verstappen', name: 'Max Verstappen', driver: 'ver', team: 'redbull' },
  { id: 'hadjar', name: 'Isack Hadjar', driver: 'had', team: 'redbull' },
  { id: 'norris', name: 'Lando Norris', driver: 'nor', team: 'mclaren' },
  { id: 'piastri', name: 'Oscar Piastri', driver: 'pia', team: 'mclaren' },
  { id: 'lawson', name: 'Liam Lawson', driver: 'law', team: 'racingbulls' },
  { id: 'lindblad', name: 'Arvid Lindblad', driver: 'lin', team: 'racingbulls' },
  { id: 'gasly', name: 'Pierre Gasly', driver: 'gas', team: 'alpine' },
  { id: 'colapinto', name: 'Franco Colapinto', driver: 'col', team: 'alpine' },
  { id: 'bearman', name: 'Oliver Bearman', driver: 'bea', team: 'haas' },
  { id: 'camara', name: 'Rafael Camara', driver: 'cam', team: 'haas' },
  { id: 'hulkenberg', name: 'Nico Hulkenberg', driver: 'hul', team: 'audi' },
  { id: 'bortoleto', name: 'Gabriel Bortoleto', driver: 'bor', team: 'audi' },
  { id: 'sainz', name: 'Carlos Sainz', driver: 'sai', team: 'williams' },
  { id: 'albon', name: 'Alexander Albon', driver: 'alb', team: 'williams' },
  { id: 'alonso', name: 'Fernando Alonso', driver: 'alo', team: 'astonmartin' },
  { id: 'stroll', name: 'Lance Stroll', driver: 'str', team: 'astonmartin' },
  { id: 'perez', name: 'Sergio Perez', driver: 'per', team: 'cadillac' },
  { id: 'bottas', name: 'Valtteri Bottas', driver: 'bot', team: 'cadillac' },
  // For anyone new, until they have one of their own.
  ...TEAMS.map(({ id }): HelmetDesign => ({ id: `plain-${id}`, name: 'Plain', driver: '', team: id })),
];

/** What a driver wears if nothing else is picked: their own first design, or their team's plain one. */
export const helmetFor = (driver: string, team: string): HelmetDesign =>
  HELMETS.find((h) => driver && h.driver === driver) ?? HELMETS.find((h) => h.id === `plain-${team}`) ?? HELMETS[HELMETS.length - 1];

/** Two sheets have the sun strip on the visor itself, and paint the shell right up to the eye opening. */
const OWN_STRIP = ['antonelli', 'russell'];

export interface Helmet {
  /** In head space: the origin goes at `HEAD`, and +Z is forward. */
  group: THREE.Group;
  /** Loads the design first, then swaps it in, and frees the old one. */
  setDesign(design: HelmetDesign): Promise<void>;
}

export function buildHelmet(): Helmet {
  // Something to wear until the first design has loaded. Having a texture from the start also means the shaders are only built once.
  let map: THREE.Texture = new THREE.DataTexture(new Uint8Array([205, 207, 210, 255]), 1, 1);
  map.colorSpace = THREE.SRGBColorSpace;
  map.needsUpdate = true;
  const paint = new THREE.MeshPhysicalMaterial({ map, roughness: 0.36, metalness: 0.06, clearcoat: 1, clearcoatRoughness: 0.05 });
  // Opaque: a real one is too dark to see through from outside.
  const glass = new THREE.MeshPhysicalMaterial({ map, roughness: 0.1, ior: 1.9, clearcoat: 1, clearcoatRoughness: 0.015, iridescence: 0.25, iridescenceIOR: 1.6 });
  const strip = new THREE.MeshPhysicalMaterial({ map, roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 });
  const materials: Record<Stuff, THREE.Material> = {
    paint,
    strip,
    visor: glass,
    black: new THREE.MeshStandardMaterial({ color: 0x0b0c0e, roughness: 0.55 }),
    cloth: new THREE.MeshStandardMaterial({ color: 0x24262a, roughness: 0.95 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xa9adb3, roughness: 0.3, metalness: 0.9 }),
  };

  const group = new THREE.Group();
  group.name = 'helmet';
  const meshes = Object.fromEntries(Object.entries(helmetShapes()).map(([stuff, list]) => {
    const mesh = new THREE.Mesh(weld(list), materials[stuff as Stuff]);
    mesh.name = `helmet:${stuff}`;
    mesh.castShadow = mesh.receiveShadow = true;
    group.add(mesh);
    return [stuff, mesh];
  })) as Record<Stuff, THREE.Mesh>;

  let latest = 0;
  return {
    group,
    async setDesign(design) {
      const turn = ++latest;
      const next = await new THREE.TextureLoader().loadAsync(SHEETS[`./helmets/${design.id}.webp`]);
      // Another design was picked while this one was loading.
      if (turn !== latest) return next.dispose();
      next.colorSpace = THREE.SRGBColorSpace;
      next.anisotropy = 8;
      map.dispose();
      paint.map = strip.map = glass.map = map = next;
      meshes.strip.visible = !OWN_STRIP.includes(design.id);
    },
  };
}
