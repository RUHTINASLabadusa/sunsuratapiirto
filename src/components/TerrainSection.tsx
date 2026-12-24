import type { Action, AppState } from '../state/store';
import { recognizeTerrainOf } from '../state/terrain';
import { formatNumber } from '../format';
import { SURE, TERRAIN_GROUPS, removeTerrain, terrainColor, terrainType, updateTerrain, type TerrainGroup } from '../model/terrain';
import { TerrainTypeSelect } from './TerrainTypeSelect';
import { Toggle } from './Toggle';
import { AiSection } from './AiSection';

const SOURCE = { paikallinen: 'tunnistettu kuvasta', tekoaly: 'tekoälyn tunnistama', kasin: 'merkitty käsin' } as const;

/** Maastokohteiden kerros (versio 3, vaihe 4): tunnistus, näkyvyys ryhmittäin, lisäys ja valitun kohteen muokkaus. */
export function TerrainSection({ state, dispatch }: { state: AppState; dispatch: (a: Action) => void }) {
  const p = state.project;
  const map = state.map;
  if (!map) return null;
  const features = p.terrain ?? [];
  const { show, hidden, type } = state.terrainView;
  const view = (patch: Partial<AppState['terrainView']>) => dispatch({ type: 'setTerrainView', patch });
  const counts = new Map<TerrainGroup, number>();
  for (const f of features) {
    const g = terrainType(f.type)?.group ?? 'rakenne';
    counts.set(g, (counts.get(g) ?? 0) + 1);
  }
  const sel = state.selection?.kind === 'terrain' ? features.find((f) => f.id === (state.selection as { id: string }).id) : undefined;
  const adding = state.tool === 'kohde';

  return (
    <section className="panel-section" data-testid="terrain-section">
      <div className="section-head">
        <h2>Maastokohteet</h2>
        <span className="muted small">{features.length ? formatNumber(features.length) : ''}</span>
      </div>
      <button className="btn-outline" disabled={state.terrainBusy} onClick={() => void recognizeTerrainOf(p, map, dispatch)}>
        {state.terrainBusy ? 'Tunnistetaan…' : features.length ? 'Tunnista uudelleen' : 'Tunnista maastokohteet'}
      </button>
      {features.length === 0 && (
        <span className="muted small">Lukee kartalta kumpareet, kivet, jyrkänteet, suot ja muut kohteet ja ehdottaa kohteen valitun radan rasteille.</span>
      )}
      <AiSection state={state} dispatch={dispatch} />
      <Toggle label="Näytä kartalla" checked={show} onChange={() => view({ show: !show })} />
      {show && features.length > 0 && (
        <div className="terrain-groups">
          {TERRAIN_GROUPS.map((g) => (
            <label key={g.id} className="terrain-group">
              <input type="checkbox" checked={!hidden.includes(g.id)} onChange={(e) => view({ hidden: e.target.checked ? hidden.filter((x) => x !== g.id) : [...hidden, g.id] })} />
              <span className="terrain-dot" style={{ background: g.color }} aria-hidden="true" />
              <span className="grow">{g.label}</span>
              <span className="muted small">{formatNumber(counts.get(g.id) ?? 0)}</span>
            </label>
          ))}
          <span className="muted small">Ontto rengas on epävarma tunnistus (alle {SURE * 100} %).</span>
        </div>
      )}
      {show && (
        <div className="prop-row">
          <TerrainTypeSelect value={type} label="Lisättävän kohteen tyyppi" onChange={(t) => view({ type: t })} />
          <button className="chip-btn" aria-pressed={adding} onClick={() => dispatch({ type: 'setTool', tool: adding ? 'valitse' : 'kohde' })}>
            {adding ? 'Lopeta lisäys' : 'Lisää kohde'}
          </button>
        </div>
      )}
      {show && sel && (
        <div className="terrain-selected">
          <div className="prop-row">
            <span className="terrain-dot" style={{ background: terrainColor(sel.type) }} aria-hidden="true" />
            <TerrainTypeSelect value={sel.type} label="Valitun kohteen tyyppi" onChange={(t) => dispatch({ type: 'edit', project: updateTerrain(p, sel.id, { type: t }) })} />
            <button className="chip-btn danger" onClick={() => dispatch({ type: 'edit', project: removeTerrain(p, sel.id), selection: null })}>
              Poista
            </button>
          </div>
          <span className="muted small">
            Valittu kohde: {SOURCE[sel.source]}
            {sel.source === 'kasin' ? '' : `, varmuus ${Math.round(sel.conf * 100)} %`}. Siirrä vetämällä.
          </span>
        </div>
      )}
    </section>
  );
}
