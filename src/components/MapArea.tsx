import type { AppState, Action } from '../state/store';
import { ZOOM_MAX, ZOOM_MIN } from '../state/store';
import { MapIcon } from './icons';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

const SHEET_W = 1000;
const SHEET_H = 720;

export function MapArea({ state, dispatch }: Props) {
  const pct = Math.round(state.zoom * 100);
  return (
    <main className="map-area" aria-label="Kartta">
      <div
        className="map-sheet"
        data-testid="map-sheet"
        style={{
          width: SHEET_W,
          height: SHEET_H,
          transform: `translate(-50%, -50%) rotate(${state.rotation}deg) scale(${state.zoom})`,
          opacity: state.mapOpacity,
        }}
      />

      <div className="empty-card">
        <span className="empty-icon"><MapIcon /></span>
        <h1>Tuo kartta aloittaaksesi</h1>
        <p>Kuva, PDF tai KMZ. Georeferointitiedostot (pgw, json) voi lisätä samalla kertaa.</p>
        <button className="btn-primary" disabled title="Tulossa seuraavassa vaiheessa">
          Tuo kartta
        </button>
        <span className="empty-hint">Paina ? nähdäksesi pikanäppäimet</span>
      </div>

      <div className="floating-bar">
        <button className="icon-btn" aria-label="Loitonna" onClick={() => dispatch({ type: 'zoomOut' })} disabled={state.zoom <= ZOOM_MIN}>
          −
        </button>
        <button className="zoom-value" title="Sovita (0)" onClick={() => dispatch({ type: 'setZoom', zoom: 1 })}>
          {pct} %
        </button>
        <button className="icon-btn" aria-label="Lähennä" onClick={() => dispatch({ type: 'zoomIn' })} disabled={state.zoom >= ZOOM_MAX}>
          +
        </button>
        <span className="bar-divider" />
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#CFC3C7" strokeWidth="2" aria-hidden="true">
          <path d="M20 12a8 8 0 1 1-3-6.2" />
          <path d="M20 4v5h-5" />
        </svg>
        <label className="muted" htmlFor="rotation">Kierto</label>
        <span className="number-field">
          <input
            id="rotation"
            type="number"
            min={0}
            max={359}
            value={state.rotation}
            onChange={(e) => dispatch({ type: 'setRotation', degrees: Number(e.target.value) || 0 })}
          />
          °
        </span>
        <button className="chip-btn" title="Pohjoinen ylös (Shift+N)" onClick={() => dispatch({ type: 'northUp' })}>
          Pohjoinen ylös
        </button>
        <span className="bar-divider" />
        <label className="muted" htmlFor="opacity">Kartan peittävyys</label>
        <input
          id="opacity"
          className="range"
          type="range"
          min={0}
          max={100}
          value={Math.round(state.mapOpacity * 100)}
          style={{ ['--fill' as string]: `${Math.round(state.mapOpacity * 100)}%` }}
          onChange={(e) => dispatch({ type: 'setMapOpacity', opacity: Number(e.target.value) / 100 })}
        />
        <span className="opacity-value">{Math.round(state.mapOpacity * 100)} %</span>
      </div>
    </main>
  );
}
