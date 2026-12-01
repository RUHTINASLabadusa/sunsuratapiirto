import type { Point } from '../geo/affine';
import { newId, type ProjectData } from './project';

/**
 * Merkinnät: teksti, nuoli, korostuskäyrä ja (vanhoissa projekteissa) korostusympyrä.
 * Koot paperimillimetreinä, jotta ne skaalautuvat kartan mukana.
 */
export type MarkupKind = 'text' | 'arrow' | 'circle' | 'curve';

export interface Markup {
  id: string;
  kind: MarkupKind;
  color: string;
  /** 0–1 */
  opacity: number;
  /** Kierto asteina näytön suhteen (teksti) tai nuolen kierto keskipisteen ympäri. */
  rotation: number;
  /** Tekstin korkeus tai nuolen/ympyrän viivan paksuus, mm. */
  sizeMm: number;
  /** Teksti: ankkuri; nuoli: alku; ympyrä: keskipiste (kuvapikseleinä). */
  pos: Point;
  /** Nuolen kärki. */
  end?: Point;
  /** Korostusympyrän täytön peittävyys 0–1 (0 = ei täyttöä). */
  fillOpacity?: number;
  /** Korostuskäyrän pisteet kuvapikseleinä; käyrä kulkee niiden kautta pehmeästi. */
  points?: Point[];
  /** Suljettu käyrä on alue (täyttö), avoin on pelkkä viiva. */
  closed?: boolean;
  /** Ympyrän säde kuvapikseleinä. */
  radius?: number;
  text?: string;
  font?: 'Poppins' | 'Kanit';
  bold?: boolean;
  /** Tekstin tausta: ei, valkoinen reunus tai värillinen laatikko. */
  background?: 'none' | 'halo' | 'box';
}

export const MARKUP_DEFAULTS: Record<MarkupKind, Omit<Markup, 'id' | 'pos' | 'kind'>> = {
  text: { color: '#F63A64', opacity: 1, rotation: 0, sizeMm: 6, text: 'Teksti', font: 'Poppins', bold: true, background: 'halo' },
  arrow: { color: '#F63A64', opacity: 1, rotation: 0, sizeMm: 1.2 },
  circle: { color: '#F63A64', opacity: 1, rotation: 0, sizeMm: 0.8, fillOpacity: 0 },
  curve: { color: '#F63A64', opacity: 1, rotation: 0, sizeMm: 0.8, fillOpacity: 0.25 },
};

export const markupsOf = (p: ProjectData): Markup[] => p.markups ?? [];

/** Uusi merkintä saa saman lajin edellisen merkinnän tyylin. */
export function addMarkup(p: ProjectData, kind: MarkupKind, pos: Point, extra: Partial<Markup> = {}): { project: ProjectData; id: string } {
  const prev = [...markupsOf(p)].reverse().find((m) => m.kind === kind);
  const style = prev
    ? { color: prev.color, opacity: prev.opacity, sizeMm: prev.sizeMm, font: prev.font, bold: prev.bold, background: prev.background, fillOpacity: prev.fillOpacity }
    : {};
  const m: Markup = { ...MARKUP_DEFAULTS[kind], ...style, rotation: 0, id: newId('m'), kind, pos, ...extra } as Markup;
  if (kind === 'text') m.text = MARKUP_DEFAULTS.text.text;
  return { project: { ...p, markups: [...markupsOf(p), m] }, id: m.id };
}

export function updateMarkup(p: ProjectData, id: string, patch: Partial<Markup>): ProjectData {
  return { ...p, markups: markupsOf(p).map((m) => (m.id === id ? { ...m, ...patch } : m)) };
}

export function removeMarkup(p: ProjectData, id: string): ProjectData {
  return { ...p, markups: markupsOf(p).filter((m) => m.id !== id) };
}

