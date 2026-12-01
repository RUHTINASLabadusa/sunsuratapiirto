import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import PointGeom from 'ol/geom/Point';
import type { Point } from '../geo/affine';
import { pixelToOl } from '../geo/pixel';
import type { ProjectData } from '../model/project';
import { climbText, diffToShortest, polylineLengthPx, routesOf, type Route } from '../model/routes';
import { formatNumber } from '../format';
import { truncatePolyline } from '../model/polyline';
import type { Selection } from '../state/store';
import type { HitInfo } from './courseLayer';

interface Args {
  project: ProjectData;
  selection: Selection;
  draft: Point[] | null;
  draftColor: string;
  ppm: number;
  height: number;
  mpp: number | null;
  editable: boolean;
  routeLeg: { courseId: string; key: string } | null;
  /** Piirtoanimaatio: reitin eteneminen 0–1 (puuttuva = valmis). */
  progress?: Record<string, number>;
}

/** Tietolaatikon teksti: nimi, pituus, ero lyhimpään sekä nousu ja lasku. */
export function routeInfoText(p: ProjectData, r: Route, mpp: number | null): string {
  if (!mpp) return r.name;
  const m = polylineLengthPx(r.points) * mpp;
  const diff = diffToShortest(p, r);
  const d = diff === null ? '' : diff < 0.5 ? ' · lyhin' : ` · +${formatNumber(diff, 0)} %`;
  const climb = climbText(r);
  return `${r.name}\n${formatNumber(m)} m${d}${climb ? `\n${climb}` : ''}`;
}

/** Näkyvät reitit (reitinvalintatilassa valitun rastivälin reitit). */
export function shownRoutes(project: ProjectData, routeLeg: { courseId: string; key: string } | null): Route[] {
  return routesOf(project).filter(
    (r) => r.visible && r.points.length > 1 && (!routeLeg || (r.courseId === routeLeg.courseId && r.legKey === routeLeg.key)),
  );
}

export function buildRouteFeatures({ project, selection, draft, draftColor, ppm, height, mpp, editable, routeLeg, progress }: Args): Feature[] {
  const out: Feature[] = [];
  const ol = (p: Point) => pixelToOl(p, height);
  const push = (geom: LineString | PointGeom, props: Record<string, unknown>, hit?: HitInfo) => {
    const f = new Feature(geom);
    f.setProperties({ ...props, hit });
    out.push(f);
  };
  const selectedId = selection?.kind === 'route' ? selection.id : null;
  // Reitinvalintatilassa näytetään valitun rastivälin reitit (tai kaikki, jos rastiväliä ei ole valittu).
  const routes = shownRoutes(project, routeLeg);
  for (const r of routes) {
    const t = progress?.[r.id] ?? 1;
    if (t <= 0) continue;
    const pts = t < 1 ? truncatePolyline(r.points, polylineLengthPx(r.points) * t) : r.points;
    if (pts.length < 2) continue;
    const w = r.widthMm * ppm;
    const line = () => new LineString(pts.map(ol));
    push(line(), { kind: 'casing', widthPx: w * 1.8, opacity: r.opacity });
    push(line(), { kind: 'route', color: r.color, widthPx: w, opacity: r.opacity, lineStyle: r.lineStyle }, editable ? { role: 'route', routeId: r.id, active: true } : undefined);
    // Tietolaatikko kartalla vain, jos se on kiinnitetty reitin viereen; muuten se on näytön vasemmassa alakulmassa.
    if (r.infoVisible && r.infoPos && t >= 1) {
      const pos = r.infoPos;
      push(new PointGeom(ol(pos)), { kind: 'info', color: r.color, text: routeInfoText(project, r, mpp), sizePx: 3.2 * ppm }, editable ? { role: 'info', routeId: r.id, active: true } : undefined);
    }
    if (editable && r.id === selectedId) {
      r.points.forEach((pt, i) =>
        push(
          new PointGeom(ol(pt)),
          { kind: 'vertex', color: r.color, selected: selection?.kind === 'route' && selection.vertex === i },
          { role: 'vertex', routeId: r.id, vertexIndex: i, active: true },
        ),
      );
    }
  }
  if (draft && draft.length > 0) {
    if (draft.length > 1) push(new LineString(draft.map(ol)), { kind: 'draft', color: draftColor, widthPx: 0.7 * ppm });
    draft.forEach((pt) => push(new PointGeom(ol(pt)), { kind: 'vertex', color: draftColor }));
  }
  return out;
}
