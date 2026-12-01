import proj4 from 'proj4';
import type { Point } from './affine';

proj4.defs(
  'EPSG:3067',
  '+proj=utm +zone=35 +ellps=GRS80 +towgs84=0,0,0,0,0,0,0 +units=m +no_defs +type=crs',
);

/** Tuetut koordinaattijärjestelmät: maantieteelliset asteet tai ETRS-TM35FIN. */
export type Crs = 'EPSG:4326' | 'EPSG:3067';

export const CRS_LABEL: Record<Crs, string> = {
  'EPSG:4326': 'WGS84 (asteet)',
  'EPSG:3067': 'ETRS-TM35FIN',
};

/** Arvaa koordinaattijärjestelmän: Suomen alueen asteluvut vs. metrit. */
export function guessCrs([X, Y]: Point): Crs {
  return Math.abs(X) <= 180 && Math.abs(Y) <= 90 ? 'EPSG:4326' : 'EPSG:3067';
}

export function parseCrs(value: unknown): Crs | null {
  if (typeof value !== 'string') return null;
  const v = value.toUpperCase().replace(/\s/g, '');
  if (v.includes('4326') || v === 'WGS84') return 'EPSG:4326';
  if (v.includes('3067') || v.includes('TM35FIN')) return 'EPSG:3067';
  return null;
}

/** Muuntaa pituus- ja leveysasteet [lon, lat] annettuun koordinaattijärjestelmään. */
export function fromLonLat(p: Point, crs: Crs): Point {
  if (crs === 'EPSG:4326') return p;
  return proj4('EPSG:4326', 'EPSG:3067', p) as Point;
}

/** Muuntaa pisteen pituus- ja leveysasteiksi [lon, lat]. */
export function toLonLat(p: Point, crs: Crs): Point {
  if (crs === 'EPSG:4326') return p;
  return proj4('EPSG:3067', 'EPSG:4326', p) as Point;
}

const R = 6371008.8;
/** Isoympyräetäisyys metreinä. */
export function haversine([lon1, lat1]: Point, [lon2, lat2]: Point): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * toRad) * Math.cos(lat2 * toRad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
