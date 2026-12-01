import { useRef, useState } from 'react';
import type { Action, AppState } from '../state/store';
import type { ProjectData } from '../model/project';
import { TRACK_COLORS, formatDuration, formatPace, removeTrack, trackStats, tracksOf, updateTrack, type Track } from '../model/tracks';
import { formatNumber } from '../format';
import { importGpxFiles } from '../state/gpxImport';
import { ColorField } from './ColorField';
import { EyeClosed, EyeOpen } from './icons';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

/** "6:30" → 390 s. Hyväksyy myös pelkät minuutit ("6" tai "6,5"). */
export function parsePace(text: string): number | null {
  const t = text.trim().replace(',', '.');
  const m = /^(\d{1,2}):(\d{1,2})$/.exec(t);
  if (m) return Number(m[1]) * 60 + Number(m[2]);
  const n = Number(t);
  return isFinite(n) && n > 0 ? Math.round(n * 60) : null;
}
const paceText = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;

/** GPX-reitit: tuonti, lista ja valitun reitin asetukset (väri tai vauhtivärit, rajaus). */
export function TrackPanel({ state, dispatch }: Props) {
  const p = state.project;
  const tracks = tracksOf(p);
  const input = useRef<HTMLInputElement>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const edit = (project: ProjectData, history = true) => dispatch({ type: 'edit', project, history });
  const selected = state.selection?.kind === 'track' ? tracks.find((t) => t.id === (state.selection as { id: string }).id) : undefined;
  if (tracks.length === 0 && state.tool !== 'gpx') return null;

  const summary = (t: Track) => {
    const s = trackStats(t);
    return [`${formatNumber(s.meters / 1000, 2)} km`, s.seconds !== null ? formatDuration(s.seconds) : null].filter(Boolean).join(' · ');
  };

  return (
    <>
      <section className="panel-section" aria-label="GPX-reitit">
        <div className="section-head">
          <h2>GPX-reitit</h2>
          <button className="link-btn" onClick={() => input.current?.click()}>
            + Tuo GPX
          </button>
          <input
            ref={input}
            type="file"
            accept=".gpx"
            multiple
            hidden
            data-testid="gpx-input"
            onChange={(e) => {
              void importGpxFiles(state, dispatch, Array.from(e.target.files ?? []));
              e.target.value = '';
            }}
          />
        </div>
        {tracks.length === 0 && (
          <p className="empty-text">
            {state.map?.georef
              ? 'Tuo GPX-tiedosto painikkeesta tai raahaa se kartalle. Useamman reitin voi tuoda kerralla vertailuun.'
              : 'Kohdista kartta ensin, jotta GPX-reitti osuu oikeaan kohtaan.'}
          </p>
        )}
        {tracks.map((t) => {
          const isSel = selected?.id === t.id;
          return (
            <div key={t.id} className={`course-row ${isSel ? 'is-active' : ''}`} onClick={() => dispatch({ type: 'select', selection: { kind: 'track', id: t.id } })} data-testid="track-row">
              <ColorField compact value={t.color} label={`Reitin ${t.name} väri`} onChange={(c, merge) => edit(updateTrack(p, t.id, { color: c, colorMode: 'color' }), !merge)} />
              {renaming === t.id ? (
                <input
                  className="inline-input grow"
                  autoFocus
                  defaultValue={t.name}
                  aria-label="GPX-reitin nimi"
                  onClick={(e) => e.stopPropagation()}
                  onBlur={(e) => {
                    edit(updateTrack(p, t.id, { name: e.target.value.trim() || t.name }));
                    setRenaming(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                    if (e.key === 'Escape') setRenaming(null);
                  }}
                />
              ) : (
                <span className={`grow ${isSel ? 'strong' : ''}`} onDoubleClick={() => setRenaming(t.id)} title="Kaksoisklikkaa nimetäksesi">
                  {t.name}
                  <span className="muted small"> · {summary(t)}</span>
                </span>
              )}
              <button
                className="eye-btn"
                aria-label={t.visible ? 'Piilota GPX-reitti' : 'Näytä GPX-reitti'}
                onClick={(e) => {
                  e.stopPropagation();
                  edit(updateTrack(p, t.id, { visible: !t.visible }));
                }}
              >
                {t.visible ? <EyeOpen /> : <EyeClosed />}
              </button>
            </div>
          );
        })}
      </section>
      {selected && <SelectedTrack track={selected} p={p} edit={edit} dispatch={dispatch} />}
    </>
  );
}

function SelectedTrack({ track: t, p, edit, dispatch }: { track: Track; p: ProjectData; edit: (p: ProjectData, h?: boolean) => void; dispatch: (a: Action) => void }) {
  const s = trackStats(t);
  const hasTime = t.points.every((x) => x[2] !== null);
  const full = t.start === 0 && t.end === t.points.length - 1;
  const paceField = (label: string, value: number, key: 'paceFast' | 'paceSlow', color: string) => (
    <label className="prop-row">
      <span className="prop-label">
        <span className="color-chip" style={{ background: color }} /> {label}
      </span>
      <input
        key={`${t.id}-${key}-${value}`}
        className="text-input pace-input"
        defaultValue={paceText(value)}
        aria-label={label}
        onBlur={(e) => {
          const v = parsePace(e.target.value);
          if (v === null) {
            e.target.value = paceText(value);
            return;
          }
          const other = key === 'paceFast' ? t.paceSlow : t.paceFast;
          if ((key === 'paceFast' && v >= other) || (key === 'paceSlow' && v <= other)) {
            e.target.value = paceText(value);
            return;
          }
          edit(updateTrack(p, t.id, { [key]: v }));
        }}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
      />
      <span className="muted small">min/km</span>
    </label>
  );
  return (
    <section className="panel-section" aria-label="Valittu GPX-reitti">
      <div className="section-head">
        <h2>Valittu GPX</h2>
        <span className="strong">{t.name}</span>
      </div>
      <div className="stat-grid">
        <span className="muted small">Pituus</span>
        <span className="strong">{formatNumber(s.meters)} m</span>
        {s.seconds !== null && (
          <>
            <span className="muted small">Aika</span>
            <span className="strong">{formatDuration(s.seconds)}</span>
          </>
        )}
        {s.pace !== null && (
          <>
            <span className="muted small">Keskivauhti</span>
            <span className="strong">{formatPace(s.pace)}</span>
          </>
        )}
      </div>
      <div className="prop-row">
        <span className="prop-label">Väritys</span>
        <div className="segmented grow" role="group" aria-label="GPX-reitin väritys">
          <button className={t.colorMode === 'color' ? 'is-active' : ''} onClick={() => edit(updateTrack(p, t.id, { colorMode: 'color' }))}>
            Väri
          </button>
          <button className={t.colorMode === 'pace' ? 'is-active' : ''} disabled={!hasTime} title={hasTime ? undefined : 'GPX-tiedostossa ei ole aikoja'} onClick={() => edit(updateTrack(p, t.id, { colorMode: 'pace' }))}>
            Vauhti
          </button>
        </div>
      </div>
      {t.colorMode === 'color' ? (
        <div className="prop-row">
          <span className="prop-label">Väri</span>
          <div className="swatches">
            {TRACK_COLORS.map((col) => (
              <button
                key={col}
                className={`swatch ${t.color.toLowerCase() === col.toLowerCase() ? 'is-active' : ''}`}
                style={{ background: col }}
                aria-label={`Väri ${col}`}
                onClick={() => edit(updateTrack(p, t.id, { color: col }))}
              />
            ))}
          </div>
        </div>
      ) : (
        <>
          {paceField('Vihreä', t.paceFast, 'paceFast', '#00A14D')}
          {paceField('Punainen', t.paceSlow, 'paceSlow', '#F63A64')}
          <div className="pace-legend" aria-hidden="true" />
          <span className="muted small">Vihreää nopeampi vauhti on vihreä ja punaista hitaampi punainen; välissä väri vaihtuu keltaisen kautta.</span>
        </>
      )}
      <label className="prop-row">
        <span className="prop-label">Paksuus</span>
        <input
          type="range"
          className="range grow"
          min={20}
          max={200}
          step={5}
          value={Math.round(t.widthMm * 100)}
          style={{ ['--fill' as string]: `${((t.widthMm * 100 - 20) / 180) * 100}%` }}
          onChange={(e) => edit(updateTrack(p, t.id, { widthMm: Number(e.target.value) / 100 }), false)}
          aria-label="GPX-reitin paksuus"
        />
        <span className="prop-value">{formatNumber(t.widthMm, 2)} mm</span>
      </label>
      <label className="prop-row">
        <span className="prop-label">Peittävyys</span>
        <input
          type="range"
          className="range grow"
          min={10}
          max={100}
          step={5}
          value={Math.round(t.opacity * 100)}
          style={{ ['--fill' as string]: `${((t.opacity * 100 - 10) / 90) * 100}%` }}
          onChange={(e) => edit(updateTrack(p, t.id, { opacity: Number(e.target.value) / 100 }), false)}
          aria-label="GPX-reitin peittävyys"
        />
        <span className="prop-value">{Math.round(t.opacity * 100)} %</span>
      </label>
      <div className="prop-row">
        <span className="prop-label">Rajaus</span>
        <span className="grow muted small">{full ? 'koko reitti' : `pisteet ${formatNumber(t.start + 1)}–${formatNumber(t.end + 1)} / ${formatNumber(t.points.length)}`}</span>
        {!full && (
          <button className="chip-btn" onClick={() => edit(updateTrack(p, t.id, { start: 0, end: t.points.length - 1 }))}>
            Koko reitti
          </button>
        )}
      </div>
      <span className="muted small">
        Rajaa vetämällä vihreää alkukahvaa ja punaista loppukahvaa reittiä pitkin. GPX-työkalulla (G) klikkaus reitille asettaa ensin alun ja sitten lopun.
      </span>
      <button className="chip-btn danger" onClick={() => dispatch({ type: 'edit', project: removeTrack(p, t.id), selection: null })}>
        Poista GPX-reitti
      </button>
    </section>
  );
}
