import Feature from 'ol/Feature';
import LineString from 'ol/geom/LineString';
import PointGeom from 'ol/geom/Point';
import type { Point } from '../geo/affine';
import { pixelToOl } from '../geo/pixel';
import type { Georef } from '../geo/georef';
import { lonLatToPixelFn } from '../geo/georef';
import type { ProjectData } from '../model/project';
import { PACE_BUCKETS, paceColor, paceRuns, paceSeries, tracksOf, type Track, type TrackPoint } from '../model/tracks';
import type { Selection } from '../state/store';
import type { HitInfo } from './courseLayer';

// Pikselikoordinaatit ja vauhtisarja lasketaan kerran pistetaulukkoa ja kohdistusta kohden.
const pixelCache = new WeakMap<TrackPoint[], { georef: Georef; px: Point[] }>();
const paceCache = new WeakMap<TrackPoint[], (number | null)[] | null>();

export function trackPixels(t: Track, georef: Georef): Point[] | null {
  const hit = pixelCache.get(t.points);
  if (hit && hit.georef === georef) return hit.px;
  const fn = lonLatToPixelFn(georef);
  if (!fn) return null;
  const px = t.points.map((p) => fn([p[0], p[1]]));
  pixelCache.set(t.points, { georef, px });
  return px;
}

export function trackPace(t: Track): (number | null)[] | null {
  if (!paceCache.has(t.points)) paceCache.set(t.points, paceSeries(t.points));
  return paceCache.get(t.points)!;
}

interface Args {
  project: ProjectData;
  georef: Georef | null;
  selection: Selection;
  ppm: number;
  height: number;
  editable: boolean;
}

/** GPX-reittien karttakohteet: rajattu osa yhdellä värillä tai vauhtiväreillä, valitulle rajauskahvat. */
export function buildTrackFeatures({ project, georef, selection, ppm, height, editable }: Args): Feature[] {
  const out: Feature[] = [];
  if (!georef) return out;
  const ol = (p: Point) => pixelToOl(p, height);
  const push = (geom: LineString | PointGeom, props: Record<string, unknown>, hit?: HitInfo) => {
    const f = new Feature(geom);
    f.setProperties({ ...props, hit });
    out.push(f);
  };
  const selectedId = selection?.kind === 'track' ? selection.id : null;
  for (const t of tracksOf(project)) {
    if (!t.visible || t.points.length < 2) continue;
    const px = trackPixels(t, georef);
    if (!px) continue;
    const w = t.widthMm * ppm;
    const seg = (a: number, b: number) => new LineString(px.slice(a, b + 1).map(ol));
    const hit: HitInfo | undefined = editable ? { role: 'track', trackId: t.id, active: true } : undefined;
    if (t.id === selectedId) push(seg(t.start, t.end), { kind: 'halo', widthPx: w });
    push(seg(t.start, t.end), { kind: 'casing', widthPx: w * 1.8, opacity: t.opacity });
    const series = t.colorMode === 'pace' ? trackPace(t) : null;
    if (series) {
      for (const r of paceRuns(t, series)) {
        push(seg(r.from, r.to), { kind: 'route', color: paceColor(r.bucket / (PACE_BUCKETS - 1)), widthPx: w, opacity: t.opacity, lineStyle: 'solid' });
      }
      // Osuma koko rajatulle viivalle yhdellä kohteella.
      push(seg(t.start, t.end), { kind: 'none', widthPx: w }, hit);
    } else {
      push(seg(t.start, t.end), { kind: 'route', color: t.color, widthPx: w, opacity: t.opacity, lineStyle: 'solid' }, hit);
    }
    if (editable && t.id === selectedId) {
      // Rajattu pois jäävä osa ohuena katkoviivana, jotta näkee mihin kahvaa voi vetää.
      if (t.start > 0) push(seg(0, t.start), { kind: 'draft', color: t.color, widthPx: w * 0.4 });
      if (t.end < px.length - 1) push(seg(t.end, px.length - 1), { kind: 'draft', color: t.color, widthPx: w * 0.4 });
      push(new PointGeom(ol(px[t.start])), { kind: 'vertex', color: '#00A14D', selected: true }, { role: 'trackHandle', trackId: t.id, handle: 0, active: true });
      push(new PointGeom(ol(px[t.end])), { kind: 'vertex', color: '#F63A64', selected: true }, { role: 'trackHandle', trackId: t.id, handle: 1, active: true });
    }
  }
  return out;
}
