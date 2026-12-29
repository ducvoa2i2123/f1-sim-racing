/** The artwork for each team is its livery sheet, `sheets/<id>.webp`. */
export interface Team {
  id: string;
  name: string;
  drivers: [string, string];
  /** Card colours, dark to bright. */
  card: [string, string];
  matte?: boolean;
  /** The upright post at the front of the halo. The hoop is on the sheet. */
  haloPost: string;
  /** Shows the sheet's printed wheel covers. Without it, the bare rims show, as on that team's sheet. */
  wheelCovers?: boolean;
}

export const TEAMS: Team[] = [
  { id: 'mercedes', name: 'Mercedes', drivers: ['George Russell', 'Kimi Antonelli'], card: ['#07705f', '#1fd9bb'], haloPost: '#0d0e10' },
  { id: 'ferrari', name: 'Ferrari', drivers: ['Charles Leclerc', 'Lewis Hamilton'], card: ['#5e0010', '#e8002d'], haloPost: '#ffffff', wheelCovers: true },
  { id: 'redbull', name: 'Red Bull Racing', drivers: ['Max Verstappen', 'Isack Hadjar'], card: ['#152347', '#3671c6'], haloPost: '#030041', wheelCovers: true },
  { id: 'mclaren', name: 'McLaren', drivers: ['Lando Norris', 'Oscar Piastri'], card: ['#7a3d00', '#ff8000'], matte: true, haloPost: '#161616', wheelCovers: true },
  { id: 'racingbulls', name: 'Racing Bulls', drivers: ['Liam Lawson', 'Arvid Lindblad'], card: ['#0a31b0', '#6692ff'], haloPost: '#101010', wheelCovers: true },
  { id: 'alpine', name: 'Alpine', drivers: ['Pierre Gasly', 'Franco Colapinto'], card: ['#004766', '#00a1e8'], haloPost: '#0d0e10' },
  { id: 'haas', name: 'Haas F1 Team', drivers: ['Oliver Bearman', 'Rafael Camara'], card: ['#59676b', '#a9b3b5'], haloPost: '#0d0e10' },
  { id: 'audi', name: 'Audi', drivers: ['Nico Hulkenberg', 'Gabriel Bortoleto'], card: ['#7a1a00', '#ff2d00'], haloPost: '#0d0e10' },
  { id: 'williams', name: 'Williams', drivers: ['Carlos Sainz', 'Alexander Albon'], card: ['#081f45', '#1868db'], haloPost: '#0d0e10', wheelCovers: true },
  { id: 'astonmartin', name: 'Aston Martin', drivers: ['Fernando Alonso', 'Lance Stroll'], card: ['#0b3f30', '#229971'], haloPost: '#01665f', wheelCovers: true },
  { id: 'cadillac', name: 'Cadillac', drivers: ['Sergio Perez', 'Valtteri Bottas'], card: ['#3c3c3e', '#8c8c8e'], haloPost: '#0d0e10' },
];
