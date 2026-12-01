import { describe, expect, it } from 'vitest';
import { courseVariations, exportIofXml } from '../export/iofXml';
import { applyCourseFile, makePlacement, parseCourseFile } from '../import/courses';
import { addFork } from '../model/forks';
import { addControl, emptyProject, setFinish, setStart, type ProjectData } from '../model/project';

// 254 dpi = 10 px/mm, A4 vaaka.
const MAP = { width: 2970, height: 2100, georef: null, pdf: { dpi: 254 } };

function forked(): { p: ProjectData; ids: Record<string, string> } {
  const s = setStart(emptyProject, [100, 2000]);
  const a = addControl(s.project, [300, 1800]);
  const f = setFinish(a.project, [900, 1500]);
  let p = f.project;
  const courseId = p.activeCourseId!;
  const fk = addFork(p, courseId, a.id, 2);
  p = fk.project;
  const fork = p.courses[0].forks![0];
  const b1 = addControl(p, [500, 1700], { target: { forkId: fork.id, branchId: fork.branches[0].id } });
  const b2 = addControl(b1.project, [500, 1900], { target: { forkId: fork.id, branchId: fork.branches[1].id } });
  return { p: b2.project, ids: { s: s.id, a: a.id, f: f.id, b1: b1.id, b2: b2.id } };
}

describe('IOF XML -vienti', () => {
  it('avaa hajonnat variaatioiksi', () => {
    const { p, ids } = forked();
    const v = courseVariations(p.courses[0]);
    expect(v.map((x) => x.name)).toEqual(['Rata 1 A', 'Rata 1 B']);
    expect(v[0].controlIds).toEqual([ids.s, ids.a, ids.b1, ids.f]);
    expect(v[1].controlIds).toEqual([ids.s, ids.a, ids.b2, ids.f]);
  });

  it('kirjoittaa radat ja palautuu tuonnissa samoihin kohtiin', () => {
    const { p } = forked();
    const out = exportIofXml({ ...p, mapScale: 10000 }, MAP, 'Testi', new Date('2026-12-01T00:00:00Z'));
    expect(out.courses).toBe(2);
    expect(out.xml).toContain('<Control type="Start"><Id>S1</Id><MapPosition x="10" y="10" unit="mm" /></Control>');
    // Lähtö (10,10) mm → rasti 31 (30,30) mm: 28,28 mm × 10 m/mm ≈ 283 m.
    expect(out.xml).toContain('<CourseControl type="Control"><Control>31</Control><LegLength>283</LegLength></CourseControl>');

    const f = parseCourseFile(out.xml);
    expect(f.format).toBe('iof3');
    expect(f.mapScale).toBe(10000);
    expect(f.courses.map((c) => c.name)).toEqual(['Rata 1 A', 'Rata 1 B']);
    const r = applyCourseFile(emptyProject, f, makePlacement(MAP, f), MAP);
    const pos = Object.values(r.project.controls)
      .map((c) => c.pos.map((n) => Math.round(n)))
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const orig = Object.values(p.controls)
      .map((c) => c.pos)
      .sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    expect(pos).toEqual(orig);
  });

  it('erottaa samalla koodilla olevat eri rastit ja suojaa erikoismerkit', () => {
    const s = setStart(emptyProject, [0, 0]);
    const a = addControl(s.project, [10, 10]);
    const b = addControl(a.project, [20, 20]);
    let p = b.project;
    p = { ...p, controls: { ...p.controls, [b.id]: { ...p.controls[b.id], code: p.controls[a.id].code } }, courses: [{ ...p.courses[0], name: 'A & B' }] };
    const out = exportIofXml(p, MAP, 'T');
    expect(out.xml).toContain('<Id>31</Id>');
    expect(out.xml).toContain('<Id>31-2</Id>');
    expect(out.xml).toContain('<Name>A &amp; B</Name>');
  });
});
