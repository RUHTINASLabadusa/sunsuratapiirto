import { emptyProject } from '../model/project';
import { addRoute, diffToShortest, midpoint, polylineLengthPx, removeRoute, routesForLeg, updateRoute } from '../model/routes';
import { cleanPoints } from '../state/routeDraft';
import { initialState, reducer } from '../state/store';

describe('reitinvalinnat', () => {
  it('nimet ja värit juoksevat rastiväleittäin', () => {
    const a = addRoute(emptyProject, [[0, 0], [100, 0]], 'r1', 'a>b');
    const b = addRoute(a.project, [[0, 0], [50, 50], [100, 0]], 'r1', 'a>b');
    const c = addRoute(b.project, [[0, 0], [10, 0]], 'r1', 'b>c');
    const leg = routesForLeg(c.project, 'r1', 'a>b');
    expect(leg.map((r) => r.name)).toEqual(['Reitti 1', 'Reitti 2']);
    expect(leg[0].color).not.toBe(leg[1].color);
    expect(routesForLeg(c.project, 'r1', 'b>c')[0].name).toBe('Reitti 1');
  });

  it('pituus, puoliväli ja ero lyhimpään', () => {
    const a = addRoute(emptyProject, [[0, 0], [100, 0]], null, null);
    const b = addRoute(a.project, [[0, 0], [0, 60], [100, 60]], null, null);
    expect(polylineLengthPx([[0, 0], [3, 4]])).toBe(5);
    expect(midpoint([[0, 0], [0, 60], [100, 60]])).toEqual([20, 60]);
    const routes = b.project.routes!;
    expect(diffToShortest(b.project, routes[0])).toBe(0);
    expect(diffToShortest(b.project, routes[1])).toBeCloseTo(60);
    // Piilotettu reitti ei ole vertailussa mukana.
    const hidden = updateRoute(b.project, routes[0].id, { visible: false });
    expect(diffToShortest(hidden, hidden.routes![1])).toBeNull();
    expect(removeRoute(b.project, routes[0].id).routes).toHaveLength(1);
  });

  it('kaksoisklikkauksen tuplapisteet karsitaan ja Esc peruu luonnoksen', () => {
    expect(cleanPoints([[0, 0], [10, 0], [10, 0.1], [20, 0]])).toEqual([[0, 0], [10, 0], [20, 0]]);
    let s = reducer(initialState, { type: 'setRouteDraft', points: [[0, 0]] });
    s = reducer(s, { type: 'closeOverlays' });
    expect(s.routeDraft).toBeNull();
  });
});
