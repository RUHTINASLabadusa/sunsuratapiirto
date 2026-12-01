import { useEffect, useRef } from 'react';
import type { Action, AppState } from '../state/store';
import type { ProjectData } from '../model/project';
import { markupsOf, removeMarkup, updateMarkup, type Markup } from '../model/markups';
import { ROUTE_COLORS } from '../model/routes';
import { formatNumber } from '../format';
import { ColorField } from './ColorField';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

const TITLES: Record<Markup['kind'], string> = { text: 'Teksti', arrow: 'Nuoli', circle: 'Korostusympyrä', curve: 'Korostus' };
const COLORS = [...ROUTE_COLORS, '#FFFFFF'];

/** Valitun merkinnän asetukset: teksti, fontti, väri, koko, läpinäkyvyys ja kierto. */
export function MarkupPanel({ state, dispatch }: Props) {
  const p = state.project;
  const sel = state.selection;
  const m = sel?.kind === 'markup' ? markupsOf(p).find((x) => x.id === sel.id) : undefined;
  const textRef = useRef<HTMLTextAreaElement>(null);
  const isNewText = m?.kind === 'text' && m.text === 'Teksti';
  // Uuden tekstin kenttä aktivoituu heti, jotta voi kirjoittaa suoraan.
  useEffect(() => {
    if (isNewText) {
      textRef.current?.focus();
      textRef.current?.select();
    }
  }, [m?.id, isNewText]);
  if (!m) return null;
  const hasArea = m.kind === 'circle' || (m.kind === 'curve' && !!m.closed);
  const set = (patch: Partial<Markup>, history = true) => dispatch({ type: 'edit', project: updateMarkup(p, m.id, patch), history });
  const edit = (project: ProjectData) => dispatch({ type: 'edit', project, selection: null });
  const range = (label: string, min: number, max: number, step: number, value: number, onChange: (v: number) => void, shown: string) => (
    <label className="prop-row">
      <span className="prop-label">{label}</span>
      <input
        type="range"
        className="range grow"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--fill' as string]: `${((value - min) / (max - min)) * 100}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
        aria-label={label}
      />
      <span className="prop-value">{shown}</span>
    </label>
  );

  return (
    <section className="panel-section" aria-label="Merkintä">
      <div className="section-head">
        <h2>Valittu</h2>
        <span className="strong">{TITLES[m.kind]}</span>
      </div>
      {m.kind === 'text' && (
        <>
          <textarea
            ref={textRef}
            className="text-input text-area"
            rows={2}
            value={m.text ?? ''}
            aria-label="Teksti"
            onChange={(e) => set({ text: e.target.value }, false)}
            onFocus={() => dispatch({ type: 'beginGesture' })}
            onBlur={() => dispatch({ type: 'endGesture' })}
            onKeyDown={(e) => e.key === 'Escape' && (e.target as HTMLTextAreaElement).blur()}
          />
          <div className="prop-row">
            <span className="prop-label">Fontti</span>
            <select className="select" value={m.font ?? 'Poppins'} onChange={(e) => set({ font: e.target.value as Markup['font'] })} aria-label="Fontti">
              <option value="Poppins">Poppins</option>
              <option value="Kanit">Kanit</option>
            </select>
            <button className={`chip-btn ${m.bold ? 'is-on' : ''}`} onClick={() => set({ bold: !m.bold })} aria-pressed={!!m.bold} title="Lihavointi">
              <b>B</b>
            </button>
          </div>
          <label className="prop-row">
            <span className="prop-label">Tausta</span>
            <select className="select" value={m.background ?? 'none'} onChange={(e) => set({ background: e.target.value as Markup['background'] })} aria-label="Tekstin tausta">
              <option value="none">Ei taustaa</option>
              <option value="halo">Valkoinen reunus</option>
              <option value="box">Värillinen laatikko</option>
            </select>
          </label>
        </>
      )}
      <div className="prop-row">
        <span className="prop-label">Väri</span>
        <div className="swatches">
          {COLORS.map((col) => (
            <button
              key={col}
              className={`swatch ${m.color.toLowerCase() === col.toLowerCase() ? 'is-active' : ''}`}
              style={{ background: col }}
              aria-label={`Väri ${col}`}
              onClick={() => set({ color: col })}
            />
          ))}
        </div>
      </div>
      <div className="prop-row">
        <span className="prop-label">Oma väri</span>
        <ColorField value={m.color} label="Merkinnän väri" onChange={(c, merge) => set({ color: c }, !merge)} />
      </div>
      {m.kind === 'curve' && (
        <div className="prop-row">
          <span className="prop-label">Muoto</span>
          <div className="segmented grow">
            <button className={!m.closed ? 'is-active' : ''} onClick={() => set({ closed: false })}>
              Käyrä
            </button>
            <button className={m.closed ? 'is-active' : ''} onClick={() => (m.points?.length ?? 0) >= 3 && set({ closed: true })} disabled={(m.points?.length ?? 0) < 3}>
              Alue
            </button>
          </div>
        </div>
      )}
      {m.kind === 'text'
        ? range('Koko', 2, 30, 0.5, m.sizeMm, (v) => set({ sizeMm: v }, false), `${formatNumber(m.sizeMm, 1)} mm`)
        : range(hasArea ? 'Reunan paksuus' : 'Paksuus', hasArea ? 0 : 0.2, 4, 0.1, m.sizeMm, (v) => set({ sizeMm: v }, false), `${formatNumber(m.sizeMm, 1)} mm`)}
      {range(hasArea ? 'Reunan peittävyys' : 'Peittävyys', hasArea ? 0 : 10, 100, 5, Math.round(m.opacity * 100), (v) => set({ opacity: v / 100 }, false), `${Math.round(m.opacity * 100)} %`)}
      {hasArea &&
        range('Alueen peittävyys', 0, 100, 5, Math.round((m.fillOpacity ?? 0) * 100), (v) => set({ fillOpacity: v / 100 }, false), `${Math.round((m.fillOpacity ?? 0) * 100)} %`)}
      {(m.kind === 'text' || m.kind === 'arrow') && range('Kierto', -180, 180, 1, m.rotation, (v) => set({ rotation: v }, false), `${m.rotation}°`)}
      <span className="muted small">
        Siirrä vetämällä.{' '}
        {m.kind === 'arrow' ? 'Päitä voi vetää erikseen. ' : m.kind === 'circle' ? 'Reunan kahvasta muutat kokoa. ' : m.kind === 'curve' ? 'Pisteitä voi vetää erikseen, ja Alt+klikkaus käyrälle lisää pisteen. ' : ''}Delete poistaa.
      </span>
      <button className="chip-btn danger" onClick={() => edit(removeMarkup(p, m.id))}>
        Poista
      </button>
    </section>
  );
}
