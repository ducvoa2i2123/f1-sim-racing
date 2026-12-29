export type CompoundId = 'hard' | 'medium' | 'soft' | 'intermediate' | 'wet';
export type Tread = 'slick' | 'intermediate' | 'wet';
/** Steps on a shared scale from 0 (none) to 5 (very high). */
export type Level = 0 | 1 | 2 | 3 | 4 | 5;

export interface Compound {
  id: CompoundId;
  name: string;
  /** Sidewall colour, sampled from the reference photo. */
  colour: string;
  tread: Tread;
  use: string;
  summary: string;
  levels: { dryGrip: Level; life: Level; warmUp: Level; water: Level };
}

export const LEVEL_WORDS = ['None', 'Very low', 'Low', 'Moderate', 'High', 'Very high'] as const;
export const LEVEL_NAMES: Record<keyof Compound['levels'], string> = {
  dryGrip: 'Dry grip', life: 'Life', warmUp: 'Warm-up speed', water: 'Water clearing',
};

/**
 * The five tyres. `levels` are game settings that rank the tyres against each
 * other. They follow how the real tyres are described, but are not measurements.
 */
export const COMPOUNDS: Compound[] = [
  {
    id: 'hard', name: 'Hard', colour: '#edece8', tread: 'slick', use: 'Dry track, smooth tread',
    summary: 'Lasts the longest. Gives the least grip of the three dry tyres and takes the longest to warm up.',
    levels: { dryGrip: 3, life: 5, warmUp: 2, water: 0 },
  },
  {
    id: 'medium', name: 'Medium', colour: '#ebd537', tread: 'slick', use: 'Dry track, smooth tread',
    summary: 'The middle choice. Quicker than the hard, and lasts longer than the soft.',
    levels: { dryGrip: 4, life: 3, warmUp: 3, water: 0 },
  },
  {
    id: 'soft', name: 'Soft', colour: '#fc4b33', tread: 'slick', use: 'Dry track, smooth tread',
    summary: 'The fastest over one lap. Warms up quickly and wears out first.',
    levels: { dryGrip: 5, life: 2, warmUp: 5, water: 0 },
  },
  {
    id: 'intermediate', name: 'Intermediate', colour: '#56c03a', tread: 'intermediate', use: 'Damp track, curved grooves',
    summary: 'For a wet track with no standing water, or one that is starting to dry. The most versatile rain tyre.',
    levels: { dryGrip: 2, life: 3, warmUp: 4, water: 3 },
  },
  {
    id: 'wet', name: 'Wet', colour: '#246fd0', tread: 'wet', use: 'Heavy rain, deep grooves',
    summary: 'For heavy rain. Moves the most water out of the way, so the car is less likely to skim over it.',
    levels: { dryGrip: 1, life: 4, warmUp: 3, water: 5 },
  },
];

/** The three that cars race on in the dry: hard, medium and soft. */
export const DRY = COMPOUNDS.slice(0, 3);
