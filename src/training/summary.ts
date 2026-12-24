import type { Point } from '../geo/affine';
import { pixelToTm35, routeClimb } from '../geo/elevation';
import type { Georef } from '../geo/georef';
import { forksOf, type Fork } from '../model/forks';
import { courseControlIds, legKey } from '../model/project';
import { SURE, type TerrainFeature, type TerrainType } from '../model/terrain';
import type { TrainingLeg } from './library';

/**
 * Tarkistetun osuuden tiivistelmä metreinä (versio 3, vaihe 6). Profiilin tilastot lasketaan näistä,
 * joten karttakuvia ei tarvita. Juoksija kiertää jokaisesta hajonnasta yhden haaran, joten jakaumat
 * lasketaan muunnelmista, joissa jokainen haara on mukana yhtä usein.
 */
export interface Variant {
  /** Koko pituus lähtöpaikasta (tai lähdöstä) maaliin. */
  length: number;
  controls: number;
  /** Alkuviitoitus lähtöpaikalta K-pisteeseen; 0, jos lähtöpaikkaa ei ole merkitty. */
  marked: number;
  first: number;
  last: number;
  /** Rastien väliset matkat ilman ensimmäistä väliä ja maaliväliä. */
  legs: number[];
  /** Suunnanmuutokset rasteilla asteina: 0 = suoraan, 180 = takaisin. */
  turns: number[];
  /** Pisin väli (ensimmäinen mukaan luettuna, maaliväli ei) ja sen keskikohdan paikka radalla 0–1. */
  longest: { length: number; at: number };
  /** Rastivälien nousut metreinä, jos korkeusmalli on haettu. */
  climbs: number[];
}

export interface ForkSummary {
  /** Haarautumisrastin paikka radalla 0–1 (matkan mukaan). */
  at: number;
  branches: number;
  /** Rasteja haarassa keskimäärin. */
  controls: number;
  /** Pisimmän ja lyhimmän haaran ero yhdistymisrastiin asti. */
  spread: number;
}

export interface LegSummary {
  variants: Variant[];
  forks: ForkSummary[];
  /** Pisimmän ja lyhimmän mahdollisen radan ero. */
  spread: number;
  /** Eri rastit TM35-metreinä. */
  controls: { id: string; pos: Point; type: TerrainType | null; at: number }[];
  /** Lähimmän toisen rastin etäisyys jokaisesta rastista. */
  nearest: number[];
  /** Radan peittämä osuus kartta-alasta (kupera alue lähdöstä, rasteista ja maalista). */
  mapUse: number;
}

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);
const MAX_VARIANTS = 60;

/** Rastien järjestys, kun jokaisesta hajonnasta valitaan k:s haara. */
function sequence(ids: string[], forks: Fork[], k: number, seen = new Set<string>()): string[] {
  return ids.flatMap((id) => {
    const fork = forks.find((f) => f.fromId === id && f.branches.length > 0 && !seen.has(f.id));
    if (!fork) return [id];
    seen.add(fork.id);
    return [id, ...sequence(fork.branches[k % fork.branches.length].controlIds, forks, k, seen)];
  });
}

export function hullArea(points: Point[]): number {
  const s = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (ps: Point[]) => {
    const h: Point[] = [];
    for (const p of ps) {
      while (h.length > 1 && (h[h.length - 1][0] - h[h.length - 2][0]) * (p[1] - h[h.length - 2][1]) - (h[h.length - 1][1] - h[h.length - 2][1]) * (p[0] - h[h.length - 2][0]) <= 0) h.pop();
      h.push(p);
    }
    return h.slice(0, -1);
  };
  const hull = [...half(s), ...half([...s].reverse())];
  return Math.abs(hull.reduce((sum, p, i) => sum + p[0] * hull[(i + 1) % hull.length][1] - hull[(i + 1) % hull.length][0] * p[1], 0)) / 2;
}

