import type { V3 } from '../../shapes';

/**
 * The joints of somebody 1.76 m tall, standing with their arms held a little out. The body is
 * sculpted in this position. x is to their left, y is up and z is ahead. The right side is a mirror image.
 */
export const JOINTS = {
  pelvis: [0, 0.95, -0.005], belly: [0, 1.07, 0], chest: [0, 1.23, -0.008], neck: [0, 1.465, -0.022], head: [0, 1.555, 0],
  shoulder: [0.18, 1.405, -0.022], elbow: [0.361, 1.189, -0.03], wrist: [0.522, 0.992, -0.008], knuckle: [0.578, 0.925, 0.002],
  hip: [0.092, 0.925, 0], knee: [0.106, 0.502, 0.014], ankle: [0.112, 0.088, -0.022], toe: [0.13, 0.03, 0.17],
} satisfies Record<string, V3>;

/** Bones in the order the shader knows them. Each side has its own arm and leg. */
export const BONE = {
  pelvis: 0, belly: 1, chest: 2, neck: 3, head: 4,
  arm: [5, 9], forearm: [6, 10], hand: [7, 11], fingers: [8, 12],
  thigh: [13, 16], shin: [14, 17], foot: [15, 18],
} as const;
export const BONES = 19;

const far = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
export const LENGTH = {
  arm: far(JOINTS.shoulder, JOINTS.elbow), forearm: far(JOINTS.elbow, JOINTS.wrist), palm: far(JOINTS.wrist, JOINTS.knuckle),
  thigh: far(JOINTS.hip, JOINTS.knee), shin: far(JOINTS.knee, JOINTS.ankle),
};

/** What a piece of somebody is made of, for the shader. */
export const STUFF = { suit: 0, boot: 1, glove: 2, hood: 3, eye: 4, helmet: 5, trim: 6 } as const;

/** One level of detail, as the worker hands it over. */
export interface Figure {
  position: Float32Array;
  normal: Int8Array;
  /** Four bones for each corner, and how much each one pulls. */
  bone: Uint8Array;
  weight: Uint8Array;
  /** What it is made of, then how open to the sky it is, how deep in a fold, and nothing. */
  look: Uint8Array;
  index: Uint32Array;
}
export interface Figures {
  /** From close up to far away. */
  bodies: Figure[];
  visor: Figure;
}
