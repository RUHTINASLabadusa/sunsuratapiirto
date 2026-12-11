import { useEffect, useState } from 'react';
import type { Action, AppState } from '../state/store';
import { FORK_MODES, presentationSteps, variationLabels } from '../state/presentation';
import { activeCourse } from '../model/project';
import { courseGraph } from '../model/forks';
import { courseGeometry, pxPerMm } from '../model/geometry';
import { polylineLengthPx } from '../model/routes';
import { metersPerPixel } from '../geo/georef';
import { formatNumber } from '../format';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

/** Esitystilan pieni tietolappu: rastiväli ja asetukset. Häipyy hetken kuluttua. */
export function PresentationHud({ state, dispatch }: Props) {
  const pr = state.presentation;
  const map = state.map;
  const [visible, setVisible] = useState(true);
  const [hint, setHint] = useState(true);

  // Lappu näkyy muutoksen tai hiiren liikkeen jälkeen hetken.
  const [wake, setWake] = useState(0);
  useEffect(() => {
    setVisible(true);
    const t = window.setTimeout(() => setVisible(false), 2600);
    return () => window.clearTimeout(t);
  }, [wake, pr?.leg, pr?.northUp, pr?.dim, pr?.showPrevious, pr?.playing, pr?.speed, pr?.routesTogether, pr?.showRoutes, pr?.forkMode, pr?.variation, state.animation]);
  useEffect(() => {
    const t = window.setTimeout(() => setHint(false), 6000);
    const onMove = () => setWake((w) => w + 1);
    window.addEventListener('mousemove', onMove);
    return () => {
      window.clearTimeout(t);
      window.removeEventListener('mousemove', onMove);
    };
  }, []);

  if (!pr || !map) return null;
  const p = state.project;
  const course = activeCourse(p);
  const legs = presentationSteps(p, pr);
  const variations = variationLabels(p);
  let title = course?.name ?? '';
  if (pr.forkMode === 'single' && variations.length) title += ` ${variations[Math.min(pr.variation, variations.length - 1)]}`;
  let meta = `${legs.length} ${legs.length === 1 ? 'askel' : 'rastiväliä'}`;
  if (course && pr.leg !== null && legs[pr.leg]) {
    const step = legs[pr.leg];
    const g = courseGraph(p, course);
    const label = (id: string, branchId: string | null) => {
      const c = p.controls[id];
      if (c?.kind === 'mapissue') return 'Lähtöpaikka';
      if (c?.kind === 'start') return 'Lähtö';
      if (c?.kind === 'finish') return 'Maali';
      const n = g.nodes.find((x) => x.controlId === id && x.seq.branchId === branchId) ?? g.nodes.find((x) => x.controlId === id);
      return n?.label ?? c?.code ?? '?';
    };
    // Rinnakkaiset välit yhdessä: "1 – 2A/2B/2C".
    const uniq = (xs: string[]) => [...new Set(xs)].join('/');
    title = `${uniq(step.legs.map((l) => label(l.fromId, l.branchId)))} – ${uniq(step.legs.map((l) => label(l.toId, l.branchId)))}`;
    if (step.legs.every((l) => p.controls[l.fromId]?.kind === 'mapissue')) title = 'Alkuviitoitus';
    const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
    const geo = courseGeometry(p, course, pxPerMm(p, mpp)).legs;
    const lens = step.legs.map((l) => geo.find((x) => x.key === l.key)?.path).filter((x) => !!x).map((path) => polylineLengthPx(path!) * (mpp ?? 0));
    meta = `${pr.leg + 1} / ${legs.length}`;
    if (mpp && lens.length) {
      const lo = formatNumber(Math.min(...lens));
      const hi = formatNumber(Math.max(...lens));
      meta += ` · ${lo === hi ? hi : `${lo}–${hi}`} m`;
    }
  }
  const speed = String(pr.speed).replace('.', ',');
  const flags = [
    pr.northUp ? 'Pohjoinen ylös' : 'Rastiväli ylös',
    pr.showPrevious ? 'Edelliset välit' : null,
    pr.dim ? 'Himmennys' : null,
    state.animation ? 'Piirtoanimaatio' : null,
    !pr.showRoutes ? 'Ei reittejä' : pr.routesTogether ? 'Reitit yhtä aikaa' : null,
    pr.playing ? `Automaattinen ${speed}×` : pr.speed !== 1 ? `Nopeus ${speed}×` : null,
  ].filter(Boolean);

  return (
    <div className={`present-hud ${visible ? '' : 'is-hidden'}`} data-testid="present-hud">
      <div className="present-chip">
        <span className="present-title">{title}</span>
        <span className="present-meta">{meta}</span>
      </div>
      <div className="present-flags">{flags.join(' · ')}</div>
      {hint && <div className="present-hint">→ seuraava väli · välilyönti etenee · V edelliset välit · ? pikanäppäimet · Esc poistuu</div>}
      <div
        className="present-controls"
        // Painikkeet eivät vie näppäimistön fokusta (välilyönti ja nuolet ohjaavat esitystä). Valikoita ei estetä,
        // koska estetty mousedown estää myös valikon avautumisen.
        onMouseDown={(e) => {
          if (!(e.target instanceof HTMLSelectElement)) e.preventDefault();
        }}
      >
        <button className="present-btn present-arrow" title="Edellinen väli (←)" onClick={() => dispatch({ type: 'presentStep', dir: -1 })}>‹</button>
        <button className="present-btn present-arrow" title="Seuraava väli (→)" onClick={() => dispatch({ type: 'presentStep', dir: 1 })}>›</button>
        <span className="present-divider" />
        <div className="present-seg" role="group" aria-label="Näytettävät välit">
          <button className={!pr.showPrevious ? 'is-on' : ''} title="Vain nykyinen rastiväli (V)" onClick={() => pr.showPrevious && dispatch({ type: 'presentToggle', what: 'showPrevious' })}>
            Vain nykyinen väli
          </button>
          <button className={pr.showPrevious ? 'is-on' : ''} title="Myös edelliset rastivälit (V)" onClick={() => !pr.showPrevious && dispatch({ type: 'presentToggle', what: 'showPrevious' })}>
            Myös edelliset välit
          </button>
        </div>
        <span className="present-divider" />
        <button className={`present-btn ${pr.northUp ? 'is-on' : ''}`} title="Pohjoinen ylös / rastiväli ylös (P)" onClick={() => dispatch({ type: 'presentToggle', what: 'northUp' })}>Pohjoinen ylös</button>
        <button className={`present-btn ${pr.dim ? 'is-on' : ''}`} title="Himmennä kartta (D)" onClick={() => dispatch({ type: 'presentToggle', what: 'dim' })}>Himmennys</button>
        {variations.length > 0 && (
          <>
            <select
              className="present-select"
              aria-label="Hajonnat esitystilassa"
              title="Hajontojen esitys (H)"
              value={pr.forkMode}
              onChange={(e) => {
                dispatch({ type: 'presentForkMode', mode: e.target.value as typeof pr.forkMode });
                e.target.blur();
              }}
            >
              {FORK_MODES.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
            {pr.forkMode === 'single' && (
              <select
                className="present-select"
                aria-label="Näytettävä hajonta"
                value={Math.min(pr.variation, variations.length - 1)}
                onChange={(e) => {
                  dispatch({ type: 'presentVariation', index: Number(e.target.value) });
                  e.target.blur();
                }}
              >
                {variations.map((v, i) => (
                  <option key={i} value={i}>
                    {v}
                  </option>
                ))}
              </select>
            )}
            <span className="present-divider" />
          </>
        )}
        <button className={`present-btn ${state.animation ? 'is-on' : ''}`} title="Rastiväli ja reitinvalinnat piirtyvät näkyviin (N)" onClick={() => dispatch({ type: 'toggleAnimation' })}>Piirtoanimaatio</button>
        <button className={`present-btn ${pr.showRoutes ? 'is-on' : ''}`} title="Piirretäänkö reitinvalinnat (T)" onClick={() => dispatch({ type: 'presentToggle', what: 'showRoutes' })}>Reitit</button>
        {pr.showRoutes && (
          <button
            className={`present-btn ${pr.routesTogether ? 'is-on' : ''}`}
            title="Välilyönti näyttää reitinvalinnat yhtä aikaa eikä yksi kerrallaan (R)"
            onClick={() => dispatch({ type: 'presentToggle', what: 'routesTogether' })}
          >
            Reitit yhtä aikaa
          </button>
        )}
        <button className={`present-btn ${pr.playing ? 'is-on' : ''}`} title="Automaattinen eteneminen (A)" onClick={() => dispatch({ type: 'presentToggle', what: 'playing' })}>Automaattinen</button>
        <button className="present-btn" title="Poistu esitystilasta (Esc)" onClick={() => dispatch({ type: 'exitPresentation' })}>✕</button>
      </div>
    </div>
  );
}