/** Osuuden tiivistelmä. null, jos osuutta ei ole tarkistettu, karttaa ei ole kohdistettu tai radalta puuttuu lähtö tai maali. */
export function summarizeLeg(leg: TrainingLeg): LegSummary | null {
  const { review, georef } = leg;
  if (!review || !georef) return null;
  const { course, controls } = review;
  const world = new Map<string, Point>();
  for (const id of courseControlIds(course)) if (controls[id]) world.set(id, pixelToTm35(georef, controls[id].pos));
  const paths = new Map<string, { points: Point[]; length: number }>();
  const path = (a: string, b: string) => {
    const key = legKey(a, b);
    let p = paths.get(key);
    if (!p) {
      const points = [world.get(a)!, ...(course.legs[key]?.bends ?? []).map((q) => pixelToTm35(georef, q)), world.get(b)!];
      p = { points, length: points.slice(1).reduce((s, q, i) => s + dist(points[i], q), 0) };
      paths.set(key, p);
    }
    return p;
  };

  const forks = forksOf(course);
  const count = Math.min(MAX_VARIANTS, forks.reduce((n, f) => (f.branches.length ? (n * f.branches.length) / gcd(n, f.branches.length) : n), 1));
  const variants: Variant[] = [];
  const at = new Map<string, number[]>();
  for (let k = 0; k < count; k++) {
    const ids = sequence(course.controlIds, forks, k).filter((id) => world.has(id));
    const kind = (id: string) => controls[id].kind;
    if (!ids.some((id) => kind(id) === 'start') || kind(ids[ids.length - 1]) !== 'finish') return null;
    const v: Variant = { length: 0, controls: 0, marked: 0, first: 0, last: 0, legs: [], turns: [], longest: { length: 0, at: 0 }, climbs: [] };
    const passed: [string, number][] = [[ids[0], 0]];
    let mid = 0;
    ids.forEach((id, i) => {
      if (kind(id) === 'control') v.controls++;
      if (i === 0) return;
      const prev = ids[i - 1];
      const p = path(prev, id);
      if (kind(prev) === 'mapissue') v.marked = p.length;
      else if (kind(id) === 'finish') v.last = p.length;
      else {
        if (kind(prev) === 'start') v.first = p.length;
        else v.legs.push(p.length);
        if (p.length > v.longest.length) {
          v.longest.length = p.length;
          mid = v.length + p.length / 2;
        }
        const up = review.climbs?.[legKey(prev, id)];
        if (up !== undefined) v.climbs.push(up);
      }
      v.length += p.length;
      passed.push([id, v.length]);
      const next = ids[i + 1];
      if (next && kind(id) === 'control') {
        const [a, b] = p.points.slice(-2), c = path(id, next).points[1];
        const t = Math.abs(Math.atan2(b[1] - a[1], b[0] - a[0]) - Math.atan2(c[1] - b[1], c[0] - b[0])) * (180 / Math.PI);
        v.turns.push(t > 180 ? 360 - t : t);
      }
    });
    if (!v.controls || !v.length) return null;
    v.longest.at = mid / v.length;
    for (const [id, d] of passed) at.set(id, [...(at.get(id) ?? []), d / v.length]);
    variants.push(v);
  }
  const position = (id: string) => {
    const xs = at.get(id);
    return xs ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
  };

  /** Haaran pituus haarautumisrastista yhdistymisrastiin; sisäkkäisistä hajonnoista lasketaan ensimmäinen haara. */
  const mergeOf = (id: string): string | null => {
    const parents = [course.controlIds, ...forks.flatMap((f) => f.branches.map((b) => b.controlIds))];
    const seq = parents.find((s) => s.includes(id));
    const next = seq?.[seq.indexOf(id) + 1];
    if (next) return next;
    const owner = forks.find((f) => f.fromId !== id && f.branches.some((b) => b.controlIds.includes(id)));
    return owner ? mergeOf(owner.fromId) : null;
  };
  const forkSummaries = forks.flatMap((f): ForkSummary[] => {
    if (f.branches.length < 2 || !world.has(f.fromId)) return [];
    const merge = mergeOf(f.fromId);
    const lens = f.branches.map((b) => {
      const ids = [f.fromId, ...sequence(b.controlIds, forks, 0, new Set([f.id])), ...(merge ? [merge] : [])].filter((id) => world.has(id));
      return ids.slice(1).reduce((s, id, i) => s + path(ids[i], id).length, 0);
    });
    return [{ at: position(f.fromId), branches: f.branches.length, controls: f.branches.reduce((s, b) => s + b.controlIds.length, 0) / f.branches.length, spread: Math.max(...lens) - Math.min(...lens) }];
  });

  const marks = [...world].filter(([id]) => controls[id].kind === 'control');
  const area = hullArea([[0, 0], [leg.width, 0], [leg.width, leg.height], [0, leg.height]].map((p) => pixelToTm35(georef, p as Point)));
  return {
    variants,
    forks: forkSummaries,
    spread: forkSummaries.reduce((s, f) => s + f.spread, 0),
    controls: marks.map(([id, pos]) => {
      const f = controls[id].feature;
      return { id, pos, type: f && (f.ok || f.conf >= SURE) ? f.type : null, at: position(id) };
    }),
    nearest: marks.length > 1 ? marks.map(([id, a]) => Math.min(...marks.filter(([o]) => o !== id).map(([, b]) => dist(a, b)))) : [],
    mapUse: area ? hullArea([...world.values()]) / area : 0,
  };
}

