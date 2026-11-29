import { addFreeControl, deleteControl, addControl, addCourse, emptyProject, removeFromCourse, removeCourse, setFinish, setStart, controlNumber, activeCourse } from '../model/project';
import { cutPolyline, numberPosition, courseGeometry } from '../model/geometry';
import { initialState, reducer } from '../state/store';

const ids = (p: ReturnType<typeof addCourse>) => activeCourse(p)!.controlIds;

describe('ratamalli', () => {
  it('lähtö ensin, rastit järjestyksessä ja maali viimeiseksi', () => {
    let p = setStart(emptyProject, [0, 0]).project;
    const f = setFinish(p, [100, 0]);
    p = f.project;
    const a = addControl(p, [10, 0]);
    const b = addControl(a.project, [20, 0]);
    const list = ids(b.project);
    expect(list[0]).toBe(list.find((id) => b.project.controls[id].kind === 'start'));
    expect(list).toEqual([list[0], a.id, b.id, f.id]);
    expect(b.project.controls[a.id].code).toBe('31');
    expect(b.project.controls[b.id].code).toBe('32');
    expect(controlNumber(b.project, activeCourse(b.project)!, 2)).toBe(2);
  });

  it('uusi rasti tulee valitun rastin jälkeen', () => {
    const a = addControl(emptyProject, [0, 0]);
    const b = addControl(a.project, [1, 0]);
    const c = addControl(b.project, [2, 0], { afterId: a.id });
    expect(ids(c.project)).toEqual([a.id, c.id, b.id]);
  });

  it('uusi lähtö korvaa vanhan ja poistaa sen', () => {
    const s1 = setStart(emptyProject, [0, 0]);
    const s2 = setStart(s1.project, [5, 5]);
    expect(ids(s2.project)).toEqual([s2.id]);
    expect(s2.project.controls[s1.id]).toBeUndefined();
  });

  it('toisen radan rastin uudelleenkäyttö ja karsinta', () => {
    const a = addControl(emptyProject, [0, 0]);
    let p = addCourse(a.project);
    p = addControl(p, [0, 0], { existingId: a.id }).project;
    expect(Object.keys(p.controls)).toHaveLength(1);
    p = removeFromCourse(p, a.id);
    expect(p.controls[a.id]).toBeDefined(); // ensimmäinen rata käyttää vielä
    p = removeCourse(p, p.courses[0].id);
    expect(p.controls[a.id]).toBeUndefined();
  });
});

describe('geometria', () => {
  it('cutPolyline katkaisee viivan ympyröiden kohdalta', () => {
    const pieces = cutPolyline([[0, 0], [100, 0]], [
      { center: [0, 0], r: 10 },
      { center: [50, 0], r: 5 },
      { center: [100, 0], r: 10 },
    ]);
    expect(pieces).toHaveLength(2);
    expect(pieces[0][0][0]).toBeCloseTo(10);
    expect(pieces[0][1][0]).toBeCloseTo(45);
    expect(pieces[1][0][0]).toBeCloseTo(55);
    expect(pieces[1][1][0]).toBeCloseTo(90);
  });

  it('rastinumero ei osu tulo- tai lähtöviivalle', () => {
    const pos = numberPosition([0, 0], [-10, 0], [0, 10], 5);
    expect(pos[0]).toBeGreaterThan(0);
    expect(pos[1]).toBeLessThan(0);
  });

  it('geometria tuottaa ympyrät, lähdön, maalin ja numerot', () => {
    let p = setStart(emptyProject, [0, 0]).project;
    p = setFinish(p, [300, 0]).project;
    p = addControl(p, [100, 0]).project;
    p = addControl(p, [200, 0]).project;
    const g = courseGeometry(p, activeCourse(p)!, 10);
    expect(g.starts).toHaveLength(1);
    expect(g.circles).toHaveLength(2);
    expect(g.finishes).toHaveLength(1);
    expect(g.legs).toHaveLength(3);
    expect(g.numbers.map((n) => n.text)).toEqual(['1', '2']);
    expect(g.circles[0].r).toBeCloseTo(25);
  });
});

describe('katkot ja Kaikki rastit', () => {
  it('rastiväliviivan molemmissa päissä on katko, myös lähtökolmion kärjen jälkeen', () => {
    let p = setStart(emptyProject, [0, 0]).project;
    p = addControl(p, [200, 0]).project;
    const g = courseGeometry(p, activeCourse(p)!, 10);
    const [a, b] = g.legs[0].pieces[0];
    const rStart = (6 / Math.sqrt(3)) * 10;
    expect(a[0]).toBeCloseTo(rStart + 5); // kolmion kärki + 0,5 mm
    expect(b[0]).toBeCloseTo(200 - 25 - 5);
    expect(g.starts[0].polygon[0][0]).toBeCloseTo(rStart);
  });

  it('radaton rasti ja poisto kaikilta radoilta', () => {
    const a = addControl(emptyProject, [0, 0]);
    const b = addControl(a.project, [10, 0]);
    const free = addFreeControl(b.project, [5, 5], 'control');
    expect(ids(free.project)).toEqual([a.id, b.id]);
    const p = deleteControl(free.project, a.id);
    expect(ids(p)).toEqual([b.id]);
    expect(p.controls[a.id]).toBeUndefined();
    expect(p.controls[free.id]).toBeDefined();
  });
});

describe('kumoa ja tee uudelleen', () => {
  it('edit, undo ja redo', () => {
    const p1 = addControl(emptyProject, [0, 0]).project;
    let s = reducer(initialState, { type: 'edit', project: p1 });
    expect(s.past).toHaveLength(1);
    s = reducer(s, { type: 'undo' });
    expect(s.project).toBe(initialState.project);
    s = reducer(s, { type: 'redo' });
    expect(s.project).toBe(p1);
  });

  it('raahaus tallentuu yhtenä kumottavana askeleena', () => {
    const p1 = addControl(emptyProject, [0, 0]);
    let s = reducer(initialState, { type: 'edit', project: p1.project });
    s = reducer(s, { type: 'beginGesture' });
    for (let i = 1; i <= 5; i++) {
      s = reducer(s, { type: 'edit', project: { ...s.project, controls: { [p1.id]: { ...s.project.controls[p1.id], pos: [i, i] } } }, history: false });
    }
    s = reducer(s, { type: 'endGesture' });
    expect(s.past).toHaveLength(2);
    s = reducer(s, { type: 'undo' });
    expect(s.project).toBe(p1.project);
  });
});
