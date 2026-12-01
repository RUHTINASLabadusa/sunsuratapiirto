import type { Point } from './affine';
import { applyAffine } from './affine';
import { fromLonLat, toLonLat } from './crs';
import type { Georef } from './georef';

/**
 * Nousu- ja laskumetrit MML:n korkeusmallista (korkeusmalli 2 m, WCS 2.0.1, ETRS-TM35FIN).
 * Korkeusmalli haetaan 512 m ruutuina ASCII Grid -muodossa ja tallennetaan muistiin,
 * joten saman alueen reitit eivät hae samaa ruutua uudestaan.
 */

const WCS = 'https://avoin-karttakuva.maanmittauslaitos.fi/ortokuvat-ja-korkeusmallit/wcs/v2';
export const TILE_M = 512;
/** Näytteenottoväli reitillä metreinä (korkeusmallin ruutukoko). */
const STEP_M = 2;
/** Liukuvan keskiarvon ikkuna (näytteitä kummallekin puolelle) ojien ja pienten kumpareiden suodattamiseksi. */
const SMOOTH = 2;
/** Hystereesikynnys: pienempiä heilahteluja ei lasketa nousuksi eikä laskuksi. */
const THRESHOLD_M = 1;

export interface DemTile {
  ncols: number;
  nrows: number;
  /** Vasemman alakulman koordinaatit (ruudun reuna, ei keskipiste). */
  xll: number;
  yll: number;
  cell: number;
  nodata: number;
  /** Rivit ylhäältä alas, kuten ASCII Gridissä. */
  values: Float32Array;
}

/** Jäsentää ESRI ASCII Grid -tiedoston. */
export function parseAsciiGrid(text: string): DemTile {
  const lines = text.split(/\r?\n/);
  const head: Record<string, number> = {};
  let i = 0;
  for (; i < lines.length; i++) {
    const m = /^\s*([a-zA-Z_]+)\s+(-?[\d.eE+-]+)\s*$/.exec(lines[i]);
    if (!m) break;
    head[m[1].toLowerCase()] = Number(m[2]);
  }
  const ncols = head.ncols;
  const nrows = head.nrows;
  const cell = head.cellsize;
  if (!ncols || !nrows || !cell) throw new Error('Korkeusmallin vastaus ei ole ASCII Grid -muotoa');
  const xll = head.xllcorner ?? (head.xllcenter !== undefined ? head.xllcenter - cell / 2 : NaN);
  const yll = head.yllcorner ?? (head.yllcenter !== undefined ? head.yllcenter - cell / 2 : NaN);
  const values = new Float32Array(ncols * nrows);
  let k = 0;
  for (; i < lines.length && k < values.length; i++) {
    for (const tok of lines[i].trim().split(/\s+/)) {
      if (tok && k < values.length) values[k++] = Number(tok);
    }
  }
  if (k < values.length) throw new Error('Korkeusmallin vastaus on vajaa');
  return { ncols, nrows, xll, yll, cell, nodata: head.nodata_value ?? -9999, values };
}

/** Korkeus pisteessä bilineaarisesti ruutujen keskipisteistä. null, jos piste on ruudun ulkopuolella. */
export function sampleTile(t: DemTile, [x, y]: Point): number | null {
  const fx = (x - t.xll) / t.cell - 0.5;
  const fy = (t.yll + t.nrows * t.cell - y) / t.cell - 0.5;
  const c0 = Math.max(0, Math.min(t.ncols - 1, Math.floor(fx)));
  const r0 = Math.max(0, Math.min(t.nrows - 1, Math.floor(fy)));
  if (fx < -0.5 || fy < -0.5 || fx > t.ncols - 0.5 || fy > t.nrows - 0.5) return null;
  const c1 = Math.min(t.ncols - 1, c0 + 1);
  const r1 = Math.min(t.nrows - 1, r0 + 1);
  const tx = Math.max(0, Math.min(1, fx - c0));
  const ty = Math.max(0, Math.min(1, fy - r0));
  const v = (r: number, c: number) => t.values[r * t.ncols + c];
  const vals = [v(r0, c0), v(r0, c1), v(r1, c0), v(r1, c1)];
  if (vals.some((z) => z === t.nodata || Number.isNaN(z))) {
    const ok = vals.filter((z) => z !== t.nodata && !Number.isNaN(z));
    return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null;
  }
  return (vals[0] * (1 - tx) + vals[1] * tx) * (1 - ty) + (vals[2] * (1 - tx) + vals[3] * tx) * ty;
}

/** Kuvapikselit → ETRS-TM35FIN-metrit. */
export function pixelToTm35(g: Georef, p: Point): Point {
  const w = applyAffine(g.affine, p);
  return g.crs === 'EPSG:3067' ? w : fromLonLat(toLonLat(w, g.crs), 'EPSG:3067');
}

