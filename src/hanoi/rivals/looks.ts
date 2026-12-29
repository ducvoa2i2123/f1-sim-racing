import type { ColorRepresentation } from 'three';

/**
 * The drivers whose helmets are on `helmets.webp`, by their place there, row by row. It is made by
 * `data/helmets/grid.py`, which has the same order. Anyone else gets the plain one after the last.
 */
export const HELMETS = ['rus', 'ant', 'lec', 'ham', 'ver', 'had', 'nor', 'pia', 'law', 'lin', 'gas', 'col', 'bea', 'cam', 'hul', 'bor', 'sai', 'alb', 'alo', 'str', 'per', 'bot'];
/** How many there are across that picture, and down it. */
export const HELMET_GRID = [4, 6];

/** The main colour of each team's overalls. */
export const SUITS: Record<string, ColorRepresentation> = {
  mercedes: '#17191c', ferrari: '#c8060f', redbull: '#101c5e', mclaren: '#ff8412', racingbulls: '#e6e8eb', alpine: '#1c62ad',
  haas: '#e4e6e8', audi: '#1a1b1e', williams: '#1b30c8', astonmartin: '#0a5a49', cadillac: '#191a1d',
};

/** Shoulders and helmets of the pit crews whose own colour would not show against their overalls. The others use the team's bright card colour. */
export const CREW: Record<string, [ColorRepresentation, ColorRepresentation]> = {
  ferrari: ['#f1f1ee', '#c8060f'], mclaren: ['#17191c', '#ff8412'], racingbulls: ['#1b3fc4', '#e6e8eb'], alpine: ['#f29ac4', '#f29ac4'],
  haas: ['#d5202a', '#1b1d21'], williams: ['#39a4f0', '#e8ecf2'], redbull: ['#e0b51a', '#d5202a'], cadillac: ['#d9b45a', '#e6e6e4'],
};
