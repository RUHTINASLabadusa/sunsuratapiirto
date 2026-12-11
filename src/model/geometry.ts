import type { Point } from '../geo/affine';
import { courseGraph } from './forks';
import { distanceAlong, polylineLength, splitPieces } from './polyline';
import { DEFAULT_LEG_GAP_MM, legFlagging, legKey, type Course, type ProjectData } from './project';

/** IOF-ratasymbolien mitat paperimillimetreinä (ISOM 2017-2). */
export const IOF_MM = {
  circleDiameter: 5.0,
  startSide: 6.0,
  finishInner: 5.0,
  finishOuter: 7.0,
  numberHeight: 4.0,
  /** Lähtöpaikan (karttapisteen) poikkiviiva Purple Penin tapaan. */
  mapIssueLength: 2.5,
  mapIssueWidth: 0.6,
  /** Viitoitetun reitin katkoviiva (ISOM 2017-2). */
  flagDash: 2.0,
  flagGap: 0.5,
};

export interface CourseGeometry {
  courseId: string;
  color: string;
  lineWidthPx: number;
  numberPx: number;
  circles: { controlId: string; index: number; center: Point; r: number; color: string }[];
  finishes: { controlId: string; index: number; center: Point; rInner: number; rOuter: number; color: string }[];
  starts: { controlId: string; index: number; polygon: Point[]; color: string }[];
  /** Lähtöpaikat: poikkiviiva a–b, paksuus widthPx. */
  mapIssues: { controlId: string; index: number; a: Point; b: Point; widthPx: number; color: string }[];
  /**
   * Rastivälit: pieces = yhtenäinen viiva, flagged = viitoitettu osuus katkoviivana.
   * flagAt = osittaisen viitoituksen rajakohta viivalla (raahattava kahva).
   */
  legs: {
    key: string;
    fromId: string;
    toId: string;
    index: number;
    path: Point[];
    pieces: Point[][];
    flagged: Point[][];
    flagAt?: Point;
    color: string;
    branchId: string | null;
    nodeKeys: string[];
  }[];
  /** Katkoviivan viiva ja väli kuvapikseleinä. */
  dashPx: [number, number];
  numbers: { controlId: string; index: number; pos: Point; text: string; color: string; key: string }[];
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

/** Rastinumeron paikka: tyhjimpään suuntaan viereisistä viivoista. */
export function numberPosition(center: Point, neighbours: Point[], distance: number): Point {
  const dirs = neighbours.map((p) => unit(sub(p, center))).filter((d) => len(d) > 0);
  let d: Point;
  if (dirs.length === 0) d = [0.7071, -0.7071];
  else if (dirs.length === 1) d = mul(dirs[0], -1);
  else {
    const sum = dirs.reduce((a, b) => add(a, b), [0, 0] as Point);
    if (len(sum) < 0.2 * dirs.length) {
      // Viivat kumoavat toisensa (suora läpikulku): numero sivulle, mieluummin ylös.
      d = [-dirs[0][1], dirs[0][0]];
      if (d[1] > 0) d = mul(d, -1);
    } else d = mul(unit(sum), -1);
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
  const graph = courseGraph(p, course);
  const numberMm = course.numberSizeMm ?? IOF_MM.numberHeight;
  const g: CourseGeometry = {
    courseId: course.id,
    color: course.color,
    lineWidthPx: course.lineWidthMm * ppm,
    numberPx: numberMm * ppm,
    circles: [],
    finishes: [],
    starts: [],
    mapIssues: [],
    legs: [],
    numbers: [],
    dashPx: [IOF_MM.flagDash * ppm, IOF_MM.flagGap * ppm],
  };
  const pathOfLeg = (fromId: string, toId: string): Point[] => {
    const bends = course.legs[legKey(fromId, toId)]?.bends ?? [];
    return [p.controls[fromId].pos, ...bends, p.controls[toId].pos];
  };
  const radius = (id: string) => {
    const k = p.controls[id].kind;
    return k === 'start' ? rStart : k === 'finish' ? rFinOut : r;
  };
  const ids = [...new Set(graph.nodes.map((n) => n.controlId))];
  // Lähtöpaikalla ei ole ympyrää: viiva alkaa poikkiviivasta eikä katkea sen kohdalla (kuten Purple Penissä).
  const allDiscs: (Disc & { id: string })[] = ids.map((id) => ({
    id,
    center: p.controls[id].pos,
    r: p.controls[id].kind === 'mapissue' ? 0 : radius(id) + gap,
  }));

  // Suunnat viereisiin rasteihin (numeron sijoittelua ja lähtökolmion suuntaa varten).
  const outDir = new Map<string, Point>();
  const neighbours = new Map<string, Point[]>();
  for (const l of graph.legs) {
    const path = pathOfLeg(l.fromId, l.toId);
    if (!outDir.has(l.fromId)) outDir.set(l.fromId, path[1]);
    neighbours.set(l.fromId, [...(neighbours.get(l.fromId) ?? []), path[1]]);
    neighbours.set(l.toId, [...(neighbours.get(l.toId) ?? []), path[path.length - 2]]);
  }

  const drawn = new Set<string>();
  graph.nodes.forEach((n, index) => {
    const c = p.controls[n.controlId];
    if (!drawn.has(c.id)) {
      drawn.add(c.id);
      if (c.kind === 'mapissue') {
        const next = outDir.get(c.id);
        const d = next ? unit(sub(next, c.pos)) : ([0, -1] as Point);
        const half = (IOF_MM.mapIssueLength / 2) * ppm;
        const perp: Point = len(d) > 0 ? [-d[1], d[0]] : [1, 0];
        g.mapIssues.push({ controlId: c.id, index, a: add(c.pos, mul(perp, half)), b: add(c.pos, mul(perp, -half)), widthPx: IOF_MM.mapIssueWidth * ppm, color: n.color });
      } else if (c.kind === 'start') {
        const next = outDir.get(c.id) ?? ([c.pos[0], c.pos[1] - 1] as Point);
        g.starts.push({ controlId: c.id, index, polygon: startPolygon(c.pos, next, rStart), color: n.color });
      } else if (c.kind === 'finish') {
        g.finishes.push({ controlId: c.id, index, center: c.pos, rInner: rFinIn, rOuter: rFinOut, color: n.color });
      } else {
        g.circles.push({ controlId: c.id, index, center: c.pos, r, color: n.color });
      }
    }
    if (n.label && !course.hideNumbers) {
      // Sama rasti usealla haaralla samalla numerolla: yksi merkintä, kirjaimet peräkkäin (esim. 5ABC).
      const same = g.numbers.filter((x) => x.controlId === c.id);
      if (same.some((x) => x.text === n.label)) return;
      const m = n.label.match(/^(\d+)([A-Z]+)$/);
      const join = m && same.find((x) => x.text.match(/^(\d+)[A-Z]+$/)?.[1] === m[1]);
      if (m && join) {
        const letters = [...new Set([...join.text.slice(m[1].length), ...m[2]])].sort().join('');
        join.text = `${m[1]}${letters}`;
        if (join.color !== n.color) join.color = course.color;
        return;
      }
      const manual = course.numberOffsets?.[n.key];
      let pos: Point;
      if (manual) pos = [c.pos[0] + manual[0], c.pos[1] + manual[1]];
      else {
        const auto = numberPosition(c.pos, neighbours.get(c.id) ?? [], r + numberMm * 0.65 * ppm);
        // Sama rasti useaan kertaan radalla: tunnisteet allekkäin.
        const dup = g.numbers.filter((x) => x.controlId === c.id).length;
        pos = [auto[0], auto[1] + dup * numberMm * ppm];
      }
      g.numbers.push({ controlId: c.id, index, pos, text: n.label, color: n.color, key: n.key });
    }
  });

  graph.legs.forEach((l, index) => {
    const path = pathOfLeg(l.fromId, l.toId);
    // Viiva alkaa ja päättyy pienen katkon päähän symbolin reunasta ja katkeaa muiden rastien kohdalla.
    const discs = allDiscs.filter((d) => d.id !== l.fromId && d.id !== l.toId);
    const from = allDiscs.find((d) => d.id === l.fromId)!;
    const to = allDiscs.find((d) => d.id === l.toId)!;
    const cut = cutPolyline(path, [from, to, ...discs].filter((d) => d.r > 0));
    const fl = legFlagging(p, course, l.key);
    let pieces = cut;
    let flagged: Point[][] = [];
    let flagAt: Point | undefined;
    if (fl.flagging) {
      const L = polylineLength(path);
      const mid = fl.flagAt ? distanceAlong(path, fl.flagAt) : L / 2;
      const [d0, d1] = fl.flagging === 'all' ? [0, L] : fl.flagging === 'begin' ? [0, mid] : [mid, L];
      const split = splitPieces(path, cut, d0, d1);
      pieces = split.outside;
      flagged = split.inside;
      if (fl.flagging !== 'all') flagAt = pointAlong(path, mid);
    }
    g.legs.push({ key: l.key, fromId: l.fromId, toId: l.toId, index, path, pieces, flagged, flagAt, color: l.color, branchId: l.branchId, nodeKeys: l.nodeKeys });
  });
  return g;
}

/** Piste murtoviivalla etäisyydellä d alusta. */
export function pointAlong(path: Point[], d: number): Point {
  let acc = 0;
  for (let i = 0; i < path.length - 1; i++) {
    const L = len(sub(path[i + 1], path[i]));
    if (acc + L >= d) return add(path[i], mul(sub(path[i + 1], path[i]), L === 0 ? 0 : (d - acc) / L));
    acc += L;
  }
  return path[path.length - 1];
}
