import { useEffect, useReducer, useRef } from 'react';
import { initialState, reducer, type AppState } from './state/store';
import { deleteControl, removeFromCourse, setLegBends } from './model/project';
import { removeRoute, updateRoute } from './model/routes';
import { removeMarkup } from './model/markups';
import { finishRoute } from './state/routeDraft';
import { actionForKey, isTypingTarget } from './state/keyboard';
import { TopBar } from './components/TopBar';
import { ToolBar } from './components/ToolBar';
import { MapArea } from './components/MapArea';
import { SidePanel } from './components/SidePanel';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { ImportDialog } from './components/ImportDialog';
import { GeorefView } from './georef/GeorefView';

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const georefOpenRef = useRef(false);
  georefOpenRef.current = state.georefOpen;
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Pelkkä Alt ei saa siirtää Chromen kohdistusta selaimen valikkoon, koska Alt+rulla ja Alt+raahaus kiertävät karttaa.
      if (e.key === 'Alt') {
        e.preventDefault();
        return;
      }
      if (isTypingTarget(e.target)) return;
      // Kohdistusnäkymässä karttanäkymän pikanäppäimet eivät ole käytössä.
      if (georefOpenRef.current) return;
      // Keskeneräinen reitinvalinta: Enter päättää, Backspace poistaa viimeisen pisteen.
      const draft = stateRef.current.routeDraft;
      if (draft && (e.key === 'Enter' || e.key === 'Backspace')) {
        e.preventDefault();
        if (e.key === 'Enter') finishRoute(stateRef.current, dispatch);
        else dispatch({ type: 'setRouteDraft', points: draft.length > 1 ? draft.slice(0, -1) : null });
        return;
      }
      // Delete ja Backspace poistavat valitun kohteen.
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey) {
        const st = stateRef.current;
        const sel = st.selection;
        if (!sel) return;
        e.preventDefault();
        if (sel.kind === 'markup') {
          dispatch({ type: 'edit', project: removeMarkup(st.project, sel.id), selection: null });
        } else if (sel.kind === 'route') {
          const r = (st.project.routes ?? []).find((x) => x.id === sel.id);
          if (r && sel.vertex !== undefined && r.points.length > 2) {
            dispatch({ type: 'edit', project: updateRoute(st.project, r.id, { points: r.points.filter((_, i) => i !== sel.vertex) }), selection: { kind: 'route', id: r.id } });
          } else dispatch({ type: 'edit', project: removeRoute(st.project, sel.id), selection: null });
        } else if (sel.kind === 'control') {
          dispatch({ type: 'edit', project: st.project.showAll ? deleteControl(st.project, sel.id) : removeFromCourse(st.project, sel.id), selection: null });
        } else {
          const c = st.project.courses.find((x) => x.id === sel.courseId);
          const bends = c?.legs[sel.key]?.bends ?? [];
          const next = sel.kind === 'bend' ? bends.filter((_, i) => i !== sel.index) : [];
          dispatch({ type: 'edit', project: setLegBends(st.project, sel.courseId, sel.key, next), selection: null });
        }
        return;
      }
      const action = actionForKey(e);
      if (!action) return;
      e.preventDefault();
      dispatch(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Tiedostojen raahaus mihin tahansa ikkunaan avaa tuonnin.
  const importOpen = state.importDialog !== null;
  useEffect(() => {
    const isFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onOver = (e: DragEvent) => {
      if (isFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      if (!importOpen && e.dataTransfer?.files.length) {
        dispatch({ type: 'openImport', files: Array.from(e.dataTransfer.files) });
      }
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [importOpen]);

  // Edellisen kartan kuva vapautetaan muistista, kun uusi tuodaan.
  const prevUrl = useRef<string | null>(null);
  useEffect(() => {
    const url = state.map?.url ?? null;
    if (prevUrl.current && prevUrl.current !== url) URL.revokeObjectURL(prevUrl.current);
    prevUrl.current = url;
  }, [state.map]);

  return (
    <div className="app">
      <TopBar state={state} dispatch={dispatch} />
      <ToolBar state={state} dispatch={dispatch} />
      <MapArea state={state} dispatch={dispatch} />
      <SidePanel state={state} dispatch={dispatch} />
      {state.shortcutsOpen && <ShortcutsDialog onClose={() => dispatch({ type: 'closeOverlays' })} />}
      {state.georefOpen && state.map && (
        <GeorefView
          map={state.map}
          onCancel={() => dispatch({ type: 'closeGeoref' })}
          onDone={(georef) => dispatch({ type: 'setGeoref', georef })}
        />
      )}
      {state.importDialog && (
        <ImportDialog
          initialFiles={state.importDialog.files}
          onClose={() => dispatch({ type: 'closeOverlays' })}
          onImport={(map) => dispatch({ type: 'setMap', map })}
        />
      )}
    </div>
  );
}
