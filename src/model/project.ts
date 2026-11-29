import type { Point } from '../geo/affine';

/**
 * Projektin tietomalli. Kaikki sijainnit ovat karttakuvan pikseleinä (origo vasen yläkulma, y alaspäin),
 * joten kohdistus muuttaa ne tarvittaessa maastokoordinaateiksi. Sama malli palvelee myöhemmin
 * tallennusta, IOF XML -vientiä ja automaattista ratojen luontia.
 */
export type ControlKind = 'start' | 'control' | 'finish';

export interface Control {
  id: string;
  kind: ControlKind;
  pos: Point;
  /** Rastikoodi (31, 32…); lähdöllä ja maalilla S1/F1. */
  code: string;
}

export interface LegStyle {
  /** Kulmapisteet lähtörastista kohderastiin päin. */
  bends: Point[];
}

export interface Course {
  id: string;
  name: string;
  /** Rastit järjestyksessä: lähtö, rastit, maali. */
  controlIds: string[];
  color: string;
  /** Viivan paksuus paperimillimetreinä (IOF 0,35 mm). */
  lineWidthMm: number;
  visible: boolean;
  /** Tyhjä väli rastiväliviivan päiden ja symbolin reunan välissä, paperimillimetreinä. */
  legGapMm?: number;
  /** Rastivälikohtaiset tiedot, avain `${from}>${to}`. */
  legs: Record<string, LegStyle>;
}

export interface ProjectData {
  controls: Record<string, Control>;
  courses: Course[];
  activeCourseId: string | null;
  /** Kartan mittakaava (esim. 10 000), symbolien koon laskemiseen. */
  mapScale: number;
  /** Ratasymbolien koon kerroin, 1 = IOF. */
  symbolScale: number;
  /** Kaikki rastit -näkymä: näytetään kaikki rastit ilman ratoja. */
  showAll?: boolean;
}

export const IOF_PURPLE = '#A62C91';

export const emptyProject: ProjectData = {
  controls: {},
  courses: [],
  activeCourseId: null,
  mapScale: 10000,
  symbolScale: 1,
  showAll: false,
};

export const DEFAULT_LEG_GAP_MM = 0.5;

export const legKey = (from: string, to: string) => `${from}>${to}`;

let counter = 0;
export function newId(prefix: string): string {
  counter += 1;
  return `${prefix}${Date.now().toString(36)}${counter.toString(36)}`;
}

export function activeCourse(p: ProjectData): Course | undefined {
  return p.courses.find((c) => c.id === p.activeCourseId);
}

function nextCode(p: ProjectData, kind: ControlKind): string {
  const used = new Set(Object.values(p.controls).map((c) => c.code));
  if (kind === 'start' || kind === 'finish') {
    const prefix = kind === 'start' ? 'S' : 'F';
    for (let i = 1; ; i++) if (!used.has(`${prefix}${i}`)) return `${prefix}${i}`;
  }
  for (let i = 31; ; i++) if (!used.has(String(i))) return String(i);
}

export function addCourse(p: ProjectData, name?: string): ProjectData {
  const id = newId('r');
  const course: Course = {
    id,
    name: name ?? `Rata ${p.courses.length + 1}`,
    controlIds: [],
    color: IOF_PURPLE,
    lineWidthMm: 0.35,
    visible: true,
    legGapMm: DEFAULT_LEG_GAP_MM,
    legs: {},
  };
  return { ...p, courses: [...p.courses, course], activeCourseId: id, showAll: false };
}

function ensureCourse(p: ProjectData): ProjectData {
  return activeCourse(p) ? p : addCourse(p);
}

function updateCourse(p: ProjectData, id: string, f: (c: Course) => Course): ProjectData {
  return { ...p, courses: p.courses.map((c) => (c.id === id ? f(c) : c)) };
}

function isUsed(p: ProjectData, controlId: string): boolean {
  return p.courses.some((c) => c.controlIds.includes(controlId));
}

/** Poistaa rastit, joita mikään rata ei enää käytä. */
function prune(p: ProjectData, ids: string[]): ProjectData {
  const unused = ids.filter((id) => !isUsed(p, id));
  if (unused.length === 0) return p;
  const controls = { ...p.controls };
  for (const id of unused) delete controls[id];
  return { ...p, controls };
}

/** Asettaa radan lähdön (korvaa vanhan). */
export function setStart(p0: ProjectData, pos: Point, existingId?: string): { project: ProjectData; id: string } {
  let p = ensureCourse(p0);
  const course = activeCourse(p)!;
  const id = existingId ?? newId('c');
  if (!existingId) p = { ...p, controls: { ...p.controls, [id]: { id, kind: 'start', pos, code: nextCode(p, 'start') } } };
  const old = course.controlIds[0] && p.controls[course.controlIds[0]]?.kind === 'start' ? course.controlIds[0] : null;
  p = updateCourse(p, course.id, (c) => ({ ...c, controlIds: [id, ...c.controlIds.filter((x) => x !== old)] }));
  return { project: old ? prune(p, [old]) : p, id };
}

