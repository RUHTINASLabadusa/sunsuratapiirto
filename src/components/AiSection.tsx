import { useState } from 'react';
import type { Action, AppState } from '../state/store';
import { cancelAi, dollars, recognizeWithAi } from '../state/ai';
import { estimateCost } from '../recognize/ai';
import { getClaudeKey, setClaudeKey } from '../recognize/aiKey';
import { aiPlan } from '../recognize/aiRun';

/** Tekoälytunnistus omalla avaimella: valinnat, hinta-arvio ennen ajoa, eteneminen ja keskeytys. */
export function AiSection({ state, dispatch }: { state: AppState; dispatch: (a: Action) => void }) {
  const [key, setKey] = useState(getClaudeKey);
  const [keyOpen, setKeyOpen] = useState(false);
  const [controls, setControls] = useState(true);
  const [forms, setForms] = useState(false);
  const map = state.map;
  if (!map) return null;
  const plan = aiPlan(state.project, map);
  const askControls = controls && plan.controls > 0;
  const cost = estimateCost(askControls ? plan.controls : 0, forms ? plan.tiles : 0);
  const progress = state.aiProgress;

  const saveKey = (v: string) => {
    setClaudeKey(v);
    setKey(v);
    setKeyOpen(false);
  };

  return (
    <div className="ai-section" data-testid="ai-section">
      <div className="prop-row">
        <span className="strong grow">Tekoälytunnistus</span>
        <button className="link-btn" onClick={() => setKeyOpen((o) => !o)}>
          {key ? 'API-avain ✓' : 'Lisää API-avain'}
        </button>
      </div>
      {keyOpen && (
        <form
          className="ai-key"
          onSubmit={(e) => {
            e.preventDefault();
            saveKey(String(new FormData(e.currentTarget).get('avain') ?? '').trim());
          }}
        >
          <input className="text-input" name="avain" type="password" autoComplete="off" autoFocus defaultValue={key} placeholder="Liitä Clauden API-avain" aria-label="Clauden API-avain" />
          <button className="chip-btn" type="submit">
            Tallenna
          </button>
          <span className="muted small">Avain tallennetaan vain tähän selaimeen. Tyhjä kenttä poistaa sen.</span>
        </form>
      )}
      {progress ? (
        <div className="prop-row">
          <span className="grow" role="status">
            {progress.total ? `Käsitelty ${progress.done}/${progress.total} pyyntöä…` : 'Valmistellaan…'}
          </span>
          <button className="chip-btn" onClick={cancelAi}>
            Keskeytä
          </button>
        </div>
      ) : (
        key && (
          <>
            <label className="terrain-group">
              <input type="checkbox" checked={askControls} disabled={!plan.controls} onChange={(e) => setControls(e.target.checked)} />
              <span className="grow">Rastien kohteet ja numerot</span>
              <span className="muted small">{plan.controls} rastia</span>
            </label>
            <label className="terrain-group">
              <input type="checkbox" checked={forms} onChange={(e) => setForms(e.target.checked)} />
              <span className="grow">Maastonmuodot koko kartalta</span>
              <span className="muted small">{plan.tiles} palaa</span>
            </label>
            <button className="btn-outline" disabled={!askControls && !forms} onClick={() => void recognizeWithAi(state.project, map, { controls: askControls, forms }, dispatch)}>
              {cost > 0 ? `Tunnista tekoälyllä (noin ${dollars(cost)})` : 'Tunnista tekoälyllä'}
            </button>
            <span className="muted small">Valitut kartan palat lähetetään Anthropicin rajapintaan, ja käyttö veloitetaan avaimesi tililtä. Hinta on arvio.</span>
          </>
        )
      )}
    </div>
  );
}
