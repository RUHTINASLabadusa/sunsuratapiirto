import { Mode, ToolId, isToolInMode } from './tools';
import type { LoadedMap } from '../import/loadMap';
import type { Georef } from '../geo/georef';
import { emptyProject, type ProjectData } from '../model/project';
import type { Point } from '../geo/affine';
import { climbSignature } from '../geo/elevation';
import type { RouteClimb } from '../model/routes';
import type { TerrainGroup, TerrainType } from '../model/terrain';
import type { OpenedProject } from '../project/file';
import { DEFAULT_EXPORT, nearestLongSide, type CropRect, type ExportContent, type ExportOptions } from '../export/options';
import { newPresentation, presentationLegs, presentationReducer, type Presentation, type PresentationAction } from './presentation';

export type Selection =
  | { kind: 'control'; id: string }
  | { kind: 'leg'; courseId: string; key: string }
  | { kind: 'bend'; courseId: string; key: string; index: number }
  | { kind: 'route'; id: string; vertex?: number }
  | { kind: 'markup'; id: string }
  | { kind: 'gap'; controlId: string; index: number }
  | { kind: 'track'; id: string }
  | { kind: 'terrain'; id: string }
  | null;

const HISTORY_LIMIT = 200;

export const ZOOM_MIN = 0.02;
export const ZOOM_MAX = 8;
export const ZOOM_STEP = 1.25;

export interface AppState {
  projectName: string;
  saved: boolean;
  mode: Mode;
  tool: ToolId;
  /** Viimeksi käytetty työkalu kummassakin tilassa, jotta Tab palauttaa sen. */
  lastTool: Record<Mode, ToolId>;
  animation: boolean;
  zoom: number;
  /** Kartan kierto asteina, 0–359. */
  rotation: number;
  /** Pohjakartan peittävyys 0–1. */
  mapOpacity: number;
  shortcutsOpen: boolean;
  map: LoadedMap | null;
  /** Tuontiikkuna auki; files = raahatut tiedostot, jotka ikkuna ottaa vastaan. */
  importDialog: { files: File[] } | null;
  /** Kasvaa aina, kun kartta pitää sovittaa näkymään (0, uusi kartta). */
  fitRequest: number;
  /** Pisteparikohdistuksen näkymä auki. */
  georefOpen: boolean;
  /** Radat ja rastit. */
  project: ProjectData;
  /** Kumoamishistoria (vanhin ensin) ja uudelleen tehtävät. */
  past: ProjectData[];
  future: ProjectData[];
  /** Vedon alussa otettu tilanne, joka viedään historiaan vedon päättyessä. */
  gestureStart: ProjectData | null;
  selection: Selection;
  /** Haara, johon Rasti-työkalu lisää rasteja (null = päälinja). */
  target: { courseId: string; forkId: string; branchId: string } | null;
  /** Järjestelytila: ratakaavio kartan alaosassa. */
  diagramOpen: boolean;
  /** Järjestelytilan korkeus pikseleinä (raahattava reuna). */
  diagramHeight: number;
  /** Maastokohteiden kerros: näkyvyys, piilotetut ryhmät ja Kohde-työkalun lisäämä tyyppi. */
  terrainView: { show: boolean; hidden: TerrainGroup[]; type: TerrainType };
  /** Maastokohteiden tunnistus on käynnissä. */
  terrainBusy: boolean;
  /** Tekoälytunnistuksen eteneminen pyyntöinä (null = ei käynnissä). */
  aiProgress: { done: number; total: number } | null;
  /** Pyyntö keskittää kartta pisteeseen (kuvapikseleinä); n kasvaa joka pyynnöllä. */
  focus: { pos: Point; n: number } | null;
  /** Keskeneräinen reitinvalinta (R-työkalu). */
  routeDraft: Point[] | null;
  /** Keskeneräinen korostuskäyrä (Korostus-työkalu). */
  curveDraft: Point[] | null;
  /** Rastiväli, jonka reitinvalintoja käsitellään (null = ei rastiväliä). */
  routeLeg: { courseId: string; key: string } | null;
  /** Esitystila (null = muokkausnäkymä). */
  presentation: Presentation | null;
  /** Esitystilan asetukset, jotka säilyvät seuraavaan avaukseen. */
  presentPrefs: Partial<Presentation>;
  /** Kuvavientinäkymä auki. */
  exportOpen: boolean;
  exportOpts: ExportOptions;
  /** Rajauskehys kartta-alueen pikseleinä (null = sovitetaan, kun näkymä avautuu). */
  exportCrop: CropRect | null;
  /** Edellinen automaattisesti tallennettu työ, jonka voi palauttaa aloitusnäkymästä. */
  restorable: { projectName: string; savedAt: string } | null;
  /** Ilmoitus tallennuksesta tai virheestä (näkyy hetken). */
  notice: { text: string; error?: boolean; id: number } | null;
}

