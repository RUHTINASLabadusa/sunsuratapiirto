import { applyAffine, fitAffine } from '../geo/affine';
import { parseWorldFile } from '../geo/worldfile';
import { parseCalibrationJson } from '../geo/calibrationJson';
import { latLonBoxCorners, readLatLonQuad } from '../geo/kmz';
import { metersPerPixel, pixelToLonLat } from '../geo/georef';
import { guessCrs, haversine, toLonLat } from '../geo/crs';
import { planImport, niceName } from '../import/loadMap';

const close = (a: number, b: number, eps = 1e-9) => expect(Math.abs(a - b)).toBeLessThan(eps);

describe('kohdistus', () => {
  // Nicon esimerkkikartan (SM-erikoispitkä) world-tiedosto ja vastaava json.
  const PGW = '0.000023951121\n-0.000002225900\n-0.000004765484\n-0.000011171659\n25.320003410725\n62.240938625790\n';

  it('world-tiedosto siirretään pikselin keskeltä kulmaan', () => {
    const t = parseWorldFile(PGW)!;
    const [x, y] = applyAffine(t, [0.5, 0.5]);
    close(x, 25.320003410725);
    close(y, 62.24093862579);
  });

  it('json-affiini ja world-tiedosto osuvat samaan kohtaan', () => {
    const json = JSON.stringify({
      crs: 'EPSG:4326',
      width: 2676,
      height: 3991,
      affine: { a: 0.000023951120683173268, b: -0.0000047654844838230756, c: 25.319993817907235, d: -0.0000022259003208927774, e: -0.000011171659208512654, f: 62.24094532456959 },
    });
    const cal = parseCalibrationJson(json, 2676, 3991)!;
    const g1 = { affine: cal.affine, crs: cal.crs, source: '' };
    const g2 = { affine: parseWorldFile(PGW)!, crs: 'EPSG:4326' as const, source: '' };
    for (const p of [[0, 0], [2676, 3991], [1300, 2000]] as [number, number][]) {
      expect(haversine(pixelToLonLat(g1, p), pixelToLonLat(g2, p))).toBeLessThan(0.05);
    }
    expect(metersPerPixel(g1, 2676, 3991)).toBeGreaterThan(1.2);
    expect(metersPerPixel(g1, 2676, 3991)).toBeLessThan(1.3);
  });

  it('kolmesta pisteestä sovitettu affiini toistaa pisteet', () => {
    const pts = [
      { pixel: [0, 0] as [number, number], world: [23.45018, 60.55976] as [number, number] },
      { pixel: [2374, 0] as [number, number], world: [23.48626, 60.55663] as [number, number] },
      { pixel: [0, 3401] as [number, number], world: [23.44107, 60.53431] as [number, number] },
    ];
    const t = fitAffine(pts)!;
    for (const p of pts) {
      const [x, y] = applyAffine(t, p.pixel);
      close(x, p.world[0], 1e-9);
      close(y, p.world[1], 1e-9);
    }
    expect(fitAffine(pts.slice(0, 2))).toBeNull();
  });

  it('Liveloxin kulmapisteet: vasen ala, oikea ala, oikea ylä, vasen ylä', () => {
    const json = JSON.stringify({
      corners: [
        { latitude: 60.0, longitude: 24.0 },
        { latitude: 60.0, longitude: 24.1 },
        { latitude: 60.05, longitude: 24.1 },
        { latitude: 60.05, longitude: 24.0 },
      ],
    });
    const cal = parseCalibrationJson(json, 1000, 500)!;
    const tl = applyAffine(cal.affine, [0, 0]);
    close(tl[0], 24.0, 1e-9);
    close(tl[1], 60.05, 1e-9);
    const br = applyAffine(cal.affine, [1000, 500]);
    close(br[0], 24.1, 1e-9);
    close(br[1], 60.0, 1e-9);
  });

  it('virheellinen json ei kaada tuontia', () => {
    expect(parseCalibrationJson('ei jsonia', 10, 10)).toBeNull();
    expect(parseCalibrationJson('{"race":"x"}', 10, 10)).toBeNull();
  });

  it('KMZ: kiertämätön LatLonBox ja LatLonQuad', () => {
    const c = latLonBoxCorners({ north: 61, south: 60, east: 25, west: 24, rotation: 0 });
    expect(c.tl).toEqual([24, 61]);
    expect(c.br).toEqual([25, 60]);
    const q = readLatLonQuad('<gx:LatLonQuad><coordinates>1,2,0 3,4,0 5,6,0 7,8,0</coordinates></gx:LatLonQuad>')!;
    expect(q.bl).toEqual([1, 2]);
    expect(q.tl).toEqual([7, 8]);
  });

  it('KMZ: kierretyn laatikon kulmat pysyvät yhtä kaukana keskipisteestä', () => {
    const c = latLonBoxCorners({ north: 64.15, south: 64.09, east: 28.30, west: 28.22, rotation: -10.9 });
    const mid: [number, number] = [28.26, 64.12];
    const d = [c.tl, c.tr, c.br, c.bl].map((p) => haversine(mid, p));
    for (const x of d) expect(Math.abs(x - d[0])).toBeLessThan(5);
  });

  it('ETRS-TM35FIN tunnistetaan ja muunnetaan asteiksi', () => {
    expect(guessCrs([385000, 6672000])).toBe('EPSG:3067');
    expect(guessCrs([24.9, 60.2])).toBe('EPSG:4326');
    const [lon, lat] = toLonLat([385000, 6672000], 'EPSG:3067');
    expect(lon).toBeGreaterThan(24.8);
    expect(lon).toBeLessThan(25.0);
    expect(lat).toBeGreaterThan(60.1);
    expect(lat).toBeLessThan(60.2);
  });
});

describe('tuonnin tiedostot', () => {
  const f = (name: string, size = 10) => new File([new Uint8Array(size)], name);

  it('yhdistää kuvan, world-tiedoston ja jsonin nimien perusteella', () => {
    const plan = planImport([
      f('sno8_kalibrointi.json'),
      f('sno8_kartta.pgw'),
      f('sno8_kartta.png', 1000),
      f('reitti.gpx'),
      f('vanha.pdf'),
    ]);
    expect(plan.map?.file.name).toBe('sno8_kartta.png');
    expect(plan.world?.file.name).toBe('sno8_kartta.pgw');
    expect(plan.json?.file.name).toBe('sno8_kalibrointi.json');
    expect(plan.ignored.map((i) => i.file.file.name).sort()).toEqual(['reitti.gpx', 'vanha.pdf']);
    // Kuva on ensisijainen kartta; PDF ohitetaan, koska karttoja tuodaan yksi kerrallaan.
    expect(plan.ignored.find((i) => i.file.ext === 'pdf')?.reason).toBe('Vain yksi kartta kerrallaan');
  });

  it('valitsee oikean world-tiedoston, kun mukana on useita karttoja', () => {
    const plan = planImport([f('a_kartta.jpg', 50), f('b_kartta.jpg', 500), f('a_kartta.jgw'), f('b_kartta.jgw')]);
    expect(plan.map?.file.name).toBe('b_kartta.jpg');
    expect(plan.world?.file.name).toBe('b_kartta.jgw');
  });

  it('siistii kartan nimen', () => {
    expect(niceName('Turku-Rastit_Hirvensalon_Urheilutalo_6_km_kartta.png')).toBe('Turku-Rastit Hirvensalon Urheilutalo 6 km');
  });
});
