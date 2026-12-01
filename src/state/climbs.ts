import { useEffect } from 'react';
import { climbSignature, routeClimb } from '../geo/elevation';
import { getMmlKey } from '../georef/background';
import type { RouteClimb } from '../model/routes';
import type { Action, AppState } from './store';

/** Virheet ilmoitetaan kerran istunnossa, ettei jokainen reitin muokkaus toista samaa ilmoitusta. */
const reported = new Set<string>();

/**
 * Laskee reitinvalintojen nousut ja laskut MML:n korkeusmallista, kun kartalla on kohdistus
 * ja koneelle on tallennettu MML-avain. Muuttuneen reitin vanha tulos poistetaan heti.
 */
export function useRouteClimbs(state: AppState, dispatch: (a: Action) => void) {
  const g = state.map?.georef ?? null;
  const routes = state.project.routes;
  const georefOpen = state.georefOpen;
  useEffect(() => {
    if (!g || !routes || georefOpen) return;
    const stale = routes.filter((r) => r.points.length > 1 && r.climb?.sig !== climbSignature(g, r.points));
    if (stale.length === 0) return;
    const old = stale.filter((r) => r.climb);
    if (old.length) dispatch({ type: 'setRouteClimbs', climbs: Object.fromEntries(old.map((r) => [r.id, null])) });
    const key = getMmlKey();
    if (!key) return;
    // Odotetaan, että piirto tai raahaus on hetken levossa.
    const t = window.setTimeout(async () => {
      const results = await Promise.allSettled(
        stale.map(async (r): Promise<[string, RouteClimb]> => {
          const sig = climbSignature(g, r.points);
          const c = await routeClimb(g, r.points, key);
          return [r.id, { sig, ...c }];
        }),
      );
      const ok = results.flatMap((x) => (x.status === 'fulfilled' ? [x.value] : []));
      // Kauppa tarkistaa, ettei reittiä ole muutettu haun aikana.
      if (ok.length) dispatch({ type: 'setRouteClimbs', climbs: Object.fromEntries(ok) });
      const fail = results.find((x): x is PromiseRejectedResult => x.status === 'rejected');
      if (fail) {
        const msg = fail.reason instanceof TypeError ? 'Korkeusmallin haku epäonnistui (verkkovirhe)' : String(fail.reason?.message ?? fail.reason);
        if (!reported.has(msg)) {
          reported.add(msg);
          dispatch({ type: 'notify', text: `Nousumetrejä ei voitu laskea: ${msg}`, error: true });
        }
      }
    }, 700);
    return () => window.clearTimeout(t);
  }, [g, routes, georefOpen, dispatch]);
}