export const initialState: AppState = {
  projectName: 'Nimetön projekti',
  saved: true,
  mode: 'rata',
  tool: 'rasti',
  lastTool: { rata: 'rasti', reitit: 'reitti' },
  animation: false,
  zoom: 1,
  rotation: 0,
  mapOpacity: 0.85,
  shortcutsOpen: false,
  map: null,
  importDialog: null,
  fitRequest: 0,
  georefOpen: false,
  project: emptyProject,
  past: [],
  future: [],
  gestureStart: null,
  selection: null,
  target: null,
  diagramOpen: false,
  diagramHeight: 230,
  terrainView: { show: false, hidden: [], type: 'kivi' },
  terrainBusy: false,
  aiProgress: null,
  focus: null,
  routeDraft: null,
  curveDraft: null,
  routeLeg: null,
  presentation: null,
  presentPrefs: {},
  exportOpen: false,
  exportOpts: DEFAULT_EXPORT,
  exportCrop: null,
  restorable: null,
  notice: null,
};

const prefsOf = (s: AppState): Partial<Presentation> => {
  const pr = s.presentation;
  return pr ? { northUp: pr.northUp, dim: pr.dim, showPrevious: pr.showPrevious, speed: pr.speed, routesTogether: pr.routesTogether, showRoutes: pr.showRoutes, forkMode: pr.forkMode } : s.presentPrefs;
};

