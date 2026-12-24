/// <reference lib="webworker" />
import type { Point } from '../geo/affine';
import { recognizeTerrain, suggestAt } from './terrain';
import type { TerrainRequest, TerrainResult } from './terrainRun';

/** Maastokohteiden tunnistus kartan omalla tarkkuudella: pienet merkit katoaisivat pienennettäessä. */
self.onmessage = async (e: MessageEvent<TerrainRequest>) => {
  try {
    const { url, width, mm, points } = e.data;
    const bitmap = await createImageBitmap(await (await fetch(url)).blob());
    const w = bitmap.width, h = bitmap.height;
    const ctx = new OffscreenCanvas(w, h).getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(bitmap, 0, 0);
    const img = { width: w, height: h, data: ctx.getImageData(0, 0, w, h).data };
    // Kuvan oma koko voi poiketa kartan koosta (esim. PDF).
    const k = width / w;
    const suggestions: TerrainResult['suggestions'] = {};
    for (const [id, p] of Object.entries(points)) suggestions[id] = suggestAt(img, mm / k, [p[0] / k, p[1] / k]);
    const found = recognizeTerrain(img, mm / k).map((f) => ({ ...f, pos: [f.pos[0] * k, f.pos[1] * k] as Point }));
    self.postMessage({ ok: true, result: { suggestions, found } satisfies TerrainResult });
  } catch (err) {
    self.postMessage({ ok: false, error: err instanceof Error ? err.message : String(err) });
  }
};
