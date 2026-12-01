import type { Point } from './affine';

/**
 * GeoPDF-näkymä (ISO 32000 -geolaajennus, jota mm. OCAD käyttää): sivun alue (BBox, PDF-pisteinä)
 * ja sen sisällä pisteet LPTS (0–1 suhteessa BBoxiin) sekä vastaavat maantieteelliset pisteet GPTS.
 */
export interface GeoViewport {
  bbox: [number, number, number, number];
  /** [u, v] BBoxin sisällä, 0–1, origo vasemmassa alakulmassa. */
  lpts: Point[];
  /** [lon, lat] (GPTS on PDF:ssä järjestyksessä lat, lon). */
  gpts: Point[];
  epsg: number | null;
}

const nums = (s: string): number[] => s.trim().split(/[\s\r\n]+/).filter(Boolean).map(Number);

/**
 * Etsii PDF-tiedoston tavuista GeoPDF-näkymät (/VP … /Measure … /GPTS … /LPTS). Toimii, kun sivun
 * sanakirja on pakkaamaton (OCAD, Purple Pen). Palauttaa näkymät siinä järjestyksessä kuin ne ovat.
 */
export function findGeoViewports(bytes: Uint8Array): GeoViewport[] {
  // latin1-muunnos säilyttää tavut sellaisinaan; haetaan vain ASCII-merkkejä.
  let text = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) text += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
  const out: GeoViewport[] = [];
  for (const vp of text.matchAll(/\/VP\s*\[([^]*?)\/Type\s*\/Viewport\s*>>\s*\]/g)) {
    // Jokainen näkymä alkaa omalla /BBoxillaan.
    for (const part of vp[1].split('/BBox').slice(1)) {
      if (!/\/Subtype\s*\/GEO/.test(part)) continue;
      const b = /^\s*\[([^\]]*)\]/.exec(part);
      const g = /\/GPTS\s*\[([^\]]*)\]/.exec(part);
      const l = /\/LPTS\s*\[([^\]]*)\]/.exec(part);
      if (!b || !g || !l) continue;
      const bbox = nums(b[1]);
      const gn = nums(g[1]);
      const ln = nums(l[1]);
      if (bbox.length !== 4 || gn.length < 6 || gn.length !== ln.length || [...bbox, ...gn, ...ln].some(isNaN)) continue;
      const gpts: Point[] = [];
      const lpts: Point[] = [];
      for (let i = 0; i < gn.length; i += 2) {
        gpts.push([gn[i + 1], gn[i]]);
        lpts.push([ln[i], ln[i + 1]]);
      }
      const epsg = /\/EPSG\s+(\d+)/.exec(part);
      out.push({ bbox: bbox as [number, number, number, number], lpts, gpts, epsg: epsg ? Number(epsg[1]) : null });
    }
  }
  return out;
}

/** Suurin näkymä (kartta-alue), jos sivulla on useita. Vain WGS84-asteet (EPSG 4326) tai tuntematon. */
export function mainViewport(vps: GeoViewport[]): GeoViewport | null {
  const ok = vps.filter((v) => v.epsg === null || v.epsg === 4326);
  if (ok.length === 0) return null;
  const area = (v: GeoViewport) => Math.abs((v.bbox[2] - v.bbox[0]) * (v.bbox[3] - v.bbox[1]));
  return ok.reduce((a, b) => (area(b) > area(a) ? b : a));
}

/** Näkymän pisteparit PDF-käyttäjäkoordinaateissa (pisteinä, origo vasemmassa alakulmassa). */
export function viewportUserPairs(vp: GeoViewport): { user: Point; world: Point }[] {
  const [x0, y0, x1, y1] = vp.bbox;
  return vp.lpts.map(([u, v], i) => ({ user: [x0 + u * (x1 - x0), y0 + v * (y1 - y0)] as Point, world: vp.gpts[i] }));
}

const STANDARD_SCALES = [1000, 2000, 2500, 3000, 4000, 5000, 7500, 10000, 12500, 15000, 20000];

/** Mittakaava pikselin koosta: 1 px = mpp metriä maastossa, kun kuva on renderöity dpi:llä. */
export function scaleFromResolution(mpp: number, dpi: number): number {
  const pxMm = 25.4 / dpi;
  const raw = (mpp * 1000) / pxMm;
  const near = STANDARD_SCALES.find((s) => Math.abs(s - raw) / s < 0.04);
  return near ?? Math.round(raw / 100) * 100;
}
