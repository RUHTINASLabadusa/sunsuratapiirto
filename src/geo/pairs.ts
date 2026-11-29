import { applyAffine, fitAffine, type Affine, type Point } from './affine';
import { haversine } from './crs';

/** Pistepari: kohta omalla kartalla (pikselit) ja sama kohta taustakartalla (lon, lat). */
export interface PointPair {
  pixel?: Point;
  world?: Point;
}

export interface PairFit {
  affine: Affine;
  /** Kunkin valmiin parin virhe metreinä, samassa järjestyksessä kuin valmiit parit. */
  errors: number[];
  /** Keskivirhe (RMS) metreinä. */
  rms: number;
}

export const isComplete = (p: PointPair): p is Required<PointPair> => !!p.pixel && !!p.world;

/** Sovittaa affiinin valmiisiin pareihin ja laskee virheet. Vaatii vähintään 3 valmista paria. */
export function fitPairs(pairs: PointPair[]): PairFit | null {
  const done = pairs.filter(isComplete);
  const affine = fitAffine(done.map((p) => ({ pixel: p.pixel, world: p.world })));
  if (!affine) return null;
  const errors = done.map((p) => haversine(applyAffine(affine, p.pixel), p.world));
  const rms = Math.sqrt(errors.reduce((s, e) => s + e * e, 0) / errors.length);
  return { affine, errors, rms };
}

/** Lisää pisteen oikealle puolelle: ensimmäiseen pariin, jolta se puuttuu, tai uuteen pariin. */
export function addPoint(pairs: PointPair[], side: 'pixel' | 'world', p: Point): PointPair[] {
  const i = pairs.findIndex((x) => !x[side]);
  if (i === -1) return [...pairs, { [side]: p }];
  return pairs.map((x, j) => (j === i ? { ...x, [side]: p } : x));
}

/** Kumoaa viimeksi lisätyn pisteen. */
export function undoPoint(pairs: PointPair[], last: 'pixel' | 'world' | undefined): PointPair[] {
  if (pairs.length === 0) return pairs;
  const side = last ?? 'world';
  for (let i = pairs.length - 1; i >= 0; i--) {
    if (pairs[i][side]) {
      const next = { ...pairs[i] };
      delete next[side];
      const out = pairs.map((x, j) => (j === i ? next : x));
      return out.filter((x) => x.pixel || x.world);
    }
  }
  return pairs;
}
