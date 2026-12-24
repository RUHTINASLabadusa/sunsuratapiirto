import type { Point } from './affine';
import type { Georef } from './georef';
import { fetchTile, pixelToTm35, sampleTile, tilesFor, TILE_M, type DemTile } from './elevation';
import type { TerrainType } from '../model/terrain';

/**
 * Rastin maastonmuoto MML:n 2 m korkeusmallista. Korkeuksiin sovitetaan toisen asteen pinta,
 * jonka kaltevuus ja kaarevuudet kertovat, onko piste nenä, notko, satula, kumpare vai painanne.
 */
export type Landform = Extract<TerrainType, 'kumpare' | 'painanne' | 'satula' | 'nena' | 'notko' | 'terassi' | 'rinne'>;

const RADIUS_M = 20;
const STEP_M = 4;
/** Pienin korkeusero (m) säteen matkalla, joka lasketaan muodoksi eikä korkeusmallin kohinaksi. */
const MIN_RELIEF_M = 0.4;
/** Tätä loivempi piste on huipun, pohjan tai satulan kohta (kaltevuus m/m). */
const FLAT = 0.06;

/** Ratkaisee lineaarisen yhtälöryhmän Gaussin eliminoinnilla. null, jos ryhmä on singulaarinen. */
function solve(a: number[][], b: number[]): number[] | null {
  const n = b.length;
  const m = a.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < n; c++) {
    let p = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(m[r][c]) > Math.abs(m[p][c])) p = r;
    if (Math.abs(m[p][c]) < 1e-9) return null;
    [m[c], m[p]] = [m[p], m[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = m[r][c] / m[c][c];
      for (let j = c; j <= n; j++) m[r][j] -= k * m[c][j];
    }
  }
  return m.map((r, i) => r[n] / r[i]);
}

/** Pienimmän neliösumman sovitus: basis antaa pisteen kantafunktioiden arvot. */
function fit(pts: [number, number, number][], basis: (x: number, y: number) => number[]): number[] | null {
  const n = basis(0, 0).length;
  if (pts.length < 2 * n) return null;
  const a = Array.from({ length: n }, () => new Array<number>(n).fill(0));
  const b = new Array<number>(n).fill(0);
  for (const [x, y, z] of pts) {
    const v = basis(x, y);
    for (let i = 0; i < n; i++) {
      b[i] += v[i] * z;
      for (let j = 0; j < n; j++) a[i][j] += v[i] * v[j];
    }
  }
  return solve(a, b);
}

/** height antaa korkeuden (m) pisteessä, joka on x metriä itään ja y metriä pohjoiseen rastista. */
export function classifyLandform(height: (x: number, y: number) => number | null): { type: Landform; conf: number } | null {
  const pts: [number, number, number][] = [];
  let all = 0;
  for (let y = -RADIUS_M; y <= RADIUS_M; y += STEP_M)
    for (let x = -RADIUS_M; x <= RADIUS_M; x += STEP_M) {
      if (Math.hypot(x, y) > RADIUS_M) continue;
      all++;
      const z = height(x, y);
      if (z !== null) pts.push([x, y, z]);
    }
  if (pts.length < 0.8 * all) return null;
  const q = fit(pts, (x, y) => [1, x, y, x * x, x * y, y * y]);
  if (!q) return null;
  const [, gx, gy, a, b, c] = q;
  const slope = Math.hypot(gx, gy);
  // Kaarevuus muutettuna korkeuseroksi säteen matkalla (positiivinen = kovera ylöspäin).
  const relief = (ux: number, uy: number) => (a * ux * ux + b * ux * uy + c * uy * uy) * RADIUS_M ** 2;
  const sure = (m: number) => (m >= 2 * MIN_RELIEF_M ? 0.7 : 0.55);
  if (slope < FLAT) {
    const mean = (a + c) / 2, dev = Math.hypot((a - c) / 2, b / 2);
    const hi = (mean + dev) * RADIUS_M ** 2, lo = (mean - dev) * RADIUS_M ** 2;
    if (hi < -MIN_RELIEF_M) return { type: 'kumpare', conf: sure(-hi) };
    if (lo > MIN_RELIEF_M) return { type: 'painanne', conf: sure(lo) };
    if (hi > MIN_RELIEF_M && lo < -MIN_RELIEF_M) return { type: 'satula', conf: sure(Math.min(hi, -lo)) };
    return null;
  }
  // Terassi: keskellä selvästi loivempaa kuin rinteessä ympärillä.
  const inner = fit(pts.filter(([x, y]) => Math.hypot(x, y) <= 9), (x, y) => [1, x, y]);
  if (inner && slope > 0.1 && Math.hypot(inner[1], inner[2]) < 0.4 * slope) return { type: 'terassi', conf: 0.55 };
  // Korkeuskäyrän suunta on kohtisuorassa kaltevuutta vastaan.
  const across = relief(-gy / slope, gx / slope);
  if (across < -MIN_RELIEF_M) return { type: 'nena', conf: sure(-across) };
  if (across > MIN_RELIEF_M) return { type: 'notko', conf: sure(across) };
  return slope > 0.1 ? { type: 'rinne', conf: 0.5 } : null;
}

/** Rastien maastonmuodot. Pisteet kuvapikseleinä. */
export async function landformsAt(g: Georef, points: Record<string, Point>, apiKey: string, fetcher: typeof fetch = fetch): Promise<Record<string, { type: Landform; conf: number } | null>> {
  const at = Object.entries(points).map(([id, p]) => [id, pixelToTm35(g, p)] as const);
  const R = RADIUS_M;
  const keys = tilesFor(at.flatMap(([, [x, y]]): Point[] => [[x - R, y - R], [x + R, y - R], [x - R, y + R], [x + R, y + R]]));
  const tiles = new Map<string, DemTile>();
  await Promise.all(keys.map(async (k) => tiles.set(k, await fetchTile(k, apiKey, fetcher))));
  return Object.fromEntries(
    at.map(([id, [x0, y0]]) => [
      id,
      classifyLandform((dx, dy) => {
        const x = x0 + dx, y = y0 + dy;
        const t = tiles.get(`${Math.floor(x / TILE_M)},${Math.floor(y / TILE_M)}`);
        return t ? sampleTile(t, [x, y]) : null;
      }),
    ]),
  );
}
