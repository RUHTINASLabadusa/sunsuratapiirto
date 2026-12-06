/// <reference lib="webworker" />
import { recognizeOverprint } from './overprint';
import { scaleResult, workScale } from './scale';

/** Tunnistus omassa säikeessään, jotta käyttöliittymä ei jäädy (iso kartta voi viedä kymmeniä sekunteja). */
self.onmessage = async (e: MessageEvent<{ url: string; width: number; height: number }>) => {
  try {
    const { url, width, height } = e.data;
    const blob = await (await fetch(url)).blob();
    const bitmap = await createImageBitmap(blob);
    const s = workScale(width, height);
    const w = Math.round(bitmap.width * s), h = Math.round(bitmap.height * s);
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0, w, h);
    const img = ctx.getImageData(0, 0, w, h);
    const r = recognizeOverprint({ width: w, height: h, data: img.data });
    // Kuvan oma koko voi poiketa kartan koosta (esim. PDF), joten skaalataan kartan pikseleihin.
    const k = width / w;
    self.postMessage({ ok: true, result: r ? scaleResult(r, k) : null });
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
