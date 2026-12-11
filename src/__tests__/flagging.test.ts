import { describe, expect, it } from 'vitest';
import {
  activeCourse,
  addControl,
  emptyProject,
  legKey,
  removeFromCourse,
  setFinish,
  setLegBends,
  setLegFlagging,
  setMapIssue,
  addCourse,
  setStart,
  type ProjectData,
} from '../model/project';
import { courseGeometry } from '../model/geometry';
import { courseLengthPx, markedStartLengthPx } from '../model/length';
import { splitPieces } from '../model/polyline';
import { courseGraph, moveInCourse, MAIN } from '../model/forks';
import { exportIofXml } from '../export/iofXml';
import { applyCourseFile, makePlacement, parseCourseFile } from '../import/courses';
import { buildCourseFeatures } from '../components/courseLayer';

function course(): { p: ProjectData; mi: string; s: string; c: string; f: string } {
  const s = setStart(emptyProject, [100, 0]);
  const c = addControl(s.project, [200, 0]);
  const f = setFinish(c.project, [300, 0]);
  const mi = setMapIssue(f.project, [0, 0]);
  return { p: mi.project, mi: mi.id, s: s.id, c: c.id, f: f.id };
}

describe('alkuviitoitus', () => {
  it('lähtöpaikka tulee radan alkuun ennen lähtöä', () => {
    const { p, mi, s, c, f } = course();
    expect(activeCourse(p)!.controlIds).toEqual([mi, s, c, f]);
    expect(p.controls[mi].kind).toBe('mapissue');
    expect(p.controls[mi].code).toBe('LP1');
    // Uusi lähtö pysyy lähtöpaikan jälkeen, ja valitun lähtöpaikan perään lisätty rasti tulee lähdön jälkeen.
    const s2 = setStart(p, [110, 0]);
    expect(activeCourse(s2.project)!.controlIds.slice(0, 2)).toEqual([mi, s2.id]);
    const x = addControl(p, [150, 0], { afterId: mi });
    expect(activeCourse(x.project)!.controlIds).toEqual([mi, s, x.id, c, f]);
    // Järjestelytilassa rasti ei mene lähtöpaikan eteen.
    const moved = moveInCourse(p, activeCourse(p)!.id, MAIN, 2, MAIN, 0);
    expect(activeCourse(moved)!.controlIds).toEqual([mi, s, c, f]);
  });

  it('uusi lähtöpaikka korvaa vanhan, ja poisto palauttaa radan ennalleen', () => {
    const { p, mi, s } = course();
    const r = setMapIssue(p, [5, 5]);
    expect(activeCourse(r.project)!.controlIds[0]).toBe(r.id);
    expect(r.project.controls[mi]).toBeUndefined();
    const q = removeFromCourse(r.project, r.id);
    expect(activeCourse(q)!.controlIds[0]).toBe(s);
  });

  it('pituus lasketaan lähtöpaikasta maaliin, ja alkuviitoituksen osuus saadaan erikseen', () => {
    const { p } = course();
    const c = activeCourse(p)!;
    expect(courseLengthPx(p, c)).toBeCloseTo(300);
    expect(markedStartLengthPx(p, c)).toBeCloseTo(100);
  });

  it('alkuviitoitus piirretään katkoviivana poikkiviivasta lähtökolmion reunaan', () => {
    const { p, mi, s } = course();
    const g = courseGeometry(p, activeCourse(p)!, 1);
    const leg = g.legs.find((l) => l.key === legKey(mi, s))!;
    expect(leg.pieces).toHaveLength(0);
    expect(leg.flagged).toHaveLength(1);
    // Viiva alkaa lähtöpaikasta ilman katkoa.
    expect(leg.flagged[0][0][0]).toBeCloseTo(0);
    // Poikkiviiva 2,5 mm on kohtisuorassa lähtevää viivaa vastaan (tässä pystysuora).
    const m = g.mapIssues[0];
    expect(m.a[0]).toBeCloseTo(0);
    expect(Math.abs(m.a[1] - m.b[1])).toBeCloseTo(2.5);
    expect(m.widthPx).toBeCloseTo(0.6);
    expect(g.dashPx).toEqual([2, 0.5]);
    // Muut rastivälit yhtenäisinä.
    expect(g.legs.filter((l) => l.key !== leg.key).every((l) => l.flagged.length === 0)).toBe(true);
  });

  it('jää pois IOF XML -viennistä', () => {
    const { p } = course();
    const r = exportIofXml(p, { width: 1000, height: 1000, georef: null }, 'Testi');
    expect(r.xml).not.toContain('LP1');
    expect(r.xml).toContain('<CourseControl type="Start">');
  });

  it('näkyy esitystilassa ensimmäisenä rastivälinä', () => {
    const { p, mi, s } = course();
    expect(courseGraph(p, activeCourse(p)!).legs[0].key).toBe(legKey(mi, s));
    const key = legKey(mi, s);
    const kinds = buildCourseFeatures({ project: p, selection: null, ppm: 1, height: 200, showOtherControls: false, presentation: { legKeys: new Set([key]), legProgress: { [key]: 0.5 } } }).map(
      (f) => f.get('kind'),
    );
    expect(kinds).toContain('dash');
    expect(kinds).toContain('bar');
  });
});

