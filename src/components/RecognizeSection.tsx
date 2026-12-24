import { useState } from 'react';
import type { Action, AppState } from '../state/store';
import { applyRecognition } from '../recognize/apply';
import { recognizeMap } from '../recognize/run';
import { loadLegTracks } from '../training/storage';
import { recognizeTerrainOf } from '../state/terrain';
import { formatNumber } from '../format';

/**
 * Ratapainatuksen tunnistus (versio 3, vaihe 2): luetaan kartan violetti kerros uudeksi radaksi.
 * Tulos on tavallinen rata, jota korjataan normaaleilla työkaluilla. Kumoa (Ctrl+Z) poistaa sen kokonaan.
 */
export function RecognizeSection({ state, dispatch }: { state: AppState; dispatch: (a: Action) => void }) {
  const [busy, setBusy] = useState(false);
  const [warnings, setWarnings] = useState<string[]>([]);
  const map = state.map;
  if (!map) return null;
  const forbidden = state.project.forbidden ?? [];

  const run = async () => {
    setBusy(true);
    setWarnings([]);
    const t = performance.now();
    try {
      const r = await recognizeMap(map);
      if (!r) {
        dispatch({ type: 'notify', text: 'Kartasta ei löytynyt ratapainatusta (violetteja rastiympyröitä).', error: true });
        return;
      }
      const relay = state.project.relay;
      const tracks = relay?.legId ? await loadLegTracks(relay.raceId, relay.legId) : null;
      const a = applyRecognition(state.project, r, { tracks });
      dispatch({ type: 'setMode', mode: 'rata' });
      dispatch({ type: 'edit', project: a.project, selection: null });
      const s = formatNumber((performance.now() - t) / 1000, 0);
      dispatch({ type: 'notify', text: `${a.text} (${s} s) Tarkista tulos ja korjaa tarvittaessa.`, error: a.warnings.length > 0 });
      setWarnings(a.warnings);
      // Rastien kohteet ehdotetaan heti perään taustalla.
      void recognizeTerrainOf(a.project, map, dispatch);
    } catch (e) {
      dispatch({ type: 'notify', text: `Tunnistus epäonnistui: ${e instanceof Error ? e.message : String(e)}`, error: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="recognize" data-testid="recognize">
      <button type="button" className="btn-outline" onClick={run} disabled={busy}>
        {busy ? 'Tunnistetaan…' : 'Tunnista ratapainatus'}
      </button>
      <span className="muted small">
        Lukee kartan violetin ratapainatuksen uudeksi radaksi: lähtö, rastit, maali, rastivälit, hajonnat ja kielletyt alueet.
      </span>
      {warnings.length > 0 && (
        <ul className="recognize-warnings" data-testid="recognize-warnings">
          {warnings.map((w) => (
            <li key={w} className="warn small">
              {w}
            </li>
          ))}
        </ul>
      )}
      {forbidden.length > 0 && (
        <div className="prop-row">
          <span className="muted small">Kiellettyjä alueita {forbidden.length}</span>
          <button type="button" className="link-btn" onClick={() => dispatch({ type: 'edit', project: { ...state.project, forbidden: [] } })}>
            Poista
          </button>
        </div>
      )}
    </div>
  );
}