export type Action =
  | { type: 'setMode'; mode: Mode }
  | { type: 'toggleMode' }
  | { type: 'setTool'; tool: ToolId; mode?: Mode }
  | { type: 'toggleAnimation' }
  | { type: 'zoomIn' }
  | { type: 'zoomOut' }
  | { type: 'setZoom'; zoom: number }
  | { type: 'zoomByPercent'; percent: number }
  | { type: 'rotateBy'; degrees: number }
  | { type: 'setRotation'; degrees: number }
  | { type: 'northUp' }
  | { type: 'setMapOpacity'; opacity: number }
  | { type: 'toggleShortcuts' }
  | { type: 'closeOverlays' }
  | { type: 'openImport'; files?: File[] }
  | { type: 'setMap'; map: LoadedMap; project?: ProjectData }
  | { type: 'fit' }
  | { type: 'openGeoref' }
  | { type: 'closeGeoref' }
  | { type: 'setGeoref'; georef: Georef }
  /** Muutos ratoihin. history=false vedon aikana, jolloin historiaan menee vain vedon alku. */
  | { type: 'edit'; project: ProjectData; selection?: Selection; history?: boolean }
  /** Korkeusmallista lasketut nousut (null poistaa vanhentuneen). Ei kumoushistoriaan. */
  | { type: 'setRouteClimbs'; climbs: Record<string, RouteClimb | null> }
  | { type: 'beginGesture' }
  | { type: 'endGesture' }
  | { type: 'select'; selection: Selection }
  | { type: 'setTarget'; target: AppState['target'] }
  | { type: 'toggleDiagram'; open?: boolean }
  | { type: 'setDiagramHeight'; height: number }
  | { type: 'setTerrainView'; patch: Partial<AppState['terrainView']> }
  | { type: 'setTerrainBusy'; busy: boolean }
  | { type: 'setAiProgress'; progress: AppState['aiProgress'] }
  /** Taustatyön tulos sen hetkiseen projektiin. Ohitetaan, jos kartta on vaihtunut työn aikana. */
  | { type: 'applyToMap'; url: string; apply: (p: ProjectData) => ProjectData }
  | { type: 'focus'; pos: Point }
  | { type: 'setRouteDraft'; points: Point[] | null }
  | { type: 'setCurveDraft'; points: Point[] | null }
  | { type: 'setRouteLeg'; leg: AppState['routeLeg'] }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'togglePresentation' }
  | { type: 'exitPresentation' }
  | { type: 'openExport' }
  | { type: 'loadProject'; opened: OpenedProject; saved?: boolean }
  | { type: 'markSaved'; projectName?: string }
  | { type: 'setRestorable'; restorable: AppState['restorable'] }
  | { type: 'notify'; text: string; error?: boolean }
  | { type: 'clearNotice'; id: number }
  | { type: 'closeExport' }
  | { type: 'setExportOpts'; patch: Partial<Omit<ExportOptions, 'content'>> }
  | { type: 'setExportContent'; patch: Partial<ExportContent> }
  | { type: 'setExportCrop'; crop: CropRect | null }
  | PresentationAction;

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export function normalizeDegrees(deg: number): number {
  const r = Math.round(deg) % 360;
  return r < 0 ? r + 360 : r;
}

function switchMode(state: AppState, mode: Mode): AppState {
  if (mode === state.mode) return state;
  const lastTool = { ...state.lastTool, [state.mode]: state.tool };
  return { ...state, mode, lastTool, tool: lastTool[mode] };
}

