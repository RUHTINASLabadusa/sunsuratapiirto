import { describe, expect, it } from 'vitest';
import { distanceAlong, easeInOut, revealPieces, truncatePolyline } from '../model/polyline';
import { addControl, emptyProject, legKey, setFinish, setStart } from '../model/project';
import { buildCourseFeatures } from '../components/courseLayer';
import { buildRouteFeatures } from '../components/routeLayer';
import { addRoute } from '../model/routes';
import { newPresentation, presentationReducer, legRoutes, presentationLegs, presentationKey } from '../state/presentation';

describe('murtoviivan piirto', () => {
  it('katkaisee murtoviivan annettuun pituuteen', () => {
    expect(truncatePolyline([[0, 0], [10, 0], [10, 10]], 15)).toEqual([[0, 0], [10, 0], [10, 5]]);
    expect(truncatePolyline([[0, 0], [10, 0]], 0)).toEqual([[0, 0]]);
    expect(distanceAlong([[0, 0], [10, 0], [10, 10]], [11, 4])).toBe(14);
  });

  it('näyttää rastivälin palat alusta etenemisen verran', () => {
    const path: [number, number][] = [[0, 0], [100, 0]];
    const pieces: [number, number][][] = [[[5, 0], [40, 0]], [[60, 0], [95, 0]]];
    expect(revealPieces(path, pieces, 0.3)).toEqual([[[5, 0], [30, 0]]]);
    expect(revealPieces(path, pieces, 0.8)).toEqual([[[5, 0], [40, 0]], [[60, 0], [80, 0]]]);
    expect(revealPieces(path, pieces, 1)).toBe(pieces);
    expect(easeInOut(0.5)).toBe(0.5);
  });
});

function course() {
  const s = setStart(emptyProject, [0, 0]);
  const a = addControl(s.project, [0, -100]);
  const f = setFinish(a.project, [100, -100]);
  return { p: f.project, s: s.id, a: a.id, f: f.id };
}

describe('esitystilan piirtoanimaatio', () => {
  it('piilottaa kohderastin, kunnes viiva on perillä', () => {
    const { p, s, a } = course();
    const key = legKey(s, a);
    const kinds = (t: number) =>
      buildCourseFeatures({ project: p, selection: null, ppm: 1, height: 200, showOtherControls: false, presentation: { legKeys: new Set([key]), legProgress: { [key]: t } } })
        .filter((ft) => ft.get('hit')?.role === 'control' || ft.get('kind') === 'number')
        .map((ft) => (ft.get('kind') === 'number' ? `nro ${ft.get('text')}` : ft.get('hit').controlId));
    expect(kinds(0.5)).toEqual([s]);
    expect(kinds(1).sort()).toEqual([s, a, 'nro 1'].sort());
  });

  it('piirtää reitin osittain ja tietolaatikon vasta lopuksi', () => {
    const { p, s, a } = course();
    let q = addRoute(p, [[0, 0], [0, -100]], p.activeCourseId!, legKey(s, a)).project;
    const r = q.routes![0];
    q = { ...q, routes: [{ ...r, infoVisible: true, infoPos: [10, -50] }] };
    const fs = (t: number) => buildRouteFeatures({ project: q, selection: null, draft: null, draftColor: '', ppm: 1, height: 200, mpp: 1, editable: false, routeLeg: null, progress: { [r.id]: t } });
    const line = fs(0.25).find((f) => f.get('kind') === 'route')!;
    expect((line.getGeometry() as unknown as { getLength(): number }).getLength()).toBeCloseTo(25);
    expect(fs(0.25).some((f) => f.get('kind') === 'info')).toBe(false);
    expect(fs(1).some((f) => f.get('kind') === 'info')).toBe(true);
    expect(fs(0)).toHaveLength(0);
  });

  it('näyttää välilyönnillä kaikki reitit kerralla, kun "reitit yhtä aikaa" on päällä', () => {
    const { p, s, a } = course();
    let q = addRoute(p, [[0, 0], [0, -100]], p.activeCourseId!, legKey(s, a)).project;
    q = addRoute(q, [[0, 0], [20, -50], [0, -100]], q.activeCourseId!, legKey(s, a)).project;
    const legs = presentationLegs(q);
    expect(legRoutes(q, legs[0])).toHaveLength(2);
    let pr = presentationReducer(q, newPresentation(), { type: 'presentAdvance' });
    expect(pr.hiddenRoutes).toHaveLength(2);
    const one = presentationReducer(q, pr, { type: 'presentAdvance' });
    expect(one.hiddenRoutes).toHaveLength(1);
    pr = presentationReducer(q, pr, { type: 'presentToggle', what: 'routesTogether' });
    expect(presentationReducer(q, pr, { type: 'presentAdvance' }).hiddenRoutes).toHaveLength(0);
    expect(presentationKey({ key: 'n' })).toEqual({ type: 'toggleAnimation' });
    expect(presentationKey({ key: 'r' })).toEqual({ type: 'presentToggle', what: 'routesTogether' });
  });
});
