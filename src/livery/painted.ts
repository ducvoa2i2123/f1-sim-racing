import * as THREE from 'three';
import type { Car } from '../car';
import { box, cyl, loft, ring, tube } from '../car/geo';
import { buildInterior } from '../cockpit/interior';
import { FRONT_WHEEL, REAR_WHEEL, TYRE_RADIUS } from '../car/parts/wheels';
import type { Compound } from '../tyres/compounds';
import { buildTyre } from '../tyres/tyre';
import type { Team } from './teams';
import { unwrap, wheelCover } from './unwrap';

/** Made by `data/liveries/prepare.py`, one per team, named after the team's id. */
const SHEETS = import.meta.glob<string>('./sheets/*.webp', { query: '?url', import: 'default', eager: true });

async function loadSheet(team: Team) {
  const t = await new THREE.TextureLoader().loadAsync(SHEETS[`./sheets/${team.id}.webp`]);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Glossy car paint showing the team's sheet. */
function paint(map: THREE.Texture, matte: boolean) {
  const m = new THREE.MeshPhysicalMaterial({
    map, roughness: matte ? 0.55 : 0.38, metalness: 0.08, clearcoat: matte ? 0.25 : 1, clearcoatRoughness: matte ? 0.45 : 0.08,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>', /* glsl */ `
      #include <map_fragment>
      // The inside of a body panel is bare and dark.
      if (!gl_FrontFacing) diffuseColor.rgb = vec3(0.006);
    `);
  };
  m.customProgramCacheKey = () => 'livery-sheet';
  return m;
}

const plain = (colour: THREE.ColorRepresentation, roughness = 0.4, clearcoat = 0.6) =>
  new THREE.MeshPhysicalMaterial({ color: colour, roughness, clearcoat, clearcoatRoughness: 0.2, side: THREE.DoubleSide });

/** Dresses a car in a team's colours. The see-through car underneath is kept, and comes back with `clear`. */
export class PaintedCar {
  readonly wheels = new THREE.Group();
  private extras = new THREE.Group();
  private used: (THREE.Texture | THREE.Material)[] = [];
  private covers: THREE.Mesh[] = [];
  private coverShapes = { front: wheelCover('front'), rear: wheelCover('rear') };
  private coverPaint: THREE.Material | null = null;
  private compound: Compound | null = null;

  constructor(private car: Car) {
    for (const part of car.parts.values()) part.unwrap(unwrap);
    // Closes the back of the car, where the see-through version shows the gearbox.
    const black = plain(0x0c0d0f, 0.55, 0.2);
    const tail = (z: number, w: number, top: number, bottom: number) =>
      ring(z, [[0, top], [w * 0.75, top - 0.01], [w, top - 0.06], [w, bottom + 0.05], [w * 0.7, bottom + 0.01], [0, bottom]]);
    const add = (g: THREE.BufferGeometry) => {
      const mesh = new THREE.Mesh(g, black);
      mesh.castShadow = mesh.receiveShadow = true;
      this.extras.add(mesh);
    };
    add(loft([tail(-0.7, 0.28, 0.6, 0.16), tail(-1.1, 0.17, 0.56, 0.16), tail(-1.5, 0.11, 0.5, 0.2), tail(-1.95, 0.08, 0.46, 0.25)], { caps: true }));
    add(tube([[0, 0.53, -1.6], [0, 0.535, -1.9], [0, 0.545, -2.16]], 0.046, 20, 24));
    add(cyl(0.05, 0.012, [0, 0.545, -2.16], 'z', 24));
    // Dark wall behind the cooling inlets, so they look deep instead of open.
    add(box([0.32, 0.2, 0.02], [0.53, 0.5, 0.1]));
    add(box([0.32, 0.2, 0.02], [-0.53, 0.5, 0.1]));
    this.extras.add(buildInterior().group);
    this.extras.visible = this.wheels.visible = false;
    car.root.add(this.extras, this.wheels);
  }

  fit(compound: Compound) {
    if (this.compound === compound && this.wheels.children.length) return;
    this.compound = compound;
    this.wheels.clear();
    for (const wheel of [FRONT_WHEEL, REAR_WHEEL]) {
      for (const side of [1, -1]) {
        const tyre = buildTyre(compound);
        // The model is a rear tyre. The front is the same height but narrower.
        tyre.scale.x = (wheel.half / REAR_WHEEL.half) * side;
        tyre.position.set(wheel.x * side, TYRE_RADIUS, wheel.z);
        tyre.traverse((o) => (o.castShadow = o.receiveShadow = true));
        this.wheels.add(tyre);
      }
    }
    this.addCovers();
  }

  /** The printed disc some teams run over the spokes. */
  private addCovers() {
    for (const c of this.covers) c.removeFromParent();
    this.covers = [];
    if (!this.coverPaint) return;
    for (const tyre of this.wheels.children) {
      const cover = new THREE.Mesh(tyre.position.z > 0 ? this.coverShapes.front : this.coverShapes.rear, this.coverPaint);
      cover.position.x = 0.105;
      // Wheels on the right are mirrored, so turn their covers back.
      if (tyre.scale.x < 0) cover.scale.z = -1;
      tyre.add(cover);
      this.covers.push(cover);
    }
  }

  async wear(team: Team, compound: Compound) {
    // Load first, so the old livery stays on until the new one is ready.
    const map = await loadSheet(team);
    this.release();
    const keep = <T extends THREE.Texture | THREE.Material>(x: T) => {
      this.used.push(x);
      return x;
    };
    keep(map);
    const sheet = keep(paint(map, team.matte ?? false));
    const dress = {
      sheet,
      plain: { haloPost: keep(plain(team.haloPost, 0.36, 0.9)), carbon: keep(plain(0x0f1012, 0.62, 0.12)), dark: keep(plain(0x050506, 0.85, 0)) },
    };
    for (const part of this.car.parts.values()) part.setPaint(dress);
    this.coverPaint = team.wheelCovers ? keep(new THREE.MeshPhysicalMaterial({ map, roughness: 0.4, clearcoat: 0.6, side: THREE.DoubleSide })) : null;
    this.extras.visible = this.wheels.visible = true;
    this.fit(compound);
    this.addCovers();
  }

  /** Back to the see-through car. */
  clear() {
    for (const part of this.car.parts.values()) part.setPaint(null);
    this.extras.visible = this.wheels.visible = false;
    this.release();
  }

  private release() {
    for (const c of this.covers) c.removeFromParent();
    this.covers = [];
    this.coverPaint = null;
    for (const x of this.used) x.dispose();
    this.used = [];
  }
}
