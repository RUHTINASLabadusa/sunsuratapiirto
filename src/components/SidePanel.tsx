import type { Action, AppState } from '../state/store';
import { metersPerPixel } from '../geo/georef';
import { CRS_LABEL } from '../geo/crs';
import { formatNumber } from '../format';
import { toolsForMode } from '../state/tools';

const TOOL_HINTS: Record<string, string> = {
  valitse: 'Klikkaa kohdetta kartalla valitaksesi sen.',
  lahto: 'Klikkaa kartalle lähtökolmion paikka.',
  rasti: 'Klikkaa kartalle seuraavan rastin paikka.',
  maali: 'Klikkaa kartalle maalin paikka.',
  hajonta: 'Valitse rasti, josta hajonta alkaa.',
  reitti: 'Merkitse reitinvalinnan pisteet kartalle. Enter päättää reitin.',
  gpx: 'Tuo GPX-tiedosto ja rajaa siitä näytettävä osa.',
  teksti: 'Klikkaa kartalle tekstin paikka.',
  nuoli: 'Vedä kartalla nuolen alusta loppuun.',
  korostus: 'Klikkaa kartalle korostusympyrän keskipiste.',
};

export function SidePanel({ state, dispatch }: { state: AppState; dispatch: (a: Action) => void }) {
  const tool = toolsForMode(state.mode).find((t) => t.id === state.tool);
  return (
    <aside className="side-panel" aria-label="Ominaisuudet">
      {state.mode === 'rata' ? (
        <section className="panel-section">
          <div className="section-head">
            <h2>Radat</h2>
            <button className="link-btn" disabled>+ Uusi rata</button>
          </div>
          <div className="course-row is-dashed">
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <circle cx="6" cy="6" r="4.5" fill="none" stroke="#A62C91" strokeWidth="1.6" />
            </svg>
            <span className="muted grow">Kaikki rastit · 0</span>
          </div>
          <p className="empty-text">{state.map ? 'Ei vielä ratoja. Ratojen piirto tulee seuraavissa vaiheissa.' : 'Ei vielä ratoja. Tuo ensin kartta.'}</p>
        </section>
      ) : (
        <section className="panel-section">
          <div className="section-head">
            <h2>Reitinvalinnat</h2>
          </div>
          <p className="empty-text">Ei vielä reitinvalintoja. Valitse rastiväli ja piirrä reitti R-työkalulla.</p>
        </section>
      )}

      {state.map && (
        <section className="panel-section">
          <div className="section-head">
            <h2>Kartta</h2>
          </div>
          <span className="strong">{state.map.name}</span>
          <span className="muted small">
            {formatNumber(state.map.width)} × {formatNumber(state.map.height)} px
          </span>
          {state.map.georef ? (
            <span className="muted small">
              {CRS_LABEL[state.map.georef.crs]} · 1 px ≈{' '}
              {formatNumber(metersPerPixel(state.map.georef, state.map.width, state.map.height), 2)} m
            </span>
          ) : (
            <span className="warn small">Ei kohdistusta, joten pituuksia ei voi laskea</span>
          )}
          <button className={state.map.georef ? 'chip-btn' : 'btn-accent'} onClick={() => dispatch({ type: 'openGeoref' })}>
            {state.map.georef ? 'Muuta kohdistusta' : 'Kohdista pistepareilla'}
          </button>
        </section>
      )}

      <section className="panel-section">
        <div className="section-head">
          <h2>Valittu</h2>
          <span className="strong">{tool ? `${tool.label}-työkalu` : ''}</span>
        </div>
        <p className="empty-text">{TOOL_HINTS[state.tool]}</p>
      </section>
    </aside>
  );
}
