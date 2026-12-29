import * as THREE from 'three';

/** Seat-belt webbing, in greys that the material tints. The left half is plain, and the right half is sewn. See `webbing`. */
export function weaveOfBelt() {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [512, 128];
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#c9c9c9';
  g.fillRect(0, 0, 512, 128);
  // Ribs run along the belt, and the yarn in them slants one way and then the other.
  const ribs = 8;
  const rib = 256 / ribs;
  for (const left of [0, 256]) {
    for (let r = 0; r < ribs; r++) {
      const x = left + r * rib;
      const slant = r % 2 ? 14 : -14;
      g.save();
      g.beginPath();
      g.rect(x + 1, 0, rib - 2, 128);
      g.clip();
      for (let y = -48; y < 176; y += 8) {
        for (const [shade, shift, width] of [['#f2f2f2', 0, 4], ['#8e8e8e', 4, 2.5]] as const) {
          g.strokeStyle = shade;
          g.lineWidth = width;
          g.beginPath();
          g.moveTo(x, y + shift - slant);
          g.lineTo(x + rib, y + shift + slant);
          g.stroke();
        }
      }
      g.restore();
      g.fillStyle = 'rgba(0,0,0,.28)';
      g.fillRect(x - 1, 0, 2, 128);
    }
    // The woven edges are thicker and darker.
    for (const x of [left, left + 246]) {
      g.fillStyle = '#7d7d7d';
      g.fillRect(x, 0, 10, 128);
      g.fillStyle = '#b5b5b5';
      for (let y = 0; y < 128; y += 8) g.fillRect(x + 1, y, 8, 4);
    }
  }
  // A box with a cross in it, in heavy thread, with its shadow underneath.
  g.setLineDash([9, 5]);
  for (const [style, width, drop] of [['rgba(0,0,0,.45)', 8, 2], ['#2c2c2e', 5, 0]] as const) {
    g.strokeStyle = style;
    g.lineWidth = width;
    g.beginPath();
    g.rect(284, 12 + drop, 200, 104);
    g.moveTo(284, 12 + drop);
    g.lineTo(484, 116 + drop);
    g.moveTo(484, 12 + drop);
    g.lineTo(284, 116 + drop);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 16;
  t.wrapT = THREE.RepeatWrapping;
  return t;
}
