import type { Action, AppState } from '../state/store';
import { metersPerPixel } from '../geo/georef';
import { diffToShortest, polylineLengthPx } from '../model/routes';
import { formatNumber } from '../format';
import { shownRoutes } from './routeLayer';
import { legRoutes, presentationLegs } from '../state/presentation';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

/** Reitinvalintojen tietolaatikot kartan vasemmassa alakulmassa (oletuspaikka). */
export function RouteLegend({ state, dispatch }: Props) {
  const map = state.map;
  if (!map) return null;
  const p = state.project;
  const pr = state.presentation;
  const routes = (
    pr
      ? pr.leg === null
        ? []
        : legRoutes(p, presentationLegs(p)[pr.leg]).filter((r) => !pr.hiddenRoutes.includes(r.id))
      : shownRoutes(p, state.mode === 'reitit' ? state.routeLeg : null)
  ).filter((r) => r.infoVisible && !r.infoPos);
  if (routes.length === 0) return null;
  const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
  return (
    <div className="route-legend" aria-label="Reitinvalintojen tiedot">
      {routes.map((r) => {
        const diff = diffToShortest(p, r);
        return (
          <button
            key={r.id}
            className="legend-item"
            style={{ background: r.color }}
            onClick={() => !pr && state.mode === 'reitit' && dispatch({ type: 'select', selection: { kind: 'route', id: r.id } })}
            data-testid="legend-item"
          >
            <span className="legend-name">{r.name}</span>
            {mpp && (
              <span className="legend-meta">
                {formatNumber(polylineLengthPx(r.points) * mpp)} m{diff !== null ? (diff < 0.5 ? ' · lyhin' : ` · +${formatNumber(diff, 0)} %`) : ''}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
