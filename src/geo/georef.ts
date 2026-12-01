import { applyAffine, invertAffine, type Affine, type Point } from './affine';
import { fromLonLat, haversine, toLonLat, type Crs } from './crs';

export interface Georef {
  affine: Affine;
  crs: Crs;
  /** Mistä kohdistus saatiin, näytetään käyttäjälle. */
  source: string;
}

export function pixelToLonLat(g: Georef, p: Point): Point {
  return toLonLat(applyAffine(g.affine, p), g.crs);
}

/** Tekee muuntimen [lon, lat] → kuvapikselit (esim. GPX-pisteille). */
export function lonLatToPixelFn(g: Georef): ((p: Point) => Point) | null {
  const inv = invertAffine(g.affine);
  if (!inv) return null;
  return (p) => applyAffine(inv, fromLonLat(p, g.crs));
}

/** Pikselin keskimääräinen koko maastossa metreinä. */
export function metersPerPixel(g: Georef, width: number, height: number): number {
  const c = pixelToLonLat(g, [0, 0]);
  const right = pixelToLonLat(g, [width, 0]);
  const down = pixelToLonLat(g, [0, height]);
  return (haversine(c, right) / width + haversine(c, down) / height) / 2;
}

/** Kartan pohjoissuunnan poikkeama kuvan yläreunasta asteina (myötäpäivään positiivinen). */
export function northOffsetDegrees(g: Georef, width: number, height: number): number {
  const mid = pixelToLonLat(g, [width / 2, height / 2]);
  const up = pixelToLonLat(g, [width / 2, 0]);
  const cosLat = Math.cos((mid[1] * Math.PI) / 180);
  const dx = (up[0] - mid[0]) * cosLat;
  const dy = up[1] - mid[1];
  return (Math.atan2(dx, dy) * 180) / Math.PI;
}