/** Näin läheltä rataa maastokohteet lasketaan tarjonnaksi: logot ja kartan käyttämättömät osat jäävät pois. */
export const NEARBY_M = 250;

/** Maastokohteiden määrät tyypeittäin rastien lähellä: mistä ratamestari on voinut valita. */
export function nearbyTerrain(leg: TrainingLeg, terrain: TerrainFeature[]): Partial<Record<TerrainType, number>> {
  const { review, georef } = leg;
  if (!review || !georef) return {};
  // Kohteita on yli 10 000, joten vertailu tehdään pikseleinä.
  const o = pixelToTm35(georef, [0, 0]);
  const r = NEARBY_M / (dist(o, pixelToTm35(georef, [1000, 0])) / 1000);
  const marks = Object.values(review.controls).filter((c) => c.kind === 'control').map((c) => c.pos);
  const out: Partial<Record<TerrainType, number>> = {};
  for (const f of terrain) if (marks.some((m) => dist(m, f.pos) <= r)) out[f.type] = (out[f.type] ?? 0) + 1;
  return out;
}

/** Rastivälien nousut korkeusmallista avaimella legKey. Välit, joille mallia ei ole, jäävät pois. */
export async function legClimbs(leg: TrainingLeg, apiKey: string, fetcher: typeof fetch = fetch): Promise<Record<string, number>> {
  const { review, georef } = leg;
  if (!review || !georef) return {};
  const { course, controls } = review;
  const forks = forksOf(course);
  const pairs = new Map<string, Point[]>();
  const count = Math.max(1, ...forks.map((f) => f.branches.length));
  for (let k = 0; k < count; k++) {
    const ids = sequence(course.controlIds, forks, k).filter((id) => controls[id] && controls[id].kind !== 'mapissue');
    ids.slice(1).forEach((id, i) => {
      if (controls[id].kind === 'finish') return;
      const key = legKey(ids[i], id);
      pairs.set(key, [controls[ids[i]].pos, ...(course.legs[key]?.bends ?? []), controls[id].pos]);
    });
  }
  const out: Record<string, number> = {};
  let error: unknown = null;
  for (const [key, points] of pairs) {
    try {
      out[key] = (await routeClimb(georef as Georef, points, apiKey, fetcher)).up;
    } catch (e) {
      error = e;
    }
  }
  if (!Object.keys(out).length && error) throw error;
  return out;
}
