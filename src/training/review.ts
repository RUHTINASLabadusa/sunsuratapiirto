import { courseControlIds, mapIssueOf, type Course, type ProjectData, type RelayInfo } from '../model/project';
import { controlLabels, courseGraph, forksOf } from '../model/forks';
import { forkingsText } from './openLeg';

/**
 * Opetuskisan osuuden tarkistuslista (versio 3, vaihe 3). Näyttää, mitä tulkinnasta puuttuu tai mikä on
 * epävarmaa, ennen kuin Nico hyväksyy osuuden. Pakolliset kohdat estävät hyväksynnän, varoitukset eivät.
 */
export interface ReviewCheck {
  id: string;
  level: 'ok' | 'warn' | 'error';
  text: string;
}

/** Radan hajontakohdat rastinumeroina hajonnoittain (kuten GPS-sivun FORKINGS), esim. [[1, 2], [4]]. */
export function courseForkings(p: ProjectData, course: Course): number[][] {
  const g = courseGraph(p, course, 'order');
  const out: number[][] = [];
  for (const f of forksOf(course)) {
    const nums = [...new Set(g.nodes.filter((n) => n.seq.forkId === f.id && n.label).map((n) => parseInt(n.label!, 10)))].filter((n) => !Number.isNaN(n));
    if (nums.length) out.push(nums.sort((a, b) => a - b));
  }
  return out.sort((a, b) => a[0] - b[0]);
}

/** Numerot verrataan, jos numero on painettu. Pelkkä kirjain täsmää, kun haara on sama. */
export function sameNumber(label: string, printed: string): boolean {
  const n = parseInt(printed, 10);
  if (!Number.isNaN(n)) return parseInt(label, 10) === n;
  return [...printed].some((ch) => label.replace(/\d/g, '').includes(ch));
}

/** Rastit, joiden karttaan painettu numero ei vastaa järjestystä radalla. Hajontarastilla voi olla pelkkä kirjain. */
export function numberMismatches(p: ProjectData, course: Course): { id: string; label: string; map: string }[] {
  const g = courseGraph(p, course, 'order');
  return courseControlIds(course).flatMap((id) => {
    const c = p.controls[id];
    if (c?.kind !== 'control' || !c.mapNumber) return [];
    const label = controlLabels(p, g, id);
    // Sama rasti voi olla radalla useasti, jolloin yhden numeron osuma riittää.
    return label.split('/').some((l) => sameNumber(l, c.mapNumber!)) ? [] : [{ id, label, map: c.mapNumber }];
  });
}

const fmt = (f: number[][]) => forkingsText(f) || 'ei hajontoja';

export function reviewChecks(p: ProjectData, course: Course | null | undefined, relay: RelayInfo | undefined): ReviewCheck[] {
  if (!course) return [{ id: 'course', level: 'error', text: 'Osuudella ei ole rataa. Tunnista ratapainatus tai piirrä rata.' }];
  const kinds = course.controlIds.map((id) => p.controls[id]?.kind);
  const checks: ReviewCheck[] = [];
  checks.push(
    mapIssueOf(p, course)
      ? { id: 'mapissue', level: 'ok', text: 'Lähtöpaikka ja alkuviitoitus' }
      : { id: 'mapissue', level: 'warn', text: 'Lähtöpaikka puuttuu: lisää alkuviitoitus, jos kartassa on viitoitus lähtöpaikalta K-pisteeseen.' },
  );
  checks.push(kinds.includes('start') ? { id: 'start', level: 'ok', text: 'K-piste (lähtökolmio)' } : { id: 'start', level: 'error', text: 'K-piste (lähtökolmio) puuttuu.' });
  checks.push(kinds.includes('finish') ? { id: 'finish', level: 'ok', text: 'Maali' } : { id: 'finish', level: 'error', text: 'Maali puuttuu.' });
  const nControls = course.controlIds.filter((id) => p.controls[id]?.kind === 'control').length;
  if (nControls === 0) checks.push({ id: 'controls', level: 'error', text: 'Radalla ei ole rasteja.' });

  const found = courseForkings(p, course);
  const expected = relay?.forkings ?? null;
  if (expected && expected.length) {
    checks.push(
      fmt(found) === fmt(expected)
        ? { id: 'forkings', level: 'ok', text: `Hajontakohdat ${fmt(found)} täsmäävät GPS-sivun tietoon` }
        : { id: 'forkings', level: 'warn', text: `Hajontakohdat (${fmt(found)}) poikkeavat GPS-sivun tiedosta (${fmt(expected)}).` },
    );
  } else if (found.length) {
    checks.push({ id: 'forkings', level: 'ok', text: `Hajontakohdat ${fmt(found)} (GPS-sivulla ei hajontatietoa)` });
  }
  const branches = relay?.branches;
  if (branches && branches.length && expected && expected.length === branches.length) {
    const counts = forksOf(course).map((f) => f.branches.length);
    const want = branches.map((b) => b.length);
    if (counts.join('/') !== want.join('/'))
      checks.push({ id: 'branches', level: 'warn', text: `Haaroja hajonnoittain ${counts.join('/') || '0'}, GPS-sivun hajontakoodeissa ${want.join('/')}.` });
  }

  const ids = courseControlIds(course).filter((id) => p.controls[id]?.kind === 'control');
  const open = ids.filter((id) => !p.controls[id].feature?.ok).length;
  if (ids.length)
    checks.push(
      open
        ? { id: 'features', level: 'warn', text: `${open}/${ids.length} rastin kohde on vahvistamatta.` }
        : { id: 'features', level: 'ok', text: 'Kaikkien rastien kohteet on vahvistettu' },
    );

  const read = ids.filter((id) => p.controls[id].mapNumber);
  if (read.length) {
    const wrong = numberMismatches(p, course);
    checks.push(
      wrong.length
        ? { id: 'numbers', level: 'warn', text: `Kartan rastinumero poikkeaa radasta: ${wrong.slice(0, 6).map((w) => `${w.label} (kartalla ${w.map})`).join(', ')}${wrong.length > 6 ? ` ja ${wrong.length - 6} muuta` : ''}.` }
        : { id: 'numbers', level: 'ok', text: `Kartan rastinumerot täsmäävät rataan (luettu ${read.length}/${ids.length})` },
    );
  }

  const onCourse = new Set(p.courses.flatMap(courseControlIds));
  const loose = Object.values(p.controls).filter((c) => !onCourse.has(c.id)).length;
  if (loose) checks.push({ id: 'loose', level: 'warn', text: `${loose} rastia ei ole millään radalla; ne jäävät pois tarkistetusta tulkinnasta.` });
  if (p.courses.length > 1) checks.push({ id: 'courses', level: 'warn', text: `Projektissa on ${p.courses.length} rataa; hyväksyntä tallentaa valitun radan (${course.name}).` });
  return checks;
}

export const canApproveLeg = (checks: ReviewCheck[]) => !checks.some((c) => c.level === 'error');
