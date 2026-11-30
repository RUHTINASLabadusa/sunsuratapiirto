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
    const pos = numberPosition([0, 0], [[-10, 0], [0, 10]], 5);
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

import { addFork, courseGraph, setMerge, removeBranch, mergeCandidates } from '../model/forks';
import { courseLengthPx } from '../model/length';

describe('hajonnat', () => {
  // L – 1 – [A: 2A 3A | B: 2B] – yhdistyminen – M
  function build() {
    let p = setStart(emptyProject, [0, 0]).project;
    const one = addControl(p, [100, 0]);
    p = one.project;
    const merge = addControl(p, [400, 0]);
    p = merge.project;
    const fin = setFinish(p, [500, 0]);
    p = fin.project;
    const cid = activeCourse(p)!.id;
    const f = addFork(p, cid, one.id);
    p = f.project;
    const fork = activeCourse(p)!.forks![0];
    const a1 = addControl(p, [200, 100], { target: { forkId: f.forkId, branchId: fork.branches[0].id } });
    const a2 = addControl(a1.project, [300, 100], { target: { forkId: f.forkId, branchId: fork.branches[0].id } });
    const b1 = addControl(a2.project, [250, -100], { target: { forkId: f.forkId, branchId: fork.branches[1].id } });
    return { p: b1.project, cid, one: one.id, merge: merge.id, fin: fin.id, a1: a1.id, a2: a2.id, b1: b1.id, forkId: f.forkId, fork };
  }

  it('haarat saavat kirjaimet ja numerot 2A/3A ja 2B, yhdistymisrasti jatkaa pisimmästä', () => {
    const t = build();
    const g = courseGraph(t.p, activeCourse(t.p)!);
    const labels = Object.fromEntries(g.nodes.map((n) => [`${n.controlId}|${n.letter}`, n.label]));
    expect(labels[`${t.a1}|A`]).toBe('2A');
    expect(labels[`${t.a2}|A`]).toBe('3A');
    expect(labels[`${t.b1}|B`]).toBe('2B');
    expect(labels[`${t.merge}|null`]).toBe('4');
    expect(g.merges[t.forkId]).toBe(t.merge);
    const keys = g.legs.map((l) => l.key);
    expect(keys).toContain(`${t.one}>${t.a1}`);
    expect(keys).toContain(`${t.a2}>${t.merge}`);
    expect(keys).toContain(`${t.b1}>${t.merge}`);
    expect(keys).not.toContain(`${t.one}>${t.merge}`);
  });

  it('pituus lasketaan pisimmän haaran mukaan', () => {
    const t = build();
    const len = courseLengthPx(t.p, activeCourse(t.p)!);
    const a = Math.hypot(100, 100) + 100 + Math.hypot(100, 100) + 100; // 1 → 2A → 3A → yhd. + L→1 + yhd.→M
    expect(len).toBeCloseTo(a + 100, 3);
  });

  it('yhdistymisrastin vaihto haaran rastiin ja takaisin', () => {
    const t = build();
    let p = setMerge(t.p, t.cid, t.forkId, t.a2);
    let c = activeCourse(p)!;
    expect(c.controlIds).toEqual([c.controlIds[0], t.one, t.a2, t.merge, t.fin]);
    expect(courseGraph(p, c).merges[t.forkId]).toBe(t.a2);
    // Myöhempi päälinjan rasti: väliin jäävät siirtyvät haaraan A.
    expect(mergeCandidates(p, c, t.merge).map((f) => f.id)).toEqual([t.forkId]);
    p = setMerge(p, t.cid, t.forkId, t.merge);
    c = activeCourse(p)!;
    expect(c.forks![0].branches[0].controlIds).toEqual([t.a1, t.a2]);
    expect(courseGraph(p, c).merges[t.forkId]).toBe(t.merge);
  });

  it('haaran ja haarautumisrastin poisto', () => {
    const t = build();
    let p = removeBranch(t.p, t.cid, t.forkId, t.fork.branches[1].id);
    expect(activeCourse(p)!.forks![0].branches).toHaveLength(1);
    p = removeFromCourse(t.p, t.one);
    expect(activeCourse(p)!.forks).toHaveLength(0);
    expect(p.controls[t.a1]).toBeUndefined();
  });

  it('sisäkkäinen hajonta palaa samaan haaraan ja saa seuraavan kirjaimen', () => {
    const t = build();
    const n = addFork(t.p, t.cid, t.a1);
    const c = activeCourse(n.project)!;
    expect(c.forks![1].branches.map((b) => b.letter)).toEqual(['C', 'D']);
    const g = courseGraph(n.project, c);
    expect(g.merges[n.forkId]).toBe(t.a2);
  });
});