export function moveMarkup(m: Markup, d: Point): Partial<Markup> {
  const add = (q: Point): Point => [q[0] + d[0], q[1] + d[1]];
  return { pos: add(m.pos), end: m.end ? add(m.end) : undefined, points: m.points?.map(add) };
}

/**
 * Pehmeä käyrä pisteiden kautta (Catmull–Rom, keskeinen muoto, joka ei tee silmukoita).
 * Suljetussa käyrässä viimeinen piste yhdistyy ensimmäiseen.
 */
export function smoothCurve(points: Point[], closed: boolean, steps = 12): Point[] {
  const n = points.length;
  if (n < 3) return closed && n === 2 ? [...points, points[0]] : [...points];
  const at = (i: number) => (closed ? points[((i % n) + n) % n] : points[Math.max(0, Math.min(n - 1, i))]);
  const out: Point[] = [];
  const segs = closed ? n : n - 1;
  for (let i = 0; i < segs; i++) {
    const p0 = at(i - 1);
    const p1 = at(i);
    const p2 = at(i + 1);
    const p3 = at(i + 2);
    const d = (a: Point, b: Point) => Math.max(1e-6, Math.sqrt(Math.hypot(b[0] - a[0], b[1] - a[1])));
    const t01 = d(p0, p1);
    const t12 = d(p1, p2);
    const t23 = d(p2, p3);
    // Tangentit (centripetal Catmull–Rom Hermite-muodossa).
    const m1 = [0, 1].map((k) => (p1[k] - p0[k]) / t01 - (p2[k] - p0[k]) / (t01 + t12) + (p2[k] - p1[k]) / t12).map((v) => v * t12);
    const m2 = [0, 1].map((k) => (p2[k] - p1[k]) / t12 - (p3[k] - p1[k]) / (t12 + t23) + (p3[k] - p2[k]) / t23).map((v) => v * t12);
    // Avoimen käyrän päissä tangentti suoraan seuraavaan pisteeseen.
    if (!closed && i === 0) [0, 1].forEach((k) => (m1[k] = p2[k] - p1[k]));
    if (!closed && i === segs - 1) [0, 1].forEach((k) => (m2[k] = p2[k] - p1[k]));
    for (let s = 0; s < steps; s++) {
      const t = s / steps;
      const t2 = t * t;
      const t3 = t2 * t;
      const h00 = 2 * t3 - 3 * t2 + 1;
      const h10 = t3 - 2 * t2 + t;
      const h01 = -2 * t3 + 3 * t2;
      const h11 = t3 - t2;
      out.push([0, 1].map((k) => h00 * p1[k] + h10 * m1[k] + h01 * p2[k] + h11 * m2[k]) as Point);
    }
  }
  out.push(closed ? out[0] : points[n - 1]);
  return out;
}

/** Nuolen päätepisteet kierron jälkeen (kierto keskipisteen ympäri, myötäpäivään kuvassa). */
export function arrowPoints(m: Markup): [Point, Point] {
  const a = m.pos;
  const b = m.end ?? m.pos;
  if (!m.rotation) return [a, b];
  const c: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const t = (m.rotation * Math.PI) / 180;
  const rot = (q: Point): Point => {
    const x = q[0] - c[0];
    const y = q[1] - c[1];
    return [c[0] + x * Math.cos(t) - y * Math.sin(t), c[1] + x * Math.sin(t) + y * Math.cos(t)];
  };
  return [rot(a), rot(b)];
}

/** Nuolenkärjen kolmio: kärki b, pituus ja leveys viivan paksuuden mukaan. */
export function arrowHead(a: Point, b: Point, widthPx: number): Point[] {
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const l = Math.hypot(dx, dy) || 1;
  const ux = dx / l;
  const uy = dy / l;
  const len = Math.min(widthPx * 4.5, l * 0.6);
  const half = len * 0.55;
  const base: Point = [b[0] - ux * len, b[1] - uy * len];
  return [b, [base[0] - uy * half, base[1] + ux * half], [base[0] + uy * half, base[1] - ux * half]];
}