describe('rastivälin viitoitus', () => {
  it('jakaa viivan viitoitettuun ja yhtenäiseen osaan', () => {
    const path: [number, number][] = [
      [0, 0],
      [100, 0],
    ];
    const r = splitPieces(path, [[[10, 0], [90, 0]]], 50, 100);
    expect(r.outside).toEqual([[[10, 0], [50, 0]]]);
    expect(r.inside).toEqual([[[50, 0], [90, 0]]]);
  });

  it('loppuosan viitoitus alkaa rajakohdasta ja säilyy kulmapisteitä muutettaessa', () => {
    const { p, c, f } = course();
    const id = activeCourse(p)!.id;
    const key = legKey(c, f);
    let q = setLegFlagging(p, id, key, 'end', [260, 0]);
    let leg = courseGeometry(q, activeCourse(q)!, 1).legs.find((l) => l.key === key)!;
    expect(leg.flagged[0][0][0]).toBeCloseTo(260);
    expect(leg.pieces[0][leg.pieces[0].length - 1][0]).toBeCloseTo(260);
    expect(leg.flagAt![0]).toBeCloseTo(260);
    q = setLegBends(q, id, key, []);
    expect(activeCourse(q)!.legs[key].flagging).toBe('end');
    q = setLegFlagging(q, id, key, null);
    expect(activeCourse(q)!.legs[key]).toBeUndefined();
    // Koko välin viitoitus ilman rajakohtaa.
    q = setLegFlagging(p, id, key, 'all');
    leg = courseGeometry(q, activeCourse(q)!, 1).legs.find((l) => l.key === key)!;
    expect(leg.pieces).toHaveLength(0);
    expect(leg.flagAt).toBeUndefined();
  });
});

describe('Purple Pen -tuonti: alkuviitoitus ja viitoitukset', () => {
  const PPEN = `<course-scribe-event>
  <event id="1"><title>T</title><map kind="PDF" scale="10000">kartta.pdf</map></event>
  <control id="1" kind="start"><location x="20" y="20" /></control>
  <control id="2" kind="normal"><code>31</code><location x="40" y="20" /></control>
  <control id="3" kind="finish"><location x="60" y="20" /></control>
  <control id="4" kind="map-issue" map-issue-location="beginning"><location x="10" y="20" /></control>
  <course id="1" kind="normal" order="1"><name>A</name><first course-control="1" /></course>
  <course-control id="1" control="4"><next course-control="2" /></course-control>
  <course-control id="2" control="1"><next course-control="3" /></course-control>
  <course-control id="3" control="2"><next course-control="4" /></course-control>
  <course-control id="4" control="3" />
  <leg id="1" start-control="4" end-control="1"><bends><location x="15" y="25" /></bends></leg>
  <leg id="2" start-control="2" end-control="3"><flagging kind="all" /></leg>
</course-scribe-event>`;

  it('tuo lähtöpaikan, alkuviitoituksen kulmapisteet ja rastivälin viitoituksen', () => {
    const file = parseCourseFile(PPEN);
    const map = { width: 1000, height: 1000, georef: null, pdf: { dpi: 254 } };
    const r = applyCourseFile(emptyProject, file, makePlacement(map, file), map);
    const c = r.project.courses[0];
    const [mi, s, k, f] = c.controlIds;
    expect(r.project.controls[mi].kind).toBe('mapissue');
    expect(r.project.controls[s].kind).toBe('start');
    expect(c.legs[legKey(mi, s)].bends).toEqual([[150, 750]]);
    expect(c.legs[legKey(k, f)]).toEqual({ bends: [], flagging: 'all' });
  });

  it('ei tuo lähtöpaikkaa, jos kartta jaetaan lähtökolmiolla', () => {
    const file = parseCourseFile(PPEN.replace('map-issue-location="beginning"', 'map-issue-location="end"'));
    expect(file.controls.some((c) => c.kind === 'mapissue')).toBe(false);
    expect(file.courses[0].keys).toEqual(['1', '2', '3']);
  });
});

describe('yhteinen alkuviitoitus', () => {
  it('saman lähdön toinen rata saa saman alkuviitoituksen ja kulmapisteet', () => {
    const { p, mi, s } = course();
    const bent = setLegBends(p, activeCourse(p)!.id, legKey(mi, s), [[50, 20]]);
    const second = addCourse(bent);
    const r = setStart(second, [100, 0], s);
    const c2 = activeCourse(r.project)!;
    expect(c2.controlIds).toEqual([mi, s]);
    expect(c2.legs[legKey(mi, s)].bends).toEqual([[50, 20]]);
    // Kulmapisteen muutos päivittyy molemmille radoille.
    const moved = setLegBends(r.project, c2.id, legKey(mi, s), [[60, 30]]);
    expect(moved.courses.map((c) => c.legs[legKey(mi, s)]?.bends)).toEqual([[[60, 30]], [[60, 30]]]);
  });

  it('uusi lähtöpaikka vaihtuu kaikille saman lähdön radoille, mutta ei eri lähdön radalle', () => {
    const { p, mi, s } = course();
    const second = setStart(addCourse(p), [100, 0], s).project;
    const other = setStart(addCourse(second), [400, 0]).project;
    const back = { ...other, activeCourseId: other.courses[0].id };
    const r = setMapIssue(back, [5, 5]);
    expect(r.project.courses[0].controlIds[0]).toBe(r.id);
    expect(r.project.courses[1].controlIds[0]).toBe(r.id);
    expect(r.project.courses[2].controlIds[0]).not.toBe(r.id);
    expect(r.project.controls[mi]).toBeUndefined();
  });
});
