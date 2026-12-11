import { RouteLegend } from './RouteLegend';
import { CourseDiagram } from './CourseDiagram';
import { PresentationHud } from './PresentationHud';
import { ExportFrame } from './ExportFrame';
import { useEffect, useRef, type ReactNode } from 'react';
import type { AppState, Action } from '../state/store';
import { ZOOM_MAX, ZOOM_MIN } from '../state/store';
import { angleFrom, dragRotation, wheelRotation } from '../state/rotate';
import { MapIcon } from './icons';
import { MapView } from './MapView';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  onOpen?: () => void;
  onRestore?: () => void;
  /** Kartan päälle näytettävä lisäsisältö (esim. opetuskisan tarkistus). */
  overlay?: ReactNode;
}

const SHEET_W = 1000;
const SHEET_H = 720;

export function MapArea({ state, dispatch, onOpen, onRestore, overlay }: Props) {
  const pct = Math.round(state.zoom * 100);
  const areaRef = useRef<HTMLElement>(null);
  const drag = useRef<{ id: number; cx: number; cy: number; startAngle: number; startRotation: number } | null>(null);
  const rotationRef = useRef(state.rotation);
  rotationRef.current = state.rotation;
  const hasMapRef = useRef(false);
  hasMapRef.current = state.map !== null;
  const presentingRef = useRef(false);
  presentingRef.current = state.presentation !== null;

  // Rulla zoomaa, Alt+rulla kiertää. Kuuntelija ei saa olla passiivinen, jotta selaimen oma vieritys estyy.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if ((e.target as HTMLElement).closest('.floating-bar, .empty-card, .review-card')) return;
      // Esitystilassa rulla vain zoomaa (OpenLayers); kierto tulee rastivälistä.
      if (presentingRef.current) {
        if (e.ctrlKey || e.altKey) e.preventDefault();
        return;
      }
      if (e.ctrlKey && !e.altKey) {
        // Ctrl+rulla hienosäätää zoomia prosentin kerrallaan (estää samalla Chromen oman sivuzoomin).
        e.preventDefault();
        if (e.deltaY !== 0) dispatch({ type: 'zoomByPercent', percent: e.deltaY < 0 ? 1 : -1 });
      } else if (e.altKey) {
        e.preventDefault();
        const step = wheelRotation(e.deltaY);
        if (step) dispatch({ type: 'rotateBy', degrees: step });
      } else if (hasMapRef.current) {
        // Kartan ollessa auki OpenLayers zoomaa kohti hiiren osoitinta.
        return;
      } else if (e.deltaY !== 0) {
        e.preventDefault();
        dispatch({ type: e.deltaY < 0 ? 'zoomIn' : 'zoomOut' });
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [dispatch]);

  // Alt+raahaus tyhjästä kohdasta kiertää karttaa keskipisteen ympäri.
  const onPointerDown = (e: React.PointerEvent<HTMLElement>) => {
    if (!e.altKey || e.button !== 0 || presentingRef.current) return;
    if ((e.target as HTMLElement).closest('.floating-bar, .empty-card, .review-card')) return;
    const r = e.currentTarget.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    drag.current = {
      id: e.pointerId,
      cx,
      cy,
      startAngle: angleFrom(cx, cy, e.clientX, e.clientY),
      startRotation: rotationRef.current,
    };
    e.currentTarget.setPointerCapture?.(e.pointerId);
    e.preventDefault();
  };
  const onPointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = drag.current;
    if (!d || d.id !== e.pointerId) return;
    const deg = dragRotation(d.startRotation, d.startAngle, angleFrom(d.cx, d.cy, e.clientX, e.clientY));
    dispatch({ type: 'setRotation', degrees: deg });
  };
  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  const presenting = state.presentation !== null;
  const showDiagram = !presenting && !state.exportOpen && state.diagramOpen && !!state.map && state.mode === 'rata' && !state.project.showAll && state.project.courses.length > 0;
  return (
    <main
      ref={areaRef}
      className={`map-area ${showDiagram ? 'has-diagram' : ''}`}
      style={showDiagram ? ({ ['--diagram-h' as string]: `${state.diagramHeight}px` } as React.CSSProperties) : undefined}
      aria-label="Kartta"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
    >
      {state.map ? (
        <>
          <MapView state={state} dispatch={dispatch} />
          {state.exportOpen ? (
            <ExportFrame state={state} dispatch={dispatch}>
              <RouteLegend state={state} dispatch={dispatch} />
            </ExportFrame>
          ) : (
            <RouteLegend state={state} dispatch={dispatch} />
          )}
          {presenting && <PresentationHud state={state} dispatch={dispatch} />}
          {showDiagram && <CourseDiagram state={state} dispatch={dispatch} />}
          {!presenting && !state.exportOpen && overlay}
        </>
      ) : (
        <>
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
        <p>Karttakuva (JPG, PNG) tai KMZ. Kohdistustiedostot (pgw, jgw, json) voi lisätä samalla kertaa.</p>
        <div className="empty-actions">
          <button className="btn-accent" onClick={() => dispatch({ type: 'openImport' })} title="Tuo kartta (Ctrl+I)">
            Tuo kartta
          </button>
          <button className="btn-outline" onClick={onOpen} title="Avaa tallennettu projekti (Ctrl+O)">
            Avaa projekti
          </button>
        </div>
        {state.restorable && (
          <button className="restore-btn" onClick={onRestore} data-testid="restore">
            <span className="strong">Jatka edellistä työtä</span>
            <span className="muted">{state.restorable.projectName} · {formatSavedAt(state.restorable.savedAt)}</span>
          </button>
        )}
        <span className="empty-hint">Voit myös raahata tiedostot ikkunaan · ? näyttää pikanäppäimet</span>
      </div>
        </>
      )}

      {!presenting && <div className="floating-bar">
        <button className="icon-btn" aria-label="Loitonna" title="Loitonna (Ctrl: 1 %)" onClick={(e) => dispatch(e.ctrlKey ? { type: 'zoomByPercent', percent: -1 } : { type: 'zoomOut' })} disabled={state.zoom <= ZOOM_MIN}>
          −
        </button>
        <button className="zoom-value" title="Sovita kartta näkymään (0)" onClick={() => dispatch({ type: 'fit' })}>
          {pct} %
        </button>
        <button className="icon-btn" aria-label="Lähennä" title="Lähennä (Ctrl: 1 %)" onClick={(e) => dispatch(e.ctrlKey ? { type: 'zoomByPercent', percent: 1 } : { type: 'zoomIn' })} disabled={state.zoom >= ZOOM_MAX}>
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
            onKeyDown={(e) => {
              // Nuolinäppäimet kääntävät asteen kerrallaan ja jatkavat 359° → 0° yli.
              if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
              e.preventDefault();
              dispatch({ type: 'rotateBy', degrees: e.key === 'ArrowUp' ? 1 : -1 });
            }}
          />
          °
          <span className="stepper">
            <button type="button" aria-label="Kierrä 1° myötäpäivään" onClick={() => dispatch({ type: 'rotateBy', degrees: 1 })}>
              <svg width="8" height="5" viewBox="0 0 8 5" aria-hidden="true"><path d="M1 4l3-3 3 3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
            <button type="button" aria-label="Kierrä 1° vastapäivään" onClick={() => dispatch({ type: 'rotateBy', degrees: -1 })}>
              <svg width="8" height="5" viewBox="0 0 8 5" aria-hidden="true"><path d="M1 1l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </span>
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
      </div>}
    </main>
  );
}

/** Automaattisen tallennuksen aika luettavasti, esim. "tänään 21.54" tai "30.11. klo 21.54". */
export function formatSavedAt(iso: string, now = new Date()): string {
  const d = new Date(iso);
  const time = `${d.getHours()}.${String(d.getMinutes()).padStart(2, '0')}`;
  if (d.toDateString() === now.toDateString()) return `tänään klo ${time}`;
  const y = new Date(now);
  y.setDate(now.getDate() - 1);
  if (d.toDateString() === y.toDateString()) return `eilen klo ${time}`;
  return `${d.getDate()}.${d.getMonth() + 1}. klo ${time}`;
}
