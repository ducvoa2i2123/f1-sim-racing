import type { State } from '../session/tyres';

/** How a set of tyres is doing, in words, and whether that is good, needs watching, or is bad. */
export const STATES: Record<State, { words: string; mood: 'good' | 'soon' | 'bad' }> = {
  good: { words: 'Working well', mood: 'good' }, cold: { words: 'Too cold', mood: 'soon' }, graining: { words: 'Graining', mood: 'soon' }, fading: { words: 'Fading', mood: 'soon' },
  hot: { words: 'Too hot', mood: 'bad' }, blistering: { words: 'Blistering', mood: 'bad' }, sliding: { words: 'Skimming on water', mood: 'bad' }, 'worn out': { words: 'Worn out', mood: 'bad' },
};
