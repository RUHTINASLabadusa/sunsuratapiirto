import { useEffect, useState } from 'react';
import type { Action, AppState } from '../state/store';
import { presentationLegs } from '../state/presentation';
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
export function PresentationHud({ state }: Props) {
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
  }, [wake, pr?.leg, pr?.northUp, pr?.dim, pr?.showPrevious, pr?.playing, pr?.speed]);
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
  const legs = presentationLegs(p);
  let title = course?.name ?? '';
  let meta = `${legs.length} rastiväliä`;
  if (course && pr.leg !== null && legs[pr.leg]) {
    const leg = legs[pr.leg];
    const g = courseGraph(p, course);
    const label = (id: string) => {
      const c = p.controls[id];
      if (c?.kind === 'start') return 'Lähtö';
      if (c?.kind === 'finish') return 'Maali';
      const n = g.nodes.find((x) => x.controlId === id && x.seq.branchId === leg.branchId) ?? g.nodes.find((x) => x.controlId === id);
      return n?.label ?? c?.code ?? '?';
    };
    title = `${label(leg.fromId)} – ${label(leg.toId)}`;
    const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
    const path = courseGeometry(p, course, pxPerMm(p, mpp)).legs.find((l) => l.key === leg.key)?.path;
    meta = `${pr.leg + 1} / ${legs.length}`;
    if (mpp && path) meta += ` · ${formatNumber(polylineLengthPx(path) * mpp)} m`;
  }
  const speed = String(pr.speed).replace('.', ',');
  const flags = [
    pr.northUp ? 'Pohjoinen ylös' : 'Rastiväli ylös',
    pr.showPrevious ? 'Edelliset välit' : null,
    pr.dim ? 'Himmennys' : null,
    pr.playing ? `Automaattinen ${speed}×` : pr.speed !== 1 ? `Nopeus ${speed}×` : null,
  ].filter(Boolean);

  return (
    <div className={`present-hud ${visible ? '' : 'is-hidden'}`} data-testid="present-hud">
      <div className="present-chip">
        <span className="present-title">{title}</span>
        <span className="present-meta">{meta}</span>
      </div>
      <div className="present-flags">{flags.join(' · ')}</div>
      {hint && <div className="present-hint">→ seuraava väli · välilyönti etenee · ? pikanäppäimet · Esc poistuu</div>}
    </div>
  );
}
