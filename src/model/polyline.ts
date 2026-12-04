import type { Point } from '../geo/affine';

/** Murtoviivan alkuosa pituuteen d asti. */
export function truncatePolyline(pts: Point[], d: number): Point[] {
  if (pts.length < 2 || d <= 0) return pts.slice(0, 1);
  const out: Point[] = [pts[0]];
  let left = d;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (L >= left) {
      const t = L === 0 ? 0 : left / L;
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]);
      return out;
    }
    left -= L;
    out.push(b);
  }
  return out;
}

/** Pisteen etäisyys murtoviivan alusta sitä pitkin (piste projisoidaan lähimpään kohtaan). */
export function distanceAlong(path: Point[], p: Point): number {
  let best = Infinity;
  let at = 0;
  let acc = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const ab: Point = [b[0] - a[0], b[1] - a[1]];
    const L2 = ab[0] * ab[0] + ab[1] * ab[1];
    const L = Math.sqrt(L2);
    const t = L2 === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L2));
    const d = Math.hypot(p[0] - (a[0] + ab[0] * t), p[1] - (a[1] + ab[1] * t));
    if (d < best - 1e-9) {
      best = d;
      at = acc + L * t;
    }
    acc += L;
  }
  return at;
}

const length = (pts: Point[]) => {
  let s = 0;
  for (let i = 0; i < pts.length - 1; i++) s += Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]);
  return s;
};

/**
 * Rastivälin näkyvät palat (viiva katkottuna rastien kohdalta) piirtoanimaation hetkellä t (0–1):
 * vain se osa, joka on alusta mitattuna enintään t × koko pituus.
 */
export function revealPieces(path: Point[], pieces: Point[][], t: number): Point[][] {
  if (t >= 1) return pieces;
  const D = length(path) * Math.max(0, t);
  const out: Point[][] = [];
  for (const piece of pieces) {
    const start = distanceAlong(path, piece[0]);
    if (start >= D) continue;
    const cut = truncatePolyline(piece, D - start);
    if (cut.length > 1) out.push(cut);
  }
  return out;
}

/** Pehmeä alku ja loppu animaatiolle. */
export const easeInOut = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);

/** Murtoviivan osa pituuksien a ja b välillä (alusta mitattuna). */
export function slicePolyline(pts: Point[], a: number, b: number): Point[] {
  if (pts.length < 2 || b <= a) return [];
  const out: Point[] = [];
  let acc = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const p = pts[i];
    const q = pts[i + 1];
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]);
    const at = (d: number): Point => {
      const t = L === 0 ? 0 : (d - acc) / L;
      return [p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t];
    };
    const s0 = Math.max(a, acc);
    const s1 = Math.min(b, acc + L);
    if (s1 > s0 || (L === 0 && s0 === s1 && out.length)) {
      if (out.length === 0) out.push(at(s0));
      out.push(at(s1));
    }
    acc += L;
    if (acc >= b) break;
  }
  return out.length > 1 ? out : [];
}

/**
 * Jakaa rastivälin näkyvät palat kahteen osaan: matkalle [d0, d1] osuvat (viitoitettu, katkoviiva)
 * ja muut (yhtenäinen viiva). Etäisyydet mitataan koko rastivälin alusta.
 */
export function splitPieces(path: Point[], pieces: Point[][], d0: number, d1: number): { inside: Point[][]; outside: Point[][] } {
  const inside: Point[][] = [];
  const outside: Point[][] = [];
  if (d1 <= d0) return { inside, outside: pieces };
  for (const piece of pieces) {
    const start = distanceAlong(path, piece[0]);
    const L = length(piece);
    const a = Math.max(0, d0 - start);
    const b = Math.min(L, d1 - start);
    if (b <= 0 || a >= L || b <= a) {
      outside.push(piece);
      continue;
    }
    const before = slicePolyline(piece, 0, a);
    const mid = slicePolyline(piece, a, b);
    const after = slicePolyline(piece, b, L);
    if (before.length) outside.push(before);
    if (mid.length) inside.push(mid);
    if (after.length) outside.push(after);
  }
  return { inside, outside };
}

export const polylineLength = length;
