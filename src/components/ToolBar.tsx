import type { AppState, Action } from '../state/store';
import { MODE_TOOLS, MARKUP_TOOLS, type ToolDef } from '../state/tools';
import { MapIcon, TOOL_ICONS } from './icons';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

export function ToolBar({ state, dispatch }: Props) {
  const button = (t: ToolDef) => (
    <button
      key={t.id}
      className={`tool ${state.tool === t.id ? 'is-active' : ''}`}
      aria-pressed={state.tool === t.id}
      title={`${t.label} (${t.key})`}
      onClick={() => dispatch({ type: 'setTool', tool: t.id })}
    >
      {TOOL_ICONS[t.id]}
      {t.label}
    </button>
  );

  return (
    <nav className="toolbar" aria-label="Piirtotyökalut">
      {MODE_TOOLS[state.mode].map(button)}
      <span className="toolbar-divider" />
      {MARKUP_TOOLS.map(button)}
      <span className="toolbar-spacer" />
      <button className="tool" title="Tuo kartta (Ctrl+I)" onClick={() => dispatch({ type: 'openImport' })}>
        <MapIcon />
        Kartta
      </button>
    </nav>
  );
}
