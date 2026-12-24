import type { Point } from '../geo/affine';
import { MAIN, dropOrphanForks, forksOf, insertIntoSeq, removeEverywhere, type Fork, type SeqRef } from './forks';

/**
 * Projektin tietomalli. Kaikki sijainnit ovat karttakuvan pikseleinä (origo vasen yläkulma, y alaspäin),
 * joten kohdistus muuttaa ne tarvittaessa maastokoordinaateiksi. Sama malli palvelee myöhemmin
 * tallennusta, IOF XML -vientiä ja automaattista ratojen luontia.
 */
export type ControlKind = 'mapissue' | 'start' | 'control' | 'finish';

export interface Control {
  id: string;
  kind: ControlKind;
  pos: Point;
  /** Rastikoodi (31, 32…); lähdöllä ja maalilla S1/F1, lähtöpaikalla LP1. */
  code: string;
  /** Ympyrän katkot [alku, loppu] asteina pohjoisesta myötäpäivään (ks. model/gaps). */
  gaps?: [number, number][];
  /** Rastin kohde: ehdotus tai käyttäjän vahvistama (ks. model/terrain). */
  feature?: import('./terrain').ControlFeature;
  /** Karttaan painettu rastinumero tai hajontakirjain, jos se on luettu kuvasta (esim. "14" tai "J"). */
  mapNumber?: string;
}

/** Rastivälin viitoitus: koko väli, alkuosa (flagAt asti) tai loppuosa (flagAt-kohdasta). */
export type Flagging = 'all' | 'begin' | 'end';

export interface LegStyle {
  /** Kulmapisteet lähtörastista kohderastiin päin. */
  bends: Point[];
  /** Viitoitus katkoviivana (IOF viitoitettu reitti). Alkuviitoitus (lähtöpaikka → lähtö) on aina viitoitettu. */
  flagging?: Flagging;
  /** Osittaisen viitoituksen raja: piste rastivälin viivalla (kuvapikseleinä). */
  flagAt?: Point;
}

export interface Course {
  id: string;
  name: string;
  /** Rastit järjestyksessä: (lähtöpaikka), lähtö, rastit, maali. */
  controlIds: string[];
  color: string;
  /** Viivan paksuus paperimillimetreinä (IOF 0,35 mm). */
  lineWidthMm: number;
  visible: boolean;
  /** Tyhjä väli rastiväliviivan päiden ja symbolin reunan välissä, paperimillimetreinä. */
  legGapMm?: number;
  /** Hajonnat (haarautumisrasti ja haarat). */
  forks?: Fork[];
  /** Rastinumeron korkeus paperimillimetreinä (IOF 4 mm). */
  numberSizeMm?: number;
  /** Käsin siirrettyjen numeroiden paikat rastin keskipisteestä (kuvapikseleinä), avaimena esiintymän tunniste. */
  numberOffsets?: Record<string, Point>;
  /** Rastinumerot piilotettu kartalta. */
  hideNumbers?: boolean;
  /** Rastien tunnisteet: järjestysnumero (1, 2A…) tai rastikoodi. */
  numbering?: 'order' | 'code';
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
  /** Mallireitinvalinnat. */
  routes?: import('./routes').Route[];
  /** Teksti-, nuoli- ja korostusmerkinnät. */
  markups?: import('./markups').Markup[];
  /** GPX-reitit. */
  tracks?: import('./tracks').Track[];
  /** Kaikki rastit -näkymä: näytetään kaikki rastit ilman ratoja. */
  showAll?: boolean;
  /** Ratapainatuksen sekoitus: peittävä (normal) tai multiply, kuten Purple Penin ylipainatusefekti. */
  overprint?: OverprintMode;
  /** Ratapainatuksen peittävyys 0–1 (oletus 1). */
  courseOpacity?: number;
  /** Viestikisan osuus, jos projekti on opetuskisan osuus tai generoinnin pohja (versio 3). */
  relay?: RelayInfo;
  /** Kielletyt alueet monikulmioina kuvapikseleinä (tunnistettu kuvasta tai piirretty). */
  forbidden?: Point[][];
  /** Kartan maastokohteet (tunnistetut ja käsin merkityt). */
  terrain?: import('./terrain').TerrainFeature[];
}

/** Projektin yhteys opetuskisaan: mikä kisa ja osuus kartta on, ja GPS-seurannan hajontatiedot. */
export interface RelayInfo {
  raceId: string;
  /** Osuuden tunniste kisassa (esim. "jukola-1"), jolla GPS-reitit haetaan kirjastosta. */
  legId?: string;
  raceName: string;
  series: string;
  leg: number;
  eventId?: string;
  /** Hajontakohdat rastinumeroina (GPS:n FORKINGS). */
  forkings: number[][] | null;
  /** Haarat hajontakohdittain. */
  branches: string[][] | null;
}

