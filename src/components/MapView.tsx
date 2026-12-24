import { useEffect, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import ImageLayer from 'ol/layer/Image';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Static from 'ol/source/ImageStatic';
import Feature from 'ol/Feature';
import { fromExtent } from 'ol/geom/Polygon';
import Projection from 'ol/proj/Projection';
import { Fill, Style } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import MouseWheelZoom from 'ol/interaction/MouseWheelZoom';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import PointerInteraction from 'ol/interaction/Pointer';
import 'ol/ol.css';
import { inAndOut } from 'ol/easing';
import { presentationSteps, shownStepRoutes, shownLegKeys, type Presentation } from '../state/presentation';
import { easeInOut } from '../model/polyline';
import { averageUpRotation, presentationView } from '../state/presentationView';
import { courseGeometry, IOF_MM } from '../model/geometry';
import { createCourseLayer, createOverlayLayer, HANDLE_KINDS, othersKey, buildCourseFeatures, nearestSegment, type HitInfo } from './courseLayer';
import { buildRouteFeatures } from './routeLayer';
import { buildTrackFeatures, trackPixels } from './trackLayer';
import { nearestTrackIndex, setTrackEnd } from '../model/tracks';
import { buildMarkupFeatures } from './markupLayer';
import { addMarkup, arrowPoints, moveMarkup, updateMarkup, type Markup } from '../model/markups';
import { updateRoute } from '../model/routes';
import { addTerrain, updateTerrain } from '../model/terrain';
import { createTerrainLayer, updateTerrainLayer } from './terrainLayer';
import { finishCurve, finishRoute } from '../state/routeDraft';
import { addGap, angleOf, moveGapEnd } from '../model/gaps';
import { pixelToOl } from '../geo/pixel';
import type { Point } from '../geo/affine';
import { olToPixel } from '../geo/pixel';
import { metersPerPixel } from '../geo/georef';
import { pxPerMm } from '../model/geometry';
import { activeCourse, addControl, addFreeControl, moveControl, setFinish, setLegBends, setLegFlagging, setMapIssue, setNumberOffset, setStart } from '../model/project';
import { MAIN, addFork, forksOf, sameSeq, seqIds, seqsContaining, type SeqRef } from '../model/forks';
import type { AppState as S } from '../state/store';
import type { AppState, Action } from '../state/store';
import { ZOOM_MAX, ZOOM_MIN } from '../state/store';

/** Näkyvissä oleva OpenLayers-kartta kuvavientiä varten. */
let activeMap: OlMap | null = null;
export const getActiveMap = () => activeMap;

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

const FIT_PADDING = [40, 40, 90, 40]; // alapalkki jää kartan alle

/**
 * OpenLayers-karttanäkymä. Kartta on kuvan pikselikoordinaatistossa, joten se näkyy aina
 * vääristymättä; kohdistusta käytetään vain etäisyyksien laskemiseen.
 */
export function MapView({ state, dispatch }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const olMap = useRef<OlMap | null>(null);
  const imageLayer = useRef<ImageLayer<Static> | null>(null);
  const paperLayer = useRef<VectorLayer | null>(null);
  const zoomRef = useRef(state.zoom);
  zoomRef.current = state.zoom;
  const map = state.map;
  const course = useRef(createCourseLayer());
  const overlay = useRef(createOverlayLayer());
  const terrain = useRef(createTerrainLayer());
  /** Muiden näkyvien ratojen kohteet välimuistissa (ks. othersKey). */
  const othersCache = useRef<{ key: string; features: Feature[] } | null>(null);
  const stateRef = useRef<S>(state);
  stateRef.current = state;
  const ppm = map ? pxPerMm(state.project, map.georef ? metersPerPixel(map.georef, map.width, map.height) : null) : 1;
  const ppmRef = useRef(ppm);
  ppmRef.current = ppm;

  // Kartta luodaan kerran.
  useEffect(() => {
    if (!el.current) return;
    const m = new OlMap({
      target: el.current,
      controls: [],
      interactions: defaultInteractions({
        altShiftDragRotate: false,
        pinchRotate: false,
        doubleClickZoom: false,
        keyboard: false,
        mouseWheelZoom: false,
      }).extend([
        // Alt+rulla kääntää ja Ctrl+rulla hienosäätää, joten tavallinen zoom vain ilman niitä.
        new MouseWheelZoom({
          condition: (e: MapBrowserEvent) => {
            const w = e.originalEvent as WheelEvent;
            return !w.altKey && !w.ctrlKey;
          },
        }),
      ]),
    });
    olMap.current = m;
    activeMap = m;

    const hitAt = (pixel: number[]): HitInfo | undefined => {
      let found: HitInfo | undefined;
      m.forEachFeatureAtPixel(
        pixel,
        (f) => {
          const h = f.get('hit') as HitInfo | undefined;
          if (!h) return undefined;
          // Rastit, kulmapisteet ja tietolaatikot ennen viivoja; reitinvalinnan viiva ennen rastiväliä.
          const rank = (x: HitInfo) => (x.role === 'leg' || x.role === 'terrain' ? 0 : x.role === 'route' || x.role === 'track' ? 1 : 2);
          if (!found || rank(h) > rank(found)) found = h;
          return rank(h) === 2 ? true : undefined;
        },
        { hitTolerance: 6, layerFilter: (l) => l === course.current.layer || l === overlay.current.layer || l === terrain.current.layer },
      );
      return found;
    };
    const toPx = (coord: number[]) => {
      const h = stateRef.current.map?.height ?? 0;
      return olToPixel(coord, h);
    };

    // Vetäminen: rastin tai kulmapisteen siirto.
    let dragging: HitInfo | null = null;
    let lastPos: [number, number] = [0, 0];
    let newMarkup: { id: string; start: [number, number] } | null = null;
    const drag = new PointerInteraction({
      handleDownEvent: (e) => {
        const st = stateRef.current;
        if (st.presentation || st.exportOpen) return false;
        if ((e.originalEvent as PointerEvent).button !== 0) return false;
        if ((e.originalEvent as PointerEvent).altKey) return false;
        const h = hitAt(e.pixel);
        // Nuoli piirretään vetämällä.
        if (st.tool === 'nuoli' && st.map && h?.role !== 'mhandle') {
          const pos = toPx(e.coordinate);
          dispatch({ type: 'beginGesture' });
          const r = addMarkup(st.project, 'arrow', pos, { end: pos });
          dispatch({ type: 'edit', project: r.project, selection: { kind: 'markup', id: r.id }, history: false });
          dragging = { role: 'mhandle', markupId: r.id, handle: 1, active: true };
          newMarkup = { id: r.id, start: pos };
          return true;
        }
        // Korostuskäyrää piirrettäessä klikkaukset lisäävät pisteitä (karttaa voi silti siirtää vetämällä).
        if (st.curveDraft) return false;
        // GPX-reitin rajauskahvan veto.
        if (h?.role === 'trackHandle' && h.trackId) {
          dragging = h;
          dispatch({ type: 'beginGesture' });
          dispatch({ type: 'select', selection: { kind: 'track', id: h.trackId } });
          return true;
        }
        // Rastiympyrän katkon pään veto.
        if (h?.role === 'gap' && h.controlId !== undefined && h.gapIndex !== undefined) {
          dragging = h;
          dispatch({ type: 'beginGesture' });
          dispatch({ type: 'select', selection: { kind: 'gap', controlId: h.controlId, index: h.gapIndex } });
          return true;
        }
        if (h && (h.role === 'markup' || h.role === 'mhandle')) {
          dragging = h;
          lastPos = toPx(e.coordinate);
          dispatch({ type: 'beginGesture' });
          dispatch({ type: 'select', selection: { kind: 'markup', id: h.markupId! } });
          return true;
        }
        // Maastokohdetta siirretään vain valittuna, ettei kartan veto siirrä kohteita vahingossa.
        if (h?.role === 'terrain') {
          if (st.selection?.kind !== 'terrain' || st.selection.id !== h.terrainId) return false;
          dragging = h;
          dispatch({ type: 'beginGesture' });
          return true;
        }
        if (!h || !h.active) return false;
        if (st.mode === 'rata' && h.role !== 'control' && h.role !== 'bend' && h.role !== 'flag' && h.role !== 'number') return false;
        if (st.mode === 'reitit' && (st.routeDraft || (h.role !== 'vertex' && h.role !== 'info'))) return false;
        dragging = h;
        dispatch({ type: 'beginGesture' });
        return true;
      },
      handleDragEvent: (e) => {
        const st = stateRef.current;
        if (!dragging) return;
        const pos = toPx(e.coordinate);
        if ((dragging.role === 'markup' || dragging.role === 'mhandle') && dragging.markupId) {
          const mk = (st.project.markups ?? []).find((x) => x.id === dragging!.markupId);
          if (!mk) return;
          let patch: Partial<Markup>;
          if (dragging.role === 'markup') {
            patch = moveMarkup(mk, [pos[0] - lastPos[0], pos[1] - lastPos[1]]);
            lastPos = pos;
          } else if ((dragging.handle ?? 0) >= 10) {
            const i = dragging.handle! - 10;
            patch = { points: (mk.points ?? []).map((q, k) => (k === i ? pos : q)), pos: i === 0 ? pos : mk.pos };
          } else if (dragging.handle === 2) patch = { radius: Math.max(1, Math.hypot(pos[0] - mk.pos[0], pos[1] - mk.pos[1])) };
          else patch = dragging.handle === 0 ? { pos, rotation: 0, end: arrowPoints(mk)[1] } : { end: pos, rotation: 0, pos: arrowPoints(mk)[0] };
          dispatch({ type: 'edit', project: updateMarkup(st.project, mk.id, patch), selection: { kind: 'markup', id: mk.id }, history: false });
          return;
        }
        if (dragging.role === 'trackHandle' && dragging.trackId && st.map?.georef) {
          const t = (st.project.tracks ?? []).find((x) => x.id === dragging!.trackId);
          const px = t && trackPixels(t, st.map.georef);
          if (!t || !px) return;
          // Kahva liukuu reitin pisteitä pitkin; alkukahva ei ohita loppukahvaa eikä päinvastoin.
          const which = dragging.handle === 1 ? 'end' : 'start';
          const near = which === 'start' ? nearestTrackIndex(px, pos, 0, t.end - 1) : nearestTrackIndex(px, pos, t.start + 1, px.length - 1);
          dispatch({ type: 'edit', project: setTrackEnd(st.project, t.id, which, near.index), selection: { kind: 'track', id: t.id }, history: false });
          return;
        }
        if (dragging.role === 'gap' && dragging.controlId && dragging.gapIndex !== undefined) {
          const c = st.project.controls[dragging.controlId];
          if (!c) return;
          const next = moveGapEnd(st.project, c.id, dragging.gapIndex, dragging.handle === 1 ? 1 : 0, angleOf(c.pos, pos));
          dispatch({ type: 'edit', project: next, selection: { kind: 'gap', controlId: c.id, index: dragging.gapIndex }, history: false });
          return;
        }
        if ((dragging.role === 'vertex' || dragging.role === 'info') && dragging.routeId) {
          const r = (st.project.routes ?? []).find((x) => x.id === dragging!.routeId);
          if (!r) return;
          if (dragging.role === 'info') {
            dispatch({ type: 'edit', project: updateRoute(st.project, r.id, { infoPos: pos }), selection: { kind: 'route', id: r.id }, history: false });
          } else {
            const points = r.points.map((q, i) => (i === dragging!.vertexIndex ? pos : q));
            dispatch({ type: 'edit', project: updateRoute(st.project, r.id, { points }), selection: { kind: 'route', id: r.id, vertex: dragging.vertexIndex }, history: false });
          }
          return;
        }
        if (dragging.role === 'terrain' && dragging.terrainId) {
          dispatch({ type: 'edit', project: updateTerrain(st.project, dragging.terrainId, { pos }), selection: { kind: 'terrain', id: dragging.terrainId }, history: false });
          return;
        }
        if (dragging.role === 'number' && dragging.courseId && dragging.numberKey && dragging.controlId) {
          const c = st.project.controls[dragging.controlId];
          const offset: [number, number] = [pos[0] - c.pos[0], pos[1] - c.pos[1]];
          dispatch({
            type: 'edit',
            project: setNumberOffset(st.project, dragging.courseId, dragging.numberKey, offset),
            selection: { kind: 'control', id: dragging.controlId },
            history: false,
          });
        } else if (dragging.role === 'control' && dragging.controlId) {
          dispatch({ type: 'edit', project: moveControl(st.project, dragging.controlId, pos), selection: { kind: 'control', id: dragging.controlId }, history: false });
        } else if (dragging.role === 'flag' && dragging.courseId && dragging.key) {
          // Osittaisen viitoituksen raja liukuu rastivälin viivaa pitkin.
          const c = st.project.courses.find((x) => x.id === dragging!.courseId);
          const [fromId, toId] = dragging.key.split('>');
          const a = st.project.controls[fromId];
          const b = st.project.controls[toId];
          const fl = c?.legs[dragging.key]?.flagging;
          if (!c || !a || !b || !fl) return;
          const near = nearestSegment([a.pos, ...(c.legs[dragging.key]?.bends ?? []), b.pos], pos);
          dispatch({
            type: 'edit',
            project: setLegFlagging(st.project, c.id, dragging.key, fl, near.point),
            selection: { kind: 'leg', courseId: c.id, key: dragging.key },
            history: false,
          });
        } else if (dragging.role === 'bend' && dragging.courseId && dragging.key !== undefined && dragging.bendIndex !== undefined) {
          const c = st.project.courses.find((x) => x.id === dragging!.courseId);
          const bends = [...(c?.legs[dragging.key]?.bends ?? [])];
          bends[dragging.bendIndex] = pos;
          dispatch({
            type: 'edit',
            project: setLegBends(st.project, dragging.courseId, dragging.key, bends),
            selection: { kind: 'bend', courseId: dragging.courseId, key: dragging.key, index: dragging.bendIndex },
            history: false,
          });
        }
      },
      handleUpEvent: () => {
        // Pelkkä klikkaus nuoli- tai ympyrätyökalulla: oletuskokoinen merkintä.
        if (newMarkup) {
          const st = stateRef.current;
          const mk = (st.project.markups ?? []).find((x) => x.id === newMarkup!.id);
          const ppmNow = ppmRef.current;
          if (mk?.kind === 'arrow' && mk.end && Math.hypot(mk.end[0] - mk.pos[0], mk.end[1] - mk.pos[1]) < 3 * ppmNow) {
            dispatch({ type: 'edit', project: updateMarkup(st.project, mk.id, { end: [mk.pos[0] + 20 * ppmNow, mk.pos[1]] }), history: false });
          } else if (mk?.kind === 'circle' && (mk.radius ?? 0) < 2 * ppmNow) {
            dispatch({ type: 'edit', project: updateMarkup(st.project, mk.id, { radius: 8 * ppmNow }), history: false });
          }
          newMarkup = null;
        }
        dragging = null;
        dispatch({ type: 'endGesture' });
        return false;
      },
    });
    m.addInteraction(drag);

    // GPX-työkalu: valitun reitin klikkaus asettaa vuorotellen rajauksen alun ja lopun.
    let gpxNext: 'start' | 'end' = 'start';
    let gpxTrackId: string | null = null;
    const gpxClick = (st: S, pos: [number, number], h: HitInfo | undefined, pixel: number[]) => {
      const sel = st.selection?.kind === 'track' ? (st.project.tracks ?? []).find((t) => t.id === (st.selection as { id: string }).id) : undefined;
      if (sel && st.map?.georef) {
        const px = trackPixels(sel, st.map.georef);
        if (px) {
          const near = nearestTrackIndex(px, pos);
          const sp = m.getPixelFromCoordinate(pixelToOl(px[near.index], st.map.height));
          if (sp && Math.hypot(sp[0] - pixel[0], sp[1] - pixel[1]) <= 15) {
            if (gpxTrackId !== sel.id) {
              gpxTrackId = sel.id;
              gpxNext = 'start';
            }
            // Ensimmäinen klikkaus asettaa alun ja koko loppuosan näkyviin, toinen lopun.
            let project = st.project;
            if (gpxNext === 'start') {
              project = setTrackEnd(project, sel.id, 'end', sel.points.length - 1);
              project = setTrackEnd(project, sel.id, 'start', Math.min(near.index, sel.points.length - 2));
            } else {
              const cur = (project.tracks ?? []).find((t) => t.id === sel.id)!;
              project = near.index > cur.start ? setTrackEnd(project, sel.id, 'end', near.index) : setTrackEnd(project, sel.id, 'start', near.index);
            }
            gpxNext = gpxNext === 'start' ? 'end' : 'start';
            dispatch({ type: 'edit', project, selection: { kind: 'track', id: sel.id } });
            return;
          }
        }
      }
      if (h?.trackId) {
        gpxTrackId = h.trackId;
        gpxNext = 'start';
        dispatch({ type: 'select', selection: { kind: 'track', id: h.trackId } });
      } else if (!h) dispatch({ type: 'select', selection: null });
    };

    // Reitinvalintatila: R-työkalu lisää pisteitä, Valitse valitsee reitin tai rastivälin.
    const routeClick = (st: S, pos: [number, number], h: HitInfo | undefined, alt: boolean, pixel: number[]) => {
      if (st.tool === 'gpx') {
        gpxClick(st, pos, h, pixel);
        return;
      }
      if (st.tool === 'reitti') {
        // Rastin kohdalla piste napsahtaa rastin keskelle.
        const snap = h?.role === 'control' && h.controlId ? st.project.controls[h.controlId]?.pos : undefined;
        dispatch({ type: 'setRouteDraft', points: [...(st.routeDraft ?? []), snap ?? pos] });
        return;
      }
      if (st.tool !== 'valitse') return;
      if (alt && h?.role === 'route' && h.routeId) {
        // Alt+klikkaus reitille lisää välipisteen.
        const r = (st.project.routes ?? []).find((x) => x.id === h.routeId)!;
        const near = nearestSegment(r.points, pos);
        const points = [...r.points];
        points.splice(near.segment + 1, 0, near.point);
        dispatch({ type: 'edit', project: updateRoute(st.project, r.id, { points }), selection: { kind: 'route', id: r.id, vertex: near.segment + 1 } });
        return;
      }
      if (h?.trackId) {
        dispatch({ type: 'select', selection: { kind: 'track', id: h.trackId } });
      } else if (h?.routeId) {
        dispatch({ type: 'select', selection: { kind: 'route', id: h.routeId, vertex: h.role === 'vertex' ? h.vertexIndex : undefined } });
      } else if (h?.role === 'leg' && h.courseId && h.key) {
        const project = st.project.activeCourseId === h.courseId ? st.project : { ...st.project, activeCourseId: h.courseId };
        if (project !== st.project) dispatch({ type: 'edit', project, history: false });
        dispatch({ type: 'setRouteLeg', leg: { courseId: h.courseId, key: h.key } });
        dispatch({ type: 'select', selection: null });
      } else if (!h) {
        dispatch({ type: 'select', selection: null });
      }
    };
    // Kaksoisklikkaus päättää piirron vain, jos molemmat klikkaukset osuivat samaan kohtaan;
    // nopeat klikkaukset eri kohtiin ovat tavallisia pisteitä.
    // OL laukaisee dblclickin mille tahansa kahdelle nopealle klikkaukselle, joten päätetään vain,
    // jos kaksoisklikkaus osui viimeisen pisteen kohdalle. Tila ei välttämättä ole vielä päivittynyt
    // toisen klikkauksen jälkeen, joten verrataan tapahtuman kohtaan; cleanPoints poistaa tuplapisteen.
    const nearLast = (pts: [number, number][] | null, pixel: number[]) => {
      const st = stateRef.current;
      if (!pts || pts.length < 1 || !st.map) return false;
      const a = m.getPixelFromCoordinate(pixelToOl(pts[pts.length - 1], st.map.height));
      return !!a && Math.hypot(a[0] - pixel[0], a[1] - pixel[1]) <= 8;
    };
    m.on('dblclick', (e) => {
      const st = stateRef.current;
      if (st.curveDraft) {
        if (nearLast(st.curveDraft, e.pixel)) finishCurve(st, dispatch, false);
        return;
      }
      if (st.mode === 'reitit' && st.routeDraft && nearLast(st.routeDraft, e.pixel)) finishRoute(st, dispatch);
    });

    // Klikkaus: piirtotyökalut ja valinta.
    m.on('click', (e) => {
      const st = stateRef.current;
      if (!st.map || st.presentation || st.exportOpen) return;
      {
        const pos = toPx(e.coordinate);
        const h = hitAt(e.pixel);
        if (st.tool === 'teksti') {
          if (h?.role === 'markup') dispatch({ type: 'select', selection: { kind: 'markup', id: h.markupId! } });
          else {
            const r = addMarkup(st.project, 'text', pos);
            dispatch({ type: 'edit', project: r.project, selection: { kind: 'markup', id: r.id } });
          }
          return;
        }
        if (st.tool === 'korostus') {
          const draft = st.curveDraft;
          // Alkupisteen klikkaus (vähintään kolme pistettä) sulkee käyrän alueeksi.
          if (draft && draft.length >= 3) {
            const first = m.getPixelFromCoordinate(pixelToOl(draft[0], st.map.height));
            if (first && Math.hypot(first[0] - e.pixel[0], first[1] - e.pixel[1]) <= 10) {
              finishCurve(st, dispatch, true);
              return;
            }
          }
          if (!draft && (h?.role === 'markup' || h?.role === 'mhandle')) {
            dispatch({ type: 'select', selection: { kind: 'markup', id: h.markupId! } });
            return;
          }
          dispatch({ type: 'setCurveDraft', points: [...(draft ?? []), pos] });
          if (!draft) dispatch({ type: 'select', selection: null });
          return;
        }
        if (st.tool === 'nuoli') return;
        // Alt+klikkaus korostuskäyrälle lisää pisteen.
        const alt0 = (e.originalEvent as MouseEvent).altKey;
        if (alt0 && h?.role === 'markup' && h.markupId) {
          const mk = (st.project.markups ?? []).find((x) => x.id === h.markupId);
          if (mk?.kind === 'curve' && mk.points) {
            const pts = mk.closed ? [...mk.points, mk.points[0]] : mk.points;
            const near = nearestSegment(pts, pos);
            const points = [...mk.points];
            points.splice(near.segment + 1, 0, near.point);
            dispatch({ type: 'edit', project: updateMarkup(st.project, mk.id, { points }), selection: { kind: 'markup', id: mk.id } });
            return;
          }
        }
        if (h?.role === 'markup' || h?.role === 'mhandle') {
          dispatch({ type: 'select', selection: { kind: 'markup', id: h.markupId! } });
          return;
        }
      }
      if (st.mode === 'reitit') {
        routeClick(st, toPx(e.coordinate), hitAt(e.pixel), (e.originalEvent as MouseEvent).altKey, e.pixel);
        return;
      }
      if (st.mode !== 'rata') return;
      const pos = toPx(e.coordinate);
      const hit0 = hitAt(e.pixel);
      if (st.tool === 'kohde' && hit0?.role !== 'terrain') {
        const r = addTerrain(st.project, pos, st.terrainView.type);
        dispatch({ type: 'edit', project: r.project, selection: { kind: 'terrain', id: r.id } });
        return;
      }
      if (hit0?.role === 'terrain' && (st.tool === 'kohde' || st.tool === 'valitse')) {
        dispatch({ type: 'select', selection: { kind: 'terrain', id: hit0.terrainId! } });
        return;
      }
      // Muut työkalut eivät välitä maastokohteista: rasti piirretään kohteen päälle.
      const h0 = hit0?.role === 'terrain' ? undefined : hit0;
      // Numeron klikkaus toimii kuin rastin klikkaus (numeroa siirretään vetämällä).
      const h: HitInfo | undefined = h0?.role === 'number' ? { ...h0, role: 'control' } : h0;
      const alt = (e.originalEvent as MouseEvent).altKey;
      const p = st.project;
      const sel = st.selection;

      // Alt+klikkaus rastiympyrään lisää katkon klikatun kohdan suuntaan.
      if (alt && h?.role === 'control' && h.controlId && p.controls[h.controlId]) {
        const c = p.controls[h.controlId];
        const r = addGap(p, c.id, angleOf(c.pos, pos));
        dispatch({ type: 'edit', project: r.project, selection: { kind: 'gap', controlId: c.id, index: r.index } });
        return;
      }
      if (h?.role === 'gap' && h.controlId && h.gapIndex !== undefined) {
        dispatch({ type: 'select', selection: { kind: 'gap', controlId: h.controlId, index: h.gapIndex } });
        return;
      }

      // Alt+klikkaus rastiväliin lisää kulmapisteen kaikilla työkaluilla.
      if (alt && h?.role === 'leg' && h.active && h.courseId && h.key) {
        const c = p.courses.find((x) => x.id === h.courseId)!;
        const [fromId, toId] = h.key.split('>');
        const bends = c.legs[h.key]?.bends ?? [];
        const path = [p.controls[fromId].pos, ...bends, p.controls[toId].pos];
        const near = nearestSegment(path, pos);
        const next = [...bends];
        next.splice(near.segment, 0, near.point);
        dispatch({ type: 'edit', project: setLegBends(p, c.id, h.key, next), selection: { kind: 'bend', courseId: c.id, key: h.key, index: near.segment } });
        return;
      }

      // Kaikki rastit -näkymä: lisätään radattomia rasteja, olemassa olevan klikkaus valitsee.
      if (p.showAll) {
        const kind = st.tool === 'lahto' ? 'start' : st.tool === 'maali' ? 'finish' : st.tool === 'rasti' ? 'control' : null;
        if (h?.role === 'control') dispatch({ type: 'select', selection: { kind: 'control', id: h.controlId! } });
        else if (kind) {
          const r = addFreeControl(p, pos, kind);
          dispatch({ type: 'edit', project: r.project, selection: { kind: 'control', id: r.id } });
        } else dispatch({ type: 'select', selection: null });
        return;
      }

      switch (st.tool) {
        case 'lahto': {
          const r = setStart(p, pos);
          dispatch({ type: 'edit', project: r.project, selection: { kind: 'control', id: r.id } });
          return;
        }
        case 'lahtopaikka': {
          // Lähtöpaikka (alkuviitoituksen alku); toisen radan lähtöpaikan klikkaus käyttää sitä uudelleen.
          const reuse = h?.role === 'control' && p.controls[h.controlId!]?.kind === 'mapissue' ? h.controlId : undefined;
          const r = setMapIssue(p, reuse ? p.controls[reuse].pos : pos, reuse);
          dispatch({ type: 'edit', project: r.project, selection: { kind: 'control', id: r.id } });
          dispatch({ type: 'setTool', tool: 'valitse' });
          return;
        }
        case 'maali': {
          const r = setFinish(p, pos);
          dispatch({ type: 'edit', project: r.project, selection: { kind: 'control', id: r.id } });
          return;
        }
        case 'rasti': {
          const active = activeCourse(p);
          const tgt = st.target && active && st.target.courseId === active.id ? st.target : null;
          const tgtRef: SeqRef = tgt ? { forkId: tgt.forkId, branchId: tgt.branchId } : MAIN;
          const shift = (e.originalEvent as MouseEvent).shiftKey;
          if (shift && h?.role === 'control' && h.active && active && p.controls[h.controlId!]?.kind === 'control') {
            // Shift+klikkaus lisää saman rastin uudelleen: radalle toiseen kertaan tai toiseen haaraan.
            const afterId = sel?.kind === 'control' && seqIds(active, tgtRef).includes(sel.id) ? sel.id : null;
            const r = addControl(p, p.controls[h.controlId!].pos, { afterId, existingId: h.controlId!, target: tgtRef });
            dispatch({ type: 'edit', project: r.project, selection: { kind: 'control', id: r.id } });
            return;
          }
          if (h?.role === 'control' && h.active && active) {
            // Oman radan rastin klikkaus valitsee sen, ja seuraava rasti tulee sen jälkeen samaan haaraan.
            const id = h.controlId!;
            const seqs = seqsContaining(active, id);
            const fork = tgt && forksOf(active).find((f) => f.id === tgt.forkId);
            const keep = seqs.some((x) => sameSeq(x, tgtRef)) || fork?.fromId === id;
            if (!keep) {
              const ref = seqs[0];
              dispatch({ type: 'setTarget', target: ref?.branchId ? { courseId: active.id, forkId: ref.forkId!, branchId: ref.branchId } : null });
            }
            dispatch({ type: 'select', selection: { kind: 'control', id } });
            return;
          }
          const afterId = sel?.kind === 'control' && active && seqIds(active, tgtRef).includes(sel.id) ? sel.id : null;
          const reuse = h?.role === 'control' && !h.active && p.controls[h.controlId!]?.kind === 'control' ? h.controlId : undefined;
          const r = addControl(p, reuse ? p.controls[reuse].pos : pos, { afterId, existingId: reuse, target: tgtRef });
          dispatch({ type: 'edit', project: r.project, selection: { kind: 'control', id: r.id } });
          return;
        }
        case 'hajonta': {
          const active = activeCourse(p);
          if (!active || h?.role !== 'control' || !h.active || p.controls[h.controlId!]?.kind === 'finish') return;
          // Hajonta alkaa klikatusta rastista; piirto jatkuu Rasti-työkalulla haaraan A (tai uuteen haaraan).
          const r = addFork(p, active.id, h.controlId!);
          dispatch({ type: 'edit', project: r.project, selection: { kind: 'control', id: h.controlId! } });
          dispatch({ type: 'setTarget', target: { courseId: active.id, forkId: r.forkId, branchId: r.branchId } });
          dispatch({ type: 'setTool', tool: 'rasti' });
          return;
        }
        case 'valitse': {
          if (!h) dispatch({ type: 'select', selection: null });
          else if (h.role === 'control') {
            // Toisen radan rastin klikkaus vaihtaa aktiivisen radan.
            const project = !h.active && h.courseId ? { ...p, activeCourseId: h.courseId, showAll: false } : p;
            dispatch(project === p ? { type: 'select', selection: { kind: 'control', id: h.controlId! } } : { type: 'edit', project, selection: { kind: 'control', id: h.controlId! }, history: false });
          } else if (h.role === 'leg' && h.active) dispatch({ type: 'select', selection: { kind: 'leg', courseId: h.courseId!, key: h.key! } });
          else if (h.role === 'bend') dispatch({ type: 'select', selection: { kind: 'bend', courseId: h.courseId!, key: h.key!, index: h.bendIndex! } });
          return;
        }
        default:
          return;
      }
    });

    // Osoitin kertoo, mitä voi tarttua.
    m.on('pointermove', (e) => {
      if (e.dragging) return;
      const st = stateRef.current;
      const el = m.getTargetElement();
      if (!el) return;
      if (st.presentation || st.exportOpen) {
        el.style.cursor = '';
        return;
      }
      const h = st.mode === 'rata' || ['teksti', 'nuoli', 'korostus', 'valitse', 'gpx'].includes(st.tool) ? hitAt(e.pixel) : undefined;
      if (h && h.active && (['control', 'bend', 'flag', 'number', 'vertex', 'info', 'markup', 'mhandle', 'gap', 'trackHandle'].includes(h.role) || (h.role === 'terrain' && st.selection?.kind === 'terrain' && st.selection.id === h.terrainId))) el.style.cursor = 'move';
      else if (h) el.style.cursor = 'pointer';
      else el.style.cursor = (st.mode === 'rata' && ['lahto', 'lahtopaikka', 'rasti', 'maali', 'kohde'].includes(st.tool)) || (st.mode === 'reitit' && st.tool === 'reitti') || ['teksti', 'nuoli', 'korostus'].includes(st.tool) ? 'crosshair' : '';
    });

    return () => {
      m.setTarget(undefined);
      olMap.current = null;
      if (activeMap === m) activeMap = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Uusi kartta: oma pikseliprojektio, valkoinen paperi ja karttakuva.
  useEffect(() => {
    const m = olMap.current;
    if (!m || !map) return;
    const extent = [0, 0, map.width, map.height];
    const projection = new Projection({ code: `kuva-${map.url}`, units: 'pixels', extent });
    const paper = new VectorLayer({
      source: new VectorSource({ features: [new Feature(fromExtent(extent))] }),
      style: new Style({ fill: new Fill({ color: '#FFFFFF' }) }),
    });
    const image = new ImageLayer({
      source: new Static({ url: map.url, projection, imageExtent: extent, interpolate: true }),
      opacity: state.mapOpacity,
    });
    imageLayer.current = image;
    paperLayer.current = paper;
    m.setLayers([paper, image, terrain.current.layer, course.current.layer, overlay.current.layer]);
    const view = new View({
      projection,
      center: [map.width / 2, map.height / 2],
      resolution: 1,
      minResolution: 1 / ZOOM_MAX,
      maxResolution: 1 / ZOOM_MIN,
      constrainResolution: false,
      rotation: 0,
    });
    view.on('change:resolution', () => {
      const r = view.getResolution();
      if (!r) return;
      const z = 1 / r;
      if (Math.abs(z - zoomRef.current) > 1e-6) dispatch({ type: 'setZoom', zoom: z });
    });
    m.setView(view);
    return () => {
      imageLayer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, dispatch]);

  // Tila → näkymä.
  useEffect(() => {
    const view = olMap.current?.getView();
    if (!view || !map) return;
    const rad = (state.rotation * Math.PI) / 180;
    if (Math.abs(view.getRotation() - rad) > 1e-9) view.setRotation(rad);
  }, [state.rotation, map]);

  useEffect(() => {
    const view = olMap.current?.getView();
    if (!view || !map) return;
    const r = 1 / state.zoom;
    const cur = view.getResolution();
    if (!cur || Math.abs(cur - r) / r > 1e-6) view.setResolution(r);
  }, [state.zoom, map]);

  const dim = state.presentation?.dim ?? false;
  useEffect(() => {
    imageLayer.current?.setOpacity(dim ? state.mapOpacity * 0.4 : state.mapOpacity);
  }, [state.mapOpacity, dim, map]);

  // Radat kartalle aina, kun ne tai valinta muuttuvat.
  // Ratapainatuksen sekoitus ja peittävyys.
  const overprint = state.project.overprint ?? 'normal';
  const courseOpacity = state.project.courseOpacity ?? 1;
  useEffect(() => {
    const l = course.current.layer;
    l.set('blend', overprint);
    l.setOpacity(courseOpacity);
    l.changed();
  }, [overprint, courseOpacity]);

  // Kuvavienti: sisällön valinnat näkyvät heti esikatselussa.
  const ex = state.exportOpen ? state.exportOpts.content : null;
  useEffect(() => {
    imageLayer.current?.setVisible(!ex || ex.map);
    paperLayer.current?.setVisible(!ex || !ex.transparent);
  }, [ex, map]);

  const pr = state.presentation;

  // Maastokohteet: vain muokkausnäkymässä, ei esityksessä eikä kuvaviennissä.
  const tv = state.terrainView;
  const terrainOn = tv.show && !ex && !pr && state.mode === 'rata';
  const terrainSel = state.selection?.kind === 'terrain' ? state.selection.id : null;
  const mapHeight = map?.height ?? 0;
  useEffect(() => {
    updateTerrainLayer(terrain.current, terrainOn ? (state.project.terrain ?? []) : [], { hidden: tv.hidden, selected: terrainSel, height: mapHeight, ppm });
  }, [terrainOn, state.project.terrain, tv.hidden, terrainSel, mapHeight, ppm]);

  // Kartan keskittäminen pyydettyyn pisteeseen (esim. rasti kohdelistasta).
  const focus = state.focus;
  useEffect(() => {
    const view = olMap.current?.getView();
    if (!view || !focus || !mapHeight) return;
    view.animate({ center: pixelToOl(focus.pos, mapHeight), resolution: Math.min(view.getResolution() ?? 1, 0.35), duration: 250 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);

  // Piirtoanimaatio: rastiväli piirtyy, kun välille siirrytään, ja reitinvalinnat, kun ne tulevat näkyviin.
  // Ajat ovat performance.now()-aikoja; piirto laskee etenemisen jokaisessa ruudussa.
  const anim = useRef<{ legKeys: string[]; legStart: number; legDur: number; routes: Record<string, number>; routeDur: number }>({
    legKeys: [],
    legStart: 0,
    legDur: 1,
    routes: {},
    routeDur: 1,
  });
  const prevPr = useRef<Presentation | null>(null);
  const [frame, setFrame] = useState(0);
  useEffect(() => {
    const prev = prevPr.current;
    prevPr.current = pr;
    const a = anim.current;
    if (!pr || !state.animation) {
      a.legKeys = [];
      a.routes = {};
      return;
    }
    const now = performance.now();
    const sp = pr.speed;
    a.legDur = 1200 / sp;
    a.routeDur = 1600 / sp;
    const steps = presentationSteps(state.project, pr);
    const schedule = (ids: string[], from: number) => {
      ids.forEach((id, i) => (a.routes[id] = pr.routesTogether ? from : from + i * a.routeDur));
    };
    if (!prev || prev.leg !== pr.leg || prev.forkMode !== pr.forkMode || prev.variation !== pr.variation) {
      a.routes = {};
      const leg = pr.leg === null ? undefined : steps[pr.leg];
      // Askeleen kaikki rastivälit (esim. hajonnat yhtä aikaa) piirtyvät samanaikaisesti.
      a.legKeys = leg?.legs.map((l) => l.key) ?? [];
      // Viiva alkaa piirtyä, kun kamera on ehtinyt kääntyä välille.
      a.legStart = now + 600 / sp;
      if (leg) schedule(shownStepRoutes(state.project, pr, leg).map((r) => r.id), a.legStart + a.legDur);
    } else if (prev.hiddenRoutes !== pr.hiddenRoutes) {
      const shown = prev.hiddenRoutes.filter((id) => !pr.hiddenRoutes.includes(id));
      for (const id of pr.hiddenRoutes) delete a.routes[id];
      // Uusi reitti alkaa, kun rastiväli ja aiemmin aloitetut reitit ovat valmiita (yksi kerrallaan).
      const busy = Math.max(now, a.legKeys.length ? a.legStart + a.legDur : 0, ...(pr.routesTogether ? [] : Object.values(a.routes).map((t) => t + a.routeDur)));
      schedule(shown, busy);
    }
    setFrame((f) => f + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pr, state.animation]);

  useEffect(() => {
    if (!map) return;
    const src = overlay.current.source;
    const courseSrc = course.current.source;
    src.clear(true);
    const cache = othersCache.current;
    // Muokkausnäkymässä muut radat pysyvät lähteessä, jos ne eivät muuttuneet.
    const keepOthers = !ex && !pr && cache !== null && cache.key === othersKey(state.project, ppm, map.height);
    if (keepOthers) {
      const keep = new Set(cache.features);
      const drop = courseSrc.getFeatures().filter((f) => !keep.has(f));
      if (drop.length) courseSrc.removeFeatures(drop);
    } else {
      courseSrc.clear(true);
      othersCache.current = null;
    }
    // Ratapainatus omalle tasolleen; kahvat ja valintakorostukset päälle peittävinä.
    const addCourse = (fs: Feature[]) => {
      courseSrc.addFeatures(fs.filter((f) => !HANDLE_KINDS.has(f.get('kind'))));
      src.addFeatures(fs.filter((f) => HANDLE_KINDS.has(f.get('kind'))));
    };
    if (ex) {
      const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
      if (ex.courses) addCourse(buildCourseFeatures({ project: state.project, selection: null, ppm, height: map.height, showOtherControls: false }));
      if (ex.routes) src.addFeatures(buildTrackFeatures({ project: state.project, georef: map.georef, selection: null, ppm, height: map.height, editable: false }));
      if (ex.routes) {
        const fs = buildRouteFeatures({ project: state.project, selection: null, draft: null, draftColor: '', ppm, height: map.height, mpp, editable: false, routeLeg: state.mode === 'reitit' ? state.routeLeg : null });
        src.addFeatures(ex.infoBoxes ? fs : fs.filter((f) => f.get('kind') !== 'info'));
      }
      if (ex.markups) src.addFeatures(buildMarkupFeatures({ project: state.project, selection: null, ppm, height: map.height }));
      return;
    }
    if (pr) {
      // Esitystila: puhdas näkymä ilman valintoja ja muokkauskahvoja.
      const legs = presentationSteps(state.project, pr);
      const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
      const a = anim.current;
      const now = performance.now();
      const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
      const legT = easeInOut((now - a.legStart) / a.legDur);
      const legProgress = state.animation && a.legKeys.length ? Object.fromEntries(a.legKeys.map((k) => [k, legT])) : undefined;
      const routeProgress = state.animation ? Object.fromEntries(Object.entries(a.routes).map(([id, t]) => [id, clamp01((now - t) / a.routeDur)])) : undefined;
      addCourse(buildCourseFeatures({ project: state.project, selection: null, ppm, height: map.height, showOtherControls: false, presentation: { legKeys: shownLegKeys(state.project, pr), legProgress } }));
      src.addFeatures(buildTrackFeatures({ project: state.project, georef: map.georef, selection: null, ppm, height: map.height, editable: false }));
      if (pr.leg !== null) {
        const routes = shownStepRoutes(state.project, pr, legs[pr.leg]);
        const project = { ...state.project, routes };
        src.addFeatures(buildRouteFeatures({ project, selection: null, draft: null, draftColor: '', ppm, height: map.height, mpp, editable: false, routeLeg: null, progress: routeProgress }));
      }
      src.addFeatures(buildMarkupFeatures({ project: state.project, selection: null, ppm, height: map.height }));
      // Seuraava ruutu, kunnes kaikki on piirretty.
      const pending = Object.values(legProgress ?? {}).some((t) => t < 1) || Object.values(routeProgress ?? {}).some((t) => t < 1);
      if (!pending) return;
      const raf = requestAnimationFrame(() => setFrame((f) => f + 1));
      return () => cancelAnimationFrame(raf);
    }
    if (!keepOthers) {
      const key = othersKey(state.project, ppm, map.height);
      const others = buildCourseFeatures({ project: state.project, selection: null, ppm, height: map.height, showOtherControls: false, part: 'others' });
      addCourse(others);
      othersCache.current = { key, features: others.filter((f) => !HANDLE_KINDS.has(f.get('kind'))) };
    }
    addCourse(
      buildCourseFeatures({
        part: 'active',
        project: state.project,
        selection: state.mode === 'reitit' ? (state.routeLeg ? { kind: 'leg', ...state.routeLeg } : null) : state.selection,
        ppm,
        height: map.height,
        showOtherControls: state.mode !== 'rata' ? false : state.tool === 'rasti' ? true : state.tool === 'lahtopaikka' ? 'mapissue' : false,
      }),
    );
    const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
    src.addFeatures(buildTrackFeatures({ project: state.project, georef: map.georef, selection: state.selection, ppm, height: map.height, editable: state.mode === 'reitit' }));
    src.addFeatures(
      buildRouteFeatures({
        project: state.project,
        selection: state.selection,
        draft: state.routeDraft,
        draftColor: '#F63A64',
        ppm,
        height: map.height,
        mpp,
        editable: state.mode === 'reitit',
        routeLeg: state.mode === 'reitit' ? state.routeLeg : null,
      }),
    );
    src.addFeatures(buildMarkupFeatures({ project: state.project, selection: state.selection, ppm, height: map.height, draft: state.curveDraft }));
  }, [state.curveDraft, state.project, state.selection, state.tool, state.mode, state.routeDraft, state.routeLeg, map, ppm, pr, ex, frame, state.animation]);

  // Esitystila: näkymä siirtyy sulavasti rastivälille. Muokkausnäkymä palautetaan poistuttaessa.
  const presenting = pr !== null;
  const prLeg = pr?.leg ?? null;
  const prNorth = pr?.northUp ?? false;
  const prFork = pr?.forkMode ?? 'sequence';
  const prVariation = pr?.variation ?? 0;
  // Askeljako muuttuu hajontatilan mukana, joten vakiozoom lasketaan uudelleen.
  useEffect(() => {
    baseRes.current = null;
  }, [prFork, prVariation]);
  const speedRef = useRef(1);
  speedRef.current = pr?.speed ?? 1;
  const savedView = useRef<{ center: number[]; resolution: number; rotation: number } | null>(null);
  const baseRes = useRef<number | null>(null);
  const animating = useRef(false);
  useEffect(() => {
    const m = olMap.current;
    const view = m?.getView();
    if (!m || !view || !map) return;
    if (!presenting) {
      const saved = savedView.current;
      savedView.current = null;
      baseRes.current = null;
      if (saved) {
        view.cancelAnimations();
        view.setCenter(saved.center);
        view.setResolution(saved.resolution);
        view.setRotation(saved.rotation);
      }
      return;
    }
    if (!savedView.current) {
      savedView.current = { center: view.getCenter() ?? [0, 0], resolution: view.getResolution() ?? 1, rotation: view.getRotation() };
    }
    // Rulla muuttaa rastivälien vakiozoomia (vain kun siirtymä ei ole käynnissä).
    const onRes = () => {
      if (!animating.current && stateRef.current.presentation?.leg !== null) baseRes.current = view.getResolution() ?? baseRes.current;
    };
    view.on('change:resolution', onRes);
    return () => view.un('change:resolution', onRes);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [presenting, map]);

  const goToLeg = useRef<(instant?: boolean) => void>(() => undefined);
  goToLeg.current = (instant = false) => {
    const m = olMap.current;
    const view = m?.getView();
    m?.updateSize();
    const size = m?.getSize();
    if (!m || !view || !map || !presenting || !size) return;
    const st = stateRef.current;
    const steps = st.presentation ? presentationSteps(st.project, st.presentation) : [];
    const course = activeCourse(st.project);
    if (!course) return;
    const geo = courseGeometry(st.project, course, ppmRef.current);
    const margin = (IOF_MM.finishOuter / 2 + 2) * ppmRef.current;
    const pathOf = (key: string) => geo.legs.find((l) => l.key === key)?.path ?? [];
    const stepPaths = (i: number) => (steps[i]?.legs ?? []).map((l) => pathOf(l.key));
    const viewOf = (paths: Point[][]) => presentationView(paths.flat(), prNorth, size, margin, map.height, paths.length > 1 ? averageUpRotation(paths) : undefined);
    // Koko rata: Yksi hajonta -tilassa vain valitun hajonnan välit.
    const whole = prFork === 'single' ? steps.flatMap((s) => s.legs.map((l) => pathOf(l.key))).flat() : geo.legs.flatMap((l) => l.path);
    const target = prLeg === null ? presentationView(whole, true, size, margin, map.height) : viewOf(stepPaths(prLeg));
    if (!target) return;
    // Vakiozoom: oletuksena pisin askel mahtuu ruudulle; rullalla voi lähentää.
    if (baseRes.current === null) {
      baseRes.current = Math.max(...steps.map((_, i) => viewOf(stepPaths(i))?.resolution ?? 0));
    }
    const resolution = prLeg === null ? target.resolution : Math.max(baseRes.current, target.resolution);
    // Lyhin kiertosuunta nykyisestä kulmasta.
    const cur = view.getRotation();
    const rotation = cur + Math.atan2(Math.sin(target.rotation - cur), Math.cos(target.rotation - cur));
    view.cancelAnimations();
    animating.current = true;
    view.animate({ center: target.center, resolution, rotation, duration: instant ? 0 : 1100 / speedRef.current, easing: inAndOut }, () => {
      animating.current = false;
    });
  };
  useEffect(() => {
    goToLeg.current();
  }, [presenting, prLeg, prNorth, map, prFork, prVariation]);
  // Koko näyttöön siirtyminen muuttaa ruudun kokoa: sovitetaan nykyinen väli uudelleen.
  useEffect(() => {
    if (!presenting) return;
    let t = 0;
    const onResize = () => {
      window.clearTimeout(t);
      t = window.setTimeout(() => {
        baseRes.current = null;
        goToLeg.current(true);
      }, 120);
    };
    window.addEventListener('resize', onResize);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, [presenting]);

  useEffect(() => {
    const m = olMap.current;
    if (!m || !map) return;
    m.updateSize();
    m.getView().fit([0, 0, map.width, map.height], { padding: FIT_PADDING, size: m.getSize() });
  }, [state.fitRequest, map]);

  // Kartta-alueen koko muuttuu (ikkunan koko).
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const ro = new ResizeObserver(() => olMap.current?.updateSize());
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  return <div ref={el} className="ol-target" data-testid="ol-map" />;
}
