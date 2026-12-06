import type { OverprintResult } from './overprint';

/** Ajaa ratapainatuksen tunnistuksen taustasäikeessä kartan kuvasta. */
export function recognizeMap(map: { url: string; width: number; height: number }): Promise<OverprintResult | null> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: OverprintResult | null; error?: string }>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result ?? null);
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Tunnistus epäonnistui.'));
    };
    worker.postMessage({ url: map.url, width: map.width, height: map.height });
  });
}