export type OverprintMode = 'normal' | 'multiply';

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
  if (kind !== 'control') {
    const prefix = kind === 'start' ? 'S' : kind === 'finish' ? 'F' : 'LP';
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

/** Kaikki radan rastit päälinjalta ja hajonnoista. */
export function courseControlIds(c: Course): string[] {
  return [...new Set([...c.controlIds, ...(c.forks ?? []).flatMap((f) => f.branches.flatMap((b) => b.controlIds))])];
}

function isUsed(p: ProjectData, controlId: string): boolean {
  return p.courses.some((c) => courseControlIds(c).includes(controlId));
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
  const old = course.controlIds.find((x) => p.controls[x]?.kind === 'start') ?? null;
  p = updateCourse(p, course.id, (c) => {
    const rest = c.controlIds.filter((x) => x !== old && x !== id);
    // Lähtö tulee lähtöpaikan (alkuviitoituksen alun) jälkeen.
    const head = rest[0] && p.controls[rest[0]]?.kind === 'mapissue' ? 1 : 0;
    return { ...c, controlIds: [...rest.slice(0, head), id, ...rest.slice(head)] };
  });
  p = inheritMapIssue(p, course.id);
  return { project: old && old !== id ? prune(p, [old]) : p, id };
}

const startIdOf = (p: ProjectData, c: Course) => c.controlIds.find((x) => p.controls[x]?.kind === 'start') ?? null;

/** Jos radalla ei ole alkuviitoitusta, mutta toisella saman lähdön radalla on, käytetään samaa (myös kulmapisteet). */
function inheritMapIssue(p: ProjectData, courseId: string): ProjectData {
  const c = p.courses.find((x) => x.id === courseId);
  if (!c || mapIssueOf(p, c)) return p;
  const s = startIdOf(p, c);
  if (!s) return p;
  const src = p.courses.find((o) => o.id !== courseId && startIdOf(p, o) === s && mapIssueOf(p, o));
  if (!src) return p;
  const m = mapIssueOf(p, src)!;
  const key = legKey(m, s);
  const style = src.legs[key];
  return updateCourse(p, courseId, (x) => ({ ...x, controlIds: [m, ...x.controlIds], legs: style ? { ...x.legs, [key]: style } : x.legs }));
}

/** Radan lähtöpaikka (alkuviitoituksen alku), jos sellainen on. */
export function mapIssueOf(p: ProjectData, course: Course): string | null {
  const id = course.controlIds[0];
  return id && p.controls[id]?.kind === 'mapissue' ? id : null;
}

/**
 * Asettaa aktiivisen radan lähtöpaikan, josta alkuviitoitus kulkee lähtökolmioon (korvaa vanhan).
 * existingId käyttää toisen radan lähtöpaikkaa uudelleen.
 */
export function setMapIssue(p0: ProjectData, pos: Point, existingId?: string): { project: ProjectData; id: string } {
  let p = ensureCourse(p0);
  const course = activeCourse(p)!;
  const id = existingId ?? newId('c');
  if (!existingId) p = { ...p, controls: { ...p.controls, [id]: { id, kind: 'mapissue', pos, code: nextCode(p, 'mapissue') } } };
  const old = mapIssueOf(p, course);
  // Sama alkuviitoitus kaikille radoille, joilla on sama lähtö (ja joilla ei ole omaa, eri lähtöpaikkaa).
  const start = startIdOf(p, course);
  const targets = p.courses.filter((c) => c.id === course.id || (start && startIdOf(p, c) === start && [null, old].includes(mapIssueOf(p, c))));
  for (const t of targets) {
    p = updateCourse(p, t.id, (c) => {
      const legs = { ...c.legs };
      if (old && start && old !== id) delete legs[legKey(old, start)];
      return { ...c, controlIds: [id, ...c.controlIds.filter((x) => x !== old && x !== id)], legs };
    });
  }
  if (existingId && start) {
    // Uudelleenkäytetyn lähtöpaikan kulmapisteet toiselta radalta.
    const src = p.courses.find((c) => c.legs[legKey(id, start)]);
    if (src) for (const t of targets) p = updateCourse(p, t.id, (c) => ({ ...c, legs: { ...c.legs, [legKey(id, start)]: c.legs[legKey(id, start)] ?? src.legs[legKey(id, start)] } }));
  }
  return { project: old && old !== id ? prune(p, [old]) : p, id };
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
  opts: { afterId?: string | null; existingId?: string; target?: SeqRef | null } = {},
): { project: ProjectData; id: string } {
  let p = ensureCourse(p0);
  const course = activeCourse(p)!;
  const id = opts.existingId ?? newId('c');
  if (!opts.existingId) p = { ...p, controls: { ...p.controls, [id]: { id, kind: 'control', pos, code: nextCode(p, 'control') } } };
  // Haara, johon piirretään; jos sitä ei enää ole, piirretään päälinjalle.
  const target = opts.target?.branchId && forksOf(course).some((f) => f.branches.some((b) => b.id === opts.target!.branchId)) ? opts.target : MAIN;
  p = insertIntoSeq(p, course.id, target, id, opts.afterId ?? null);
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
  const before = courseControlIds(course);
  let q = updateCourse(p, course.id, (c) => removeEverywhere(c, id));
  q = dropOrphanForks(q, course.id);
  // Poistetun hajonnan haarojen rastit karsitaan, jos niitä ei käytetä muualla.
  return prune(q, before);
}

function setLegStyle(p: ProjectData, courseId: string, key: string, patch: Partial<LegStyle>): ProjectData {
  // Alkuviitoitus on yhteinen kaikille radoille, joilla on sama lähtöpaikka ja lähtö.
  const [fromId, toId] = key.split('>');
  if (p.controls[fromId]?.kind === 'mapissue') {
    for (const c of p.courses) if (c.id !== courseId && c.controlIds[0] === fromId && c.controlIds.includes(toId)) p = setOneLegStyle(p, c.id, key, patch);
  }
  return setOneLegStyle(p, courseId, key, patch);
}

function setOneLegStyle(p: ProjectData, courseId: string, key: string, patch: Partial<LegStyle>): ProjectData {
  return updateCourse(p, courseId, (c) => {
    const legs = { ...c.legs };
    const next: LegStyle = { ...(legs[key] ?? { bends: [] }), ...patch };
    if (!next.flagging) {
      delete next.flagging;
      delete next.flagAt;
    }
    if (next.bends.length === 0 && !next.flagging) delete legs[key];
    else legs[key] = next;
    return { ...c, legs };
  });
}

export function setLegBends(p: ProjectData, courseId: string, key: string, bends: Point[]): ProjectData {
  return setLegStyle(p, courseId, key, { bends });
}

/** Asettaa rastivälin viitoituksen (null poistaa). Osittaisen viitoituksen raja on oletuksena välin puolivälissä. */
export function setLegFlagging(p: ProjectData, courseId: string, key: string, flagging: Flagging | null, flagAt?: Point): ProjectData {
  return setLegStyle(p, courseId, key, { flagging: flagging ?? undefined, flagAt: flagging && flagging !== 'all' ? flagAt : undefined });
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
  let q: ProjectData = { ...p, controls };
  for (const c of p.courses) {
    if (!courseControlIds(c).includes(id)) continue;
    const legs = Object.fromEntries(Object.entries(c.legs).filter(([k]) => !k.split('>').includes(id)));
    q = updateCourse(q, c.id, (x) => ({ ...removeEverywhere(x, id), legs }));
    q = dropOrphanForks(q, c.id);
  }
  return q;
}

/** Vaihtaa aktiivisen radan (ja poistuu Kaikki rastit -näkymästä). */
export function selectCourse(p: ProjectData, id: string): ProjectData {
  return { ...p, activeCourseId: id, showAll: false };
}

/** Siirtää rastinumeron (offset null palauttaa automaattisen paikan). */
export function setNumberOffset(p: ProjectData, courseId: string, key: string, offset: Point | null): ProjectData {
  return updateCourse(p, courseId, (c) => {
    const numberOffsets = { ...(c.numberOffsets ?? {}) };
    if (offset) numberOffsets[key] = offset;
    else delete numberOffsets[key];
    return { ...c, numberOffsets };
  });
}

/** Palauttaa rastin kaikkien numeroiden automaattisen paikan. */
export function resetNumberOffsets(p: ProjectData, courseId: string, controlId: string): ProjectData {
  return updateCourse(p, courseId, (c) => ({
    ...c,
    numberOffsets: Object.fromEntries(Object.entries(c.numberOffsets ?? {}).filter(([k]) => !k.startsWith(`${controlId}|`))),
  }));
}

export function updateCourseProps(p: ProjectData, id: string, patch: Partial<Pick<Course, 'name' | 'color' | 'lineWidthMm' | 'visible' | 'legGapMm' | 'numbering' | 'numberSizeMm' | 'hideNumbers'>>): ProjectData {
  return updateCourse(p, id, (c) => ({ ...c, ...patch }));
}

export function removeCourse(p: ProjectData, id: string): ProjectData {
  const course = p.courses.find((c) => c.id === id);
  if (!course) return p;
  const courses = p.courses.filter((c) => c.id !== id);
  const q = { ...p, courses, activeCourseId: p.activeCourseId === id ? (courses[0]?.id ?? null) : p.activeCourseId };
  return prune(q, courseControlIds(course));
}

/** Rastivälin viitoitus; alkuviitoitus (lähtöpaikasta alkava väli) on aina koko matkalta viitoitettu. */
export function legFlagging(p: ProjectData, course: Course, key: string): { flagging: Flagging | null; flagAt?: Point } {
  const [fromId] = key.split('>');
  if (p.controls[fromId]?.kind === 'mapissue') return { flagging: 'all' };
  const l = course.legs[key];
  return { flagging: l?.flagging ?? null, flagAt: l?.flagAt };
}

/** Rastin järjestysnumero radalla (1, 2…); lähdöllä ja maalilla null. */
export function controlNumber(p: ProjectData, course: Course, index: number): number | null {
  const c = p.controls[course.controlIds[index]];
  if (!c || c.kind !== 'control') return null;
  return course.controlIds.slice(0, index + 1).filter((id) => p.controls[id]?.kind === 'control').length;
}