/** Asettaa radan maalin (korvaa vanhan). */
export function setFinish(p0: ProjectData, pos: Point, existingId?: string): { project: ProjectData; id: string } {
  let p = ensureCourse(p0);
  const course = activeCourse(p)!;
  const id = existingId ?? newId('c');
  if (!existingId) p = { ...p, controls: { ...p.controls, [id]: { id, kind: 'finish', pos, code: nextCode(p, 'finish') } } };
  const lastId = course.controlIds[course.controlIds.length - 1];
  const old = lastId && p.controls[lastId]?.kind === 'finish' ? lastId : null;
  p = updateCourse(p, course.id, (c) => ({ ...c, controlIds: [...c.controlIds.filter((x) => x !== old), id] }));
  return { project: old ? prune(p, [old]) : p, id };
}

/**
 * Lisää rastin radalle. Jos afterId on annettu (valittu rasti), uusi rasti tulee sen jälkeen,
 * muuten viimeiseksi ennen maalia. existingId käyttää toisen radan rastia uudelleen.
 */
export function addControl(
  p0: ProjectData,
  pos: Point,
  opts: { afterId?: string | null; existingId?: string } = {},
): { project: ProjectData; id: string } {
  let p = ensureCourse(p0);
  const course = activeCourse(p)!;
  const id = opts.existingId ?? newId('c');
  if (!opts.existingId) p = { ...p, controls: { ...p.controls, [id]: { id, kind: 'control', pos, code: nextCode(p, 'control') } } };
  p = updateCourse(p, course.id, (c) => {
    const ids = [...c.controlIds];
    let at: number;
    const after = opts.afterId ? ids.indexOf(opts.afterId) : -1;
    if (after >= 0 && p.controls[ids[after]]?.kind !== 'finish') at = after + 1;
    else at = ids.length > 0 && p.controls[ids[ids.length - 1]]?.kind === 'finish' ? ids.length - 1 : ids.length;
    ids.splice(at, 0, id);
    return { ...c, controlIds: ids };
  });
  return { project: p, id };
}

export function moveControl(p: ProjectData, id: string, pos: Point): ProjectData {
  const c = p.controls[id];
  if (!c) return p;
  return { ...p, controls: { ...p.controls, [id]: { ...c, pos } } };
}

export function setControlCode(p: ProjectData, id: string, code: string): ProjectData {
  const c = p.controls[id];
  if (!c) return p;
  return { ...p, controls: { ...p.controls, [id]: { ...c, code } } };
}

/** Poistaa rastin aktiiviselta radalta (ja kokonaan, jos mikään rata ei käytä sitä). */
export function removeFromCourse(p: ProjectData, id: string): ProjectData {
  const course = activeCourse(p);
  if (!course) return p;
  const q = updateCourse(p, course.id, (c) => ({ ...c, controlIds: c.controlIds.filter((x) => x !== id) }));
  return prune(q, [id]);
}

export function setLegBends(p: ProjectData, courseId: string, key: string, bends: Point[]): ProjectData {
  return updateCourse(p, courseId, (c) => {
    const legs = { ...c.legs };
    if (bends.length === 0) delete legs[key];
    else legs[key] = { ...legs[key], bends };
    return { ...c, legs };
  });
}

/** Lisää radattoman rastin (Kaikki rastit -näkymä). */
export function addFreeControl(p: ProjectData, pos: Point, kind: ControlKind): { project: ProjectData; id: string } {
  const id = newId('c');
  return { project: { ...p, controls: { ...p.controls, [id]: { id, kind, pos, code: nextCode(p, kind) } } }, id };
}

/** Poistaa rastin kokonaan kaikilta radoilta. */
export function deleteControl(p: ProjectData, id: string): ProjectData {
  if (!p.controls[id]) return p;
  const controls = { ...p.controls };
  delete controls[id];
  const courses = p.courses.map((c) => {
    if (!c.controlIds.includes(id)) return c;
    const legs = Object.fromEntries(Object.entries(c.legs).filter(([k]) => !k.split('>').includes(id)));
    return { ...c, controlIds: c.controlIds.filter((x) => x !== id), legs };
  });
  return { ...p, controls, courses };
}

/** Vaihtaa aktiivisen radan (ja poistuu Kaikki rastit -näkymästä). */
export function selectCourse(p: ProjectData, id: string): ProjectData {
  return { ...p, activeCourseId: id, showAll: false };
}

export function updateCourseProps(p: ProjectData, id: string, patch: Partial<Pick<Course, 'name' | 'color' | 'lineWidthMm' | 'visible' | 'legGapMm'>>): ProjectData {
  return updateCourse(p, id, (c) => ({ ...c, ...patch }));
}

export function removeCourse(p: ProjectData, id: string): ProjectData {
  const course = p.courses.find((c) => c.id === id);
  if (!course) return p;
  const courses = p.courses.filter((c) => c.id !== id);
  const q = { ...p, courses, activeCourseId: p.activeCourseId === id ? (courses[0]?.id ?? null) : p.activeCourseId };
  return prune(q, course.controlIds);
}

/** Rastin järjestysnumero radalla (1, 2…); lähdöllä ja maalilla null. */
export function controlNumber(p: ProjectData, course: Course, index: number): number | null {
  const c = p.controls[course.controlIds[index]];
  if (!c || c.kind !== 'control') return null;
  return course.controlIds.slice(0, index + 1).filter((id) => p.controls[id]?.kind === 'control').length;
}