/** Pisteet reitiltä tasavälein (metreinä TM35-tasossa). */
export function densify(points: Point[], step = STEP_M): Point[] {
  if (points.length === 0) return [];
  const out: Point[] = [points[0]];
  for (let i = 1; i < points.length; i++) {
    const [x0, y0] = points[i - 1];
    const [x1, y1] = points[i];
    const len = Math.hypot(x1 - x0, y1 - y0);
    const n = Math.max(1, Math.ceil(len / step));
    for (let j = 1; j <= n; j++) out.push([x0 + ((x1 - x0) * j) / n, y0 + ((y1 - y0) * j) / n]);
  }
  return out;
}

/** Nousu ja lasku korkeusprofiilista: tasoitus ja hystereesi, jotta kohina ei kasva nousuksi. */
export function climbOf(heights: number[], threshold = THRESHOLD_M, smooth = SMOOTH): { up: number; down: number } {
  if (heights.length < 2) return { up: 0, down: 0 };
  const h = heights.map((_, i) => {
    const a = Math.max(0, i - smooth);
    const b = Math.min(heights.length - 1, i + smooth);
    let s = 0;
    for (let j = a; j <= b; j++) s += heights[j];
    return s / (b - a + 1);
  });
  let up = 0;
  let down = 0;
  let ref = h[0];
  for (const z of h) {
    if (z - ref >= threshold) {
      up += z - ref;
      ref = z;
    } else if (ref - z >= threshold) {
      down += ref - z;
      ref = z;
    }
  }
  return { up, down };
}

/** Ruutujen tunnisteet, joihin pisteet osuvat (512 m ruudukko TM35-tasossa). */
export function tilesFor(points: Point[]): string[] {
  const keys = new Set<string>();
  for (const [x, y] of points) keys.add(`${Math.floor(x / TILE_M)},${Math.floor(y / TILE_M)}`);
  return [...keys];
}

export function tileUrl(key: string, apiKey: string): string {
  const [i, j] = key.split(',').map(Number);
  const e0 = i * TILE_M;
  const n0 = j * TILE_M;
  // Pieni reunus, jotta ruudun reunan pisteillekin löytyy naapurit interpolointiin.
  const pad = 4;
  return (
    `${WCS}?service=WCS&version=2.0.1&request=GetCoverage&CoverageID=korkeusmalli_2m` +
    `&SUBSET=E(${e0 - pad},${e0 + TILE_M + pad})&SUBSET=N(${n0 - pad},${n0 + TILE_M + pad})` +
    `&format=text/plain&api-key=${encodeURIComponent(apiKey)}`
  );
}

const cache = new Map<string, Promise<DemTile>>();

export function fetchTile(key: string, apiKey: string, fetcher: typeof fetch = fetch): Promise<DemTile> {
  let p = cache.get(key);
  if (!p) {
    p = fetcher(tileUrl(key, apiKey)).then(async (res) => {
      if (res.status === 401 || res.status === 403) throw new Error('MML-avain ei kelpaa korkeusmallille');
      if (!res.ok) throw new Error(`Korkeusmallin haku epäonnistui (${res.status})`);
      return parseAsciiGrid(await res.text());
    });
    // Epäonnistunut haku saa yrittää myöhemmin uudelleen.
    p.catch(() => cache.delete(key));
    cache.set(key, p);
  }
  return p;
}

/** Testejä varten. */
export function clearElevationCache() {
  cache.clear();
}

export interface Climb {
  up: number;
  down: number;
}

/** Reitin nousu ja lasku metreinä. Pisteet kuvapikseleinä. */
export async function routeClimb(g: Georef, points: Point[], apiKey: string, fetcher: typeof fetch = fetch): Promise<Climb> {
  const samples = densify(points.map((p) => pixelToTm35(g, p)));
  const keys = tilesFor(samples);
  if (keys.length > 200) throw new Error('Reitti on liian pitkä korkeusmallille');
  const tiles = new Map<string, DemTile>();
  await Promise.all(keys.map(async (k) => tiles.set(k, await fetchTile(k, apiKey, fetcher))));
  const heights: number[] = [];
  for (const p of samples) {
    const z = sampleTile(tiles.get(`${Math.floor(p[0] / TILE_M)},${Math.floor(p[1] / TILE_M)}`)!, p);
    if (z !== null) heights.push(z);
  }
  if (heights.length < 2) throw new Error('Reitti on korkeusmallin ulkopuolella');
  const c = climbOf(heights);
  return { up: Math.round(c.up), down: Math.round(c.down) };
}

/** Tunniste reitin muodolle ja kohdistukselle: nousut lasketaan uudelleen vain, kun jompikumpi muuttuu. */
export function climbSignature(g: Georef, points: Point[]): string {
  const t = g.affine;
  const a = [t.a, t.b, t.c, t.d, t.e, t.f].map((v) => v.toPrecision(9)).join(",");
  return `${a}|${points.map(([x, y]) => `${Math.round(x)},${Math.round(y)}`).join(';')}`;
}
