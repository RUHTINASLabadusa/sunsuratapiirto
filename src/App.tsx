import { useEffect, useReducer } from 'react';
import { initialState, reducer } from './state/store';
import { actionForKey, isTypingTarget } from './state/keyboard';
import { TopBar } from './components/TopBar';
import { ToolBar } from './components/ToolBar';
import { MapArea } from './components/MapArea';
import { SidePanel } from './components/SidePanel';
import { ShortcutsDialog } from './components/ShortcutsDialog';

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTypingTarget(e.target)) return;
      const action = actionForKey(e);
      if (!action) return;
      e.preventDefault();
      dispatch(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="app">
      <TopBar state={state} dispatch={dispatch} />
      <ToolBar state={state} dispatch={dispatch} />
      <MapArea state={state} dispatch={dispatch} />
      <SidePanel state={state} />
      {state.shortcutsOpen && <ShortcutsDialog onClose={() => dispatch({ type: 'closeOverlays' })} />}
    </div>
  );
}
