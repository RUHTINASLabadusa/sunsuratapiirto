import { Mode, ToolId, isToolInMode } from './tools';

export const ZOOM_MIN = 0.1;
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
};

export type Action =
  | { type: 'setMode'; mode: Mode }
  | { type: 'toggleMode' }
  | { type: 'setTool'; tool: ToolId; mode?: Mode }
  | { type: 'toggleAnimation' }
  | { type: 'zoomIn' }
  | { type: 'zoomOut' }
  | { type: 'setZoom'; zoom: number }
  | { type: 'rotateBy'; degrees: number }
  | { type: 'setRotation'; degrees: number }
  | { type: 'northUp' }
  | { type: 'setMapOpacity'; opacity: number }
  | { type: 'toggleShortcuts' }
  | { type: 'closeOverlays' };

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
      return { ...state, shortcutsOpen: false };
  }
}
