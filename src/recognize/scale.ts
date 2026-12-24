import type { Point } from '../geo/affine';
import type { OverprintResult } from './overprint';

/** Työkuvan enimmäiskoko: isommat kartat pienennetään tunnistusta varten (nopeus), tulos skaalataan takaisin. */
export const RECOGNIZE_MAX_DIM = 3200;

export function workScale(width: number, height: number, maxDim = RECOGNIZE_MAX_DIM): number {
  return Math.min(1, maxDim / Math.max(width, height));
}

/** Skaalaa tunnistuksen tuloksen työkuvan pikseleistä kartan pikseleihin (kerroin = 1 / työkuvan skaala). */
export function scaleResult(r: OverprintResult, k: number): OverprintResult {
  if (k === 1) return r;
  const p = (q: Point): Point => [q[0] * k, q[1] * k];
  const c = <T extends { pos: Point; r: number }>(x: T): T => ({ ...x, pos: p(x.pos), r: x.r * k });
  return {
    ...r,
    radius: r.radius * k,
    controls: r.controls.map(c),
    start: r.start && c(r.start),
    finish: r.finish && c(r.finish),
    nodes: r.nodes.map((n) => ({ ...n, pos: p(n.pos) })),
    forbidden: r.forbidden.map((poly) => poly.map(p)),
    startAlternatives: r.startAlternatives?.map(c),
    finishAlternatives: r.finishAlternatives?.map(c),
  };
}
