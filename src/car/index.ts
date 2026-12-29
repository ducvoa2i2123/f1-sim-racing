import * as THREE from 'three';
import { trace3, type V2, type V3 } from './frame';
import { buildSteeringWheel, type SteeringWheel } from '../steering/wheel';
import { Part } from './part';
import { addDiffuser, addFloor, addFrontWing, addRearWing } from './parts/aero';
import { addAirboxAndCover, addHalo, addNose, addSurvivalCell } from './parts/chassis';
import { addGearbox, addPowerUnit } from './parts/powertrain';
import { addSidepod } from './parts/sidepod';
import {
  addBrake, addSuspension, addWakeDeflector, addWheel, FRONT_CALIPER, FRONT_WHEEL, REAR_CALIPER, REAR_WHEEL,
} from './parts/wheels';

export interface Callout {
  id: string;
  label: string;
  /** The spot on the car, in metres. */
  anchor: V3;
  /** Label centre and leader start in the reference picture, in its pixels. */
  at: V2;
  lead: V2;
}

/** The ten labelled parts. Dot, label and leader positions are read from the picture. */
export const CALLOUTS: Callout[] = [
  { id: 'brakeDuct', label: 'Brake duct', anchor: trace3(373, 525, 0.9), at: [339, 347], lead: [343, 364] },
  { id: 'survivalCell', label: 'Survival cell', anchor: trace3(634, 472, 0.379), at: [556, 240], lead: [559, 257] },
  { id: 'halo', label: 'Halo', anchor: trace3(728, 366, 0.24), at: [770, 240], lead: [770, 257] },
  { id: 'sidepod', label: 'Sidepod', anchor: trace3(983, 511, 0.68), at: [992, 240], lead: [996, 257] },
  { id: 'powerUnit', label: 'Power unit', anchor: trace3(1203, 464, 0.12), at: [1179, 240], lead: [1180, 257] },
  { id: 'gearbox', label: 'Gearbox', anchor: trace3(1280, 506, 0.13), at: [1380, 283], lead: [1380, 300] },
  { id: 'rearWing', label: 'Rear wing', anchor: trace3(1549, 369, 0.1), at: [1560, 240], lead: [1560, 257] },
  { id: 'frontWing', label: 'Front wing', anchor: trace3(113, 597, 0.93), at: [124, 706], lead: [125, 688] },
  { id: 'floor', label: 'Floor', anchor: trace3(903, 620, 0.72), at: [884, 718], lead: [884, 700] },
  { id: 'diffuser', label: 'Diffuser', anchor: trace3(1297, 620, 0.66), at: [1310, 718], lead: [1310, 700] },
];

const RECIPE: Record<string, ((part: Part) => void)[]> = {
  frontWing: [addFrontWing],
  nose: [addNose],
  survivalCell: [addSurvivalCell],
  halo: [addHalo],
  airboxAndCover: [addAirboxAndCover],
  sidepod: [addSidepod],
  powerUnit: [addPowerUnit],
  gearbox: [addGearbox],
  floor: [addFloor],
  diffuser: [addDiffuser],
  rearWing: [addRearWing],
  suspension: [addSuspension],
  brakeDuct: [
    (p) => addBrake(p, FRONT_WHEEL, FRONT_CALIPER),
    (p) => addBrake(p, REAR_WHEEL, REAR_CALIPER),
    (p) => addWakeDeflector(p, FRONT_WHEEL),
  ],
  wheels: [(p) => addWheel(p, FRONT_WHEEL), (p) => addWheel(p, REAR_WHEEL)],
};

export interface Car {
  root: THREE.Group;
  parts: Map<string, Part>;
  steering: SteeringWheel;
}

/** `sharpness` is for the steering wheel's screen: sharp enough to lean in and read, unless told otherwise. */
export function buildCar(sharpness = 1128): Car {
  const root = new THREE.Group();
  root.name = 'car';
  const parts = new Map<string, Part>();
  for (const [name, steps] of Object.entries(RECIPE)) {
    const part = new Part(name);
    for (const step of steps) step(part);
    part.done();
    parts.set(name, part);
    root.add(part);
  }
  // Tilted back so the column behind it meets the bulkhead ahead of the pedals.
  const steering = buildSteeringWheel(sharpness);
  steering.mount.position.set(0, 0.585, 0.83);
  steering.mount.rotation.set(0.213, Math.PI, 0);
  root.add(steering.mount);
  return { root, parts, steering };
}
