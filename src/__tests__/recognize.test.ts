// @vitest-environment node
import type { Point } from '../geo/affine';
import { isPurple, isPurpleOnWater, recognizeOverprint } from '../recognize/overprint';
import { canvas } from './overprintCanvas';
import { compareForkings, eulerPath, expandForkings, forkingsOf, rebuildCourse, type CourseNode } from '../recognize/course';
import { applyRecognition } from '../recognize/apply';
import { scaleResult } from '../recognize/scale';
import { emptyProject, type ProjectData } from '../model/project';

const R = 20;
const near = (p: Point, q: Point, tol = 4) => Math.hypot(p[0] - q[0], p[1] - q[1]) <= tol;

describe('violetin tunnistus', () => {
  it('tunnistaa IOF-violetin ja sen multiply-sävyn, mutta ei mustaa, valkoista tai ruskeaa', () => {
    expect(isPurple(166, 44, 145)).toBe(true);
    expect(isPurple(140, 30, 120)).toBe(true);
    expect(isPurple(0, 0, 0)).toBe(false);
    expect(isPurple(255, 255, 255)).toBe(false);
    expect(isPurple(190, 110, 50)).toBe(false);
  });

  it('tunnistaa veden päälle multiply-sekoitetun violetin, mutta ei vettä, mustaa tai sinistä viivaa', () => {
    expect(isPurpleOnWater(20, 20, 90)).toBe(true);
    expect(isPurpleOnWater(0, 160, 230)).toBe(false);
    expect(isPurpleOnWater(20, 20, 20)).toBe(false);
    expect(isPurpleOnWater(0, 100, 200)).toBe(false);
  });
});

describe('ratapainatuksen tunnistus kuvasta', () => {
  const S: Point = [100, 500], C1: Point = [180, 300], C2: Point = [380, 220], C3: Point = [520, 420], F: Point = [400, 540];

  function singleCourse() {
    const c = canvas(640, 640);
    c.triangle(S, 27);
    for (const p of [C1, C2, C3]) c.circle(p, R);
    c.circle(F, 17);
    c.circle(F, 23);
    c.leg(S, C1, 22, R);
    c.leg(C1, C2, R, R);
    c.leg(C2, C3, R, R);
    c.leg(C3, F, R, 23);
    c.hatch(40, 40, 120, 120);
    return c;
  }

  let single: ReturnType<typeof recognizeOverprint>;
  beforeAll(() => {
    single = recognizeOverprint(singleCourse().img);
  }, 60000);

  it('löytää lähdön, rastit, maalin, rastivälit ja kielletyn alueen', () => {
    const r = single!;
    expect(r).not.toBeNull();
    expect(Math.abs(r.radius - R)).toBeLessThanOrEqual(2);
    expect(r.start && near(r.start.pos, S, 6)).toBe(true);
    expect(r.finish && near(r.finish.pos, F)).toBe(true);
    expect(r.controls).toHaveLength(3);
    for (const p of [C1, C2, C3]) expect(r.controls.some((c) => near(c.pos, p))).toBe(true);
    expect(r.legs).toHaveLength(4);
    expect(r.forbidden).toHaveLength(1);
    const xs = r.forbidden[0].map((p) => p[0]);
    expect(Math.min(...xs)).toBeLessThan(60);
    expect(Math.max(...xs)).toBeGreaterThan(100);
  });

  it('kokoaa radan oikeaan järjestykseen', () => {
    const r = single!;
    const c = rebuildCourse(r.nodes, r.legs);
    const pos = c.main.map((i) => r.nodes[i].pos);
    expect(pos).toHaveLength(5);
    [S, C1, C2, C3, F].forEach((p, i) => expect(near(pos[i], p, 6)).toBe(true));
    expect(c.forks).toHaveLength(0);
    expect(c.warnings).toHaveLength(0);
  });

  it('kokoaa viestin hajonnat, kun kaikki haarat on painettu samaan kuvaan', () => {
    const c = canvas(640, 640);
    const A: Point = [300, 150], B: Point = [330, 330];
    c.triangle(S, 27);
    for (const p of [C1, A, B, C3]) c.circle(p, R);
    c.circle(F, 17);
    c.circle(F, 23);
    c.leg(S, C1, 22, R);
    c.leg(C1, A, R, R);
    c.leg(C1, B, R, R);
    c.leg(A, C3, R, R);
    c.leg(B, C3, R, R);
    c.leg(C3, F, R, 23);
    const r = recognizeOverprint(c.img)!;
    const rb = rebuildCourse(r.nodes, r.legs, { forks: true });
    expect(rb.main.map((i) => r.nodes[i].pos)).toHaveLength(4);
    expect(rb.forks).toHaveLength(1);
    expect(rb.forks[0].branches).toHaveLength(2);
    expect(near(r.nodes[rb.forks[0].from].pos, C1)).toBe(true);
    expect(forkingsOf(rb)).toEqual([[2]]);
    expect(compareForkings(forkingsOf(rb), [[2]])).toBeNull();
    expect(compareForkings(forkingsOf(rb), [[1, 2]])).toMatch(/poikkeavat/);
  }, 60000);

  it('skaalaa tuloksen työkuvasta kartan pikseleihin', () => {
    const r = single!;
    const s = scaleResult(r, 2);
    expect(s.radius).toBeCloseTo(r.radius * 2);
    expect(s.nodes[0].pos[0]).toBeCloseTo(r.nodes[0].pos[0] * 2);
    expect(s.forbidden[0][0][1]).toBeCloseTo(r.forbidden[0][0][1] * 2);
  });

  it('palauttaa null, jos kuvassa ei ole violettia', () => {
    expect(recognizeOverprint(canvas(200, 200).img)).toBeNull();
  });
});

