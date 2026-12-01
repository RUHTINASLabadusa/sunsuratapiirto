import { useState } from 'react';
import type { Action, AppState } from '../state/store';
import type { ProjectData } from '../model/project';
import { ROUTE_COLORS, climbText, diffToShortest, midpoint, polylineLengthPx, removeRoute, routesOf, updateRoute, type Route } from '../model/routes';
import { controlLabels, courseGraph } from '../model/forks';
import { formatNumber } from '../format';
import { finishRoute } from '../state/routeDraft';
import { ColorField } from './ColorField';
import { EyeClosed, EyeOpen } from './icons';
import { getMmlKey } from '../georef/background';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  mpp: number | null;
}

const STYLES: { id: Route['lineStyle']; label: string }[] = [
  { id: 'solid', label: 'Yhtenäinen' },
  { id: 'dash', label: 'Katkoviiva' },
  { id: 'dot', label: 'Pisteviiva' },
];

/** Reitinvalintatilan sivupaneeli: rastiväli, reittilista ja valitun reitin tyyli. */
export function RoutePanel({ state, dispatch, mpp }: Props) {
  const p = state.project;
  const [renaming, setRenaming] = useState<string | null>(null);
  const edit = (project: ProjectData, history = true) => dispatch({ type: 'edit', project, history });
  const leg = state.routeLeg;
  const course = leg ? p.courses.find((c) => c.id === leg.courseId) : undefined;
  let legLabel: string | null = null;
  if (leg && course) {
    const g = courseGraph(p, course);
    const [a, b] = leg.key.split('>');
    legLabel = `${controlLabels(p, g, a)}–${controlLabels(p, g, b)}`;
  }
  const routes = routesOf(p).filter((r) => !leg || (r.courseId === leg.courseId && r.legKey === leg.key));
  const selected = state.selection?.kind === 'route' ? routesOf(p).find((r) => r.id === (state.selection as { id: string }).id) : undefined;
  const draft = state.routeDraft;
  const len = (r: Route) => (mpp ? `${formatNumber(polylineLengthPx(r.points) * mpp)} m` : null);

  return (
    <>
      <section className="panel-section" aria-label="Reitinvalinnat">
        <div className="section-head">
          <h2>Reitinvalinnat</h2>
          {leg && (
            <button className="link-btn" onClick={() => dispatch({ type: 'setRouteLeg', leg: null })}>
              Kaikki reitit
            </button>
          )}
        </div>
        <div className="target-line">
          <span className="muted">Rastiväli:</span>
          <span className="strong">{legLabel ? `${legLabel} · ${course?.name}` : 'ei valittu'}</span>
        </div>
        {draft && (
          <div className="draft-box">
            <span className="strong">Piirretään reittiä · {draft.length} pistettä</span>
            <span className="muted small">Enter tai kaksoisklikkaus päättää, Backspace poistaa viimeisen pisteen, Esc peruu.</span>
            <div className="prop-row">
              <button className="chip-btn" onClick={() => finishRoute(state, dispatch)} disabled={draft.length < 2}>
                Valmis
              </button>
              <button className="chip-btn" onClick={() => dispatch({ type: 'setRouteDraft', points: null })}>
                Peruuta
              </button>
            </div>
          </div>
        )}
        {routes.length > 0 && state.map?.georef && !getMmlKey() && (
          <p className="empty-text">Nousu ja lasku lasketaan MML:n korkeusmallista, kun kohdistusikkunaan on tallennettu MML-avain.</p>
        )}
        {routes.length === 0 && !draft && (
          <p className="empty-text">
            {leg
              ? 'Tällä rastivälillä ei vielä ole reitinvalintoja. Valitse Reitti (R) ja klikkaa reitin pisteet kartalle.'
              : 'Valitse ensin rastiväli klikkaamalla sitä Valitse-työkalulla. Sitten piirrä reitti R-työkalulla.'}
          </p>
        )}
        {routes.map((r) => {
          const diff = diffToShortest(p, r);
          const isSel = selected?.id === r.id;
          return (
            <div
              key={r.id}
              className={`course-row ${isSel ? 'is-active' : ''}`}
              onClick={() => dispatch({ type: 'select', selection: { kind: 'route', id: r.id } })}
              data-testid="route-row"
            >
              <ColorField compact value={r.color} label={`Reitin ${r.name} väri`} onChange={(c, merge) => edit(updateRoute(p, r.id, { color: c }), !merge)} />
              {renaming === r.id ? (
                <input
                  className="inline-input grow"
                  autoFocus
                  defaultValue={r.name}
                  aria-label="Reitin nimi"
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    edit(updateRoute(p, r.id, { name: e.target.value.trim() || r.name }));
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <span className={`grow ${isSel ? 'strong' : ''}`} onDoubleClick={() => setRenaming(r.id)} title="Kaksoisklikkaa nimetäksesi">
                  {r.name}
                  <span className="muted small">
                    {len(r) ? ` · ${len(r)}` : ''}
                    {diff !== null ? (diff < 0.5 ? ' · lyhin' : ` · +${formatNumber(diff, 0)} %`) : ''}
                    {r.climb ? ` · ${climbText(r)}` : ''}
                  </span>
                </span>
              )}
              <button
                className={`eye-btn info-btn ${r.infoVisible ? 'is-on' : ''}`}
                aria-label={r.infoVisible ? 'Piilota tietolaatikko' : 'Näytä tietolaatikko'}
                title={r.infoVisible ? 'Piilota tietolaatikko' : 'Näytä tietolaatikko'}
                onClick={(e) => {
                  e.stopPropagation();
                  edit(updateRoute(p, r.id, { infoVisible: !r.infoVisible }));
                }}
              >
                i
              </button>
              <button
                className="eye-btn"
                aria-label={r.visible ? 'Piilota reitti' : 'Näytä reitti'}
                onClick={(e) => {
                  e.stopPropagation();
                  edit(updateRoute(p, r.id, { visible: !r.visible }));
                }}
              >
                {r.visible ? <EyeOpen /> : <EyeClosed />}
              </button>
            </div>
          );
        })}
      </section>

      {selected && (
        <section className="panel-section" aria-label="Valittu reitti">
          <div className="section-head">
            <h2>Valittu reitti</h2>
            <span className="strong">{selected.name}</span>
          </div>
          <div className="prop-row">
            <span className="prop-label">Väri</span>
            <div className="swatches">
              {ROUTE_COLORS.map((col) => (
                <button
                  key={col}
                  className={`swatch ${selected.color.toLowerCase() === col.toLowerCase() ? 'is-active' : ''}`}
                  style={{ background: col }}
                  aria-label={`Väri ${col}`}
                  onClick={() => edit(updateRoute(p, selected.id, { color: col }))}
                />
              ))}
            </div>
          </div>
          <div className="prop-row">
            <span className="prop-label">Oma väri</span>
            <ColorField value={selected.color} label="Reitin väri" onChange={(c, merge) => edit(updateRoute(p, selected.id, { color: c }), !merge)} />
          </div>
          <label className="prop-row">
            <span className="prop-label">Viivatyyli</span>
            <select className="select" value={selected.lineStyle} onChange={(e) => edit(updateRoute(p, selected.id, { lineStyle: e.target.value as Route['lineStyle'] }))} aria-label="Viivatyyli">
              {STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="prop-row">
            <span className="prop-label">Paksuus</span>
            <input
              type="range"
              className="range grow"
              min={20}
              max={200}
              step={5}
              value={Math.round(selected.widthMm * 100)}
              style={{ ['--fill' as string]: `${((selected.widthMm * 100 - 20) / 180) * 100}%` }}
              onChange={(e) => edit(updateRoute(p, selected.id, { widthMm: Number(e.target.value) / 100 }), false)}
              aria-label="Reitin paksuus"
            />
            <span className="prop-value">{formatNumber(selected.widthMm, 2)} mm</span>
          </label>
          <label className="prop-row">
            <span className="prop-label">Peittävyys</span>
            <input
              type="range"
              className="range grow"
              min={10}
              max={100}
              step={5}
              value={Math.round(selected.opacity * 100)}
              style={{ ['--fill' as string]: `${((selected.opacity * 100 - 10) / 90) * 100}%` }}
              onChange={(e) => edit(updateRoute(p, selected.id, { opacity: Number(e.target.value) / 100 }), false)}
              aria-label="Reitin peittävyys"
            />
            <span className="prop-value">{Math.round(selected.opacity * 100)} %</span>
          </label>
          <div className="prop-row">
            <span className="prop-label">Tietolaatikko</span>
            <button
              className="chip-btn"
              onClick={() => edit(updateRoute(p, selected.id, { infoVisible: true, infoPos: selected.infoPos ? undefined : midpoint(selected.points) }))}
            >
              {selected.infoPos ? 'Siirrä vasempaan alakulmaan' : 'Kiinnitä reitin viereen'}
            </button>
          </div>
          <span className="muted small">Siirrä pisteitä ja reitin viereen kiinnitettyä tietolaatikkoa vetämällä. Alt+klikkaus reitille lisää pisteen, Delete poistaa valitun pisteen.</span>
          <button className="chip-btn danger" onClick={() => dispatch({ type: 'edit', project: removeRoute(p, selected.id), selection: null })}>
            Poista reitti
          </button>
        </section>
      )}
    </>
  );
}
