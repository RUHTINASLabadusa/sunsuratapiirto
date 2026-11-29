import type { Point } from '../geo/affine';
import { DEFAULT_LEG_GAP_MM, controlNumber, legKey, type Course, type ProjectData } from './project';

/** IOF-ratasymbolien mitat paperimillimetreinä (ISOM 2017-2). */
export const IOF_MM = {
  circleDiameter: 5.0,
  startSide: 6.0,
  finishInner: 5.0,
  finishOuter: 7.0,
  numberHeight: 4.0,
};

export interface CourseGeometry {
  courseId: string;
  color: string;
  lineWidthPx: number;
  numberPx: number;
  circles: { controlId: string; index: number; center: Point; r: number }[];
  finishes: { controlId: string; index: number; center: Point; rInner: number; rOuter: number }[];
  starts: { controlId: string; index: number; polygon: Point[] }[];
  legs: { key: string; fromId: string; toId: string; index: number; path: Point[]; pieces: Point[][] }[];
  numbers: { controlId: string; index: number; pos: Point; text: string }[];
}

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
const mul = (a: Point, k: number): Point => [a[0] * k, a[1] * k];
const len = (a: Point) => Math.hypot(a[0], a[1]);
const unit = (a: Point): Point => {
  const l = len(a);
  return l === 0 ? [0, 0] : [a[0] / l, a[1] / l];
};

export interface Disc {
  center: Point;
  r: number;
}

/** Janan osat [t0, t1], jotka ovat ympyrän sisällä. */
function insideInterval(a: Point, b: Point, d: Disc): [number, number] | null {
  const ab = sub(b, a);
  const ac = sub(a, d.center);
  const A = ab[0] * ab[0] + ab[1] * ab[1];
  if (A === 0) return len(ac) <= d.r ? [0, 1] : null;
  const B = 2 * (ac[0] * ab[0] + ac[1] * ab[1]);
  const C = ac[0] * ac[0] + ac[1] * ac[1] - d.r * d.r;
  const disc = B * B - 4 * A * C;
  if (disc <= 0) return null;
  const s = Math.sqrt(disc);
  const t0 = Math.max(0, (-B - s) / (2 * A));
  const t1 = Math.min(1, (-B + s) / (2 * A));
  return t0 < t1 ? [t0, t1] : null;
}

/**
 * Leikkaa murtoviivasta pois ympyröiden sisään jäävät osat. Tällä tehdään sekä viivan
 * katkaisu rastiympyrän reunaan että automaattiset katkot muiden rastien kohdalla.
 */
export function cutPolyline(path: Point[], discs: Disc[]): Point[][] {
  const pieces: Point[][] = [];
  let current: Point[] | null = null;
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const hidden = discs
      .map((d) => insideInterval(a, b, d))
      .filter((x): x is [number, number] => x !== null)
      .sort((x, y) => x[0] - y[0]);
    // Näkyvät välit = [0,1] miinus piilotetut.
    const visible: [number, number][] = [];
    let t = 0;
    for (const [h0, h1] of hidden) {
      if (h0 > t) visible.push([t, h0]);
      t = Math.max(t, h1);
    }
    if (t < 1) visible.push([t, 1]);
    const at = (u: number): Point => add(a, mul(sub(b, a), u));
    for (const [v0, v1] of visible) {
      if (v1 - v0 < 1e-9) continue;
      if (current && v0 === 0) current.push(at(v1));
      else {
        current = [at(v0), at(v1)];
        pieces.push(current);
      }
    }
    if (visible.length === 0 || visible[visible.length - 1][1] < 1) current = null;
  }
  return pieces.filter((p) => len(sub(p[p.length - 1], p[0])) > 1e-6 || p.length > 2);
}

/** Pikseliä paperimillimetriä kohden. Ilman kohdistusta oletetaan 300 dpi:n kuva. */
export function pxPerMm(project: ProjectData, metersPerPixel: number | null): number {
  const base = metersPerPixel ? project.mapScale / 1000 / metersPerPixel : 300 / 25.4;
  return base * project.symbolScale;
}

