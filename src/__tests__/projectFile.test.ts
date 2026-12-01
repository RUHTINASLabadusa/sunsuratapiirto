import { buildProjectFile, checkProjectJson, nameFromFile, readProjectFile } from '../project/file';
import { addControl, emptyProject, setStart } from '../model/project';
import { addRoute } from '../model/routes';
import { initialState, reducer, type AppState } from '../state/store';
import { formatSavedAt } from '../components/MapArea';
import type { LoadedMap } from '../import/loadMap';

const map: LoadedMap = {
  name: 'Testikartta',
  url: 'blob:x',
  width: 200,
  height: 100,
  bytes: 4,
  georef: { affine: { a: 1, b: 0, c: 0, d: 0, e: -1, f: 100 }, crs: 'EPSG:3067', source: 'pgw' },
  mapScale: 10000,
};

describe('projektitiedosto', () => {
  beforeAll(() => {
    if (!URL.createObjectURL) (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => 'blob:uusi';
  });

  it('tallennus ja avaus säilyttävät radat, reitit, kartan ja näkymän', async () => {
    let p = setStart(emptyProject, [10, 10]).project;
    p = addControl(p, [50, 50]).project;
    p = addRoute(p, [[10, 10], [50, 50]], p.activeCourseId, null).project;
    const image = new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });
    const file = await buildProjectFile({ projectName: 'Harjoitus', map, project: p, rotation: 30, mapOpacity: 0.6 }, image);
    const opened = await readProjectFile(file);
    expect(opened.project).toEqual(p);
    expect(opened.rotation).toBe(30);
    expect(opened.mapOpacity).toBe(0.6);
    expect(opened.map.georef).toEqual(map.georef);
    expect(opened.map.mapScale).toBe(10000);
    expect([opened.map.width, opened.map.height]).toEqual([200, 100]);
    expect(opened.map.bytes).toBe(4);
    expect(opened.projectName).toBe('Harjoitus');
  });

  it('väärä tiedosto antaa selkeän virheen', async () => {
    await expect(readProjectFile(new Blob(['ei zip']))).rejects.toThrow('ei ole SunSu');
    expect(() => checkProjectJson({ format: 'muu' })).toThrow();
    expect(nameFromFile('Rata.SUNSU')).toBe('Rata');
  });

  it('avattu projekti korvaa nykyisen ja on tallennettu', () => {
    let s: AppState = { ...initialState, saved: false, past: [emptyProject] };
    const project = setStart(emptyProject, [1, 1]).project;
    s = reducer(s, { type: 'loadProject', opened: { projectName: 'A', map, project, rotation: 370, mapOpacity: 2 } });
    expect(s.project).toBe(project);
    expect(s.saved).toBe(true);
    expect(s.past).toEqual([]);
    expect(s.rotation).toBe(10);
    expect(s.mapOpacity).toBe(1);
    s = reducer(s, { type: 'loadProject', opened: { projectName: 'A', map, project, rotation: 0, mapOpacity: 1 }, saved: false });
    expect(s.saved).toBe(false);
    s = reducer(s, { type: 'markSaved', projectName: 'B' });
    expect([s.saved, s.projectName]).toEqual([true, 'B']);
  });

  it('automaattisen tallennuksen aika', () => {
    const now = new Date(2026, 11, 1, 6, 30);
    expect(formatSavedAt(new Date(2026, 11, 1, 6, 5).toISOString(), now)).toBe('tänään klo 6.05');
    expect(formatSavedAt(new Date(2026, 10, 30, 21, 54).toISOString(), now)).toBe('eilen klo 21.54');
    expect(formatSavedAt(new Date(2026, 10, 28, 9, 0).toISOString(), now)).toBe('28.11. klo 9.00');
  });
});
