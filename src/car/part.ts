import * as THREE from 'three';
import { LineSegments2 } from 'three/addons/lines/LineSegments2.js';
import { LineSegmentsGeometry } from 'three/addons/lines/LineSegmentsGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { V3 } from './frame';
import { indexed, mirrorX } from './geo';
import { PartMaterials, type LineKind, type MetalKind, type ShellKind } from './materials';

type Side = 'left' | 'right';

/** Surfaces that take their picture from the team's livery sheet. See `livery/unwrap.ts`. */
export type SheetZone =
  | 'nose' | 'tub' | 'cover' | 'fin' | 'pod' | 'halo' | 'mirror' | 'frontWing' | 'frontPlate'
  | 'rearMain' | 'rearFlap' | 'rearPlate' | 'rearLower' | 'board';
/** Surfaces in one plain colour. */
type PlainZone = 'haloPost' | 'carbon' | 'dark';
/** What a surface wears when the car is painted. `hide` is for see-through-only details. */
export type PaintZone = SheetZone | PlainZone | 'hide';

export interface Paint {
  sheet: THREE.Material;
  plain: Record<PlainZone, THREE.Material>;
}

/** The usual zone for each kind of surface in each part. `shell` can name another. */
const ZONES: Record<string, Partial<Record<ShellKind, PaintZone>>> = {
  nose: { panel: 'nose', carbon: 'nose' },
  survivalCell: { body: 'tub', dark: 'dark', window: 'hide', wing: 'mirror' },
  halo: { halo: 'halo' },
  airboxAndCover: { cover: 'cover', clear: 'dark', carbon: 'hide' },
  sidepod: { cover: 'pod', clear: 'dark', arm: 'hide' },
  floor: { carbon: 'board', dark: 'dark' },
  frontWing: { wing: 'frontWing', panel: 'frontPlate' },
  rearWing: { panel: 'rearPlate', carbon: 'hide' },
  brakeDuct: { clear: 'dark' },
  wheels: { tyre: 'hide', mark: 'hide' },
};
const isPlain = (zone: PaintZone): zone is PlainZone | 'hide' => ['haloPost', 'carbon', 'dark', 'hide'].includes(zone);
/** Machinery that shows from outside on a painted car. The rest is behind bodywork. */
const VISIBLE_METAL = new Set(['suspension']);

/**
 * One named piece of the car. Metal and lines are merged into a few meshes.
 * Left and right stay separate, so the renderer can draw far before near.
 */
export class Part extends THREE.Group {
  /** Pieces that move by themselves, by name. They are painted and faded along with this part. */
  readonly moving = new Map<string, Part>();
  private metals = new Map<string, THREE.BufferGeometry[]>();
  private segments = new Map<string, number[]>();
  private shells: { mesh: THREE.Mesh; zone: PaintZone; clear: THREE.Material; bare: THREE.BufferGeometry; unwrapped?: THREE.BufferGeometry }[] = [];

  constructor(name: string, readonly materials = new PartMaterials()) {
    super();
    this.name = name;
  }

  /** Starts a piece that can move by itself. Shapes added to it use the car's own coordinates, as they do here. */
  piece(name: string) {
    const piece = new Part(this.name, this.materials);
    this.moving.set(name, piece);
    this.add(piece);
    return piece;
  }

  /** Bodywork. With `both`, the mirror image is added on the other side. */
  shell(kind: ShellKind, geo: THREE.BufferGeometry, both = false, zone: PaintZone = ZONES[this.name]?.[kind] ?? 'carbon') {
    for (const g of both ? [geo, mirrorX(geo)] : [geo]) {
      const mesh = new THREE.Mesh(g, this.materials.shell(kind));
      mesh.name = `${this.name}:${kind}`;
      this.shells.push({ mesh, zone, clear: mesh.material, bare: g });
      this.add(mesh);
    }
    return this;
  }

  /** Works out where the bodywork sits on a livery sheet. Needed once, before the first `setPaint`. */
  unwrap(how: (geo: THREE.BufferGeometry, zone: SheetZone) => THREE.BufferGeometry) {
    for (const s of this.shells) if (!isPlain(s.zone)) s.unwrapped = how(s.bare, s.zone);
    for (const piece of this.moving.values()) piece.unwrap(how);
  }

  /** Swaps between solid paint and, with null, the see-through look. */
  setPaint(paint: Paint | null) {
    for (const child of this.children) child.visible = paint === null || VISIBLE_METAL.has(this.name);
    for (const child of this.children) if (child instanceof LineSegments2) child.visible = paint === null;
    for (const { mesh, zone, clear, bare, unwrapped } of this.shells) {
      mesh.visible = paint === null || zone !== 'hide';
      mesh.material = paint === null || zone === 'hide' ? clear : isPlain(zone) ? paint.plain[zone] : paint.sheet;
      mesh.geometry = paint === null ? bare : (unwrapped ?? bare);
      mesh.castShadow = mesh.receiveShadow = paint !== null;
    }
    for (const piece of this.moving.values()) {
      piece.visible = true;
      piece.setPaint(paint);
    }
  }

  /** Solid machinery. `edges` draws the hard corners in the given line style. */
  metal(kind: MetalKind, geo: THREE.BufferGeometry, both = false, edges: LineKind | null = 'faint') {
    const sides: [Side, THREE.BufferGeometry][] = both ? [['left', geo], ['right', mirrorX(geo)]] : [['left', geo]];
    for (const [side, g] of sides) {
      push(this.metals, `${kind}|${side}`, bare(g));
      if (edges) {
        const e = new THREE.EdgesGeometry(g, 28).getAttribute('position').array;
        for (const v of e) push(this.segments, `${edges}|${side}`, v);
      }
    }
    return this;
  }

  /** A drawn line through points. */
  line(kind: LineKind, points: V3[], { closed = false, both = false } = {}) {
    const path = closed ? [...points, points[0]] : points;
    for (let i = 0; i < path.length - 1; i++) {
      const [a, b] = [path[i], path[i + 1]];
      push(this.segments, `${kind}|left`, ...a, ...b);
      if (both) push(this.segments, `${kind}|right`, -a[0], a[1], a[2], -b[0], b[1], b[2]);
    }
    return this;
  }

  /** Call once, after everything has been added. */
  done() {
    for (const piece of this.moving.values()) piece.done();
    for (const [key, list] of this.metals) {
      const mesh = new THREE.Mesh(mergeGeometries(list), this.materials.metal(key.split('|')[0] as MetalKind));
      mesh.name = `${this.name}:${key}`;
      this.add(mesh);
    }
    for (const [key, positions] of this.segments) {
      const g = new LineSegmentsGeometry().setPositions(positions);
      const mesh = new LineSegments2(g, this.materials.line(key.split('|')[0] as LineKind));
      mesh.name = `${this.name}:line:${key}`;
      this.add(mesh);
    }
    this.metals.clear();
    this.segments.clear();
    return this;
  }
}

function push<T>(map: Map<string, T[]>, key: string, ...values: T[]) {
  const list = map.get(key);
  if (list) for (const v of values) list.push(v);
  else map.set(key, [...values]);
}

/** Merging needs every geometry to carry the same attributes. */
function bare(g: THREE.BufferGeometry) {
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', g.getAttribute('position'));
  out.setAttribute('normal', g.getAttribute('normal'));
  if (g.index) out.setIndex(g.index);
  return indexed(out);
}
