/** Paint and roofs for ordinary buildings, by the kind of town the circuit is in. Hanoi's own are in `city.ts`. */
export const TOWN = {
  /** Round the Mediterranean, and in Latin America: ochre, cream and pink under clay tiles. */
  warm: {
    walls: ['#e8d3ae', '#e3c08f', '#efe3cc', '#e9e2d3', '#d9b38c', '#e6c7b0', '#d8cdb8', '#f0e9da', '#cfa784', '#e2b9a2'],
    roofs: ['#a5563a', '#b0654a', '#97503a', '#b57255', '#8d7f72', '#a89c8c'],
  },
  /** Northern Europe and the older suburbs of Melbourne and Montreal. */
  brick: {
    walls: ['#9c5a44', '#a8694f', '#c9b8a4', '#ded8cc', '#8f5442', '#b98d72', '#e4e0d6', '#cfc4b2', '#7f5547'],
    roofs: ['#4d4a49', '#5d5653', '#6f4a3d', '#3f4246', '#7a6f66', '#585f64'],
  },
  /** Large modern cities. */
  pale: {
    walls: ['#dcdad4', '#cfd2d2', '#e7e4dc', '#c3c7c8', '#d5cdbf', '#b9bfc2', '#ece9e2', '#c9bfae'],
    roofs: ['#9a9a96', '#86878a', '#a7a49c', '#77797c', '#b1aea6'],
  },
  /** The desert. */
  sand: {
    walls: ['#e2d3b6', '#d8c4a0', '#ece1ca', '#cdb792', '#e8dcc6', '#d9ccb4', '#f1ebdd'],
    roofs: ['#cbbb9b', '#bba988', '#d6c9ad', '#a99a7f', '#c4b79c'],
  },
} as const satisfies Record<string, { walls: string[]; roofs: string[] }>;
export type Town = keyof typeof TOWN;