/** Rastinumeron paikka: tyhjimpään suuntaan tulo- ja lähtöviivasta. */
export function numberPosition(center: Point, prev: Point | null, next: Point | null, distance: number): Point {
  const dirs = [prev, next].filter((p): p is Point => p !== null).map((p) => unit(sub(p, center)));
  let d: Point;
  if (dirs.length === 0) d = [0.7071, -0.7071];
  else if (dirs.length === 1) d = mul(dirs[0], -1);
  else {
    const sum = add(dirs[0], dirs[1]);
    d = len(sum) < 0.2 ? [-dirs[0][1], dirs[0][0]] : mul(unit(sum), -1);
    // Suora läpikulku: numero viivan sivulle, mieluummin oikealle ylös.
    if (len(sum) < 0.2 && d[1] > 0) d = mul(d, -1);
  }
  return add(center, mul(unit(d), distance));
}

/** Lähtökolmio, jonka kärki osoittaa kohti pistettä toward. */
export function startPolygon(center: Point, toward: Point, rStart: number): Point[] {
  const dir = Math.atan2(toward[1] - center[1], toward[0] - center[0]);
  return [0, 120, 240].map((deg) => {
    const a = dir + (deg * Math.PI) / 180;
    return [center[0] + rStart * Math.cos(a), center[1] + rStart * Math.sin(a)] as Point;
  });
}

export function courseGeometry(p: ProjectData, course: Course, ppm: number): CourseGeometry {
  const r = (IOF_MM.circleDiameter / 2) * ppm;
  const rStart = (IOF_MM.startSide / Math.sqrt(3)) * ppm;
  const rFinIn = (IOF_MM.finishInner / 2) * ppm;
  const rFinOut = (IOF_MM.finishOuter / 2) * ppm;
  const gap = (course.legGapMm ?? DEFAULT_LEG_GAP_MM) * ppm;
  const ids = course.controlIds.filter((id) => p.controls[id]);
  const ctrls = ids.map((id) => p.controls[id]);
  const g: CourseGeometry = {
    courseId: course.id,
    color: course.color,
    lineWidthPx: course.lineWidthMm * ppm,
    numberPx: IOF_MM.numberHeight * ppm,
    circles: [],
    finishes: [],
    starts: [],
    legs: [],
    numbers: [],
  };
  const pathOf = (i: number): Point[] => {
    const from = ctrls[i];
    const to = ctrls[i + 1];
    const bends = course.legs[legKey(from.id, to.id)]?.bends ?? [];
    return [from.pos, ...bends, to.pos];
  };
  const discOf = (i: number): Disc => {
    const c = ctrls[i];
    return { center: c.pos, r: (c.kind === 'start' ? rStart : c.kind === 'finish' ? rFinOut : r) + gap };
  };
  const allDiscs = ctrls.map((_, i) => discOf(i));

  ctrls.forEach((c, i) => {
    if (c.kind === 'start') {
      const next = i + 1 < ctrls.length ? pathOf(i)[1] : ([c.pos[0], c.pos[1] - 1] as Point);
      const polygon = startPolygon(c.pos, next, rStart);
      g.starts.push({ controlId: c.id, index: i, polygon });
    } else if (c.kind === 'finish') {
      g.finishes.push({ controlId: c.id, index: i, center: c.pos, rInner: rFinIn, rOuter: rFinOut });
    } else {
      g.circles.push({ controlId: c.id, index: i, center: c.pos, r });
      const n = controlNumber(p, course, course.controlIds.indexOf(c.id));
      const prev = i > 0 ? pathOf(i - 1).slice(-2)[0] : null;
      const next = i + 1 < ctrls.length ? pathOf(i)[1] : null;
      g.numbers.push({
        controlId: c.id,
        index: i,
        pos: numberPosition(c.pos, prev, next, r + IOF_MM.numberHeight * 0.65 * ppm),
        text: String(n ?? ''),
      });
    }
  });

  for (let i = 0; i < ctrls.length - 1; i++) {
    const path = pathOf(i);
    // Viiva alkaa ja päättyy pienen katkon päähän symbolin reunasta ja katkeaa muiden rastien kohdalla.
    const discs = allDiscs.filter((_, j) => j !== i && j !== i + 1);
    const from = discOf(i);
    const to = discOf(i + 1);
    const pieces = cutPolyline(path, [from, to, ...discs]);
    g.legs.push({ key: legKey(ctrls[i].id, ctrls[i + 1].id), fromId: ctrls[i].id, toId: ctrls[i + 1].id, index: i, path, pieces });
  }
  return g;
}
