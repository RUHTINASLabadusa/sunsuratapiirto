import type { Action, AppState } from './store';
import type { LoadedMap } from '../import/loadMap';
import { applyCourseFile, isCourseFile, makePlacement, parseCourseFile, type ApplyResult, type CourseFile } from '../import/courses';
import { formatNumber } from '../format';
import type { ProjectData } from '../model/project';

export { isCourseFile };

const FORMAT_NAME: Record<CourseFile['format'], string> = { ppen: 'Purple Pen', iof3: 'IOF XML 3.0', iof2: 'IOF XML 2.0' };

export interface CourseImport {
  project: ProjectData;
  text: string;
  error: boolean;
}

const baseName = (n: string) => n.normalize('NFC').toLowerCase().replace(/^.*[\\/]/, '').replace(/\.[a-z0-9]+$/, '').replace(/_kartta$/, '').replace(/[_\s]+/g, ' ').trim();

/** Lukee ratatiedostot ja lisää niiden radat projektiin. */
export async function addCourseFiles(project: ProjectData, map: LoadedMap, files: File[]): Promise<CourseImport | null> {
  const list = files.filter(isCourseFile);
  if (list.length === 0) return null;
  let p = project;
  let courses = 0;
  let controls = 0;
  let outside = 0;
  let inexact = false;
  let otherMap: string | null = null;
  const formats = new Set<string>();
  const skipped = new Set<string>();
  const failed: string[] = [];
  const unplaced: string[] = [];
  for (const f of list) {
    let file: CourseFile;
    try {
      file = parseCourseFile(await f.text());
    } catch (e) {
      failed.push(`${f.name} (${(e as Error).message})`);
      continue;
    }
    const place = makePlacement(map, file);
    const r: ApplyResult = applyCourseFile(p, file, place, map);
    p = r.project;
    courses += r.courseIds.length;
    controls += r.controls;
    outside += r.outside;
    unplaced.push(...r.unplaced);
    if (!place.exact) inexact = true;
    else if (map.pdf && file.mapFile && baseName(file.mapFile) !== baseName(map.name)) otherMap = file.mapFile;
    formats.add(FORMAT_NAME[file.format]);
    file.skipped.forEach((s) => skipped.add(s));
  }
  if (courses === 0) {
    return { project, text: failed.length ? `Ratoja ei voitu tuoda: ${failed.join(', ')}` : 'Tiedostossa ei ollut ratoja.', error: true };
  }
  const parts = [`Tuotiin ${formatNumber(courses)} ${courses === 1 ? 'rata' : 'rataa'} ja ${formatNumber(controls)} rastia (${[...formats].join(', ')}).`];
  if (skipped.size) parts.push(`Ei tuotu: ${[...skipped].join(', ')}.`);
  if (inexact) parts.push('Rastien paikat on arvioitu, koska kartta ei ole ratatiedoston PDF-kartta eikä rasteilla ollut koordinaatteja. Tarkista sijainnit.');
  if (otherMap) parts.push(`Radat on piirretty karttaan ${otherMap}. Jos kartta on eri, tarkista sijainnit.`);
  if (outside) parts.push(`${formatNumber(outside)} rastia osui kartan ulkopuolelle.`);
  if (unplaced.length) parts.push(`Sijainti puuttui: ${unplaced.join(', ')}.`);
  if (failed.length) parts.push(`Ei voitu lukea: ${failed.join(', ')}.`);
  return { project: p, text: parts.join(' '), error: inexact || outside > 0 || failed.length > 0 };
}

/** Tuo ratatiedostot avoimelle kartalle. */
export async function importCourseFiles(state: AppState, dispatch: (a: Action) => void, files: File[]) {
  if (!state.map) return;
  const r = await addCourseFiles(state.project, state.map, files);
  if (!r) return;
  if (r.project !== state.project) {
    dispatch({ type: 'setMode', mode: 'rata' });
    dispatch({ type: 'edit', project: r.project, selection: null });
  }
  dispatch({ type: 'notify', text: r.text, error: r.error });
}
