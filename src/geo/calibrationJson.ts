import { fitAffine, type Affine, type Point } from './affine';
import { guessCrs, parseCrs, type Crs } from './crs';

export interface JsonCalibration {
  affine: Affine;
  crs: Crs;
  kind: string;
  /** Kuvan koko, jos json kertoo sen. */
  width?: number;
  height?: number;
  /** Kartan mittakaava, jos json kertoo sen (Livelox: mapScale). */
  mapScale?: number;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function readLonLat(o: Record<string, unknown>): Point | null {
  const lon = num(o.lon ?? o.lng ?? o.longitude);
  const lat = num(o.lat ?? o.latitude);
  return lon !== null && lat !== null ? [lon, lat] : null;
}

/**
 * Tunnistaa kalibrointi-jsonin. Tuetut muodot:
 * - affine {a..f} (tulospalvelu.fi-lataus)
 * - points [{lon, lat, x, y}] vähintään kolme pistettä
 * - corners [4 × {latitude, longitude}] järjestyksessä vasen ala, oikea ala, oikea ylä, vasen ylä (Livelox)
 */
export function parseCalibrationJson(text: string, imageWidth: number, imageHeight: number): JsonCalibration | null {
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object') return null;
  const width = num(data.width) ?? undefined;
  const height = num(data.height) ?? undefined;
  const declared = parseCrs(data.crs);
  const mapScale = num(data.mapScale) ?? undefined;

  const af = data.affine as Record<string, unknown> | undefined;
  if (af && ['a', 'b', 'c', 'd', 'e', 'f'].every((k) => num(af[k]) !== null)) {
    const affine = af as unknown as Affine;
    return { affine, crs: declared ?? guessCrs([affine.c, affine.f]), kind: 'affiinimuunnos', width, height, mapScale };
  }

  if (Array.isArray(data.points) && data.points.length >= 3) {
    const pairs = (data.points as Record<string, unknown>[])
      .map((p) => {
        const world = readLonLat(p);
        const x = num(p.x), y = num(p.y);
        return world && x !== null && y !== null ? { pixel: [x, y] as Point, world } : null;
      })
      .filter((p): p is { pixel: Point; world: Point } => p !== null);
    const affine = fitAffine(pairs);
    if (affine) return { affine, crs: declared ?? 'EPSG:4326', kind: `${pairs.length} kohdistuspistettä`, width, height, mapScale };
  }

  if (Array.isArray(data.corners) && data.corners.length === 4) {
    const corners = (data.corners as Record<string, unknown>[]).map(readLonLat);
    if (corners.every((c) => c !== null)) {
      const w = width ?? imageWidth;
      const h = height ?? imageHeight;
      const pixels: Point[] = [[0, h], [w, h], [w, 0], [0, 0]];
      const affine = fitAffine(pixels.map((pixel, i) => ({ pixel, world: corners[i]! })));
      if (affine) return { affine, crs: 'EPSG:4326', kind: 'kartan kulmapisteet', width, height, mapScale };
    }
  }
  return null;
}