export function reducer(state: AppState, action: Action): AppState {
  switch (action.type) {
    case 'setMode':
      return switchMode(state, action.mode);
    case 'toggleMode':
      return switchMode(state, state.mode === 'rata' ? 'reitit' : 'rata');
    case 'setTool': {
      const base = action.mode ? switchMode(state, action.mode) : state;
      if (!isToolInMode(action.tool, base.mode)) return state;
      return { ...base, tool: action.tool, lastTool: { ...base.lastTool, [base.mode]: action.tool }, curveDraft: action.tool === 'korostus' ? base.curveDraft : null };
    }
    case 'toggleAnimation':
      return { ...state, animation: !state.animation };
    case 'zoomIn':
      return { ...state, zoom: clamp(state.zoom * ZOOM_STEP, ZOOM_MIN, ZOOM_MAX) };
    case 'zoomOut':
      return { ...state, zoom: clamp(state.zoom / ZOOM_STEP, ZOOM_MIN, ZOOM_MAX) };
    case 'zoomByPercent': {
      // Hienosäätö: yksi prosenttiyksikkö kerrallaan, pyöristettynä tasaprosenttiin.
      const pct = Math.round(state.zoom * 100) + action.percent;
      return { ...state, zoom: clamp(pct / 100, ZOOM_MIN, ZOOM_MAX) };
    }
    case 'setZoom':
      return { ...state, zoom: clamp(action.zoom, ZOOM_MIN, ZOOM_MAX) };
    case 'rotateBy':
      return { ...state, rotation: normalizeDegrees(state.rotation + action.degrees) };
    case 'setRotation':
      return { ...state, rotation: normalizeDegrees(action.degrees) };
    case 'northUp':
      return { ...state, rotation: 0 };
    case 'setMapOpacity':
      return { ...state, mapOpacity: clamp(action.opacity, 0, 1) };
    case 'toggleShortcuts':
      return { ...state, shortcutsOpen: !state.shortcutsOpen };
    case 'closeOverlays':
      if (state.exportOpen && !state.shortcutsOpen) return { ...state, exportOpen: false };
      if (!state.shortcutsOpen && !state.importDialog) return { ...state, selection: null, target: null, routeDraft: null, curveDraft: null };
      return { ...state, shortcutsOpen: false, importDialog: null };
    case 'openImport':
      return { ...state, shortcutsOpen: false, importDialog: { files: action.files ?? [] } };
    case 'setMap':
      return {
        ...state,
        map: action.map,
        importDialog: null,
        projectName: state.projectName === initialState.projectName ? action.map.name : state.projectName,
        saved: false,
        rotation: 0,
        fitRequest: state.fitRequest + 1,
        // Uusi kartta: radat aloitetaan alusta, mittakaava kalibrointitiedostosta jos saatavilla.
        project: action.project ?? { ...emptyProject, mapScale: action.map.mapScale ?? emptyProject.mapScale },
        past: [],
        future: [],
        selection: null,
        target: null,
      };
    case 'openGeoref':
      return state.map ? { ...state, georefOpen: true, shortcutsOpen: false, importDialog: null } : state;
    case 'closeGeoref':
      return { ...state, georefOpen: false };
    case 'setGeoref':
      return state.map
        ? { ...state, map: { ...state.map, georef: action.georef }, georefOpen: false, saved: false }
        : state;
    case 'edit': {
      const pushHistory = action.history !== false && !state.gestureStart;
      return {
        ...state,
        project: action.project,
        past: pushHistory ? [...state.past, state.project].slice(-HISTORY_LIMIT) : state.past,
        future: action.history === false ? state.future : [],
        selection: action.selection !== undefined ? action.selection : state.selection,
        saved: false,
      };
    }
    case 'setRouteClimbs': {
      const routes = state.project.routes;
      if (!routes) return state;
      let changed = false;
      const next = routes.map((r) => {
        if (!(r.id in action.climbs)) return r;
        const c = action.climbs[r.id];
        if (c === null) {
          if (!r.climb) return r;
          changed = true;
          const { climb: _old, ...rest } = r;
          return rest;
        }
        // Reittiä on muutettu haun aikana: tulos ei enää koske sitä.
        const g = state.map?.georef;
        if (!g || climbSignature(g, r.points) !== c.sig) return r;
        if (r.climb && r.climb.sig === c.sig && r.climb.up === c.up && r.climb.down === c.down) return r;
        changed = true;
        return { ...r, climb: c };
      });
      return changed ? { ...state, project: { ...state.project, routes: next }, saved: false } : state;
    }
    case 'beginGesture':
      return { ...state, gestureStart: state.project };
    case 'endGesture': {
      const start = state.gestureStart;
      if (!start) return state;
      const changed = start !== state.project;
      return {
        ...state,
        gestureStart: null,
        past: changed ? [...state.past, start].slice(-HISTORY_LIMIT) : state.past,
        future: changed ? [] : state.future,
      };
    }
    case 'select':
      return { ...state, selection: action.selection };
    case 'setTarget':
      return { ...state, target: action.target };
    case 'setTerrainView':
      return { ...state, terrainView: { ...state.terrainView, ...action.patch } };
    case 'setTerrainBusy':
      return { ...state, terrainBusy: action.busy };
    case 'setAiProgress':
      return { ...state, aiProgress: action.progress };
    case 'applyToMap':
      return state.map?.url === action.url ? reducer(state, { type: 'edit', project: action.apply(state.project) }) : state;
    case 'focus':
      return { ...state, focus: { pos: action.pos, n: (state.focus?.n ?? 0) + 1 } };
    case 'setRouteDraft':
      return { ...state, routeDraft: action.points };
    case 'setCurveDraft':
      return { ...state, curveDraft: action.points };
    case 'setRouteLeg':
      return { ...state, routeLeg: action.leg };
    case 'setDiagramHeight':
      return { ...state, diagramHeight: Math.round(clamp(action.height, 90, 2000)) };
    case 'toggleDiagram':
      return { ...state, diagramOpen: action.open ?? !state.diagramOpen };
    case 'undo': {
      const prev = state.past[state.past.length - 1];
      if (!prev) return state;
      return { ...state, project: prev, past: state.past.slice(0, -1), future: [state.project, ...state.future], selection: null };
    }
    case 'redo': {
      const next = state.future[0];
      if (!next) return state;
      return { ...state, project: next, past: [...state.past, state.project], future: state.future.slice(1), selection: null };
    }
    case 'togglePresentation':
      if (state.presentation) return { ...state, presentation: null, presentPrefs: prefsOf(state) };
      if (!state.map || state.exportOpen || presentationLegs(state.project).length === 0) return state;
      return { ...state, presentation: { ...newPresentation(), ...state.presentPrefs }, selection: null, routeDraft: null, target: null, shortcutsOpen: false };
    case 'loadProject': {
      const o = action.opened;
      return {
        ...initialState,
        presentPrefs: state.presentPrefs,
        exportOpts: state.exportOpts,
        diagramHeight: state.diagramHeight,
        terrainView: state.terrainView,
        terrainBusy: state.terrainBusy,
        aiProgress: state.aiProgress,
        projectName: o.projectName,
        map: o.map,
        project: o.project,
        rotation: normalizeDegrees(o.rotation),
        mapOpacity: clamp(o.mapOpacity, 0, 1),
        saved: action.saved ?? true,
        fitRequest: state.fitRequest + 1,
        notice: state.notice,
      };
    }
    case 'markSaved':
      return { ...state, saved: true, projectName: action.projectName ?? state.projectName };
    case 'setRestorable':
      return { ...state, restorable: action.restorable };
    case 'notify':
      return { ...state, notice: { text: action.text, error: action.error, id: (state.notice?.id ?? 0) + 1 } };
    case 'clearNotice':
      return state.notice?.id === action.id ? { ...state, notice: null } : state;
    case 'openExport':
      if (!state.map) return state;
      return { ...state, exportOpen: true, presentation: null, selection: null, routeDraft: null, target: null, shortcutsOpen: false, importDialog: null, exportCrop: null };
    case 'closeExport':
      return { ...state, exportOpen: false };
    case 'setExportOpts': {
      const next = { ...state.exportOpts, ...action.patch };
      // Kuvasuhteen vaihtuessa resoluutio valitaan uuden kuvasuhteen vaihtoehdoista ja kehys sovitetaan uudelleen.
      if (action.patch.aspect && action.patch.aspect !== state.exportOpts.aspect) {
        next.longSide = nearestLongSide(next.aspect, next.longSide);
        return { ...state, exportOpts: next, exportCrop: next.aspect === 'free' ? state.exportCrop : null };
      }
      return { ...state, exportOpts: next };
    }
    case 'setExportContent':
      return { ...state, exportOpts: { ...state.exportOpts, content: { ...state.exportOpts.content, ...action.patch } } };
    case 'setExportCrop':
      return { ...state, exportCrop: action.crop };
    case 'exitPresentation':
      return { ...state, presentation: null, presentPrefs: prefsOf(state) };
    case 'presentLeg':
    case 'presentStep':
    case 'presentAdvance':
    case 'presentToggle':
    case 'presentRoute':
    case 'presentSpeed':
    case 'presentForkMode':
    case 'presentVariation':
      return state.presentation ? { ...state, presentation: presentationReducer(state.project, state.presentation, action) } : state;
    case 'fit':
      return state.map ? { ...state, fitRequest: state.fitRequest + 1 } : { ...state, zoom: 1 };
  }
}
