/**
 * Affiinimuunnos karttakuvan pikseleistä maailmankoordinaatteihin:
 *   X = a·x + b·y + c
 *   Y = d·x + e·y + f
 * Pikselikoordinaatit alkavat kuvan vasemmasta yläkulmasta (pikselin kulma, ei keskipiste).
 */
export interface Affine {
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
}

export type Point = [number, number];

export function applyAffine(t: Affine, [x, y]: Point): Point {
  return [t.a * x + t.b * y + t.c, t.d * x + t.e * y + t.f];
}

/** Käänteismuunnos (maailmankoordinaatit → pikselit). */
export function invertAffine(t: Affine): Affine | null {
  const det = t.a * t.e - t.b * t.d;
  if (Math.abs(det) < 1e-18) return null;
  const a = t.e / det;
  const b = -t.b / det;
  const d = -t.d / det;
  const e = t.a / det;
  return { a, b, c: -(a * t.c + b * t.f), d, e, f: -(d * t.c + e * t.f) };
}

/** Ratkaisee 3×3-yhtälöryhmän Cramerin säännöllä. */
function solve3(m: number[][], v: number[]): [number, number, number] | null {
  const det = (q: number[][]) =>
    q[0][0] * (q[1][1] * q[2][2] - q[1][2] * q[2][1]) -
    q[0][1] * (q[1][0] * q[2][2] - q[1][2] * q[2][0]) +
    q[0][2] * (q[1][0] * q[2][1] - q[1][1] * q[2][0]);
  const D = det(m);
  if (Math.abs(D) < 1e-12) return null;
  const col = (i: number) => m.map((row, r) => row.map((x, c) => (c === i ? v[r] : x)));
  return [det(col(0)) / D, det(col(1)) / D, det(col(2)) / D];
}

/**
 * Sovittaa affiinimuunnoksen pistepareihin pienimmän neliösumman menetelmällä.
 * Vaatii vähintään kolme pistettä, jotka eivät ole samalla suoralla.
 */
export function fitAffine(pairs: { pixel: Point; world: Point }[]): Affine | null {
  if (pairs.length < 3) return null;
  // Normaaliyhtälöt: [Σxx Σxy Σx; Σxy Σyy Σy; Σx Σy n]
  let sxx = 0, sxy = 0, syy = 0, sx = 0, sy = 0;
  let sxX = 0, syX = 0, sX = 0, sxY = 0, syY = 0, sY = 0;
  for (const { pixel: [x, y], world: [X, Y] } of pairs) {
    sxx += x * x; sxy += x * y; syy += y * y; sx += x; sy += y;
    sxX += x * X; syX += y * X; sX += X;
    sxY += x * Y; syY += y * Y; sY += Y;
  }
  const m = [
    [sxx, sxy, sx],
    [sxy, syy, sy],
    [sx, sy, pairs.length],
  ];
  const r1 = solve3(m, [sxX, syX, sX]);
  const r2 = solve3(m, [sxY, syY, sY]);
  if (!r1 || !r2) return null;
  return { a: r1[0], b: r1[1], c: r1[2], d: r2[0], e: r2[1], f: r2[2] };
}
