import Feature from 'ol/Feature';
import CircleGeom from 'ol/geom/Circle';
import LineString from 'ol/geom/LineString';
import Polygon from 'ol/geom/Polygon';
import PointGeom from 'ol/geom/Point';
import type { Point } from '../geo/affine';
import { pixelToOl } from '../geo/pixel';
import type { ProjectData } from '../model/project';
import { arrowHead, arrowPoints, markupsOf } from '../model/markups';
import type { Selection } from '../state/store';
import type { HitInfo } from './courseLayer';

interface Args {
  project: ProjectData;
  selection: Selection;
  ppm: number;
  height: number;
}

/** Teksti-, nuoli- ja korostusmerkinnät kartalle (radan ja reittien päälle). */
export function buildMarkupFeatures({ project, selection, ppm, height }: Args): Feature[] {
  const out: Feature[] = [];
  const ol = (p: Point) => pixelToOl(p, height);
  const push = (geom: CircleGeom | LineString | Polygon | PointGeom, props: Record<string, unknown>, hit?: HitInfo) => {
    const f = new Feature(geom);
    f.setProperties({ ...props, hit });
    out.push(f);
  };
  const selectedId = selection?.kind === 'markup' ? selection.id : null;
  for (const m of markupsOf(project)) {
    const w = m.sizeMm * ppm;
    const hit: HitInfo = { role: 'markup', markupId: m.id, active: true };
    const sel = m.id === selectedId;
    const base = { color: m.color, opacity: m.opacity };
    if (m.kind === 'text') {
      push(new PointGeom(ol(m.pos)), { kind: 'mtext', ...base, sizePx: w, text: m.text ?? '', font: m.font, bold: m.bold, background: m.background, rotation: m.rotation }, hit);
      if (sel) push(new PointGeom(ol(m.pos)), { kind: 'bend' });
    } else if (m.kind === 'arrow') {
      const [a, b] = arrowPoints(m);
      const head = arrowHead(a, b, w);
      // Viiva päättyy kärjen kolmion sisään, jotta pyöreä pää ei näy kärjen ohi.
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const l = Math.hypot(dx, dy) || 1;
      const headLen = Math.hypot(head[0][0] - (head[1][0] + head[2][0]) / 2, head[0][1] - (head[1][1] + head[2][1]) / 2);
      const stop: Point = [b[0] - (dx / l) * headLen * 0.6, b[1] - (dy / l) * headLen * 0.6];
      if (sel) push(new LineString([a, b].map(ol)), { kind: 'halo', widthPx: w * 0.6 });
      push(new LineString([a, stop].map(ol)), { kind: 'mstroke', ...base, widthPx: w }, hit);
      push(new Polygon([[...head, head[0]].map(ol)]), { kind: 'mfill', ...base }, hit);
      if (sel) {
        push(new PointGeom(ol(a)), { kind: 'bend' }, { role: 'mhandle', markupId: m.id, handle: 0, active: true });
        push(new PointGeom(ol(b)), { kind: 'bend' }, { role: 'mhandle', markupId: m.id, handle: 1, active: true });
      }
    } else {
      const r = m.radius ?? 10;
      if (sel) push(new CircleGeom(ol(m.pos), r), { kind: 'halo', widthPx: w * 0.6 });
      if ((m.fillOpacity ?? 0) > 0) push(new CircleGeom(ol(m.pos), r), { kind: 'mfill', color: m.color, opacity: m.fillOpacity });
      push(new CircleGeom(ol(m.pos), r), { kind: 'mstroke', ...base, widthPx: w }, hit);
      if (sel) push(new PointGeom(ol([m.pos[0] + r, m.pos[1]])), { kind: 'bend' }, { role: 'mhandle', markupId: m.id, handle: 2, active: true });
    }
  }
  return out;
}
