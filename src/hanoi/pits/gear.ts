import * as THREE from 'three';
import { TEAMS } from '../../livery/teams';
import { laneAt, type PitLane } from '../../session/pits';
import type { Track } from '../../track/track';
import { Shape, still, type V3 } from '../shapes';
import { picture } from '../textures';
import type { Box } from './box';

const BOARD = { wide: 1024, tall: 96 };
/** Every team's name, one above the other, in its own colours. */
const boards = () => picture(BOARD.wide, BOARD.tall * TEAMS.length, (g) => {
  g.textBaseline = 'middle';
  TEAMS.forEach(({ name, card }, i) => {
    const y = i * BOARD.tall;
    g.fillStyle = '#0c0d10';
    g.fillRect(0, y, BOARD.wide, BOARD.tall);
    g.fillStyle = card[1];
    g.fillRect(0, y, 26, BOARD.tall);
    g.fillRect(0, y + BOARD.tall - 9, BOARD.wide, 9);
    g.fillStyle = '#ffffff';
    g.font = "700 62px Bahnschrift, 'DIN Alternate', Barlow, sans-serif";
    g.fillText(name.toUpperCase(), 54, y + BOARD.tall * 0.48);
    g.textAlign = 'right';
    g.fillStyle = card[1];
    g.fillText(String(i + 1), BOARD.wide - 34, y + BOARD.tall * 0.48);
    g.textAlign = 'left';
  });
});

/** What never moves: names over the garages, booms over the boxes, and the paint on the lane. */
export function addPitGear(parent: THREE.Object3D, boxes: Box[], lane: PitLane, track: Track, home: boolean) {
  const [names, frame, paint, apron] = [new Shape(), new Shape(), new Shape(), new Shape()];
  const at = new THREE.Vector3();
  boxes.forEach((box, i) => {
    const spot = (x: number, y: number, z: number): V3 => at.set(x, y, z).applyMatrix4(box.world).toArray() as V3;
    const front = box.garage;
    // On the edge of the first floor, facing the lane. A line of boards should follow the building, so each is hung from its own ends.
    const top = 1 - i / TEAMS.length;
    names.quad(spot(front - 1.5, 4.62, -4.6), spot(front - 1.5, 4.62, 4.6), spot(front - 1.5, 5.48, 4.6), spot(front - 1.5, 5.48, -4.6), box.mirrored ? [1, top - 1 / TEAMS.length, 0, top] : [0, top - 1 / TEAMS.length, 1, top]);

    frame.tint = [0.16, 0.165, 0.18];
    for (const z of [-1.9, 1.9]) frame.bar(spot(front, 3.35, z), spot(-1.3, 3.35, z), 0.13);
    frame.bar(spot(-1.2, 3.35, -2.1), spot(-1.2, 3.35, 4.4), 0.1);
    frame.bar(spot(1.2, 3.35, -2.1), spot(1.2, 3.35, 4.4), 0.1);
    frame.bar(spot(-1.2, 3.35, 4.35), spot(1.2, 3.35, 4.35), 0.1);
    frame.bar(spot(0, 3.35, 4.35), spot(0, 2.45, 4.35), 0.06);
    // Air hoses for the guns.
    for (const x of [-1.2, 1.2]) for (const z of [-1.9, 1.9]) frame.bar(spot(x, 3.35, z), spot(x * 1.12, 2.2, z), 0.035);

    paint.tint = [0.72, 0.72, 0.7];
    const line = (x0: number, z0: number, x1: number, z1: number) => paint.quad(spot(x0, 0.012, z0), spot(x0, 0.012, z1), spot(x1, 0.012, z1), spot(x1, 0.012, z0));
    const W = 0.07;
    for (const x of [-1.15, 1.15]) line(x - W, -3.2, x + W, 3.4);
    line(-1.15, 3.33, 1.15, 3.47);
    const [r, g, b] = new THREE.Color(TEAMS[i].card[1]).toArray();
    paint.tint = [r, g, b];
    // Marks for the wheels, and a bar to stop at.
    for (const z of [-1.8, 1.8]) for (const x of [-1.9, 1.3]) line(x, z - 0.1, x + 0.6, z + 0.1);
    line(-1.7, 3.8, 1.7, 4.1);
  });

  const strip = (u0: number, u1: number, left: number, wide: number) => {
    for (let u = u0; u < u1; u += 6) {
      const v = Math.min(u1, u + 6);
      const [near, far] = [(left - wide / 2) * lane.side, (left + wide / 2) * lane.side];
      const [a, b, c, d] = [track.at(u + track.length, near), track.at(v + track.length, near), track.at(v + track.length, far), track.at(u + track.length, far)];
      paint.quad([a.x, 0.012, a.z], [b.x, 0.012, b.z], [c.x, 0.012, c.z], [d.x, 0.012, d.z]);
    }
  };
  // Paving in front of the garages, where the crews stand.
  boxes.forEach((box, i) => {
    const [before, after] = home ? [46, 16] : [lane.apart / 2 + 6, lane.apart / 2 + 6];
    const [from, to] = [i ? -lane.apart / 2 : -before, i < boxes.length - 1 ? lane.apart / 2 : after];
    apron.tint = [0.245, 0.245, 0.24];
    const corner = (x: number, z: number): V3 => at.set(x, 0.006, z).applyMatrix4(box.world).toArray() as V3;
    // The building is not quite in line with the road, so each piece runs a little way under it.
    apron.quad(corner(0.9, from), corner(0.9, to), corner(box.garage + 1.6, to), corner(box.garage + 1.6, from));
  });

  paint.tint = [0.72, 0.72, 0.7];
  const [first, last] = [lane.first - 11, lane.first + lane.apart * (boxes.length - 1) + 12];
  // The edge of the fast lane.
  strip(first, last, lane.box - 3.05, 0.13);
  for (const [u, more, wide] of [[lane.slow, 0.3, 9], [lane.free, 0.1, 4]] as const) for (const left of [laneAt(lane, u, 0) * lane.side + more]) strip(u - 0.2, u + 0.2, left, wide);

  parent.add(still(new THREE.Mesh(names.geometry(), new THREE.MeshLambertMaterial({ map: boards(), emissive: 0xffffff, emissiveIntensity: 0.12, side: THREE.DoubleSide }))));
  parent.add(still(new THREE.Mesh(frame.geometry(), new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.4 })), { cast: true }));
  parent.add(still(new THREE.Mesh(apron.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -6 }))));
  parent.add(still(new THREE.Mesh(paint.geometry(), new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1.5, polygonOffsetUnits: -10 }))));
}
