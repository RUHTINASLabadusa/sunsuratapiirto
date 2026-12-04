import type { Point } from '../geo/affine';
import type { Georef } from '../geo/georef';
import { lonLatToPixelFn, metersPerPixel } from '../geo/georef';
import { norm } from '../model/gaps';
import type { Fork } from '../model/forks';
import {
  DEFAULT_LEG_GAP_MM,
  IOF_PURPLE,
  courseControlIds,
  legKey,
  newId,
  type Control,
  type ControlKind,
  type Flagging,
  type Course,
  type LegStyle,
  type ProjectData,
} from '../model/project';

/**
 * Ratatiedostojen tuonti: Purple Pen (.ppen) ja IOF XML (3.0 ja 2.0.3).
 *
 * Purple Penin sijainnit ovat kartan millimetreinä, origo kartan vasemmassa alakulmassa ja y ylöspäin.
 * PDF-kartalla kartta on koko PDF-sivu, joten sijainti saadaan suoraan sivun koosta ja renderöinnin DPI:stä.
 * IOF XML:ssä rasteilla on yleensä myös maantieteellinen sijainti, jota käytetään, kun kartta on kohdistettu.
 */

export interface ImportedControl {
  key: string;
  kind: ControlKind;
  code: string;
  /** Kartan millimetreinä (y ylöspäin). */
  mm?: Point;
  /** [lon, lat] */
  lonLat?: Point;
  /** Katkot SunSun muodossa (asteina pohjoisesta myötäpäivään). */
  gaps?: [number, number][];
}

export interface ImportedFork {
  fromKey: string;
  branches: string[][];
}

export interface ImportedCourse {
  name: string;
  numbering: 'order' | 'code';
  keys: string[];
  forks: ImportedFork[];
}

export interface CourseFile {
  format: 'ppen' | 'iof3' | 'iof2';
  title?: string;
  mapScale?: number;
  /** Kartta, johon radat on piirretty (Purple Penissä tiedoston nimi). */
  mapFile?: string;
  controls: ImportedControl[];
  courses: ImportedCourse[];
  /** Rastivälien kulmapisteet millimetreinä, avain `${fromKey}>${toKey}`. */
  bends: Record<string, Point[]>;
  /** Rastivälien viitoitukset (Purple Pen), avain `${fromKey}>${toKey}`; at millimetreinä. */
  flags?: Record<string, { flagging: Flagging; at?: Point }>;
  /** Tiedot, joita ei tuotu (esim. kielletyt alueet). */
  skipped: string[];
}

export const isCourseFile = (f: File) => /\.(ppen|xml)$/i.test(f.name);

const children = (el: Element, name: string) => Array.from(el.children).filter((c) => c.localName === name);
const child = (el: Element, name: string) => children(el, name)[0];
const text = (el: Element | undefined, name: string) => (el ? child(el, name)?.textContent?.trim() ?? '' : '');
const num = (v: string | null | undefined) => {
  const n = v == null || v === '' ? NaN : Number(v);
  return Number.isFinite(n) ? n : undefined;
};

