import type { Point } from '../geo/affine';
import { newId, type ProjectData } from './project';

/** Mallireitinvalinta: pisteet kartalla, nimi, väri ja tyyli. Kuuluu (valinnaisesti) radan rastiväliin. */
export interface Route {
  id: string;
  name: string;
  color: string;
  /** 0–1 */
  opacity: number;
  lineStyle: 'solid' | 'dash' | 'dot';
  /** Viivan paksuus paperimillimetreinä. */
  widthMm: number;
  points: Point[];
  courseId: string | null;
  legKey: string | null;
  visible: boolean;
  /** Tietolaatikko (nimi, pituus, ero lyhimpään) reitin vieressä. */
  infoVisible: boolean;
  /** Käsin siirretyn tietolaatikon paikka kuvapikseleinä. */
  infoPos?: Point;
  /** Nousu ja lasku MML:n korkeusmallista; sig kertoo, mille reitin muodolle ja kohdistukselle ne laskettiin. */
  climb?: RouteClimb;
}

export interface RouteClimb {
  sig: string;
  up: number;
  down: number;
}

/** "↑ 35 m ↓ 20 m" tai tyhjä, jos nousuja ei ole laskettu. */
export function climbText(r: Route): string {
  return r.climb ? `↑ ${r.climb.up} m ↓ ${r.climb.down} m` : '';
}

/** SunSu-paletti reitinvalintojen oletusväreiksi. */
export const ROUTE_COLORS = ['#F63A64', '#3D5AFE', '#00A14D', '#FF6E3E', '#1FA9E8', '#EC058B', '#00A17D', '#140B0E'];

export const routesOf = (p: ProjectData): Route[] => p.routes ?? [];

export function routesForLeg(p: ProjectData, courseId: string | null, legKey: string | null): Route[] {
  return routesOf(p).filter((r) => r.courseId === courseId && r.legKey === legKey);
}

export function addRoute(p: ProjectData, points: Point[], courseId: string | null, legKey: string | null): { project: ProjectData; id: string } {
  const all = routesOf(p);
  const siblings = routesForLeg(p, courseId, legKey);
  const used = new Set(siblings.map((r) => r.color));
  const color = ROUTE_COLORS.find((c) => !used.has(c)) ?? ROUTE_COLORS[siblings.length % ROUTE_COLORS.length];
  // Nimi: "Reitti 1, 2…" rastiväleittäin.
  let n = siblings.length + 1;
  while (siblings.some((r) => r.name === `Reitti ${n}`)) n++;
  const route: Route = {
    id: newId('rv'),
    name: `Reitti ${n}`,
    color,
    opacity: 1,
    lineStyle: 'solid',
    widthMm: 0.7,
    points,
    courseId,
    legKey,
    visible: true,
    infoVisible: true,
  };
  return { project: { ...p, routes: [...all, route] }, id: route.id };
}

export function updateRoute(p: ProjectData, id: string, patch: Partial<Route>): ProjectData {
  return { ...p, routes: routesOf(p).map((r) => (r.id === id ? { ...r, ...patch } : r)) };
}

export function removeRoute(p: ProjectData, id: string): ProjectData {
  return { ...p, routes: routesOf(p).filter((r) => r.id !== id) };
}

export function polylineLengthPx(points: Point[]): number {
  let s = 0;
  for (let i = 0; i < points.length - 1; i++) s += Math.hypot(points[i + 1][0] - points[i][0], points[i + 1][1] - points[i][1]);
  return s;
}

/** Piste murtoviivan puolivälissä (tietolaatikon oletuspaikka). */
export function midpoint(points: Point[]): Point {
  const total = polylineLengthPx(points);
  let acc = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (acc + l >= total / 2 && l > 0) {
      const t = (total / 2 - acc) / l;
      return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
    }
    acc += l;
  }
  return points[0] ?? [0, 0];
}

/** Ero saman rastivälin lyhimpään näkyvään reittiin prosentteina (lyhimmälle 0). */
export function diffToShortest(p: ProjectData, route: Route): number | null {
  const sibs = routesForLeg(p, route.courseId, route.legKey).filter((r) => r.visible && r.points.length > 1);
  if (sibs.length < 2) return null;
  const min = Math.min(...sibs.map((r) => polylineLengthPx(r.points)));
  if (min <= 0) return null;
  return (polylineLengthPx(route.points) / min - 1) * 100;
}
