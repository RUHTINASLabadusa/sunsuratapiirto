import { addControl, emptyProject, legKey, setFinish, setStart, type ProjectData } from '../model/project';
import { addRoute } from '../model/routes';
import { initialState, reducer, type AppState } from '../state/store';
import { legRoutes, presentationKey, presentationLegs, shownLegKeys } from '../state/presentation';
import { legUpRotation, presentationView } from '../state/presentationView';
import { actionForKey } from '../state/keyboard';

function course(): { p: ProjectData; ids: string[] } {
  const s = setStart(emptyProject, [0, 0]);
  const a = addControl(s.project, [0, -100]);
  const b = addControl(a.project, [100, -100]);
  const f = setFinish(b.project, [100, 0]);
  return { p: f.project, ids: [s.id, a.id, b.id, f.id] };
}

function presenting(p: ProjectData): AppState {
  const st = { ...initialState, project: p, map: { width: 200, height: 200 } as AppState['map'] };
  return reducer(st, { type: 'togglePresentation' });
}

describe('esitystila', () => {
  it('käynnistyy vain, kun kartalla on rata', () => {
    expect(reducer(initialState, { type: 'togglePresentation' }).presentation).toBeNull();
    const s = presenting(course().p);
    expect(s.presentation?.leg).toBeNull();
    expect(reducer(s, { type: 'togglePresentation' }).presentation).toBeNull();
    expect(actionForKey({ key: 'f' })).toEqual({ type: 'togglePresentation' });
  });

  it('nuolet kulkevat rastivälit ja palaavat koko rataan', () => {
    const { p } = course();
    expect(presentationLegs(p)).toHaveLength(3);
    let s = presenting(p);
    s = reducer(s, { type: 'presentStep', dir: 1 });
    expect(s.presentation?.leg).toBe(0);
    s = reducer(s, { type: 'presentStep', dir: -1 });
    expect(s.presentation?.leg).toBeNull();
    s = reducer(s, { type: 'presentStep', dir: -1 });
    expect(s.presentation?.leg).toBe(2);
    s = reducer(s, { type: 'presentStep', dir: 1 });
    expect(s.presentation?.leg).toBeNull();
  });

  it('välilyönti paljastaa reitit yksi kerrallaan ja siirtyy sitten seuraavaan väliin', () => {
    const { p: p0, ids } = course();
    const key = legKey(ids[1], ids[2]);
    const courseId = p0.activeCourseId;
    const r1 = addRoute(p0, [[0, -100], [100, -100]], courseId, key);
    const r2 = addRoute(r1.project, [[0, -100], [50, -150], [100, -100]], courseId, key);
    let s = presenting(r2.project);
    s = reducer(s, { type: 'presentAdvance' });
    expect(s.presentation?.leg).toBe(0);
    s = reducer(s, { type: 'presentAdvance' });
    expect(s.presentation?.leg).toBe(1);
    expect(s.presentation?.hiddenRoutes).toEqual([r1.id, r2.id]);
    s = reducer(s, { type: 'presentAdvance' });
    expect(s.presentation?.hiddenRoutes).toEqual([r2.id]);
    // Numero 2 näyttää toisen reitin, numero 1 piilottaa ensimmäisen.
    s = reducer(s, { type: 'presentRoute', index: 1 });
    s = reducer(s, { type: 'presentRoute', index: 0 });
    expect(s.presentation?.hiddenRoutes).toEqual([r1.id]);
    s = reducer(s, { type: 'presentAdvance' });
    s = reducer(s, { type: 'presentAdvance' });
    expect(s.presentation?.leg).toBe(2);
    s = reducer(s, { type: 'presentAdvance' });
    expect(s.presentation?.leg).toBeNull();
  });

  it('ilman rastiväliä piirretty reitti löytää välinsä päiden perusteella', () => {
    const { p: p0 } = course();
    const r = addRoute(p0, [[2, -98], [60, -140], [98, -101]], null, null);
    const far = addRoute(r.project, [[500, 500], [600, 600]], null, null);
    const legs = presentationLegs(far.project);
    expect(legRoutes(far.project, legs[1]).map((x) => x.id)).toEqual([r.id]);
    expect(legRoutes(far.project, legs[0])).toEqual([]);
  });

  it('asetukset säilyvät seuraavaan avaukseen', () => {
    let s = presenting(course().p);
    s = reducer(s, { type: 'presentToggle', what: 'showPrevious' });
    s = reducer(s, { type: 'exitPresentation' });
    s = reducer(s, { type: 'togglePresentation' });
    expect(s.presentation?.showPrevious).toBe(true);
  });

  it('edelliset välit, nopeus ja näppäimet', () => {
    const { p } = course();
    let s = presenting(p);
    s = reducer(s, { type: 'presentLeg', leg: 2 });
    expect([...shownLegKeys(p, s.presentation!)!]).toHaveLength(1);
    s = reducer(s, { type: 'presentToggle', what: 'showPrevious' });
    expect([...shownLegKeys(p, s.presentation!)!]).toHaveLength(3);
    for (let i = 0; i < 20; i++) s = reducer(s, { type: 'presentSpeed', factor: 1.25 });
    expect(s.presentation?.speed).toBe(4);
    expect(presentationKey({ key: 'Escape' })).toEqual({ type: 'exitPresentation' });
    expect(presentationKey({ key: '3' })).toEqual({ type: 'presentRoute', index: 2 });
    expect(presentationKey({ key: 'p' })).toEqual({ type: 'presentToggle', what: 'northUp' });
    expect(presentationKey({ key: 'z', ctrlKey: true })).toBeNull();
  });

  it('rastiväli käännetään osoittamaan ylös ja sovitetaan ruudulle', () => {
    // Kuvapikseleissä ylös = pohjoinen, joten kierto 0.
    expect(legUpRotation([0, 0], [0, -10])).toBeCloseTo(0);
    // Itään kulkeva väli: kartta kiertää 90° vastapäivään.
    expect(legUpRotation([0, 0], [10, 0])).toBeCloseTo(-Math.PI / 2);
    const v = presentationView([[0, 100], [400, 100]], false, [540, 340], 0, 200)!;
    // Kierron jälkeen 400 px pitkä väli on pystysuunnassa: 340 − 2·70 = 200 px korkeutta.
    expect(v.resolution).toBeCloseTo(2);
    expect(v.center[0]).toBeCloseTo(200);
    expect(v.center[1]).toBeCloseTo(100);
    const n = presentationView([[0, 100], [400, 100]], true, [540, 340], 0, 200)!;
    expect(n.rotation).toBe(0);
    expect(n.resolution).toBeCloseTo(1);
  });
});

