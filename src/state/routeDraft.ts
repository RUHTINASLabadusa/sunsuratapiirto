import type { Action, AppState } from './store';
import { addRoute } from '../model/routes';
import type { Point } from '../geo/affine';

/** Poistaa peräkkäiset lähes samat pisteet (kaksoisklikkaus lisää pisteen kahdesti). */
export function cleanPoints(points: Point[], minDist = 0.5): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || Math.hypot(p[0] - last[0], p[1] - last[1]) > minDist) out.push(p);
  }
  return out;
}

/** Päättää keskeneräisen reitinvalinnan ja tallentaa sen valitulle rastivälille. */
export function finishRoute(state: AppState, dispatch: (a: Action) => void) {
  const pts = cleanPoints(state.routeDraft ?? []);
  dispatch({ type: 'setRouteDraft', points: null });
  if (pts.length < 2) return;
  const leg = state.routeLeg;
  const r = addRoute(state.project, pts, leg?.courseId ?? null, leg?.key ?? null);
  dispatch({ type: 'edit', project: r.project, selection: { kind: 'route', id: r.id } });
}
