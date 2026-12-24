import { useState } from 'react';
import type { Action, AppState } from '../state/store';
import { recognizeTerrainOf } from '../state/terrain';
import { activeCourse, courseControlIds, type Control, type ProjectData } from '../model/project';
import { controlLabels, courseGraph } from '../model/forks';
import { SURE, confirmFeatures, setControlFeature } from '../model/terrain';
import { TerrainTypeSelect } from './TerrainTypeSelect';

interface RowProps {
  project: ProjectData;
  control: Control;
  label: string;
  onEdit: (p: ProjectData) => void;
  onFocus?: () => void;
}

/** Rastin kohde: ehdotus, tyypin vaihto ja hyväksyntä yhdellä klikkauksella. */
export function FeatureRow({ project, control, label, onEdit, onFocus }: RowProps) {
  const f = control.feature;
  const pct = f ? Math.round(f.conf * 100) : 0;
  return (
    <div className={`feature-row ${f && !f.ok && f.conf < SURE ? 'is-unsure' : ''}`}>
      {onFocus ? (
        <button className="link-btn feature-label" onClick={onFocus} title="Näytä rasti kartalla">
          {label}
        </button>
      ) : (
        <span className="prop-label">{label}</span>
      )}
      <TerrainTypeSelect
        value={f?.type ?? null}
        empty={f ? undefined : 'Ei ehdotusta'}
        label={onFocus ? `Kohde, rasti ${label}` : 'Rastin kohde'}
        onChange={(type) => onEdit(setControlFeature(project, control.id, { type, conf: 1, source: 'kasin', ok: true }))}
      />
      {f?.ok ? (
        <span className="feature-ok" title="Kohde on vahvistettu">
          ✓
        </span>
      ) : (
        <button
          className="chip-btn"
          disabled={!f}
          onClick={() => onEdit(confirmFeatures(project, [control.id]))}
          aria-label={onFocus ? `Hyväksy kohde, rasti ${label}` : 'Hyväksy kohde'}
          title={f ? `Hyväksy ehdotus (varmuus ${pct} %)` : 'Valitse kohde listasta'}
        >
          Hyväksy
        </button>
      )}
    </div>
  );
}

/** Radan rastien kohteet tarkistuskortissa: ehdotukset hyväksytään tai vaihdetaan. */
export function ControlFeatures({ state, dispatch }: { state: AppState; dispatch: (a: Action) => void }) {
  const [showDone, setShowDone] = useState(false);
  const p = state.project;
  const course = activeCourse(p);
  const map = state.map;
  if (!course || !map) return null;
  const graph = courseGraph(p, course);
  const controls = courseControlIds(course)
    .map((id) => p.controls[id])
    .filter((c) => c?.kind === 'control');
  if (!controls.length) return null;
  const open = controls.filter((c) => !c.feature?.ok);
  const sure = open.filter((c) => c.feature && c.feature.conf >= SURE).map((c) => c.id);
  const none = open.length > 0 && open.every((c) => !c.feature);
  const rows = showDone ? controls : open;
  const edit = (project: ProjectData) => dispatch({ type: 'edit', project });

  return (
    <div className="control-features" data-testid="control-features">
      <div className="prop-row">
        <span className="strong grow">Rastien kohteet</span>
        <span className="muted small">
          {controls.length - open.length}/{controls.length} vahvistettu
        </span>
      </div>
      {state.terrainBusy ? (
        <span className="muted small">Tunnistetaan kohteita…</span>
      ) : (
        <>
          {none && (
            <button className="btn-outline" onClick={() => void recognizeTerrainOf(p, map, dispatch)}>
              Ehdota rastien kohteet
            </button>
          )}
          {sure.length > 0 && (
            <button className="btn-outline" onClick={() => edit(confirmFeatures(p, sure))} title={`Hyväksyy ehdotukset, joiden varmuus on vähintään ${SURE * 100} %`}>
              Hyväksy varmat ({sure.length})
            </button>
          )}
        </>
      )}
      {rows.length > 0 && (
        <div className="feature-list">
          {rows.map((c) => (
            <FeatureRow
              key={c.id}
              project={p}
              control={c}
              label={controlLabels(p, graph, c.id) || c.code}
              onEdit={edit}
              onFocus={() => {
                dispatch({ type: 'setMode', mode: 'rata' });
                dispatch({ type: 'select', selection: { kind: 'control', id: c.id } });
                dispatch({ type: 'focus', pos: c.pos });
              }}
            />
          ))}
        </div>
      )}
      {open.length < controls.length && (
        <button className="link-btn" onClick={() => setShowDone((v) => !v)}>
          {showDone ? 'Näytä vain vahvistamattomat' : 'Näytä myös vahvistetut'}
        </button>
      )}
    </div>
  );
}
