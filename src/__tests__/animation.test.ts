import { describe, expect, it } from 'vitest';
import { distanceAlong, easeInOut, revealPieces, truncatePolyline } from '../model/polyline';
import { addControl, emptyProject, legKey, setFinish, setStart } from '../model/project';
import { buildCourseFeatures } from '../components/courseLayer';
import { buildRouteFeatures } from '../components/routeLayer';
import { addRoute } from '../model/routes';
import { newPresentation, presentationReducer, legRoutes, presentationLegs, presentationKey, presentationSteps, shownLegKeys, shownStepRoutes, variationLabels } from '../state/presentation';
import { addFork } from '../model/forks';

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

  it('jättää reitit piirtämättä, kun reitit on kytketty pois', () => {
    const { p, s, a } = course();
    let q = addRoute(p, [[0, 0], [0, -100]], p.activeCourseId!, legKey(s, a)).project;
    q = addRoute(q, [[0, 0], [20, -50], [0, -100]], q.activeCourseId!, legKey(s, a)).project;
    let pr = presentationReducer(q, newPresentation(), { type: 'presentToggle', what: 'showRoutes' });
    pr = presentationReducer(q, pr, { type: 'presentAdvance' });
    expect(pr.leg).toBe(0);
    expect(shownStepRoutes(q, pr, presentationSteps(q, pr)[0])).toHaveLength(0);
    // Välilyönti siirtyy suoraan seuraavaan askeleeseen ilman reittien paljastamista.
    expect(presentationReducer(q, pr, { type: 'presentAdvance' }).leg).not.toBe(0);
    pr = presentationReducer(q, pr, { type: 'presentToggle', what: 'showRoutes' });
    expect(shownStepRoutes(q, pr, presentationSteps(q, pr)[0])).toHaveLength(2);
    expect(presentationKey({ key: 't' })).toEqual({ type: 'presentToggle', what: 'showRoutes' });
  });
});

describe('hajonnat esitystilassa', () => {
  // Lähtö → 1 → hajonta (A: a1, a2 · B: b) → 3 → maali.
  function forked() {
    const s = setStart(emptyProject, [0, 0]);
    const one = addControl(s.project, [0, -100]);
    const three = addControl(one.project, [0, -400], { afterId: one.id });
    const f = setFinish(three.project, [0, -500]);
    let p = f.project;
    const fk = addFork(p, p.activeCourseId!, one.id, 2);
    p = fk.project;
    const fork = p.courses[0].forks![0];
    const [A, B] = fork.branches;
    const a1 = addControl(p, [-50, -200], { target: { forkId: fork.id, branchId: A.id } });
    const a2 = addControl(a1.project, [-50, -300], { target: { forkId: fork.id, branchId: A.id }, afterId: a1.id });
    const b = addControl(a2.project, [50, -250], { target: { forkId: fork.id, branchId: B.id } });
    return { p: b.project, ids: { s: s.id, one: one.id, three: three.id, f: f.id, a1: a1.id, a2: a2.id, b: b.id } };
  }
  const keys = (steps: { legs: { key: string }[] }[]) => steps.map((st) => st.legs.map((l) => l.key));

  it('näyttää rinnakkaiset haarat samoina askelina', () => {
    const { p, ids } = forked();
    const k = legKey;
    const pr = { ...newPresentation(), forkMode: 'together' as const };
    expect(keys(presentationSteps(p, pr))).toEqual([
      [k(ids.s, ids.one)],
      [k(ids.one, ids.a1), k(ids.one, ids.b)],
      [k(ids.a1, ids.a2), k(ids.b, ids.three)],
      [k(ids.a2, ids.three)],
      [k(ids.three, ids.f)],
    ]);
    // Haara kerrallaan: jokainen väli omana askeleenaan.
    expect(presentationSteps(p, newPresentation())).toHaveLength(7);
  });

  it('näyttää vain valitun hajonnan', () => {
    const { p, ids } = forked();
    const k = legKey;
    expect(variationLabels(p)).toEqual(['A', 'B']);
    const pr = { ...newPresentation(), forkMode: 'single' as const, variation: 1 };
    expect(keys(presentationSteps(p, pr))).toEqual([[k(ids.s, ids.one)], [k(ids.one, ids.b)], [k(ids.b, ids.three)], [k(ids.three, ids.f)]]);
    // Koko rata -näkymässä vain valitun hajonnan välit.
    expect(shownLegKeys(p, pr)).toEqual(new Set([k(ids.s, ids.one), k(ids.one, ids.b), k(ids.b, ids.three), k(ids.three, ids.f)]));
  });

  it('vaihtaa hajontatilaa H-näppäimellä ja aloittaa koko radasta', () => {
    const { p } = forked();
    let pr = presentationReducer(p, newPresentation(), { type: 'presentLeg', leg: 2 });
    expect(presentationKey({ key: 'h' })).toEqual({ type: 'presentForkMode' });
    pr = presentationReducer(p, pr, { type: 'presentForkMode' });
    expect(pr.forkMode).toBe('together');
    expect(pr.leg).toBeNull();
    pr = presentationReducer(p, pr, { type: 'presentVariation', index: 1 });
    expect([pr.forkMode, pr.variation]).toEqual(['single', 1]);
  });
});
