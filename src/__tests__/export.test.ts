import { aspectRatio, dragCrop, fitCrop, nearestLongSide, outputSize, DEFAULT_EXPORT } from '../export/options';
import { jpegToPdf, pdfPageSize } from '../export/pdf';
import { exportFileName } from '../export/render';
import { initialState, reducer, type AppState } from '../state/store';
import { actionForKey } from '../state/keyboard';

describe('kuvavienti', () => {
  it('koko kuvasuhteesta ja resoluutiosta', () => {
    expect(outputSize(DEFAULT_EXPORT)).toEqual({ width: 3840, height: 2160 });
    expect(outputSize({ ...DEFAULT_EXPORT, aspect: '9:16', longSide: 1920 })).toEqual({ width: 1080, height: 1920 });
    expect(outputSize({ ...DEFAULT_EXPORT, aspect: 'A4', longSide: 3508 })).toEqual({ width: 3508, height: 2480 });
    expect(outputSize({ ...DEFAULT_EXPORT, aspect: 'A4', longSide: 3508 }, { x: 0, y: 0, w: 100, h: 200 })).toEqual({ width: 2480, height: 3508 });
    expect(outputSize({ ...DEFAULT_EXPORT, aspect: 'free', longSide: 1000 }, { x: 0, y: 0, w: 400, h: 100 })).toEqual({ width: 1000, height: 250 });
    expect(nearestLongSide('A4', 3840)).toBe(3508);
  });

  it('kehys sovitetaan ja venytetään sivusuhde säilyttäen', () => {
    const c = fitCrop(1000, 600, 16 / 9, 50);
    expect(c.h).toBeCloseTo(500);
    expect(c.w / c.h).toBeCloseTo(16 / 9);
    const d = dragCrop(c, 'se', 160, 0, 16 / 9, { w: 1000, h: 600 });
    expect(d.x).toBe(c.x);
    expect(d.w / d.h).toBeCloseTo(16 / 9);
    const m = dragCrop(c, 'move', 10, -5, null, { w: 1000, h: 600 });
    expect([m.x - c.x, m.y - c.y]).toEqual([10, -5]);
    expect(aspectRatio('free', { x: 0, y: 0, w: 300, h: 100 })).toBe(3);
  });

  it('näkymä avautuu Ctrl+E:llä vain kartan kanssa ja Esc sulkee', () => {
    expect(actionForKey({ key: 'e', ctrlKey: true })).toEqual({ type: 'openExport' });
    expect(reducer(initialState, { type: 'openExport' }).exportOpen).toBe(false);
    let s: AppState = { ...initialState, map: { width: 10, height: 10 } as AppState['map'] };
    s = reducer(s, { type: 'openExport' });
    expect(s.exportOpen).toBe(true);
    s = reducer(s, { type: 'setExportCrop', crop: { x: 0, y: 0, w: 10, h: 10 } });
    s = reducer(s, { type: 'setExportOpts', patch: { aspect: 'A4' } });
    expect(s.exportCrop).toBeNull();
    expect(s.exportOpts.longSide).toBe(3508);
    s = reducer(s, { type: 'closeOverlays' });
    expect(s.exportOpen).toBe(false);
  });

  it('PDF ja tiedostonimi', () => {
    const pdf = new TextDecoder('latin1').decode(jpegToPdf(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), 2, 1, 200, 100));
    expect(pdf.startsWith('%PDF-1.4')).toBe(true);
    expect(pdf).toContain('/Width 2 /Height 1');
    const xref = Number(pdf.match(/startxref\n(\d+)/)![1]);
    expect(pdf.slice(xref, xref + 4)).toBe('xref');
    expect(pdfPageSize(true, 100, 200).h).toBeCloseTo(841.89, 1);
    expect(exportFileName('Rata: H21/A', 'png')).toBe('Rata H21A.png');
  });
});