describe('esitystilan rastinumerot', () => {
  it('näyttää vain näytettävän välin rastiesiintymän numeron, vaikka rasti on radalla useasti', async () => {
    const { buildCourseFeatures } = await import('../components/courseLayer');
    // Lähtö → X → Y → X → maali: X on rasteina 1 ja 3.
    const s = setStart(emptyProject, [0, 0]);
    const x = addControl(s.project, [0, -100]);
    const y = addControl(x.project, [100, -100], { afterId: x.id });
    const x2 = addControl(y.project, [0, 0], { afterId: y.id, existingId: x.id });
    const f = setFinish(x2.project, [-100, 0]);
    const numbers = (key: string) =>
      buildCourseFeatures({ project: f.project, selection: null, ppm: 1, height: 200, showOtherControls: false, presentation: { legKeys: new Set([key]) } })
        .filter((ft) => ft.get('kind') === 'number')
        .map((ft) => ft.get('text'))
        .sort();
    expect(numbers(legKey(s.id, x.id))).toEqual(['1']);
    expect(numbers(legKey(x.id, y.id))).toEqual(['1', '2']);
    expect(numbers(legKey(y.id, x.id))).toEqual(['2', '3']);
    expect(numbers(legKey(x.id, f.id))).toEqual(['3']);
  });
});
