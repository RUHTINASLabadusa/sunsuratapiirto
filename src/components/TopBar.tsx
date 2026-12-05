import type { AppState, Action } from '../state/store';
import { Logo, SmallIcon } from './icons';
import { Toggle } from './Toggle';
import { presentationLegs } from '../state/presentation';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  onSave?: () => void;
  onOpen?: () => void;
  /** Avaa profiilit ja opetuskisat. */
  onProfiles?: () => void;
  /** Nykyinen projektitiedosto on Google Drive -kansiossa. */
  inDrive?: boolean;
}

export function TopBar({ state, dispatch, onSave, onOpen, onProfiles, inDrive }: Props) {
  return (
    <header className="topbar">
      <div className="brand">
        <Logo />
        <div className="brand-text">
          <span className="brand-name">SunSu Ratapiirto</span>
          <span className="brand-sub">
            {state.projectName} · {state.saved ? (inDrive ? 'tallennettu Driveen' : 'tallennettu') : 'tallentamatta'}
          </span>
        </div>
      </div>

      <div className="topbar-center">
        <div className="segmented" role="tablist" aria-label="Tila">
          <button
            role="tab"
            aria-selected={state.mode === 'rata'}
            className={state.mode === 'rata' ? 'is-active' : ''}
            onClick={() => dispatch({ type: 'setMode', mode: 'rata' })}
            title="Ratapiirto (Tab vaihtaa)"
          >
            Ratapiirto
          </button>
          <button
            role="tab"
            aria-selected={state.mode === 'reitit'}
            className={state.mode === 'reitit' ? 'is-active' : ''}
            onClick={() => dispatch({ type: 'setMode', mode: 'reitit' })}
            title="Reitinvalinnat (Tab vaihtaa)"
          >
            Reitinvalinnat
          </button>
        </div>
      </div>

      <div className="topbar-actions">
        <Toggle
          className="chip"
          checked={state.animation}
          onChange={() => dispatch({ type: 'toggleAnimation' })}
          label="Animaatio"
        />
        <button
          className="btn-outline"
          title="Esitystila (F)"
          disabled={!state.map || presentationLegs(state.project).length === 0}
          onClick={() => dispatch({ type: 'togglePresentation' })}
        >
          <SmallIcon><rect x="3" y="4" width="18" height="13" rx="2" /><path d="M8 21h8M12 17v4" /></SmallIcon>
          Esitystila
        </button>
        <button className="btn-outline" title="Vie kuva (Ctrl+E)" disabled={!state.map} onClick={() => dispatch({ type: 'openExport' })}>
          <SmallIcon><path d="M12 3v12M7 10l5 5 5-5M4 19h16" /></SmallIcon>
          Vie kuva
        </button>
        {onProfiles && (
          <button className="btn-outline" title="Profiilit ja opetuskisat" onClick={onProfiles}>
            Profiilit
          </button>
        )}
        <button className="btn-outline" title="Avaa projekti (Ctrl+O)" onClick={onOpen}>
          Avaa
        </button>
        <button className="btn-primary" title="Tallenna (Ctrl+S), tallenna nimellä (Ctrl+Shift+S)" disabled={!state.map} onClick={onSave}>
          Tallenna
        </button>
      </div>
    </header>
  );
}
