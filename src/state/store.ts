import { Mode, ToolId, isToolInMode } from './tools';
import type { LoadedMap } from '../import/loadMap';
import type { Georef } from '../geo/georef';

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
  | { type: 'setMap'; map: LoadedMap }
  | { type: 'fit' }
  | { type: 'openGeoref' }
  | { type: 'closeGeoref' }
  | { type: 'setGeoref'; georef: Georef };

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
      return { ...base, tool: action.tool, lastTool: { ...base.lastTool, [base.mode]: action.tool } };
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
      };
    case 'openGeoref':
      return state.map ? { ...state, georefOpen: true, shortcutsOpen: false, importDialog: null } : state;
    case 'closeGeoref':
      return { ...state, georefOpen: false };
    case 'setGeoref':
      return state.map
        ? { ...state, map: { ...state.map, georef: action.georef }, georefOpen: false, saved: false }
        : state;
    case 'fit':
      return state.map ? { ...state, fitRequest: state.fitRequest + 1 } : { ...state, zoom: 1 };
  }
}
