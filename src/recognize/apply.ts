import type { Point } from '../geo/affine';
import type { Fork } from '../model/forks';
import { DEFAULT_LEG_GAP_MM, IOF_PURPLE, newId, type Control, type Course, type ProjectData } from '../model/project';
import { compareForkings, forkingsOf, rebuildCourse, rebuildFromTracksWithForkings, type GpsTrack, type RebuiltCourse } from './course';
import type { OverprintResult } from './overprint';

export interface RecognitionApplied {
  project: ProjectData;
  courseId: string | null;
  /** Lyhyt yhteenveto käyttäjälle. */
  text: string;
  warnings: string[];
  rebuilt: RebuiltCourse;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Viestin osuuden rata juoksijoiden GPS-reiteistä, kun ne ja GPS-sivun hajontakohdat ovat tiedossa.
 * Hyväksymissäde suhteessa rastiympyrään kokeillaan muutamalla arvolla (GPS-tarkkuus vaihtelee).
 */
function courseFromTracks(r: OverprintResult, tracks: GpsTrack[] | null, forkings: number[][] | null): RebuiltCourse | null {
  if (!tracks?.length || !forkings?.length) return null;
  for (const k of [0.7, 1, 0.5, 1.5]) {
    const c = rebuildFromTracksWithForkings(r.nodes, tracks, r.radius * k, forkings);
    if (c) return c;
  }
  return null;
}

/**
 * Lisää tunnistetun ratapainatuksen projektiin uutena ratana. Kaikki tunnistetut ympyrät tulevat rasteiksi,
 * myös radan ulkopuolelle jääneet (ne näkyvät Kaikki rastit -näkymässä ja voi lisätä rataan käsin).
 * Rastikoodeja ei lueta kuvasta, joten rastit numeroidaan juoksevasti 31, 32, …
 */
export function applyRecognition(p0: ProjectData, r: OverprintResult, opts: { name?: string; tracks?: GpsTrack[] | null } = {}): RecognitionApplied {
  const relay = p0.relay;
  const fromTracks = relay ? courseFromTracks(r, opts.tracks ?? null, relay.forkings) : null;
  const rebuilt = fromTracks ?? rebuildCourse(r.nodes, r.legs, { forks: !!relay });
  const warnings = [...rebuilt.warnings];
  if (relay) {
    const w = compareForkings(forkingsOf(rebuilt), relay.forkings);
    if (w) warnings.push(w);
    if (!fromTracks && relay.forkings?.length)
      warnings.push(opts.tracks?.length ? 'GPS-reiteistä ei saatu koottua hajontoja, joten rata koottiin kartan viivoista.' : 'Osuudelle ei ole GPS-reittejä, joten hajonnat koottiin kartan viivoista. Lataa kisa uudelleen latausskillillä, niin reitit tulevat mukaan.');
  }

  const controls: Record<string, Control> = { ...p0.controls };
  const used = new Set(Object.values(controls).map((c) => c.code));
  let nextCode = 31;
  const code = (kind: Control['kind']) => {
    const prefix = kind === 'start' ? 'S' : kind === 'finish' ? 'F' : '';
    for (let i = kind === 'control' ? nextCode : 1; ; i++) {
      const c = `${prefix}${i}`;
      if (used.has(c)) continue;
      used.add(c);
      if (kind === 'control') nextCode = i + 1;
      return c;
    }
  };
  // Koodit radan järjestyksessä, jotta ne ovat luettavia; radan ulkopuoliset ympyrät viimeisinä.
  const order = [...rebuilt.main, ...rebuilt.forks.flatMap((f) => f.branches.flat()), ...r.nodes.map((_, i) => i)];
  const idOf = new Map<number, string>();
  for (const i of order) {
    if (idOf.has(i)) continue;
    const n = r.nodes[i];
    const id = newId('c');
    controls[id] = { id, kind: n.kind, pos: [n.pos[0], n.pos[1]] as Point, code: code(n.kind) };
    idOf.set(i, id);
  }

  let course: Course | null = null;
  if (rebuilt.main.length >= 2) {
    let li = 0;
    const forks: Fork[] = rebuilt.forks.map((f) => ({
      id: newId('f'),
      fromId: idOf.get(f.from)!,
      branches: f.branches.map((b, k) => ({ id: newId('h'), letter: f.letters?.[k] ?? LETTERS[li++] ?? '?', controlIds: b.map((i) => idOf.get(i)!) })),
    }));
    course = {
      id: newId('r'),
      name: opts.name ?? (relay ? `${relay.series} ${relay.leg}. osuus (tunnistettu)` : 'Tunnistettu rata'),
      controlIds: rebuilt.main.map((i) => idOf.get(i)!),
      color: IOF_PURPLE,
      lineWidthMm: 0.35,
      visible: true,
      legGapMm: DEFAULT_LEG_GAP_MM,
      legs: {},
    };
    if (forks.length) course.forks = forks;
  }

  const project: ProjectData = {
    ...p0,
    controls,
    courses: course ? [...p0.courses.map((c) => ({ ...c, visible: false })), course] : p0.courses,
    activeCourseId: course?.id ?? p0.activeCourseId,
    showAll: course ? false : p0.showAll,
    forbidden: r.forbidden.length ? [...(p0.forbidden ?? []), ...r.forbidden] : p0.forbidden,
  };

  const nControls = r.nodes.filter((n) => n.kind === 'control').length;
  const branches = rebuilt.forks.reduce((a, f) => a + f.branches.length, 0);
  const parts = [`Tunnistettiin ${nControls} rastia, ${r.start ? 'lähtö' : 'ei lähtöä'}, ${r.finish ? 'maali' : 'ei maalia'} ja ${r.legs.length} rastiväliä.`];
  if (rebuilt.forks.length) parts.push(`Hajontoja ${rebuilt.forks.length} (${branches} haaraa${fromTracks ? ', koottu GPS-reiteistä' : ''}).`);
  if (r.forbidden.length) parts.push(`Kiellettyjä alueita ${r.forbidden.length}.`);
  return { project, courseId: course?.id ?? null, text: parts.join(' '), warnings, rebuilt };
}
