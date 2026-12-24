import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Feature from 'ol/Feature';
import { revealPieces } from '../model/polyline';
import { arcPoints, pointAt, visibleArcs } from '../model/gaps';
import CircleGeom from 'ol/geom/Circle';
import LineString from 'ol/geom/LineString';
import Polygon from 'ol/geom/Polygon';
import PointGeom from 'ol/geom/Point';
import { Fill, RegularShape, Stroke, Style, Text } from 'ol/style';
import type { FeatureLike } from 'ol/Feature';
import type { Point } from '../geo/affine';
import { pixelToOl } from '../geo/pixel';
import { courseGeometry, IOF_MM, startPolygon } from '../model/geometry';
import { activeCourse, courseControlIds, IOF_PURPLE, type ProjectData } from '../model/project';
import type { Selection } from '../state/store';

/** Ominaisuudet, joilla kohde tunnistetaan klikatessa. */
export interface HitInfo {
  role: 'control' | 'leg' | 'bend' | 'flag' | 'number' | 'route' | 'vertex' | 'info' | 'markup' | 'mhandle' | 'gap' | 'track' | 'trackHandle' | 'terrain';
  terrainId?: string;
  /** GPX-reitti; trackHandle: handle 0 = rajauksen alku, 1 = loppu. */
  trackId?: string;
  /** Ympyrän katkon järjestysnumero ja pää (handle 0 = alku, 1 = loppu). */
  gapIndex?: number;
  markupId?: string;
  /** Merkinnän kahva: 0 nuolen alku, 1 nuolen kärki, 2 ympyrän säde. */
  handle?: number;
  numberKey?: string;
  routeId?: string;
  vertexIndex?: number;
  controlId?: string;
  courseId?: string;
  key?: string;
  bendIndex?: number;
  segment?: number;
  /** Kuuluuko kohde aktiiviseen rataan. */
  active: boolean;
}

const SELECT = '#F63A64';

