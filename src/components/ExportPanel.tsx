import { useState } from 'react';
import type { Action, AppState } from '../state/store';
import { ASPECTS, outputSize, resolutionOptions, type ExportContent, type ExportFormat } from '../export/options';
import { download, exportFileName, renderExport } from '../export/render';
import { getActiveMap } from './MapView';
import { legendItems } from './RouteLegend';
import { Toggle } from './Toggle';
import { SmallIcon } from './icons';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

const FORMATS: { id: ExportFormat; label: string }[] = [
  { id: 'png', label: 'PNG' },
  { id: 'jpg', label: 'JPG' },
  { id: 'pdf', label: 'PDF' },
];

const CONTENT: { key: keyof ExportContent; label: string }[] = [
  { key: 'map', label: 'Pohjakartta' },
  { key: 'transparent', label: 'Läpinäkyvä tausta' },
  { key: 'courses', label: 'Radat' },
  { key: 'routes', label: 'Reitinvalinnat' },
  { key: 'infoBoxes', label: 'Tietolaatikot' },
  { key: 'markups', label: 'Tekstit ja merkinnät' },
];

/** Kuvaviennin asetukset sivupaneelissa. */
export function ExportPanel({ state, dispatch }: Props) {
  const opts = state.exportOpts;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const crop = state.exportCrop;

  const run = async () => {
    const m = getActiveMap();
    if (!m || !crop) return;
    setBusy(true);
    setError(null);
    try {
      // Poppins-fontin pitää olla ladattu ennen kuin tietolaatikot piirretään.
      await document.fonts?.ready;
      const blob = await renderExport(m, crop, outputSize(opts, crop), opts, legendItems(state));
      download(blob, exportFileName(state.projectName, opts.format));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Vienti epäonnistui.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <aside className="side-panel export-panel" aria-label="Kuvavienti">
      <section className="panel-section">
        <h2 className="section-label">Kuvasuhde</h2>
        <div className="aspect-grid">
          {ASPECTS.map((a) => (
            <button key={a.id} className={`aspect-btn ${opts.aspect === a.id ? 'is-active' : ''}`} onClick={() => dispatch({ type: 'setExportOpts', patch: { aspect: a.id } })}>
              {a.label}
            </button>
          ))}
        </div>
      </section>
      <section className="panel-section">
        <h2 className="section-label">Resoluutio</h2>
        <select
          className="select-input"
          aria-label="Resoluutio"
          value={opts.longSide}
          onChange={(e) => dispatch({ type: 'setExportOpts', patch: { longSide: Number(e.target.value) } })}
        >
          {resolutionOptions(opts.aspect).map((o) => {
            const s = outputSize({ ...opts, longSide: o.longSide }, crop);
            return (
              <option key={o.longSide} value={o.longSide}>
                {o.label} · {s.width} × {s.height}
              </option>
            );
          })}
        </select>
      </section>
      <section className="panel-section">
        <h2 className="section-label">Tiedostomuoto</h2>
        <div className="segmented format-seg">
          {FORMATS.map((f) => (
            <button key={f.id} className={opts.format === f.id ? 'is-active' : ''} onClick={() => dispatch({ type: 'setExportOpts', patch: { format: f.id } })}>
              {f.label}
            </button>
          ))}
        </div>
      </section>
      <section className="panel-section">
        <h2 className="section-label">Sisältö</h2>
        {CONTENT.map((c) => {
          const disabled = (c.key === 'transparent' && opts.format !== 'png') || (c.key === 'infoBoxes' && !opts.content.routes);
          return (
            <div key={c.key} className={`content-row ${disabled ? 'is-disabled' : ''}`} title={c.key === 'transparent' && opts.format !== 'png' ? 'Läpinäkyvä tausta vain PNG-kuvassa' : undefined}>
              <span>{c.label}</span>
              <Toggle
                checked={opts.content[c.key] && !disabled}
                onChange={() => !disabled && dispatch({ type: 'setExportContent', patch: { [c.key]: !opts.content[c.key] } })}
                label=""
              />
            </div>
          );
        })}
      </section>
      <div className="grow" />
      <section className="panel-section export-foot">
        <p className="muted export-note">Kuva tallennetaan nykyisessä kiertokulmassa ({state.rotation}°).</p>
        {error && <p className="export-error">{error}</p>}
        <button className="btn-accent export-btn" onClick={run} disabled={busy || !crop}>
          <SmallIcon><path d="M12 3v12M7 10l5 5 5-5M4 19h16" /></SmallIcon>
          {busy ? 'Viedään…' : 'Vie kuva'}
        </button>
      </section>
      {busy && <div className="export-busy">Viedään kuvaa…</div>}
    </aside>
  );
}

/** Kuvavientinäkymän yläpalkki. */
export function ExportHeader({ dispatch }: Props) {
  return (
    <header className="topbar export-head">
      <button className="icon-btn" aria-label="Takaisin" title="Takaisin (Esc)" onClick={() => dispatch({ type: 'closeExport' })}>
        <SmallIcon><path d="M15 18l-6-6 6-6" /></SmallIcon>
      </button>
      <span className="export-title">Vie kuva</span>
      <span className="muted">Siirrä kehystä reunasta ja venytä kulmista. Karttaa voi liikuttaa ja zoomata kehyksen sisällä.</span>
    </header>
  );
}