import { moveInCourse } from '../model/forks';
import { setNumberOffset } from '../model/project';

describe('korjaukset: uudelleenkäyttö, järjestely ja numerot', () => {
  it('sama rasti kahdesti radalla saa kaksi numeroa', () => {
    const a = addControl(emptyProject, [0, 0]);
    const b = addControl(a.project, [100, 0]);
    const again = addControl(b.project, [0, 0], { existingId: a.id });
    const c = activeCourse(again.project)!;
    expect(c.controlIds).toEqual([a.id, b.id, a.id]);
    const g = courseGraph(again.project, c);
    expect(g.nodes.filter((n) => n.controlId === a.id).map((n) => n.label)).toEqual(['1', '3']);
    const geo = courseGeometry(again.project, c, 10);
    expect(geo.numbers.filter((n) => n.controlId === a.id)).toHaveLength(2);
  });

  it('sama rasti kahdessa haarassa ilman, että hajonta yhdistyy', () => {
    let p = addControl(emptyProject, [0, 0]).project;
    const fromId = activeCourse(p)!.controlIds[0];
    const end = addControl(p, [500, 0]);
    p = end.project;
    const cid = activeCourse(p)!.id;
    const f = addFork(p, cid, fromId);
    const fork = activeCourse(f.project)!.forks![0];
    const x = addControl(f.project, [200, 0], { target: { forkId: f.forkId, branchId: fork.branches[0].id } });
    const y = addControl(x.project, [200, 0], { existingId: x.id, target: { forkId: f.forkId, branchId: fork.branches[1].id } });
    const g = courseGraph(y.project, activeCourse(y.project)!);
    expect(g.merges[f.forkId]).toBe(end.id);
    expect(g.nodes.filter((n) => n.controlId === x.id).map((n) => n.label)).toEqual(['2A', '2B']);
  });

  it('järjestelytila siirtää rasteja jonossa ja haarasta toiseen, lähtö ja maali pysyvät', () => {
    let p = setStart(emptyProject, [0, 0]).project;
    const a = addControl(p, [1, 0]);
    const b = addControl(a.project, [2, 0]);
    p = setFinish(b.project, [3, 0]).project;
    const cid = activeCourse(p)!.id;
    const [s, , , f] = activeCourse(p)!.controlIds;
    p = moveInCourse(p, cid, MAIN_REF, 2, MAIN_REF, 0);
    expect(activeCourse(p)!.controlIds).toEqual([s, b.id, a.id, f]);
    p = moveInCourse(p, cid, MAIN_REF, 1, MAIN_REF, 4);
    expect(activeCourse(p)!.controlIds).toEqual([s, a.id, b.id, f]);
    const fk = addFork(p, cid, a.id);
    const br = activeCourse(fk.project)!.forks![0].branches;
    p = moveInCourse(fk.project, cid, MAIN_REF, 2, { forkId: fk.forkId, branchId: br[1].id }, 0);
    expect(activeCourse(p)!.forks![0].branches[1].controlIds).toEqual([b.id]);
    expect(activeCourse(p)!.controlIds).toEqual([s, a.id, f]);
  });

  it('haaran oletusväri on radan väri ja numeron paikka muistetaan', () => {
    const a = addControl(emptyProject, [0, 0]);
    const cid = activeCourse(a.project)!.id;
    const f = addFork(a.project, cid, a.id);
    const g = courseGraph(f.project, activeCourse(f.project)!);
    expect(g.nodes[0].color).toBe(activeCourse(f.project)!.color);
    const key = g.nodes[0].key;
    const p = setNumberOffset(f.project, cid, key, [30, -40]);
    const geo = courseGeometry(p, activeCourse(p)!, 10);
    expect(geo.numbers[0].pos).toEqual([30, -40]);
  });
});
const MAIN_REF = { forkId: null, branchId: null };
