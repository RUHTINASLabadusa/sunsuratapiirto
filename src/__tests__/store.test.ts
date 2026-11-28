import { initialState, reducer, normalizeDegrees } from '../state/store';
import { actionForKey } from '../state/keyboard';

describe('tila', () => {
  it('Tab vaihtaa tilaa ja muistaa kummankin tilan työkalun', () => {
    let s = reducer(initialState, { type: 'setTool', tool: 'maali' });
    s = reducer(s, { type: 'toggleMode' });
    expect(s.mode).toBe('reitit');
    expect(s.tool).toBe('reitti');
    s = reducer(s, { type: 'toggleMode' });
    expect(s.tool).toBe('maali');
  });

  it('toisen tilan työkalun pikanäppäin vaihtaa myös tilan', () => {
    const a = actionForKey({ key: 'r' });
    const s = reducer(initialState, a!);
    expect(s.mode).toBe('reitit');
    expect(s.tool).toBe('reitti');
  });

  it('merkintätyökalu pysyy nykyisessä tilassa', () => {
    const s = reducer(initialState, actionForKey({ key: 't' })!);
    expect(s.mode).toBe('rata');
    expect(s.tool).toBe('teksti');
  });

  it('kierto Q/E 5° ja Shift 45°, normalisoituna 0–359', () => {
    let s = reducer(initialState, actionForKey({ key: 'q' })!);
    expect(s.rotation).toBe(355);
    s = reducer(s, actionForKey({ key: 'E', shiftKey: true })!);
    expect(s.rotation).toBe(40);
    s = reducer(s, actionForKey({ key: 'N', shiftKey: true })!);
    expect(s.rotation).toBe(0);
    expect(normalizeDegrees(-725)).toBe(355);
  });

  it('zoom ja peittävyys pysyvät rajoissa', () => {
    let s = initialState;
    for (let i = 0; i < 50; i++) s = reducer(s, { type: 'zoomIn' });
    expect(s.zoom).toBe(8);
    s = reducer(s, { type: 'setMapOpacity', opacity: 1.4 });
    expect(s.mapOpacity).toBe(1);
  });

  it('Ctrl-yhdistelmät eivät vaihda työkalua', () => {
    expect(actionForKey({ key: 's', ctrlKey: true })).toBeNull();
  });
});