describe('radan kokoaminen', () => {
  const nodes = (kinds: string): CourseNode[] =>
    kinds.split('').map((k, i) => ({ pos: [i * 100, 0] as Point, kind: k === 'S' ? 'start' : k === 'F' ? 'finish' : 'control' }));

  it('perhosilmukka: sama rasti kahdesti, jokainen rastiväli kerran', () => {
    // 0=S, 1, 2 (keskus), 3, 4, 5, 6, 7=F: S-1-2-3-4-2-5-6-2-F
    const legs: [number, number][] = [[0, 1], [1, 2], [2, 3], [3, 4], [4, 2], [2, 5], [5, 6], [6, 2], [2, 7]];
    const c = rebuildCourse(nodes('SCCCCCCF'), legs);
    expect(c.main.filter((v) => v === 2)).toHaveLength(3);
    expect(c.main[0]).toBe(0);
    expect(c.main[c.main.length - 1]).toBe(7);
    expect(c.warnings.some((w) => /useasti/.test(w))).toBe(true);
  });

  it('kolmen haaran hajonta on viestissä hajonta eikä silmukka', () => {
    // 0=S, 1 haarautuu, 2/3/4 haarat, 5 yhdistyy, 6=F
    const legs: [number, number][] = [[0, 1], [1, 2], [1, 3], [1, 4], [2, 5], [3, 5], [4, 5], [5, 6]];
    expect(eulerPath(7, legs, 0, 6)).not.toBeNull();
    const c = rebuildCourse(nodes('SCCCCCF'), legs, { forks: true });
    expect(c.main).toEqual([0, 1, 5, 6]);
    expect(c.forks).toEqual([{ from: 1, to: 5, branches: [[2], [3], [4]] }]);
  });

  it('puuttuva maaliviiva arvataan ja siitä varoitetaan', () => {
    const c = rebuildCourse(nodes('SCCF'), [[0, 1], [1, 2]]);
    expect(c.main).toEqual([0, 1, 2, 3]);
    expect(c.addedLegs).toEqual([[2, 3]]);
    expect(c.warnings[0]).toMatch(/Maaliin/);
  });

  it('epätäydellinen verkko: pisin reitti ja varoitus', () => {
    // Ylimääräinen rastiväli 1-3 tekee parittomia rasteja.
    const c = rebuildCourse(nodes('SCCCF'), [[0, 1], [1, 2], [2, 3], [3, 4], [1, 3]]);
    expect(c.main[0]).toBe(0);
    expect(c.main[c.main.length - 1]).toBe(4);
    expect(c.warnings.some((w) => /ei saatu koottua/.test(w))).toBe(true);
  });
});

