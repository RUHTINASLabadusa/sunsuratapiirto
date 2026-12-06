import { describe, expect, it } from 'vitest';
import { applyCourseFile, makePlacement, parseCourseFile, ppenGap } from '../import/courses';
import { courseGraph } from '../model/forks';
import { emptyProject } from '../model/project';
import { planImport } from '../import/loadMap';

// Purple Penin rakenne: hajonnan haarautumisrasti toistuu jokaiselle haaralle omana course-controlinaan.
const PPEN = `\uFEFF<course-scribe-event>
  <event id="1"><title>Testi</title><map kind="PDF" scale="10000" absolute-path="C:\\x\\kartta.pdf">kartta.pdf</map></event>
  <control id="1" kind="start"><location x="10" y="20" /></control>
  <control id="2" kind="normal"><code>31</code><location x="30" y="40" /><circle-gaps scale="15000">80:100</circle-gaps></control>
  <control id="3" kind="normal"><code>A</code><location x="50" y="40" /></control>
  <control id="4" kind="normal"><code>B</code><location x="50" y="60" /></control>
  <control id="5" kind="normal"><code>33</code><location x="70" y="50" /></control>
  <control id="6" kind="finish"><location x="90" y="50" /></control>
  <control id="7" kind="map-issue"><location x="5" y="15" /></control>
  <course id="1" kind="normal" order="1"><name>Hajonta</name><labels label-kind="sequence" /><first course-control="1" /></course>
  <course id="2" kind="normal" order="2"><name>Lyhyt</name><labels label-kind="code" /><first course-control="20" /></course>
  <course-control id="1" control="1"><next course-control="2" /></course-control>
  <course-control id="2" control="2" variation="fork" variation-end="5"><next course-control="3" /><variation course-control="2" /><variation course-control="6" /></course-control>
  <course-control id="6" control="2" variation="fork" variation-end="5"><next course-control="4" /><variation course-control="2" /><variation course-control="6" /></course-control>
  <course-control id="3" control="3"><next course-control="5" /></course-control>
  <course-control id="4" control="4"><next course-control="5" /></course-control>
  <course-control id="5" control="5"><next course-control="7" /></course-control>
  <course-control id="7" control="6" />
  <course-control id="20" control="7"><next course-control="21" /></course-control>
  <course-control id="21" control="1"><next course-control="22" /></course-control>
  <course-control id="22" control="5" />
  <leg id="1" start-control="1" end-control="2"><bends><location x="20" y="20" /></bends></leg>
  <leg id="2" start-control="5" end-control="6"><flagging kind="end-part" x="80" y="50" /><bends><location x="80" y="50" /></bends></leg>
  <special-object id="1" kind="out-of-bounds"><location x="1" y="1" /></special-object>
</course-scribe-event>`;

const IOF3 = `<?xml version="1.0" encoding="UTF-8"?>
<CourseData xmlns="http://www.orienteering.org/datastandard/3.0" iofVersion="3.0">
  <Event><Name>Kisa</Name></Event>
  <RaceCourseData>
    <Map><Scale>15000</Scale></Map>
    <Control type="Start"><Id>S1</Id><Position lng="28.0" lat="64.0" /><MapPosition x="10" y="20" unit="mm" /></Control>
    <Control><Id>31</Id><Position lng="28.01" lat="64.0" /><MapPosition x="30" y="20" unit="mm" /></Control>
    <Control type="Finish"><Id>F1</Id><MapPosition x="50" y="20" unit="mm" /></Control>
    <Course><Name>H21</Name>
      <CourseControl type="Start"><Control>S1</Control></CourseControl>
      <CourseControl type="Control"><Control>31</Control></CourseControl>
      <CourseControl type="Finish"><Control>F1</Control></CourseControl>
    </Course>
  </RaceCourseData>
</CourseData>`;

