import type { Point } from '../geo/affine';
import type { Fork } from '../model/forks';
import { DEFAULT_LEG_GAP_MM, IOF_PURPLE, newId, type Control, type Course, type ProjectData } from '../model/project';
import { compareForkings, forkingsOf, rebuildCourse, rebuildFromTracksWithForkings, rebuildFromTracksWithoutForkings, type GpsTrack, type RebuiltCourse } from './course';
import type { FoundCircle, OverprintResult } from './overprint';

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
 * Viestin osuuden rata juoksijoiden GPS-reiteistä. GPS-sivun hajontakohtia käytetään, jos ne ovat tiedossa
 * ja rata kokoutuu niillä; muuten hajontakohdat päätellään reiteistä ja joukkueiden hajontakoodeista. Hyväksymissäde suhteessa rastiympyrään kokeillaan muutamalla arvolla (GPS-tarkkuus vaihtelee).
 */
function courseFromTracks(r: OverprintResult, tracks: GpsTrack[] | null, forkings: number[][] | null): RebuiltCourse | null {
  if (!tracks?.length) return null;
  const ks = [0.7, 1, 0.5, 1.5];
  if (forkings?.length)
    for (const k of ks) {
      const c = rebuildFromTracksWithForkings(r.nodes, tracks, r.radius * k, forkings);
      if (c) return c;
    }
  // Vanhoista kisoista GPS-sivu ei kerro hajontakohtia; ne päätellään reiteistä ja hajontakoodeista.
  for (const k of ks) {
    const c = rebuildFromTracksWithoutForkings(r.nodes, tracks, r.radius * k);
    if (c) return c;
  }
  return null;
}

/** Ohitusajan mediaani ja niiden reittien osuus, jotka kulkevat kohteen kautta (säteen sisältä). */
function passes(pos: Point, tracks: GpsTrack[], radius: number): { frac: number; time: number } {
  const times: number[] = [];
  for (const t of tracks) {
    let d = Infinity, time = 0;
    for (let k = 0; k + 2 < t.pts.length; k += 3) {
      const dd = Math.hypot(t.pts[k + 1] - pos[0], t.pts[k + 2] - pos[1]);
      if (dd < d) {
        d = dd;
        time = t.pts[k];
      }
    }
    if (d <= radius) times.push(time);
  }
  times.sort((a, b) => a - b);
  return { frac: tracks.length ? times.length / tracks.length : 0, time: times.length ? times[Math.floor(times.length / 2)] : NaN };
}

/**
 * Valitsee lähdön ja maalin ehdokkaista GPS-reittien avulla: lähdön kautta valtaosa juoksijoista kulkee
 * ensimmäisenä, maalin kautta viimeisenä. Palauttaa tuloksen, jossa kohteet ja rastivälit on päivitetty.
 */
export function chooseEndpoints(r: OverprintResult, tracks: GpsTrack[]): OverprintResult {
  const usable = tracks.filter((t) => t.pts.length >= 30);
  if (usable.length < 2) return r;
  const pick = (cands: FoundCircle[], last: boolean) => {
    let best: FoundCircle | null = null, bestT = 0;
    for (const c of cands) {
      const { frac, time } = passes(c.pos, usable, Math.max(c.r, r.radius));
      if (frac < 0.6 || Number.isNaN(time)) continue;
      if (!best || (last ? time > bestT : time < bestT)) {
        best = c;
        bestT = time;
      }
    }
    return best;
  };
  const uniq = (cs: (FoundCircle | null | undefined)[]) => cs.filter((c): c is FoundCircle => !!c).filter((c, i, a) => a.findIndex((o) => Math.hypot(o.pos[0] - c.pos[0], o.pos[1] - c.pos[1]) < 1) === i);
  const start = pick(uniq([r.start, ...(r.startAlternatives ?? [])]), false) ?? r.start;
  const finish = pick(uniq([r.finish, ...(r.finishAlternatives ?? [])]), true) ?? r.finish;
  if (start === r.start && finish === r.finish) return r;
  // Kohteet uudelleen: lähtö, rastit (paitsi lähdön tai maalin kohdalla olevat) ja maali. Rastivälit siirretään uusiin indekseihin.
  const keep = r.nodes.map((n, i) => ({ n, i })).filter(({ n }) => n.kind === 'control').filter(({ n }) => ![start, finish].some((e) => e && Math.hypot(n.pos[0] - e.pos[0], n.pos[1] - e.pos[1]) < e.r * 0.8));
  const nodes: OverprintResult['nodes'] = [];
  const map = new Map<number, number>();
  if (start) nodes.push({ pos: start.pos, kind: 'start' });
  const oldStart = r.nodes.findIndex((n) => n.kind === 'start');
  const oldFinish = r.nodes.findIndex((n) => n.kind === 'finish');
  if (start && start === r.start && oldStart >= 0) map.set(oldStart, 0);
  for (const { n, i } of keep) {
    map.set(i, nodes.length);
    nodes.push(n);
  }
  if (finish) {
    if (finish === r.finish && oldFinish >= 0) map.set(oldFinish, nodes.length);
    nodes.push({ pos: finish.pos, kind: 'finish' });
  }
  const legs = r.legs.filter(([a, b]) => map.has(a) && map.has(b)).map(([a, b]) => [map.get(a)!, map.get(b)!] as [number, number]);
  const controls = keep.map(({ n }) => r.controls.find((c) => c.pos[0] === n.pos[0] && c.pos[1] === n.pos[1])).filter((c): c is FoundCircle => !!c);
  return { ...r, start: start ?? null, finish: finish ?? null, nodes, legs, controls };
}

/**
 * Lisää tunnistetun ratapainatuksen projektiin uutena ratana. Kaikki tunnistetut ympyrät tulevat rasteiksi,
 * myös radan ulkopuolelle jääneet (ne näkyvät Kaikki rastit -näkymässä ja voi lisätä rataan käsin).
 * Rastikoodeja ei lueta kuvasta, joten rastit numeroidaan juoksevasti 31, 32, …
 */
export function applyRecognition(p0: ProjectData, r: OverprintResult, opts: { name?: string; tracks?: GpsTrack[] | null } = {}): RecognitionApplied {
  const relay = p0.relay;
  if (relay && opts.tracks?.length) r = chooseEndpoints(r, opts.tracks);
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