describe('tunnistuksen tulos projektiin', () => {
  const result = {
    radius: 20,
    controls: [],
    start: { pos: [0, 0] as Point, r: 28, score: 1 },
    finish: { pos: [500, 0] as Point, r: 20, score: 1 },
    nodes: [
      { pos: [0, 0] as Point, kind: 'start' as const },
      { pos: [100, 0] as Point, kind: 'control' as const },
      { pos: [200, -50] as Point, kind: 'control' as const },
      { pos: [200, 50] as Point, kind: 'control' as const },
      { pos: [300, 0] as Point, kind: 'control' as const },
      { pos: [900, 900] as Point, kind: 'control' as const },
      { pos: [500, 0] as Point, kind: 'finish' as const },
    ],
    legs: [[0, 1], [1, 2], [1, 3], [2, 4], [3, 4], [4, 6]] as [number, number][],
    forbidden: [[[10, 10], [50, 10], [50, 50]] as Point[]],
  };

  it('luo radan hajontoineen, radattoman rastin ja kielletyn alueen', () => {
    const p: ProjectData = {
      ...emptyProject,
      relay: { raceId: 'k', raceName: 'Jukola 2026', series: 'Jukola', leg: 1, forkings: [[2]], branches: null },
    };
    const a = applyRecognition(p, result);
    expect(a.courseId).not.toBeNull();
    const course = a.project.courses.find((c) => c.id === a.courseId)!;
    expect(course.name).toBe('Jukola 1. osuus (tunnistettu)');
    expect(course.controlIds).toHaveLength(4);
    expect(course.forks).toHaveLength(1);
    expect(course.forks![0].branches.map((b) => b.letter)).toEqual(['A', 'B']);
    expect(Object.keys(a.project.controls)).toHaveLength(7);
    const codes = course.controlIds.map((id) => a.project.controls[id].code);
    expect(codes).toEqual(['S1', '31', '32', 'F1']);
    expect(a.project.forbidden).toHaveLength(1);
    expect(a.warnings).toEqual([expect.stringMatching(/ei ole GPS-reittejä/)]);
    expect(a.text).toMatch(/5 rastia/);
  });

  // Reitti pisteinä 10 yksikön välein; aika = kuljettu matka.
  const track = (forking: string, path: Point[], dy = 0) => {
    const pts: number[] = [];
    let t = 0;
    for (let i = 0; i + 1 < path.length; i++) {
      const [a, b] = [path[i], path[i + 1]];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      for (let d = 0; d < len; d += 10) pts.push(t + d, a[0] + ((b[0] - a[0]) * d) / len, a[1] + ((b[1] - a[1]) * d) / len + dy);
      t += len;
    }
    pts.push(t, ...path[path.length - 1]);
    return { forking, pts };
  };
  const viaA: Point[] = [[0, 0], [100, 0], [200, 50], [300, 0], [500, 0]];
  const viaB: Point[] = [[0, 0], [100, 0], [200, -50], [300, 0], [500, 0]];
  const tracks = [track('A', viaA), track('A', viaA, 4), track('B', viaB), track('B', viaB, -3)];

  it('kokoaa hajonnat GPS-reiteistä, vaikka hajontarastien viivoja ei ole piirretty', () => {
    const p: ProjectData = {
      ...emptyProject,
      relay: { raceId: 'k', raceName: 'Jukola 2026', series: 'Jukola', leg: 1, forkings: [[2]], branches: null },
    };
    const noForkLegs = { ...result, legs: [[0, 1], [4, 6]] as [number, number][] };
    const a = applyRecognition(p, noForkLegs, { tracks });
    const course = a.project.courses.find((c) => c.id === a.courseId)!;
    expect(course.controlIds.map((id) => a.project.controls[id].pos[0])).toEqual([0, 100, 300, 500]);
    const fork = course.forks![0];
    expect(a.project.controls[fork.fromId].pos).toEqual([100, 0]);
    expect(fork.branches.map((b) => [b.letter, ...b.controlIds.map((id) => a.project.controls[id].pos[1])])).toEqual([
      ['A', 50],
      ['B', -50],
    ]);
    expect(a.warnings).toEqual([]);
    expect(a.text).toMatch(/GPS-reiteistä/);
  });

  it('päättelee hajontakohdat GPS-reiteistä, kun GPS-sivu ei kerro niitä (vanhat kisat)', () => {
    const p: ProjectData = {
      ...emptyProject,
      relay: { raceId: 'k', raceName: 'Jukola 2024', series: 'Jukola', leg: 1, forkings: null, branches: [['A', 'B']] },
    };
    const noForkLegs = { ...result, legs: [[0, 1], [4, 6]] as [number, number][] };
    const a = applyRecognition(p, noForkLegs, { tracks });
    const course = a.project.courses.find((c) => c.id === a.courseId)!;
    expect(course.controlIds.map((id) => a.project.controls[id].pos[0])).toEqual([0, 100, 300, 500]);
    const fork = course.forks![0];
    expect(a.project.controls[fork.fromId].pos).toEqual([100, 0]);
    expect(fork.branches.map((b) => [b.letter, ...b.controlIds.map((id) => a.project.controls[id].pos[1])])).toEqual([
      ['A', 50],
      ['B', -50],
    ]);
    expect(a.warnings).toEqual([expect.stringMatching(/pääteltiin reiteistä/)]);
  });

  it('valitsee lähdön ehdokkaista GPS-reittien avulla, kun kolmio ei löytynyt varmana', () => {
    const p: ProjectData = {
      ...emptyProject,
      relay: { raceId: 'k', raceName: 'Jukola 2025', series: 'Jukola', leg: 1, forkings: [[2]], branches: null },
    };
    // Lähtö puuttuu; ehdokkaina väärä kolmio (radan ulkopuolella) ja oikea, heikompi kolmio.
    const noStart = {
      ...result,
      start: null,
      nodes: result.nodes.slice(1),
      legs: [] as [number, number][],
      startAlternatives: [
        { pos: [900, 900] as Point, r: 28, score: 0.8 },
        { pos: [0, 0] as Point, r: 28, score: 0.65 },
      ],
      finishAlternatives: [{ pos: [500, 0] as Point, r: 20, score: 1 }],
    };
    const a = applyRecognition(p, noStart, { tracks });
    const course = a.project.courses.find((c) => c.id === a.courseId)!;
    expect(course.controlIds.map((id) => a.project.controls[id].pos)).toEqual([[0, 0], [100, 0], [300, 0], [500, 0]]);
    expect(a.project.controls[course.controlIds[0]].kind).toBe('start');
    expect(course.forks![0].branches.map((b) => b.letter)).toEqual(['A', 'B']);
  });

  it('päättelee hajontakohdat reiteistä, jos reitit eivät sovi GPS-sivun hajontatietoon', () => {
    const p: ProjectData = {
      ...emptyProject,
      relay: { raceId: 'k', raceName: 'Jukola 2026', series: 'Jukola', leg: 1, forkings: [[2], [3]], branches: null },
    };
    const a = applyRecognition(p, result, { tracks });
    const w = a.warnings.join(' ');
    expect(w).toMatch(/pääteltiin reiteistä/);
    expect(w).toMatch(/poikkeavat GPS-sivun tiedosta/);
    expect(a.project.courses.find((c) => c.id === a.courseId)!.forks).toHaveLength(1);
  });

  it('varoittaa, jos hajontakohdat poikkeavat GPS-sivun tiedosta', () => {
    const p: ProjectData = {
      ...emptyProject,
      relay: { raceId: 'k', raceName: 'Jukola 2026', series: 'Jukola', leg: 1, forkings: [[3]], branches: null },
    };
    expect(applyRecognition(p, result).warnings.join(' ')).toMatch(/GPS-sivun/);
  });
});

describe('GPS-sivun hajontakohdat', () => {
  it('laajentaa välin 12-14 kolmeksi rastiksi', () => {
    expect(expandForkings([[2, 3], [12, 14], [19]])).toEqual([[2, 3], [12, 13, 14], [19]]);
  });
});
