import './offscreen';
import { TYRE_RADIUS } from '../../car/parts/wheels';
import { COMPOUNDS } from '../../tyres/compounds';
import { sidewallTexture } from '../../tyres/textures';
import { SHEET_SIZE, TYRE_LAYERS, TYRE_SIZE } from './parts';

/** Turns pictures into plain numbers away from the page, which would otherwise stop for a moment for each one. */
export interface Sheet {
  layer: number;
  data: Uint8ClampedArray;
}

const pixels = (from: CanvasImageSource, size = SHEET_SIZE) => {
  const g = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(from, 0, 0, size, size);
  return g.getImageData(0, 0, size, size).data;
};
const send = (layer: number, data: Uint8ClampedArray) => postMessage({ layer, data } satisfies Sheet, { transfer: [data.buffer as ArrayBuffer] });

/** A round picture averaged over a whole turn, so every mark on it becomes a ring. */
function smear(sharp: Uint8ClampedArray) {
  const half = TYRE_SIZE / 2;
  const rings = 160;
  const sums = new Float64Array(rings * 4);
  const ring = (i: number) => Math.min(rings - 1.001, (Math.hypot((i % TYRE_SIZE) - half + 0.5, Math.floor(i / TYRE_SIZE) - half + 0.5) / half) * rings);
  for (let i = 0; i < TYRE_SIZE * TYRE_SIZE; i += 3) {
    const k = Math.floor(ring(i)) * 4;
    for (let c = 0; c < 3; c++) sums[k + c] += sharp[i * 4 + c];
    sums[k + 3]++;
  }
  const out = new Uint8ClampedArray(sharp.length);
  for (let i = 0; i < TYRE_SIZE * TYRE_SIZE; i++) {
    const r = Math.max(0, ring(i) - 0.5);
    const [a, b] = [Math.floor(r) * 4, Math.min(rings - 1, Math.floor(r) + 1) * 4];
    for (let c = 0; c < 3; c++) out[i * 4 + c] = (sums[a + c] / sums[a + 3]) * (1 - (r % 1)) + (sums[b + c] / sums[b + 3]) * (r % 1);
    out[i * 4 + 3] = 255;
  }
  return out;
}

/** One livery: where its sheet is, and a colour to fall back on. */
export interface Order {
  url: string;
  colour: string;
}

/** Reads one sheet, with a second try. A plain car is better than a grid that never fills. */
async function read({ url, colour }: Order) {
  for (let k = 0; k < 2; k++) {
    try {
      const picture = await createImageBitmap(await (await fetch(url)).blob());
      const data = pixels(picture);
      picture.close();
      return data;
    } catch (e) {
      console.warn(`Could not read ${url}`, e);
    }
  }
  const g = new OffscreenCanvas(SHEET_SIZE, SHEET_SIZE).getContext('2d')!;
  g.fillStyle = colour;
  g.fillRect(0, 0, SHEET_SIZE, SHEET_SIZE);
  return g.getImageData(0, 0, SHEET_SIZE, SHEET_SIZE).data;
}

/** Puts four small pictures on one large one. */
function gather(small: Uint8ClampedArray[]) {
  const out = new Uint8ClampedArray(SHEET_SIZE * SHEET_SIZE * 4);
  small.forEach((from, k) => {
    for (let row = 0; row < TYRE_SIZE; row++) {
      const to = ((k >> 1) * TYRE_SIZE + row) * SHEET_SIZE + (k & 1) * TYRE_SIZE;
      out.set(from.subarray(row * TYRE_SIZE * 4, (row + 1) * TYRE_SIZE * 4), to * 4);
    }
  });
  return out;
}

/** The livery sheets go on the first layers, in order. After them come the sides of the tyres. */
addEventListener('message', async ({ data: orders }: MessageEvent<Order[]>) => {
  const sides = COMPOUNDS.flatMap(({ colour }) => {
    const sharp = pixels(sidewallTexture(colour, TYRE_RADIUS).image as CanvasImageSource, TYRE_SIZE);
    return [sharp, smear(sharp)];
  });
  for (let k = 0; k < TYRE_LAYERS; k++) send(orders.length + k, gather(sides.slice(k * 4, k * 4 + 4)));
  await Promise.all(orders.map(async (order, layer) => send(layer, await read(order))));
});
