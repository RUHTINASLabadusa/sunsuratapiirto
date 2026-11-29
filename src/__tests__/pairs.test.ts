import { addPoint, fitPairs, undoPoint, type PointPair } from '../geo/pairs';
import { applyAffine } from '../geo/affine';
import { initialState, reducer } from '../state/store';

describe('pisteparit', () => {
  // Kuvitteellinen kartta: 1 px ≈ 1 m, pohjoinen ylös.
  const truth = { a: 0.0000183, b: 0, c: 24.0, d: 0, e: -0.000009, f: 61.0 };
  const pair = (x: number, y: number): PointPair => ({ pixel: [x, y], world: applyAffine(truth, [x, y]) });

  it('kolmella parilla kohdistus syntyy ja virhe on nolla', () => {
    const fit = fitPairs([pair(0, 0), pair(1000, 0), pair(0, 800)])!;
    expect(fit.rms).toBeLessThan(0.01);
    expect(fitPairs([pair(0, 0), pair(1000, 0)])).toBeNull();
  });

  it('väärin klikattu piste näkyy suurena virheenä', () => {
    const bad: PointPair = { pixel: [500, 500], world: applyAffine(truth, [530, 500]) };
    const fit = fitPairs([pair(0, 0), pair(1000, 0), pair(0, 800), pair(1000, 800), bad])!;
    const worst = fit.errors.indexOf(Math.max(...fit.errors));
    expect(worst).toBe(4);
    expect(fit.rms).toBeGreaterThan(5);
  });

  it('pisteet täyttävät ensimmäisen keskeneräisen parin ja kumous poistaa viimeisen', () => {
    let ps: PointPair[] = [];
    ps = addPoint(ps, 'pixel', [1, 1]);
    ps = addPoint(ps, 'pixel', [2, 2]);
    ps = addPoint(ps, 'world', [24, 61]);
    expect(ps).toEqual([{ pixel: [1, 1], world: [24, 61] }, { pixel: [2, 2] }]);
    ps = undoPoint(ps, 'world');
    expect(ps).toEqual([{ pixel: [1, 1] }, { pixel: [2, 2] }]);
    ps = undoPoint(undoPoint(ps, 'pixel'), 'pixel');
    expect(ps).toEqual([]);
  });

  it('valmis kohdistus tallentuu kartalle', () => {
    const map = { name: 'x', url: 'blob:x', width: 10, height: 10, bytes: 1, georef: null };
    let s = reducer(initialState, { type: 'setMap', map });
    s = reducer(s, { type: 'openGeoref' });
    expect(s.georefOpen).toBe(true);
    s = reducer(s, { type: 'setGeoref', georef: { affine: truth, crs: 'EPSG:4326', source: 'testi' } });
    expect(s.georefOpen).toBe(false);
    expect(s.map?.georef?.source).toBe('testi');
  });
});
