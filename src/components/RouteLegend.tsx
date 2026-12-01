import type { Action, AppState } from '../state/store';
import { metersPerPixel } from '../geo/georef';
import { climbText, diffToShortest, polylineLengthPx } from '../model/routes';
import { formatNumber } from '../format';
import { shownRoutes } from './routeLayer';
import type { LegendItem } from '../export/render';
import { presentationSteps, shownStepRoutes } from '../state/presentation';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

/** Vasemman alakulman tietolaatikoiden sisältö (myös kuvavientiä varten). */
export function legendItems(state: AppState): (LegendItem & { id: string })[] {
  const map = state.map;
  if (!map) return [];
  const p = state.project;
  const pr = state.presentation;
  const routes = (
    pr
      ? pr.leg === null
        ? []
        : shownStepRoutes(p, pr, presentationSteps(p, pr)[pr.leg])
      : shownRoutes(p, state.mode === 'reitit' ? state.routeLeg : null)
  ).filter((r) => r.infoVisible && !r.infoPos);
  const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
  return routes.map((r) => {
    const diff = diffToShortest(p, r);
    const climb = climbText(r);
    const meta = mpp ? `${formatNumber(polylineLengthPx(r.points) * mpp)} m${diff !== null ? (diff < 0.5 ? ' · lyhin' : ` · +${formatNumber(diff, 0)} %`) : ''}${climb ? ` · ${climb}` : ''}` : null;
    return { id: r.id, name: r.name, color: r.color, meta };
  });
}

/** Reitinvalintojen tietolaatikot kartan vasemmassa alakulmassa (oletuspaikka). */
export function RouteLegend({ state, dispatch }: Props) {
  const map = state.map;
  if (!map) return null;
  if (state.exportOpen && !(state.exportOpts.content.routes && state.exportOpts.content.infoBoxes)) return null;
  const items = legendItems(state);
  if (items.length === 0) return null;
  const pr = state.presentation;
  return (
    <div className="route-legend" aria-label="Reitinvalintojen tiedot">
      {items.map((r) => (
        <button
          key={r.id}
          className="legend-item"
          style={{ background: r.color }}
          onClick={() => !pr && !state.exportOpen && state.mode === 'reitit' && dispatch({ type: 'select', selection: { kind: 'route', id: r.id } })}
          data-testid="legend-item"
        >
          <span className="legend-name">{r.name}</span>
          {r.meta && <span className="legend-meta">{r.meta}</span>}
        </button>
      ))}
    </div>
  );
}
