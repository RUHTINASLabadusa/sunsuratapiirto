import { beforeEach, describe, expect, it, vi } from 'vitest';
import { climbOf, climbSignature, clearElevationCache, parseAsciiGrid, routeClimb, sampleTile, tileUrl, TILE_M } from '../geo/elevation';
import type { Georef } from '../geo/georef';
import { addRoute } from '../model/routes';
import { emptyProject } from '../model/project';
import { initialState, reducer, type AppState } from '../state/store';

// 1 px = 1 m, kuvan vasen yläkulma (500000, 7000000) ETRS-TM35FIN:ssä.
const g: Georef = { affine: { a: 1, b: 0, c: 500000, d: 0, e: -1, f: 7000000 }, crs: 'EPSG:3067', source: 'testi' };

/** Korkeusmalli, jossa korkeus = f(E, N); palauttaa WCS:n tapaan ASCII Gridin pyydetystä alueesta. */
function fakeWcs(height: (e: number, n: number) => number) {
  return vi.fn(async (url: string | URL | Request) => {
    const u = String(url);
    const [, e0, e1] = /SUBSET=E\(([-\d.]+),([-\d.]+)\)/.exec(u)!.map(Number);
    const [, n0, n1] = /SUBSET=N\(([-\d.]+),([-\d.]+)\)/.exec(u)!.map(Number);
    const cell = 2;
    const ncols = Math.round((e1 - e0) / cell);
    const nrows = Math.round((n1 - n0) / cell);
    const rows: string[] = [];
    for (let r = 0; r < nrows; r++) {
      const n = n1 - (r + 0.5) * cell;
      const row: string[] = [];
      for (let c = 0; c < ncols; c++) row.push(height(e0 + (c + 0.5) * cell, n).toFixed(3));
      rows.push(row.join(' '));
    }
    const text = `ncols ${ncols}\nnrows ${nrows}\nxllcorner ${e0}\nyllcorner ${n0}\ncellsize ${cell}\nNODATA_value -9999\n${rows.join('\n')}\n`;
    return new Response(text, { status: 200 });
  });
}

beforeEach(() => clearElevationCache());

describe('korkeusmalli', () => {
  it('jäsentää ASCII Gridin ja interpoloi ruutujen keskipisteistä', () => {
    const t = parseAsciiGrid('ncols 2\nnrows 2\nxllcorner 0\nyllcorner 0\ncellsize 2\nNODATA_value -9999\n10 20\n30 40\n');
    expect(t.values).toEqual(new Float32Array([10, 20, 30, 40]));
    // Ylärivi on pohjoisessa: (1, 3) on vasemman yläruudun keskipiste.
    expect(sampleTile(t, [1, 3])).toBeCloseTo(10);
    expect(sampleTile(t, [2, 2])).toBeCloseTo(25);
    expect(sampleTile(t, [3, 1])).toBeCloseTo(40);
    expect(sampleTile(t, [10, 10])).toBeNull();
  });

  it('laskee nousun ja laskun ja suodattaa pienen kohinan', () => {
    expect(climbOf([0, 5, 10, 5, 0], 1, 0)).toEqual({ up: 10, down: 10 });
    const noisy = Array.from({ length: 200 }, (_, i) => (i % 2 ? 0.3 : 0));
    expect(climbOf(noisy).up).toBe(0);
  });

  it('pyytää 512 m ruudun korkeusmallista API-avaimella', () => {
    const u = tileUrl('976,13671', 'avain');
    expect(u).toContain('CoverageID=korkeusmalli_2m');
    expect(u).toContain(`SUBSET=E(${976 * TILE_M - 4},${977 * TILE_M + 4})`);
    expect(u).toContain('format=text/plain');
    expect(u).toContain('api-key=avain');
  });

  it('laskee reitin nousun ja laskun mäen yli', async () => {
    // Kumpare: 20 m korkea, keskellä E = 500300.
    const fetcher = fakeWcs((e) => Math.max(0, 20 - Math.abs(e - 500300) / 10));
    const c = await routeClimb(g, [[0, 100], [600, 100]], 'avain', fetcher as unknown as typeof fetch);
    expect(c.up).toBeGreaterThanOrEqual(19);
    expect(c.up).toBeLessThanOrEqual(20);
    expect(c.down).toBeGreaterThanOrEqual(19);
    // Reitti osuu kahteen ruutuun, jotka haetaan kerran.
    expect(fetcher).toHaveBeenCalledTimes(2);
    await routeClimb(g, [[600, 100], [0, 100]], 'avain', fetcher as unknown as typeof fetch);
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('kertoo, jos avain ei kelpaa', async () => {
    const fetcher = vi.fn(async () => new Response('', { status: 401 }));
    await expect(routeClimb(g, [[0, 0], [10, 0]], 'x', fetcher as unknown as typeof fetch)).rejects.toThrow(/avain/);
  });

  it('tallentaa nousun vain, jos reitti ei ole muuttunut haun aikana', () => {
    const { project, id } = addRoute(emptyProject, [[0, 0], [100, 0]], null, null);
    const map = { width: 1000, height: 1000, georef: g } as never;
    let s: AppState = { ...initialState, map, project };
    const sig = climbSignature(g, [[0, 0], [100, 0]]);
    s = reducer(s, { type: 'setRouteClimbs', climbs: { [id]: { sig, up: 12, down: 3 } } });
    expect(s.project.routes![0].climb).toEqual({ sig, up: 12, down: 3 });
    const stale = reducer(s, { type: 'setRouteClimbs', climbs: { [id]: { sig: 'vanha', up: 1, down: 1 } } });
    expect(stale.project.routes![0].climb?.up).toBe(12);
    s = reducer(s, { type: 'setRouteClimbs', climbs: { [id]: null } });
    expect(s.project.routes![0].climb).toBeUndefined();
  });
});