/** Tyylit lasketaan resoluution mukaan, jotta symbolit pysyvät oikean kokoisina kartalla. */
function styleFn(feature: FeatureLike, resolution: number): Style | Style[] {
  const kind = feature.get('kind') as string;
  const color = feature.get('color') as string;
  const w = Math.max(1, (feature.get('widthPx') as number) / resolution);
  const opacity = (feature.get('opacity') as number | undefined) ?? 1;
  const c = opacity < 1 && color ? withAlpha(color, opacity) : color;
  switch (kind) {
    case 'stroke':
      return new Style({
        stroke: new Stroke({ color: c, width: w, lineCap: 'round', lineJoin: 'round' }),
        // Lähes läpinäkyvä täyttö, jotta rastin voi valita klikkaamalla myös ympyrän sisältä.
        fill: feature.get('hit') ? new Fill({ color: 'rgba(255,255,255,0.01)' }) : undefined,
      });
    case 'dash': {
      // Viitoitettu reitti: katkoviiva IOF-mitoilla (kuvapikseleistä näytön pikseleiksi).
      const [dash, gap] = feature.get('dashPx') as [number, number];
      return new Style({ stroke: new Stroke({ color: c, width: w, lineCap: 'butt', lineJoin: 'round', lineDash: [dash / resolution, gap / resolution] }) });
    }
    case 'bar':
      return new Style({ stroke: new Stroke({ color: c, width: w, lineCap: 'butt' }) });
    case 'flag':
      return new Style({
        image: new RegularShape({ points: 3, radius: 7, angle: 0, fill: new Fill({ color: '#FFFFFF' }), stroke: new Stroke({ color: SELECT, width: 2 }) }),
      });
    case 'none':
      return new Style({ stroke: new Stroke({ color: 'rgba(255,255,255,0.01)', width: 12 }) });
    case 'forbidden':
      // Kielletty alue (IOF 709): pystyraidoitus ja reunaviiva.
      return new Style({ fill: new Fill({ color: forbiddenPattern() ?? withAlpha(IOF_PURPLE, 0.3) }), stroke: new Stroke({ color: c, width: w }) });
    case 'halo':
      return new Style({ stroke: new Stroke({ color: 'rgba(246,58,100,0.35)', width: w * 5, lineCap: 'round', lineJoin: 'round' }) });
    case 'number': {
      const size = (feature.get('sizePx') as number) / resolution;
      return new Style({
        text: new Text({
          text: feature.get('text') as string,
          font: `${Math.max(6, size).toFixed(1)}px Arial, Helvetica, sans-serif`,
          fill: new Fill({ color: c }),
          stroke: new Stroke({ color: 'rgba(255,255,255,0.85)', width: Math.max(1, size * 0.12) }),
          rotateWithView: false,
        }),
      });
    }
    case 'route': {
      const style = feature.get('lineStyle') as string;
      const dash = style === 'dash' ? [w * 3, w * 2] : style === 'dot' ? [0.1, w * 2] : undefined;
      return new Style({ stroke: new Stroke({ color: c, width: w, lineCap: 'round', lineJoin: 'round', lineDash: dash }) });
    }
    case 'casing':
      // Reunus himmenee nopeammin kuin reitti, jotta läpinäkyvä reitti ei jätä vaaleaa juovaa radan päälle.
      return new Style({ stroke: new Stroke({ color: `rgba(255,255,255,${0.7 * opacity ** 3})`, width: w, lineCap: 'round', lineJoin: 'round' }) });
    case 'draft':
      return new Style({ stroke: new Stroke({ color: c, width: Math.max(2, w), lineDash: [8, 6], lineCap: 'round' }) });
    case 'info': {
      const size = (feature.get('sizePx') as number) / resolution;
      const px = Math.max(10, Math.min(28, size));
      return new Style({
        text: new Text({
          text: feature.get('text') as string,
          font: `600 ${px.toFixed(1)}px Poppins, Arial, sans-serif`,
          fill: new Fill({ color: '#FFFFFF' }),
          backgroundFill: new Fill({ color }),
          padding: [px * 0.25, px * 0.5, px * 0.15, px * 0.5],
          textAlign: 'center',
          rotateWithView: false,
        }),
      });
    }
    case 'mstroke':
      if (!(feature.get('widthPx') > 0)) return new Style({ stroke: new Stroke({ color: 'rgba(0,0,0,0.01)', width: 6 }) });
      return new Style({ stroke: new Stroke({ color: c, width: w, lineCap: 'round', lineJoin: 'round' }) });
    case 'mfill':
      return new Style({ fill: new Fill({ color: c }) });
    case 'mtext': {
      const size = (feature.get('sizePx') as number) / resolution;
      const bg = feature.get('background') as string;
      const font = `${feature.get('bold') ? 700 : 500} ${Math.max(4, size).toFixed(1)}px ${feature.get('font') ?? 'Poppins'}, Arial, sans-serif`;
      return new Style({
        text: new Text({
          text: feature.get('text') as string,
          font,
          fill: new Fill({ color: bg === 'box' ? `rgba(255,255,255,${opacity})` : c }),
          stroke: bg === 'halo' ? new Stroke({ color: `rgba(255,255,255,${0.9 * opacity})`, width: Math.max(2, size * 0.18) }) : undefined,
          backgroundFill: bg === 'box' ? new Fill({ color: c }) : undefined,
          padding: bg === 'box' ? [size * 0.15, size * 0.35, size * 0.05, size * 0.35] : undefined,
          rotation: ((feature.get('rotation') as number) * Math.PI) / 180,
          rotateWithView: false,
        }),
      });
    }
    case 'vertex':
      return new Style({
        image: new RegularShape({
          points: 4,
          radius: feature.get('selected') ? 7 : 5,
          angle: Math.PI / 4,
          fill: new Fill({ color: '#FFFFFF' }),
          stroke: new Stroke({ color: color ?? SELECT, width: 2 }),
        }),
      });
    case 'bend':
      return new Style({
        image: new RegularShape({
          points: 4,
          radius: 6,
          angle: Math.PI / 4,
          fill: new Fill({ color: '#FFFFFF' }),
          stroke: new Stroke({ color: SELECT, width: 2 }),
        }),
      });
    default:
      return new Style();
  }
}

let pattern: CanvasPattern | null | undefined;
/** Violetti pystyraidoitus kiellettyjen alueiden täyttöön (luodaan kerran). */
function forbiddenPattern(): CanvasPattern | null {
  if (pattern !== undefined) return pattern;
  pattern = null;
  if (typeof document === 'undefined') return pattern;
  const cv = document.createElement('canvas');
  cv.width = 8;
  cv.height = 8;
  const ctx = cv.getContext('2d');
  if (!ctx) return pattern;
  ctx.fillStyle = IOF_PURPLE;
  ctx.fillRect(0, 0, 3, 8);
  pattern = ctx.createPattern(cv, 'repeat');
  return pattern;
}