describe('Purple Pen -tuonti', () => {
  it('jäsentää radat, hajonnat ja kulmapisteet', () => {
    const f = parseCourseFile(PPEN);
    expect(f.format).toBe('ppen');
    expect(f.mapScale).toBe(10000);
    expect(f.mapFile).toBe('kartta.pdf');
    expect(f.controls.map((c) => c.key)).toEqual(['1', '2', '3', '4', '5', '6', '7']);
    expect(f.controls.find((c) => c.key === '7')?.kind).toBe('mapissue');
    const [h, l] = f.courses;
    expect(h.name).toBe('Hajonta');
    expect(h.keys).toEqual(['1', '2', '5', '6']);
    expect(h.forks).toEqual([{ fromKey: '2', branches: [['3'], ['4']] }]);
    // Lähtöpaikka (map-issue) on radan ensimmäinen piste, josta alkuviitoitus kulkee lähtöön.
    expect(l.keys).toEqual(['7', '1', '5']);
    expect(l.numbering).toBe('code');
    expect(f.bends['1>2']).toEqual([[20, 20]]);
    expect(f.flags?.['5>6']).toEqual({ flagging: 'end', at: [80, 50] });
    expect(f.skipped).toContain('1 kiellettyä aluetta');
  });

  it('muuntaa katkon kulmat pohjoisesta myötäpäivään', () => {
    // Itä-vastapäivään 80–100° on pohjoisen ympärillä: SunSussa 350–10°.
    expect(ppenGap(80, 100)).toEqual([350, 10]);
    expect(ppenGap(0, 30)).toEqual([60, 90]);
  });

  it('sijoittaa rastit PDF-sivulle vasemmasta alakulmasta', () => {
    const f = parseCourseFile(PPEN);
    // 254 dpi = 10 px/mm; 210 mm korkea sivu.
    const map = { width: 2970, height: 2100, georef: null, pdf: { dpi: 254 } };
    const place = makePlacement(map, f);
    expect(place.exact).toBe(true);
    expect(place.mmToPixel([10, 20])).toEqual([100, 1900]);
    const r = applyCourseFile(emptyProject, f, place, map);
    expect(r.courseIds).toHaveLength(2);
    const p = r.project;
    const c = p.courses[0];
    expect(p.activeCourseId).toBe(c.id);
    expect(c.forks).toHaveLength(1);
    expect(c.forks![0].branches.map((b) => b.letter)).toEqual(['A', 'B']);
    expect(p.courses[1].visible).toBe(false);
    const g = courseGraph(p, c);
    expect(g.nodes.map((n) => n.label)).toEqual([null, '1', '2A', '2B', '3', null]);
    const start = p.controls[c.controlIds[0]];
    expect(start.kind).toBe('start');
    expect(start.pos).toEqual([100, 1900]);
    expect(p.controls[c.controlIds[1]].gaps).toEqual([[350, 10]]);
    expect(Object.values(c.legs)[0].bends).toEqual([[200, 1900]]);
    // Mittakaava ratatiedostosta, koska kartalla ei ollut omaa.
    expect(p.mapScale).toBe(10000);
  });

  it('käyttää samaa rastia uudelleen, kun tiedosto tuodaan toiseen kertaan', () => {
    const f = parseCourseFile(PPEN);
    const map = { width: 2970, height: 2100, georef: null, pdf: { dpi: 254 } };
    const place = makePlacement(map, f);
    const once = applyCourseFile(emptyProject, f, place, map).project;
    const twice = applyCourseFile(once, f, place, map).project;
    expect(Object.keys(twice.controls)).toHaveLength(Object.keys(once.controls).length);
    expect(twice.courses).toHaveLength(4);
  });
});

describe('IOF XML -tuonti', () => {
  it('jäsentää IOF XML 3.0 -radat', () => {
    const f = parseCourseFile(IOF3);
    expect(f.format).toBe('iof3');
    expect(f.mapScale).toBe(15000);
    expect(f.controls.map((c) => [c.code, c.kind])).toEqual([
      ['S1', 'start'],
      ['31', 'control'],
      ['F1', 'finish'],
    ]);
    expect(f.controls[1].lonLat).toEqual([28.01, 64]);
    expect(f.courses).toEqual([{ name: 'H21', numbering: 'order', keys: ['S1', '31', 'F1'], forks: [] }]);
  });

  it('hylkää tiedoston, jossa ei ole ratoja', () => {
    expect(() => parseCourseFile('<gpx></gpx>')).toThrow(/ei ole ratoja/);
    expect(() => parseCourseFile('<<<')).toThrow(/XML/);
  });
});

describe('tuontidialogi', () => {
  it('ottaa ratatiedostot mukaan kartan tuontiin', () => {
    const plan = planImport([new File(['x'], 'kartta.pdf'), new File([PPEN], 'radat.ppen'), new File(['x'], 'radat.xml')]);
    expect(plan.map?.file.name).toBe('kartta.pdf');
    expect(plan.courses.map((c) => c.file.name)).toEqual(['radat.ppen', 'radat.xml']);
    expect(plan.ignored).toHaveLength(0);
  });
});
