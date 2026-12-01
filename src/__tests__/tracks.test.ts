import { describe, expect, it } from 'vitest';
import { addTracks, formatDuration, formatPace, paceColor, paceRuns, paceSeries, parseGpx, setTrackEnd, trackStats, type TrackPoint } from '../model/tracks';
import { emptyProject } from '../model/project';
import { applyAffine, invertAffine } from '../geo/affine';
import { parsePace } from '../components/TrackPanel';

const gpx = (pts: [number, number, string][]) => `<?xml version="1.0"?><gpx xmlns="http://www.topografix.com/GPX/1/1"><trk><name>Testi</name><trkseg>${pts
  .map(([lat, lon, t]) => `<trkpt lat="${lat}" lon="${lon}"><time>${t}</time></trkpt>`)
  .join('')}</trkseg></trk></gpx>`;

// Pohjoiseen 0,001° ≈ 111 m. Ensin 10 s/111 m (nopea), sitten 60 s/111 m (hidas).
const SAMPLE = gpx([
  [64.0, 28.0, '2026-07-01T06:00:00Z'],
  [64.001, 28.0, '2026-07-01T06:00:10Z'],
  [64.002, 28.0, '2026-07-01T06:00:20Z'],
  [64.003, 28.0, '2026-07-01T06:01:20Z'],
  [64.004, 28.0, '2026-07-01T06:02:20Z'],
]);

describe('GPX', () => {
  it('lukee pisteet muodossa [lon, lat, s alusta]', () => {
    const [t] = parseGpx(SAMPLE, 'Nico');
    expect(t.name).toBe('Nico');
    expect(t.startTime).toBe('2026-07-01T06:00:00.000Z');
    expect(t.points).toHaveLength(5);
    expect(t.points[1]).toEqual([28.0, 64.001, 10]);
  });

  it('virheellinen tiedosto heittää virheen', () => {
    expect(() => parseGpx('<gpx', 'x')).toThrow();
  });

  it('pituus, aika ja keskivauhti rajatulta osalta', () => {
    const r = addTracks(emptyProject, parseGpx(SAMPLE, 'Nico'));
    const t = r.project.tracks![0];
    const all = trackStats(t);
    expect(all.meters).toBeGreaterThan(440);
    expect(all.meters).toBeLessThan(450);
    expect(all.seconds).toBe(140);
    const p2 = setTrackEnd(r.project, t.id, 'end', 2);
    const part = trackStats(p2.tracks![0]);
    expect(part.seconds).toBe(20);
    expect(part.pace).toBeGreaterThan(85);
    expect(part.pace).toBeLessThan(95);
  });

  it('rajauksen päät eivät mene ristiin', () => {
    const r = addTracks(emptyProject, parseGpx(SAMPLE, 'Nico'));
    const id = r.ids[0];
    const p = setTrackEnd(setTrackEnd(r.project, id, 'end', 2), id, 'start', 4);
    expect(p.tracks![0].start).toBe(1);
    expect(p.tracks![0].end).toBe(2);
  });

  it('vauhtivärit: nopea osa vihreä, hidas punainen', () => {
    const r = addTracks(emptyProject, parseGpx(SAMPLE, 'Nico'));
    const t = { ...r.project.tracks![0], paceFast: 120, paceSlow: 480 };
    const s = paceSeries(t.points)!;
    expect(s[0]).toBeLessThan(150);
    expect(s[4]).toBeGreaterThan(450);
    const runs = paceRuns(t, s);
    expect(runs[0].bucket).toBe(0);
    expect(runs[runs.length - 1].bucket).toBe(23);
    expect(paceColor(0)).toBe('#00A14D');
    expect(paceColor(1)).toBe('#F63A64');
  });

  it('ilman aikoja vauhtisarjaa ei ole', () => {
    const pts: TrackPoint[] = [[28, 64, null], [28, 64.001, null]];
    expect(paceSeries(pts)).toBeNull();
  });

  it('käänteinen affiini palauttaa pikselin', () => {
    const a = { a: 0.00001, b: -0.000001, c: 28.2, d: -0.000002, e: -0.000007, f: 64.1 };
    const inv = invertAffine(a)!;
    const w = applyAffine(a, [1234, 567]);
    const p = applyAffine(inv, w);
    expect(p[0]).toBeCloseTo(1234, 6);
    expect(p[1]).toBeCloseTo(567, 6);
  });

  it('ajan ja vauhdin muotoilu sekä vauhdin syöttö', () => {
    expect(formatDuration(4860)).toBe('1:21:00');
    expect(formatDuration(65)).toBe('1:05');
    expect(formatPace(365)).toBe('6:05 min/km');
    expect(parsePace('6:30')).toBe(390);
    expect(parsePace('7,5')).toBe(450);
    expect(parsePace('x')).toBeNull();
  });
});
