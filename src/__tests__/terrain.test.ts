import { describe, expect, it, vi } from 'vitest';
import type { Point } from '../geo/affine';
import type { Georef } from '../geo/georef';
import { classifyLandform, landformsAt } from '../geo/landform';
import { activeCourse, addControl, addCourse, emptyProject, setFinish, setStart } from '../model/project';
import { addTerrain, applySuggestions, confirmFeatures, mergeTerrain, parseTerrain, setControlFeature, terrainCounts, updateTerrain, type TerrainFeature } from '../model/terrain';
import { recognizeTerrain, suggestAt } from '../recognize/terrain';
import { symbolMm } from '../recognize/terrainRun';
import { reviewChecks } from '../training/review';
import { initialState, reducer, type AppState } from '../state/store';
import { canvas } from './overprintCanvas';

const BLACK = [35, 31, 32], BROWN = [190, 110, 30], BLUE = [0, 150, 230];
/** Pikseliä ISOM-millimetrillä. */
const MM = 14;

/** Pieni kartta: merkit tunnetuissa paikoissa valkoisella pohjalla. */
function map() {
  const c = canvas(600, 400);
  const { data, width } = c.img;
  const fill = (test: (x: number, y: number) => boolean, rgb: number[]) => {
    for (let y = 0; y < 400; y++) for (let x = 0; x < width; x++) if (test(x, y)) data.set(rgb, (y * width + x) * 4);
  };
  const disc = (p: Point, r: number, rgb: number[]) => fill((x, y) => Math.hypot(x - p[0], y - p[1]) <= r, rgb);
  const bar = (x0: number, y0: number, x1: number, y1: number, rgb: number[]) => fill((x, y) => x >= x0 && x < x1 && y >= y0 && y < y1, rgb);
  disc([80, 80], 3, BLACK); // kivi 0,4 mm
  disc([200, 80], 4.5, BLACK); // iso kivi 0,65 mm
  disc([320, 80], 4, BROWN); // pieni kumpare
  bar(430, 77, 445, 82, BLACK); // jyrkänne 1,1 × 0,35 mm
  // Suljettu käyrä.
  fill((x, y) => Math.abs(Math.hypot(x - 80, y - 220) - 20) <= 1.2, BROWN);
  // Suo: vaakaviivoja.
  for (let k = 0; k < 5; k++) bar(270, 200 + k * 5, 330, 202 + k * 5, BLUE);
  // Polku: katkoviiva.
  for (let k = 0; k < 7; k++) bar(380 + k * 28, 219, 380 + k * 28 + 22, 222, BLACK);
  return c.img;
}

describe('maastokohteiden tunnistus', () => {
  const img = map();
  it('löytää merkit kartalta oikeina tyyppeinä', () => {
    const found = recognizeTerrain(img, MM);
    const at = (p: Point) => found.filter((f) => Math.hypot(f.pos[0] - p[0], f.pos[1] - p[1]) < 8).map((f) => f.type);
    expect(at([80, 80])).toEqual(['kivi']);
    expect(at([200, 80])).toEqual(['iso-kivi']);
    expect(at([320, 80])).toEqual(['pieni-kumpare']);
    expect(at([437, 79])).toEqual(['jyrkanne']);
    expect(at([80, 220])).toEqual(['kumpare']);
    expect(at([300, 211])).toEqual(['suo']);
    // Polun katkot eivät ole jyrkänteitä.
    expect(found.filter((f) => f.type === 'jyrkanne')).toHaveLength(1);
  });

  it('ehdottaa rastille sen keskellä olevan kohteen', () => {
    expect(suggestAt(img, MM, [81, 79])?.type).toBe('kivi');
    expect(suggestAt(img, MM, [82, 222])?.type).toBe('kumpare');
    expect(suggestAt(img, MM, [437, 81])?.type).toBe('jyrkanne');
    expect(suggestAt(img, MM, [270, 211])?.type).toBe('suon-reuna');
    expect(suggestAt(img, MM, [520, 330])).toBeNull();
  });

  it('merkkien koko lasketaan metsä- ja sprinttikartalle erikseen', () => {
    const georef: Georef = { affine: { a: 1, b: 0, c: 500000, d: 0, e: -1, f: 7000000 }, crs: 'EPSG:3067', source: 'testi' };
    const m = { width: 1000, height: 1000, georef };
    expect(symbolMm({ ...emptyProject, mapScale: 10000 }, m)).toBeCloseTo(15, 1);
    expect(symbolMm({ ...emptyProject, mapScale: 15000 }, m)).toBeCloseTo(15, 1);
    expect(symbolMm({ ...emptyProject, mapScale: 4000 }, m)).toBeCloseTo(4, 1);
  });
});

