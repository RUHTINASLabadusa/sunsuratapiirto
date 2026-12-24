import type { Point } from '../geo/affine';
import type { AiImage, Tile } from './ai';

/** Leikkaa kartasta palan ja skaalaa sen lähetettäväksi. Kartan ulkopuoli on valkoista. */
export async function cropImage(map: ImageBitmap, k: number, t: Tile, width: number, height: number): Promise<{ image: AiImage; blank: boolean }> {
  const c = new OffscreenCanvas(width, height);
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, width, height);
  ctx.imageSmoothingQuality = 'high';
  const s = width / t.w;
  ctx.drawImage(map, -t.x * s, -t.y * s, map.width * k * s, map.height * k * s);
  const { data } = ctx.getImageData(0, 0, width, height);
  let ink = 0, all = 0;
  for (let i = 0; i < data.length; i += 4 * 7) {
    all++;
    if (Math.min(data[i], data[i + 1], data[i + 2]) < 235) ink++;
  }
  const blob = await c.convertToBlob({ type: 'image/png' });
  return { image: { mediaType: 'image/png', data: await toBase64(blob) }, blank: ink < 0.04 * all };
}

export const squareAt = ([x, y]: Point, side: number): Tile => ({ x: x - side / 2, y: y - side / 2, w: side, h: side });

function toBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(',')[1]);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}
