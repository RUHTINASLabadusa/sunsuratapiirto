import type { Affine } from './affine';

/**
 * Lukee world-tiedoston (pgw, jgw, tfw, wld). Rivit: A, D, B, E, C, F.
 * World-tiedosto viittaa vasemman yläpikselin keskipisteeseen, joten siirretään puoli pikseliä kulmaan.
 */
export function parseWorldFile(text: string): Affine | null {
  const nums = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0)
    .map((l) => Number(l.replace(',', '.')));
  if (nums.length < 6 || nums.slice(0, 6).some((n) => !Number.isFinite(n))) return null;
  const [A, D, B, E, C, F] = nums;
  if (A === 0 && B === 0) return null;
  return { a: A, b: B, c: C - A / 2 - B / 2, d: D, e: E, f: F - D / 2 - E / 2 };
}