describe('maastonmuoto korkeusmallista', () => {
  it.each([
    ['kumpare', (x: number, y: number) => 100 - (x * x + y * y) / 300],
    ['painanne', (x: number, y: number) => 100 + (x * x + y * y) / 300],
    ['satula', (x: number, y: number) => 100 + (x * x - y * y) / 300],
    ['nena', (x: number, y: number) => 100 - 0.2 * y - (x * x) / 300],
    ['notko', (x: number, y: number) => 100 - 0.2 * y + (x * x) / 300],
    ['rinne', (_x: number, y: number) => 100 - 0.2 * y],
    ['terassi', (_x: number, y: number) => 100 - 0.4 * Math.sign(y) * Math.max(0, Math.abs(y) - 8)],
  ])('%s', (type, h) => {
    expect(classifyLandform(h)?.type).toBe(type);
  });

  it('tasaisesta maastosta ja puuttuvasta aineistosta ei ehdotusta', () => {
    expect(classifyLandform(() => 100)).toBeNull();
    expect(classifyLandform((x) => (x > 0 ? null : 100))).toBeNull();
  });

  it('haetaan kartan kohdistuksella ruuturajankin yli', async () => {
    const g: Georef = { affine: { a: 1, b: 0, c: 499712, d: 0, e: -1, f: 7000064 }, crs: 'EPSG:3067', source: 'testi' };
    const fetcher = vi.fn(async (url: string | URL | Request) => {
      const [e0, e1] = /SUBSET=E\(([-\d.]+),([-\d.]+)\)/.exec(String(url))!.slice(1).map(Number);
      const [n0, n1] = /SUBSET=N\(([-\d.]+),([-\d.]+)\)/.exec(String(url))!.slice(1).map(Number);
      const nc = (e1 - e0) / 2, nr = (n1 - n0) / 2;
      const rows = Array.from({ length: nr }, (_, r) => Array.from({ length: nc }, (_, c) => (100 - ((e0 + 2 * c + 1 - 499712) ** 2 + (n1 - 2 * r - 1 - 7000000) ** 2) / 300).toFixed(3)).join(' '));
      return new Response(`ncols ${nc}\nnrows ${nr}\nxllcorner ${e0}\nyllcorner ${n0}\ncellsize 2\nNODATA_value -9999\n${rows.join('\n')}\n`);
    });
    const r = await landformsAt(g, { a: [0, 64] }, 'avain', fetcher as unknown as typeof fetch);
    expect(r.a?.type).toBe('kumpare');
    expect(fetcher.mock.calls.length).toBeGreaterThan(1);
  });
});

const found = (id: string, pos: Point): TerrainFeature => ({ id, type: 'kivi', pos, conf: 0.9, source: 'paikallinen' });

describe('maastokohteiden muokkaus', () => {
  it('uusi tunnistus säilyttää käsin merkityt', () => {
    const a = addTerrain({ ...emptyProject, terrain: [found('x', [10, 10]), found('y', [50, 50])] }, [100, 100], 'lahde').project;
    const b = updateTerrain(a, 'x', { type: 'iso-kivi' });
    expect(b.terrain![0]).toMatchObject({ type: 'iso-kivi', conf: 1, source: 'kasin' });
    const m = mergeTerrain(b.terrain, [found('n1', [11, 10]), found('n2', [200, 200])], 5);
    expect(m.map((f) => f.type).sort()).toEqual(['iso-kivi', 'kivi', 'lahde']);
    expect(terrainCounts(m)).toHaveLength(3);
  });

  it('ehdotus ei muuta vahvistettua kohdetta, ja tarkistuslista laskee vahvistamattomat', () => {
    let p = addCourse(emptyProject);
    p = setStart(p, [0, 0]).project;
    const a = addControl(p, [100, 0]);
    const b = addControl(a.project, [200, 0], { afterId: a.id });
    p = setFinish(b.project, [300, 0]).project;
    p = setControlFeature(p, a.id, { type: 'notko', conf: 1, source: 'kasin', ok: true });
    p = applySuggestions(p, { [a.id]: { type: 'kivi', conf: 0.9 }, [b.id]: { type: 'kivi', conf: 0.5 } });
    expect(p.controls[a.id].feature?.type).toBe('notko');
    const check = () => reviewChecks(p, activeCourse(p), undefined).find((c) => c.id === 'features')!;
    expect(check()).toMatchObject({ level: 'warn', text: '1/2 rastin kohde on vahvistamatta.' });
    // Epävarmaa ei hyväksytä varmojen mukana.
    expect(confirmFeatures(p, [b.id], 0.6)).toBe(p);
    p = confirmFeatures(p, [b.id]);
    expect(p.controls[b.id].feature).toMatchObject({ type: 'kivi', source: 'paikallinen', ok: true });
    expect(check().level).toBe('ok');
  });

  it('taustatyön tulos ohitetaan, jos kartta on vaihtunut', () => {
    const s = { ...initialState, map: { name: 'k', url: 'blob:a', width: 1, height: 1, bytes: 1, georef: null } } as AppState;
    const apply = (p: typeof emptyProject) => addTerrain(p, [1, 1], 'kivi').project;
    expect(reducer(s, { type: 'applyToMap', url: 'blob:b', apply })).toBe(s);
    expect(reducer(s, { type: 'applyToMap', url: 'blob:a', apply }).project.terrain).toHaveLength(1);
  });

  it('vialliset kohteet jätetään pois tiedostoa luettaessa', () => {
    expect(parseTerrain([found('a', [1, 2]), { id: 'b', type: 'lohikaarme', pos: [1, 1], conf: 1 }, null])).toHaveLength(1);
    expect(parseTerrain('x')).toEqual([]);
  });
});
