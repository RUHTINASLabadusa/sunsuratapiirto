import { describe, expect, it } from 'vitest';
import { findGeoViewports, mainViewport, scaleFromResolution, viewportUserPairs } from '../geo/geopdf';
import { fitAffine, applyAffine } from '../geo/affine';
import { classify } from '../import/classify';
import { planImport } from '../import/loadMap';

// OCADin GeoPDF-sivun sanakirja (Nicon Jukola-kartasta, lyhennetty).
const PAGE = `1138 0 obj\r\n<< /Type /Page\r\n/MediaBox [0 0 794.12598425 1139.55590551]\r\n/VP [ \r\n<< /BBox [ 0.0 0.0 794.12598425 1139.55590551 ] /Measure\r\n<< /Bounds [ 0 1 0 0 1 0 1 1 ] \r\n/GCS << /EPSG 4326 /Type /GEOGCS /WKT (GEOGCS["GCS_WGS_1984"]) >> \r\n/GPTS [ 64.1521855891 28.2289621685 64.0990855434 28.2051314086 64.0918114691 28.2897168340 64.1448973588 28.3137025745 ] \r\n/LPTS [ 0 1 0 0 1 0 1 1 ] /Subtype /GEO /Type /Measure >>\r\n /Type /Viewport>> ] \r\n>>`;
const bytes = (s: string) => new Uint8Array([...s].map((c) => c.charCodeAt(0)));

describe('GeoPDF', () => {
  it('löytää näkymän ja kääntää GPTS-pisteet muotoon [lon, lat]', () => {
    const vps = findGeoViewports(bytes('%PDF-1.4 \x00\xff binääriä /VP roskaa ' + PAGE));
    expect(vps).toHaveLength(1);
    const vp = mainViewport(vps)!;
    expect(vp.epsg).toBe(4326);
    expect(vp.gpts[0]).toEqual([28.2289621685, 64.1521855891]);
    expect(vp.lpts[1]).toEqual([0, 0]);
  });

  it('kohdistus: sivun vasen yläkulma osuu ensimmäiseen GPTS-pisteeseen', () => {
    const vp = mainViewport(findGeoViewports(bytes(PAGE)))!;
    const s = 300 / 72;
    const H = 1139.55590551;
    // PDF:n käyttäjäkoordinaatit → kuvapikselit (y alaspäin).
    const pairs = viewportUserPairs(vp).map(({ user, world }) => ({ pixel: [user[0] * s, (H - user[1]) * s] as [number, number], world }));
    const a = fitAffine(pairs)!;
    const tl = applyAffine(a, [0, 0]);
    expect(tl[0]).toBeCloseTo(28.229, 2);
    expect(tl[1]).toBeCloseTo(64.152, 2);
  });

  it('mittakaava pikselin koosta pyöristyy vakiomittakaavaan', () => {
    // 1:10 000, 300 dpi → 1 px = 0,0847 mm paperilla = 0,847 m maastossa
    expect(scaleFromResolution(0.847, 300)).toBe(10000);
    expect(scaleFromResolution(0.42, 300)).toBe(5000);
  });

  it('PDF tunnistetaan kartaksi', () => {
    const f = new File(['x'], 'kartta.pdf');
    expect(classify(f).role).toBe('pdf');
    expect(planImport([f]).map?.file).toBe(f);
  });
});
