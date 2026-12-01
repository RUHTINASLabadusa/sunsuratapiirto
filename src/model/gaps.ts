import type { Point } from '../geo/affine';
import type { ProjectData } from './project';

/**
 * Rastiympyrän katkot. Katko on kaari [alku, loppu] asteina pohjoisesta (kuvan yläreunasta)
 * myötäpäivään; kaari kulkee alusta loppuun myötäpäivään.
 */
export type Gap = [number, number];

export const DEFAULT_GAP_DEG = 30;

export const norm = (deg: number) => ((deg % 360) + 360) % 360;

/** Kulma keskipisteestä pisteeseen (pohjoisesta myötäpäivään, kuvapikseleissä y alaspäin). */
export function angleOf(center: Point, p: Point): number {
  return norm((Math.atan2(p[0] - center[0], -(p[1] - center[1])) * 180) / Math.PI);
}

export function pointAt(center: Point, r: number, deg: number): Point {
  const t = (deg * Math.PI) / 180;
  return [center[0] + r * Math.sin(t), center[1] - r * Math.cos(t)];
}

const span = (g: Gap) => {
  const s = norm(g[1] - g[0]);
  return s === 0 ? 360 : s;
};

/** Näkyvät kaaret [alku, pituus] asteina, kun katkot jätetään pois. */
export function visibleArcs(gaps: Gap[]): [number, number][] {
  if (gaps.length === 0) return [[0, 360]];
  // Katkot alkukulman mukaan, päällekkäiset yhdistetään.
  const iv = gaps.map((g) => [norm(g[0]), norm(g[0]) + span(g)] as [number, number]).sort((a, b) => a[0] - b[0]);
  const merged: [number, number][] = [];
  for (const [a, b] of iv) {
    const last = merged[merged.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else merged.push([a, b]);
  }
  // Viimeinen katko voi jatkua 360°:n yli ja peittää alun.
  const first = merged[0];
  const last = merged[merged.length - 1];
  if (merged.length > 1 && last[1] - 360 >= first[0]) {
    first[0] = last[0] - 360;
    first[1] = Math.max(first[1], last[1] - 360);
    merged.pop();
  }
  if (merged.length === 1 && merged[0][1] - merged[0][0] >= 360) return [];
  const arcs: [number, number][] = [];
  for (let i = 0; i < merged.length; i++) {
    const end = merged[i][1];
    const nextStart = i + 1 < merged.length ? merged[i + 1][0] : merged[0][0] + 360;
    if (nextStart - end > 1e-6) arcs.push([norm(end), nextStart - end]);
  }
  return arcs;
}

/** Kaari murtoviivana (enintään 4° välein). */
export function arcPoints(center: Point, r: number, start: number, length: number): Point[] {
  const n = Math.max(2, Math.ceil(length / 4));
  return Array.from({ length: n + 1 }, (_, i) => pointAt(center, r, start + (length * i) / n));
}

export const gapsOf = (p: ProjectData, controlId: string): Gap[] => p.controls[controlId]?.gaps ?? [];

function setGaps(p: ProjectData, controlId: string, gaps: Gap[]): ProjectData {
  const c = p.controls[controlId];
  if (!c) return p;
  return { ...p, controls: { ...p.controls, [controlId]: { ...c, gaps: gaps.length ? gaps : undefined } } };
}

/** Uusi katko annettuun suuntaan. Palauttaa katkon järjestysnumeron. */
export function addGap(p: ProjectData, controlId: string, centerDeg: number, width = DEFAULT_GAP_DEG): { project: ProjectData; index: number } {
  const gaps = gapsOf(p, controlId);
  const g: Gap = [norm(centerDeg - width / 2), norm(centerDeg + width / 2)];
  return { project: setGaps(p, controlId, [...gaps, g]), index: gaps.length };
}

/** Katkon toisen pään siirto (end 0 = alku, 1 = loppu). Katko pysyy vähintään 2° levyisenä. */
export function moveGapEnd(p: ProjectData, controlId: string, index: number, end: 0 | 1, deg: number): ProjectData {
  const gaps = gapsOf(p, controlId).map((g) => [...g] as Gap);
  const g = gaps[index];
  if (!g) return p;
  g[end] = norm(deg);
  if (span(g) < 2 || span(g) > 358) return p;
  return setGaps(p, controlId, gaps);
}

export function removeGap(p: ProjectData, controlId: string, index: number): ProjectData {
  return setGaps(p, controlId, gapsOf(p, controlId).filter((_, i) => i !== index));
}

export function clearGaps(p: ProjectData, controlId: string): ProjectData {
  return setGaps(p, controlId, []);
}
