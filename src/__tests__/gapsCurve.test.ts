import { addControl, emptyProject, setStart, setFinish } from '../model/project';
import { addGap, angleOf, clearGaps, moveGapEnd, pointAt, removeGap, visibleArcs } from '../model/gaps';
import { smoothCurve, moveMarkup, type Markup } from '../model/markups';
import { finishCurve } from '../state/routeDraft';
import { initialState, reducer, type Action, type AppState } from '../state/store';

describe('rastiympyrän katkot', () => {
  it('kulmat: pohjoinen 0°, itä 90°', () => {
    expect(angleOf([0, 0], [0, -5])).toBeCloseTo(0);
    expect(angleOf([0, 0], [5, 0])).toBeCloseTo(90);
    expect(angleOf([0, 0], [0, 5])).toBeCloseTo(180);
    const q = pointAt([10, 10], 2, 270);
    expect(q[0]).toBeCloseTo(8);
    expect(q[1]).toBeCloseTo(10);
  });

  it('näkyvät kaaret katkojen välissä, myös 0°:n yli', () => {
    expect(visibleArcs([])).toEqual([[0, 360]]);
    expect(visibleArcs([[80, 100]])).toEqual([[100, 340]]);
    expect(visibleArcs([[350, 10]])).toEqual([[10, 340]]);
    expect(visibleArcs([[0, 30], [20, 60], [180, 200]])).toEqual([[60, 120], [200, 160]]);
    expect(visibleArcs([[300, 30], [20, 40]])).toEqual([[40, 260]]);
  });

  it('lisäys, pään siirto ja poisto', () => {
    const a = addControl(emptyProject, [0, 0]);
    let r = addGap(a.project, a.id, 90);
    expect(r.project.controls[a.id].gaps).toEqual([[75, 105]]);
    r = addGap(r.project, a.id, 0, 20);
    expect(r.index).toBe(1);
    expect(r.project.controls[a.id].gaps![1]).toEqual([350, 10]);
    let p = moveGapEnd(r.project, a.id, 0, 1, 130);
    expect(p.controls[a.id].gaps![0]).toEqual([75, 130]);
    // Liian kapeaksi ei voi vetää.
    expect(moveGapEnd(p, a.id, 0, 1, 76)).toBe(p);
    p = removeGap(p, a.id, 0);
    expect(p.controls[a.id].gaps).toEqual([[350, 10]]);
    expect(clearGaps(p, a.id).controls[a.id].gaps).toBeUndefined();
  });
});

describe('korostuskäyrä', () => {
  it('käyrä kulkee pisteiden kautta ja suljettu palaa alkuun', () => {
    const pts: [number, number][] = [[0, 0], [10, 0], [10, 10], [0, 10]];
    const open = smoothCurve(pts, false, 8);
    expect(open[0]).toEqual([0, 0]);
    expect(open[open.length - 1]).toEqual([0, 10]);
    expect(open).toContainEqual([10, 0]);
    const closed = smoothCurve(pts, true, 8);
    expect(closed[closed.length - 1]).toEqual(closed[0]);
    expect(closed.length).toBe(4 * 8 + 1);
  });

  it('piirto: Enter tekee käyrän, alkupisteeseen palaaminen alueen', () => {
    let s: AppState = { ...initialState, tool: 'korostus' };
    const dispatch = (a: Action) => (s = reducer(s, a));
    s = reducer(s, { type: 'setCurveDraft', points: [[0, 0], [10, 0], [10, 10]] });
    finishCurve(s, dispatch, true);
    expect(s.curveDraft).toBeNull();
    const m = s.project.markups![0];
    expect([m.kind, m.closed, m.points!.length]).toEqual(['curve', true, 3]);
    s = reducer(s, { type: 'setCurveDraft', points: [[0, 0], [0, 0.1]] });
    finishCurve(s, dispatch, false);
    expect(s.project.markups).toHaveLength(1);
    // Työkalun vaihto peruu keskeneräisen käyrän.
    s = reducer(s, { type: 'setCurveDraft', points: [[0, 0]] });
    s = reducer(s, { type: 'setTool', tool: 'teksti' });
    expect(s.curveDraft).toBeNull();
  });

  it('siirto liikuttaa kaikkia pisteitä', () => {
    const m = { kind: 'curve', pos: [0, 0], points: [[0, 0], [5, 5]] } as unknown as Markup;
    expect(moveMarkup(m, [1, 2]).points).toEqual([[1, 2], [6, 7]]);
  });
});

import { courseLengthRangePx } from '../model/length';
import { addFork } from '../model/forks';

describe('radan pituus hajontojen kanssa', () => {
  it('antaa lyhimmän ja pisimmän haaran mukaisen välin', () => {
    let p = setStart(emptyProject, [0, 0]).project;
    const c1 = addControl(p, [100, 0]);
    p = c1.project;
    p = setFinish(p, [300, 0]).project;
    const courseId = p.activeCourseId!;
    const f = addFork(p, courseId, c1.id);
    p = f.project;
    const fork = p.courses[0].forks![0];
    p = addControl(p, [200, 0], { afterId: null, target: { forkId: fork.id, branchId: fork.branches[0].id } }).project;
    p = addControl(p, [200, 300], { afterId: null, target: { forkId: fork.id, branchId: fork.branches[1].id } }).project;
    const r = courseLengthRangePx(p, p.courses[0]);
    expect(r.max).toBeGreaterThan(r.min);
    expect(r.min).toBeCloseTo(300, 0);
  });
});