function withAlpha(hex: string, a: number): string {
  const m = hex.replace('#', '');
  const n = parseInt(m.length === 3 ? m.split('').map((x) => x + x).join('') : m, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Muokkauskahvat ja valintakorostukset piirretään aina peittävinä ratapainatuksen päälle. */
export const HANDLE_KINDS = new Set(['bend', 'flag', 'halo', 'vertex', 'draft']);

/**
 * Ratapainatuksen taso. Oma className antaa tasolle oman canvasin, jolloin sille voi asettaa
 * CSS:n mix-blend-moden (multiply) ja peittävyyden muuttamatta reittejä ja merkintöjä.
 */
export function createCourseLayer() {
  const source = new VectorSource();
  const layer = new VectorLayer({
    source,
    style: styleFn,
    className: 'ol-layer course-overprint',
    updateWhileAnimating: true,
    updateWhileInteracting: true,
  });
  layer.on('prerender', (e) => {
    const el = (e.context as CanvasRenderingContext2D | undefined)?.canvas?.parentElement;
    const mode = layer.get('blend') === 'multiply' ? 'multiply' : 'normal';
    if (el && el.style.mixBlendMode !== mode) el.style.mixBlendMode = mode;
  });
  return { layer, source };
}

/** Reittien, merkintöjen ja muokkauskahvojen taso ratapainatuksen päällä. */
export function createOverlayLayer() {
  const source = new VectorSource();
  const layer = new VectorLayer({ source, style: styleFn, updateWhileAnimating: true, updateWhileInteracting: true });
  return { layer, source };
}

interface BuildArgs {
  project: ProjectData;
  selection: Selection;
  ppm: number;
  height: number;
  /** Muiden ratojen rastit (true) tai lähtöpaikat ('mapissue') himmennettyinä uudelleenkäyttöä varten. */
  showOtherControls: boolean | 'mapissue';
  /** Esitystila: vain aktiivinen rata ja (jos annettu) vain nämä rastivälit. */
  /** Esitystila: näytettävät rastivälit ja piirtoanimaation eteneminen (0–1) rastiväleittäin. */
  presentation?: { legKeys: Set<string> | null; legProgress?: Record<string, number> };
  /**
   * Rakennetaanko kaikki ('all'), vain aktiivinen rata apukohteineen ('active') vai vain muut näkyvät radat
   * ('others'). Muut radat eivät muutu aktiivisen radan muokkauksessa, joten ne voidaan pitää välimuistissa.
   */
  part?: 'all' | 'active' | 'others';
}

/** Muiden näkyvien ratojen välimuistiavain: muuttuu vain, kun niiden piirtoon vaikuttava tieto muuttuu. */
export function othersKey(project: ProjectData, ppm: number, height: number): string {
  if (project.showAll) return 'showAll';
  const parts: unknown[] = [ppm, height, project.activeCourseId];
  const others = project.courses.filter((c) => c.visible && c.id !== project.activeCourseId);
  for (const c of others) {
    parts.push(c);
    for (const id of courseControlIds(c)) {
      const k = project.controls[id];
      if (k) parts.push(id, k.pos[0], k.pos[1], k.code, k.gaps ?? null);
    }
  }
  return JSON.stringify(parts);
}

/** Rakentaa ratojen kohteet kartalle. */
export function buildCourseFeatures({ project, selection, ppm, height, showOtherControls, presentation, part = 'all' }: BuildArgs): Feature[] {
  const out: Feature[] = [];
  const ol = (p: Point) => pixelToOl(p, height);
  const active = activeCourse(project);
  const selectedControl = selection?.kind === 'control' ? selection.id : null;
  const selectedLeg = selection && (selection.kind === 'leg' || selection.kind === 'bend') ? selection.key : null;

  const push = (geom: CircleGeom | LineString | Polygon | PointGeom, props: Record<string, unknown>, hit?: HitInfo) => {
    const f = new Feature(geom);
    f.setProperties({ ...props, hit });
    out.push(f);
  };

  const selectedGap = selection?.kind === 'gap' ? selection : null;
  const gapControl = selectedGap ? selectedGap.controlId : selectedControl;
  /** Rastiympyrä katkoineen. Osuma-alue on aina koko ympyrä, jotta katkon kohdalta voi myös valita. */
  const ring = (controlId: string, center: Point, r: number, style: Record<string, unknown>, hit?: HitInfo) => {
    const gaps = project.controls[controlId]?.gaps;
    if (!gaps?.length) {
      push(new CircleGeom(ol(center), r), style, hit);
      return;
    }
    for (const [start, len] of visibleArcs(gaps)) push(new LineString(arcPoints(center, r, start, len).map(ol)), style);
    push(new CircleGeom(ol(center), r), { ...style, opacity: 0 }, hit);
  };
  /** Valitun rastin katkojen päät raahattavina kahvoina. */
  const gapHandles = (controlId: string, center: Point, r: number) => {
    if (controlId !== gapControl) return;
    (project.controls[controlId]?.gaps ?? []).forEach((g, i) => {
      const sel = selectedGap?.index === i;
      if (sel) push(new LineString(arcPoints(center, r, g[0], ((g[1] - g[0]) % 360 + 360) % 360 || 360).map(ol)), { kind: 'halo', widthPx: 0.35 * ppm });
      [0, 1].forEach((end) => push(new PointGeom(ol(pointAt(center, r, g[end]))), { kind: 'bend' }, { role: 'gap', controlId, gapIndex: i, handle: end, active: true }));
    });
  };

  // Kielletyt alueet piirretään ratojen alle.
  if (part !== 'others')
    for (const poly of project.forbidden ?? []) {
      if (poly.length < 3) continue;
      push(new Polygon([[...poly, poly[0]].map(ol)]), { kind: 'forbidden', color: IOF_PURPLE, widthPx: 0.35 * ppm, opacity: 1 });
    }

  // Kaikki rastit -näkymä: jokainen rasti koodeineen, ei ratoja eikä rastivälejä.
  if (project.showAll && !presentation) {
    if (part === 'others') return out;
    const r = (IOF_MM.circleDiameter / 2) * ppm;
    const rStart = (IOF_MM.startSide / Math.sqrt(3)) * ppm;
    const base = { color: IOF_PURPLE, widthPx: 0.35 * ppm, opacity: 1 };
    for (const c of Object.values(project.controls)) {
      const hit: HitInfo = { role: 'control', controlId: c.id, active: true };
      const halo = selectedControl === c.id;
      if (c.kind === 'mapissue') {
        const half = (IOF_MM.mapIssueLength / 2) * ppm;
        const geom = () => new LineString([ol([c.pos[0] - half, c.pos[1]]), ol([c.pos[0] + half, c.pos[1]])]);
        if (halo) push(geom(), { kind: 'halo', widthPx: base.widthPx });
        push(geom(), { kind: 'bar', ...base, widthPx: IOF_MM.mapIssueWidth * ppm }, hit);
      } else if (c.kind === 'start') {
        const poly = startPolygon(c.pos, [c.pos[0], c.pos[1] - 1], rStart);
        const geom = () => new Polygon([[...poly, poly[0]].map(ol)]);
        if (halo) push(geom(), { kind: 'halo', widthPx: base.widthPx });
        push(geom(), { kind: 'stroke', ...base }, hit);
      } else if (c.kind === 'finish') {
        if (halo) push(new CircleGeom(ol(c.pos), (IOF_MM.finishOuter / 2) * ppm), { kind: 'halo', widthPx: base.widthPx });
        ring(c.id, c.pos, (IOF_MM.finishInner / 2) * ppm, { kind: 'stroke', ...base });
        ring(c.id, c.pos, (IOF_MM.finishOuter / 2) * ppm, { kind: 'stroke', ...base }, hit);
        gapHandles(c.id, c.pos, (IOF_MM.finishOuter / 2) * ppm);
      } else {
        if (halo) push(new CircleGeom(ol(c.pos), r), { kind: 'halo', widthPx: base.widthPx });
        ring(c.id, c.pos, r, { kind: 'stroke', ...base }, hit);
        gapHandles(c.id, c.pos, r);
      }
      const off = (c.kind === 'finish' ? (IOF_MM.finishOuter / 2) * ppm : c.kind === 'start' ? rStart : c.kind === 'mapissue' ? r * 0.6 : r) * 1.15;
      push(new PointGeom(ol([c.pos[0] + off, c.pos[1] - off])), { kind: 'number', color: IOF_PURPLE, sizePx: IOF_MM.numberHeight * ppm, text: c.code, opacity: 1 });
    }
    return out;
  }

  // Muiden ratojen rastit himmennettyinä, kun lisätään rasteja (uudelleenkäyttöä varten).
  if (showOtherControls && active && part !== 'others') {
    const r = (IOF_MM.circleDiameter / 2) * ppm;
    const kind = showOtherControls === 'mapissue' ? 'mapissue' : 'control';
    const half = (IOF_MM.mapIssueLength / 2) * ppm;
    for (const c of Object.values(project.controls)) {
      if (c.kind !== kind || courseControlIds(active).includes(c.id)) continue;
      const hit: HitInfo = { role: 'control', controlId: c.id, active: false };
      if (kind === 'mapissue') {
        push(new LineString([ol([c.pos[0] - half, c.pos[1]]), ol([c.pos[0] + half, c.pos[1]])]), { kind: 'bar', color: active.color, widthPx: IOF_MM.mapIssueWidth * ppm, opacity: 0.35 }, hit);
        continue;
      }
      push(new CircleGeom(ol(c.pos), r), { kind: 'stroke', color: active.color, widthPx: 0.3 * ppm, opacity: 0.35 }, hit);
      push(new PointGeom(ol([c.pos[0] + r * 1.1, c.pos[1] - r * 1.1])), { kind: 'number', color: active.color, sizePx: 2.6 * ppm, text: c.code, opacity: 0.5 });
    }
  }

  // Aktiivinen rata piirretään viimeisenä, jotta se on päällimmäisenä.
  const courses = project.courses
    .filter((c) => (c.visible && !presentation) || c.id === project.activeCourseId)
    .filter((c) => part === 'all' || (part === 'active') === (c.id === project.activeCourseId));
  courses.sort((a, b) => (a.id === project.activeCourseId ? 1 : 0) - (b.id === project.activeCourseId ? 1 : 0));
  for (const course of courses) {
    const isActive = course.id === project.activeCourseId;
    const g = courseGeometry(project, course, ppm);
    const keys = presentation?.legKeys;
    if (keys) {
      // Esitystila: vain näytettävät rastivälit ja niiden päiden rastit.
      g.legs = g.legs.filter((l) => keys.has(l.key));
      const ids = new Set(g.legs.flatMap((l) => [l.fromId, l.toId]));
      g.starts = g.starts.filter((x) => ids.has(x.controlId));
      g.mapIssues = g.mapIssues.filter((x) => ids.has(x.controlId));
      g.circles = g.circles.filter((x) => ids.has(x.controlId));
      g.finishes = g.finishes.filter((x) => ids.has(x.controlId));
      // Numerot vain niistä esiintymistä, joihin näytettävät välit liittyvät (sama rasti voi olla radalla useasti).
      const nodes = new Set(g.legs.flatMap((l) => l.nodeKeys));
      g.numbers = g.numbers.filter((x) => nodes.has(x.key));
      // Piirtoanimaatio: viiva kasvaa, ja kohderasti tulee näkyviin, kun viiva saavuttaa sen.
      const prog = presentation.legProgress ?? {};
      const growing = g.legs.filter((l) => (prog[l.key] ?? 1) < 1);
      if (growing.length) {
        const done = g.legs.filter((l) => (prog[l.key] ?? 1) >= 1);
        const doneIds = new Set(done.flatMap((l) => [l.fromId, l.toId]));
        const fromIds = new Set(growing.map((l) => l.fromId));
        const waiting = new Set(growing.map((l) => l.toId).filter((id) => !doneIds.has(id) && !fromIds.has(id)));
        g.legs = g.legs.map((l) =>
          (prog[l.key] ?? 1) < 1 ? { ...l, pieces: revealPieces(l.path, l.pieces, prog[l.key]), flagged: revealPieces(l.path, l.flagged, prog[l.key]) } : l,
        );
        g.starts = g.starts.filter((x) => !waiting.has(x.controlId));
        g.mapIssues = g.mapIssues.filter((x) => !waiting.has(x.controlId));
        g.circles = g.circles.filter((x) => !waiting.has(x.controlId));
        g.finishes = g.finishes.filter((x) => !waiting.has(x.controlId));
        g.numbers = g.numbers.filter((x) => !waiting.has(x.controlId));
      }
    }
    const opacity = isActive ? 1 : 0.55;
    const st = (color: string) => ({ kind: 'stroke', color, widthPx: g.lineWidthPx, opacity });

    for (const leg of g.legs) {
      const selected = isActive && leg.key === selectedLeg;
      if (selected) push(new LineString(leg.path.map(ol)), { kind: 'halo', widthPx: g.lineWidthPx });
      for (const piece of leg.pieces) push(new LineString(piece.map(ol)), st(leg.color));
      for (const piece of leg.flagged) push(new LineString(piece.map(ol)), { ...st(leg.color), kind: 'dash', dashPx: g.dashPx });
      // Näkymätön, leveämpi osuma-alue koko rastivälille (myös katkojen kohdalle).
      push(new LineString(leg.path.map(ol)), { kind: 'none' }, { role: 'leg', courseId: course.id, key: leg.key, active: isActive });
      if (selected) {
        const bends = leg.path.slice(1, -1);
        bends.forEach((b, i) => push(new PointGeom(ol(b)), { kind: 'bend' }, { role: 'bend', courseId: course.id, key: leg.key, bendIndex: i, active: true }));
        if (leg.flagAt) push(new PointGeom(ol(leg.flagAt)), { kind: 'flag' }, { role: 'flag', courseId: course.id, key: leg.key, active: true });
      }
    }
    for (const m of g.mapIssues) {
      const geom = () => new LineString([ol(m.a), ol(m.b)]);
      if (isActive && selectedControl === m.controlId) push(geom(), { kind: 'halo', widthPx: g.lineWidthPx });
      push(geom(), { kind: 'bar', color: m.color, widthPx: m.widthPx, opacity }, { role: 'control', controlId: m.controlId, courseId: course.id, active: isActive });
    }
    for (const s of g.starts) {
      if (isActive && selectedControl === s.controlId) push(new Polygon([[...s.polygon, s.polygon[0]].map(ol)]), { kind: 'halo', widthPx: g.lineWidthPx });
      push(new Polygon([[...s.polygon, s.polygon[0]].map(ol)]), st(s.color), { role: 'control', controlId: s.controlId, courseId: course.id, active: isActive });
    }
    for (const c of g.circles) {
      if (isActive && selectedControl === c.controlId) push(new CircleGeom(ol(c.center), c.r), { kind: 'halo', widthPx: g.lineWidthPx });
      ring(c.controlId, c.center, c.r, st(c.color), { role: 'control', controlId: c.controlId, courseId: course.id, active: isActive });
      if (isActive) gapHandles(c.controlId, c.center, c.r);
    }
    for (const f of g.finishes) {
      if (isActive && selectedControl === f.controlId) push(new CircleGeom(ol(f.center), f.rOuter), { kind: 'halo', widthPx: g.lineWidthPx });
      ring(f.controlId, f.center, f.rInner, st(f.color));
      ring(f.controlId, f.center, f.rOuter, st(f.color), { role: 'control', controlId: f.controlId, courseId: course.id, active: isActive });
      if (isActive) gapHandles(f.controlId, f.center, f.rOuter);
    }
    for (const n of g.numbers) {
      push(
        new PointGeom(ol(n.pos)),
        { kind: 'number', color: n.color, sizePx: g.numberPx, text: n.text, opacity },
        { role: 'number', controlId: n.controlId, courseId: course.id, numberKey: n.key, active: isActive },
      );
    }
  }
  return out;
}

/** Lähin murtoviivan osa ja sille projisoitu piste (kulmapisteen lisäämiseen). */
export function nearestSegment(path: Point[], p: Point): { segment: number; point: Point } {
  let best = { segment: 0, point: path[0], d: Infinity };
  for (let i = 0; i < path.length - 1; i++) {
    const a = path[i];
    const b = path[i + 1];
    const ab: Point = [b[0] - a[0], b[1] - a[1]];
    const L = ab[0] * ab[0] + ab[1] * ab[1];
    const t = L === 0 ? 0 : Math.max(0, Math.min(1, ((p[0] - a[0]) * ab[0] + (p[1] - a[1]) * ab[1]) / L));
    const q: Point = [a[0] + ab[0] * t, a[1] + ab[1] * t];
    const d = Math.hypot(p[0] - q[0], p[1] - q[1]);
    if (d < best.d) best = { segment: i, point: q, d };
  }
  return { segment: best.segment, point: best.point };
}