function parseXml(xml: string): Document {
  const doc = new DOMParser().parseFromString(xml.replace(/^﻿/, ''), 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('Tiedosto ei ole kelvollista XML:ää.');
  return doc;
}

/** Tunnistaa muodon ja jäsentää ratatiedoston. */
export function parseCourseFile(xml: string): CourseFile {
  const doc = parseXml(xml);
  const root = doc.documentElement;
  if (root.localName === 'course-scribe-event') return parsePpen(root);
  if (root.localName === 'CourseData') return root.getAttribute('iofVersion')?.startsWith('3') || root.namespaceURI?.includes('3.0') ? parseIof3(root) : parseIof2(root);
  throw new Error('Tiedostossa ei ole ratoja (odotettiin Purple Pen- tai IOF XML -ratatiedostoa).');
}

/** Purple Penin katko [a, b] on asteina idästä vastapäivään; SunSussa pohjoisesta myötäpäivään. */
export function ppenGap(a: number, b: number): [number, number] {
  return [norm(90 - b), norm(90 - a)];
}

function parsePpen(root: Element): CourseFile {
  const event = child(root, 'event');
  const map = event && child(event, 'map');
  const out: CourseFile = {
    format: 'ppen',
    title: text(event, 'title') || undefined,
    mapScale: num(map?.getAttribute('scale')),
    mapFile: map?.textContent?.trim() || undefined,
    controls: [],
    courses: [],
    bends: {},
    flags: {},
    skipped: [],
  };

  const skippedKeys = new Set<string>();
  for (const el of children(root, 'control')) {
    const id = el.getAttribute('id') ?? '';
    const kind = el.getAttribute('kind') ?? 'normal';
    const loc = child(el, 'location');
    const x = num(loc?.getAttribute('x'));
    const y = num(loc?.getAttribute('y'));
    // Lähtöpaikka (map-issue) on alkuviitoituksen alku. Jos kartta jaetaan lähtökolmiolla (location end),
    // Purple Pen ei piirrä alkuviitoitusta, joten pistettä ei tuoda. Muut erikoispisteet eivät ole rasteja.
    const mapIssue = kind === 'map-issue' && el.getAttribute('map-issue-location') !== 'end';
    if ((!mapIssue && !['normal', 'start', 'finish', 'crossing-point', 'map-exchange'].includes(kind)) || x === undefined || y === undefined) {
      skippedKeys.add(id);
      continue;
    }
    const k: ControlKind = mapIssue ? 'mapissue' : kind === 'start' ? 'start' : kind === 'finish' ? 'finish' : 'control';
    const c: ImportedControl = { key: id, kind: k, code: text(el, 'code'), mm: [x, y] };
    const cg = child(el, 'circle-gaps')?.textContent?.trim();
    if (cg) {
      const gaps = cg
        .split(',')
        .map((s) => s.split(':').map(Number))
        .filter((g) => g.length === 2 && g.every(Number.isFinite))
        .map(([a, b]) => ppenGap(a, b));
      if (gaps.length) c.gaps = gaps;
    }
    out.controls.push(c);
  }

  interface CC {
    id: string;
    control: string;
    next?: string;
    variation?: string;
    variationEnd?: string;
    variations: string[];
  }
  const ccs = new Map<string, CC>();
  for (const el of children(root, 'course-control')) {
    const id = el.getAttribute('id') ?? '';
    ccs.set(id, {
      id,
      control: el.getAttribute('control') ?? '',
      next: child(el, 'next')?.getAttribute('course-control') ?? undefined,
      variation: el.getAttribute('variation') ?? undefined,
      variationEnd: el.getAttribute('variation-end') ?? undefined,
      variations: children(el, 'variation').map((v) => v.getAttribute('course-control') ?? ''),
    });
  }

  const courseEls = children(root, 'course').sort((a, b) => (num(a.getAttribute('order')) ?? 0) - (num(b.getAttribute('order')) ?? 0));
  for (const el of courseEls) {
    const first = child(el, 'first')?.getAttribute('course-control');
    const forks: ImportedFork[] = [];
    const seen = new Set<string>();
    // Käy jonon läpi; hajonnan kohdalla jokainen haara kuljetaan yhdistymisrastiin asti.
    const walk = (start: string | undefined, stop: string | undefined): string[] => {
      const keys: string[] = [];
      let id = start;
      while (id && id !== stop && !seen.has(id)) {
        seen.add(id);
        const cc = ccs.get(id);
        if (!cc) break;
        if (!skippedKeys.has(cc.control)) keys.push(cc.control);
        if (cc.variation === 'fork' && cc.variations.length > 1 && !forks.some((f) => f.fromKey === cc.control)) {
          const fork: ImportedFork = { fromKey: cc.control, branches: [] };
          forks.push(fork);
          for (const v of cc.variations) {
            const vcc = ccs.get(v);
            if (!vcc) continue;
            seen.add(v);
            fork.branches.push(walk(vcc.next, cc.variationEnd));
          }
          id = cc.variationEnd;
        } else id = cc.next;
      }
      return keys;
    };
    const keys = walk(first ?? undefined, undefined);
    if (keys.length === 0) continue;
    const kind = child(el, 'labels')?.getAttribute('label-kind');
    out.courses.push({ name: text(el, 'name') || `Rata ${out.courses.length + 1}`, numbering: kind === 'code' ? 'code' : 'order', keys, forks });
  }

  const FLAGS: Record<string, Flagging> = { all: 'all', 'beginning-part': 'begin', 'end-part': 'end' };
  for (const el of children(root, 'leg')) {
    const key = `${el.getAttribute('start-control')}>${el.getAttribute('end-control')}`;
    const flag = child(el, 'flagging');
    const fk = FLAGS[flag?.getAttribute('kind') ?? ''];
    if (flag && fk) {
      const fx = num(flag.getAttribute('x'));
      const fy = num(flag.getAttribute('y'));
      out.flags![key] = fk !== 'all' && fx !== undefined && fy !== undefined ? { flagging: fk, at: [fx, fy] } : { flagging: fk };
    }
    const bends = child(el, 'bends');
    if (!bends) continue;
    const pts = children(bends, 'location')
      .map((l) => [num(l.getAttribute('x')), num(l.getAttribute('y'))])
      .filter((p): p is Point => p[0] !== undefined && p[1] !== undefined);
    if (pts.length) out.bends[key] = pts;
  }

  const oob = children(root, 'special-object').filter((s) => s.getAttribute('kind') === 'out-of-bounds').length;
  if (oob) out.skipped.push(`${oob} kiellettyä aluetta`);
  if (children(root, 'leg').some((l) => child(l, 'gaps'))) out.skipped.push('rastivälien katkot');
  return out;
}

function iofKind(t: string | null | undefined): ControlKind {
  return t === 'Start' ? 'start' : t === 'Finish' ? 'finish' : 'control';
}

function parseIof3(root: Element): CourseFile {
  const rcd = child(root, 'RaceCourseData');
  if (!rcd) throw new Error('IOF XML -tiedostossa ei ole ratatietoja (RaceCourseData).');
  const map = child(rcd, 'Map');
  const out: CourseFile = {
    format: 'iof3',
    title: text(child(root, 'Event'), 'Name') || undefined,
    mapScale: num(text(map, 'Scale')),
    controls: [],
    courses: [],
    bends: {},
    skipped: [],
  };
  for (const el of children(rcd, 'Control')) {
    const key = text(el, 'Id');
    if (!key) continue;
    const pos = child(el, 'Position');
    const mp = child(el, 'MapPosition');
    const lon = num(pos?.getAttribute('lng'));
    const lat = num(pos?.getAttribute('lat'));
    const x = num(mp?.getAttribute('x'));
    const y = num(mp?.getAttribute('y'));
    out.controls.push({
      key,
      kind: iofKind(el.getAttribute('type')),
      code: key,
      lonLat: lon !== undefined && lat !== undefined ? [lon, lat] : undefined,
      mm: x !== undefined && y !== undefined ? [x, y] : undefined,
    });
  }
  const byKey = new Map(out.controls.map((c) => [c.key, c]));
  for (const el of children(rcd, 'Course')) {
    const keys: string[] = [];
    for (const cc of children(el, 'CourseControl')) {
      const key = text(cc, 'Control');
      const c = byKey.get(key);
      if (!c) continue;
      const t = cc.getAttribute('type');
      if (t === 'Start' || t === 'Finish') c.kind = iofKind(t);
      keys.push(key);
    }
    if (keys.length) out.courses.push({ name: text(el, 'Name') || `Rata ${out.courses.length + 1}`, numbering: 'order', keys, forks: [] });
  }
  return out;
}

function parseIof2(root: Element): CourseFile {
  const out: CourseFile = { format: 'iof2', mapScale: num(text(child(root, 'Map'), 'Scale')), controls: [], courses: [], bends: {}, skipped: [] };
  const add = (el: Element, codeTag: string, kind: ControlKind) => {
    const key = text(el, codeTag);
    if (!key) return;
    const cp = child(el, 'ControlPosition');
    const mp = child(el, 'MapPosition');
    const lon = num(cp?.getAttribute('x'));
    const lat = num(cp?.getAttribute('y'));
    const x = num(mp?.getAttribute('x'));
    const y = num(mp?.getAttribute('y'));
    out.controls.push({
      key,
      kind,
      code: key,
      lonLat: lon !== undefined && lat !== undefined ? [lon, lat] : undefined,
      mm: x !== undefined && y !== undefined ? [x, y] : undefined,
    });
  };
  for (const el of children(root, 'StartPoint')) add(el, 'StartPointCode', 'start');
  for (const el of children(root, 'Control')) add(el, 'ControlCode', 'control');
  for (const el of children(root, 'FinishPoint')) add(el, 'FinishPointCode', 'finish');
  for (const el of children(root, 'Course')) {
    const name = text(el, 'CourseName');
    const variations = children(el, 'CourseVariation');
    variations.forEach((v, i) => {
      const keys = [
        text(v, 'StartPointCode'),
        ...children(v, 'CourseControl')
          .sort((a, b) => (num(text(a, 'Sequence')) ?? 0) - (num(text(b, 'Sequence')) ?? 0))
          .map((c) => text(c, 'ControlCode')),
        text(v, 'FinishPointCode'),
      ].filter(Boolean);
      const vname = variations.length > 1 ? `${name} ${text(v, 'Name') || i + 1}` : name;
      if (keys.length) out.courses.push({ name: vname || `Rata ${out.courses.length + 1}`, numbering: 'order', keys, forks: [] });
    });
  }
  return out;
}

/** Kartan tiedot, joita sijoitus tarvitsee. */
export interface PlacementMap {
  width: number;
  height: number;
  georef: Georef | null;
  pdf?: { dpi: number };
  mapScale?: number;
}

export interface Placement {
  toPixel: (c: ImportedControl) => Point | null;
  mmToPixel: (p: Point) => Point;
  /** Osuvatko rastit varmasti oikeisiin kohtiin. */
  exact: boolean;
}

/**
 * Rastien sijoitus karttakuvalle. Maantieteellinen sijainti on tarkin, jos kartta on kohdistettu.
 * Millimetrisijainnit sijoitetaan olettaen, että karttakuva on koko kartta (PDF-sivu), jonka vasen alakulma on origo.
 */
/** Karttakuvan pikseleitä kartan millimetriä kohti (PDF:n DPI:stä, kohdistuksesta ja mittakaavasta tai 300 dpi:n oletuksella). */
export function pxPerMapMm(map: PlacementMap, scale?: number): number {
  if (map.pdf) return map.pdf.dpi / 25.4;
  if (map.georef) return (scale ?? map.mapScale ?? 10000) / 1000 / metersPerPixel(map.georef, map.width, map.height);
  return 300 / 25.4;
}

export function makePlacement(map: PlacementMap, file: CourseFile): Placement {
  const fromLonLat = map.georef ? lonLatToPixelFn(map.georef) : null;
  const k = pxPerMapMm(map, file.mapScale);
  const mmToPixel = (p: Point): Point => [p[0] * k, map.height - p[1] * k];
  const useGeo = !!fromLonLat && file.controls.some((c) => c.lonLat);
  return {
    toPixel: (c) => (useGeo && c.lonLat ? fromLonLat!(c.lonLat) : c.mm ? mmToPixel(c.mm) : null),
    mmToPixel,
    exact: useGeo || !!map.pdf,
  };
}

export interface ApplyResult {
  project: ProjectData;
  courseIds: string[];
  controls: number;
  /** Rastit, joita ei voitu sijoittaa. */
  unplaced: string[];
  /** Montako rastia oli kartan ulkopuolella. */
  outside: number;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/** Lisää tuodut radat projektiin. Samalla koodilla lähes samassa kohdassa oleva rasti käytetään uudelleen. */
export function applyCourseFile(p0: ProjectData, file: CourseFile, place: Placement, map: { width: number; height: number; mapScale?: number }): ApplyResult {
  const controls: Record<string, Control> = { ...p0.controls };
  const idOf = new Map<string, string>();
  const unplaced: string[] = [];
  let outside = 0;
  const near = place.mmToPixel([1, 0])[0] - place.mmToPixel([0, 0])[0];
  for (const c of file.controls) {
    const pos = place.toPixel(c);
    if (!pos) {
      unplaced.push(c.code || c.key);
      continue;
    }
    if (pos[0] < 0 || pos[1] < 0 || pos[0] > map.width || pos[1] > map.height) outside++;
    const code = c.code || (c.kind === 'start' ? 'S1' : c.kind === 'finish' ? 'F1' : c.kind === 'mapissue' ? 'LP1' : c.key);
    const existing = Object.values(controls).find(
      (x) => x.kind === c.kind && x.code === code && Math.hypot(x.pos[0] - pos[0], x.pos[1] - pos[1]) < Math.max(near, 1),
    );
    if (existing) {
      idOf.set(c.key, existing.id);
      continue;
    }
    const id = newId('c');
    const ctrl: Control = { id, kind: c.kind, pos, code };
    if (c.gaps) ctrl.gaps = c.gaps;
    controls[id] = ctrl;
    idOf.set(c.key, id);
  }

  const ids = (keys: string[]) => keys.map((k) => idOf.get(k)).filter((x): x is string => !!x);
  const courses: Course[] = [];
  for (const ic of file.courses) {
    const controlIds = ids(ic.keys);
    if (controlIds.length === 0) continue;
    let li = 0;
    const forks: Fork[] = [];
    for (const f of ic.forks) {
      const fromId = idOf.get(f.fromKey);
      if (!fromId || forks.some((x) => x.fromId === fromId)) continue;
      forks.push({
        id: newId('f'),
        fromId,
        branches: f.branches.map((b) => {
          const letter = LETTERS[li] ?? '?';
          li++;
          return { id: newId('h'), letter, controlIds: ids(b) };
        }),
      });
    }
    const course: Course = {
      id: newId('r'),
      name: ic.name,
      controlIds,
      color: IOF_PURPLE,
      lineWidthMm: 0.35,
      visible: courses.length === 0,
      legGapMm: DEFAULT_LEG_GAP_MM,
      numbering: ic.numbering,
      legs: {},
    };
    if (forks.length) course.forks = forks;
    const onCourse = new Set(courseControlIds(course));
    const legs: Record<string, LegStyle> = {};
    for (const [k, pts] of Object.entries(file.bends)) {
      const [a, b] = k.split('>');
      const from = idOf.get(a);
      const to = idOf.get(b);
      if (from && to && onCourse.has(from) && onCourse.has(to)) legs[legKey(from, to)] = { bends: pts.map(place.mmToPixel) };
    }
    for (const [k, fl] of Object.entries(file.flags ?? {})) {
      const [a, b] = k.split('>');
      const from = idOf.get(a);
      const to = idOf.get(b);
      if (!from || !to || !onCourse.has(from) || !onCourse.has(to)) continue;
      const key = legKey(from, to);
      legs[key] = { bends: legs[key]?.bends ?? [], flagging: fl.flagging, ...(fl.at ? { flagAt: place.mmToPixel(fl.at) } : {}) };
    }
    course.legs = legs;
    courses.push(course);
  }

  // Aiemmat radat piiloon, jotta tuodut erottuvat; ensimmäinen tuotu rata aktiiviseksi.
  const project: ProjectData = {
    ...p0,
    controls,
    courses: [...p0.courses.map((c) => (courses.length ? { ...c, visible: false } : c)), ...courses],
    activeCourseId: courses[0]?.id ?? p0.activeCourseId,
    showAll: false,
  };
  // Mittakaava ratatiedostosta, jos kartasta ei saatu omaa eikä projektissa ole vielä ratoja.
  if (file.mapScale && !map.mapScale && p0.courses.length === 0 && Object.keys(p0.controls).length === 0) project.mapScale = file.mapScale;
  return { project, courseIds: courses.map((c) => c.id), controls: idOf.size, unplaced, outside };
}
