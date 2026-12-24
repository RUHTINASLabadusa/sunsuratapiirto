import { describe, expect, it } from 'vitest';
import type { Point } from '../geo/affine';
import type { Control, Course } from '../model/project';
import type { TerrainFeature, TerrainType } from '../model/terrain';
import { addRace, emptyLibrary, saveLegReview, setLegDerived, setRaceStatus, type Library, type TrainingLeg, type TrainingRace } from '../training/library';
import { histogram, learnableLegs, learnProfile, mean, quantile } from '../training/learn';
import { hullArea, legClimbs, nearbyTerrain, summarizeLeg } from '../training/summary';

/** Kartta, jossa pikseli on tasan metri. */
const georef = { affine: { a: 1, b: 0, c: 400000, d: 0, e: -1, f: 6700000 }, crs: 'EPSG:3067' as const, source: 'testi' };
const C = (id: string, kind: Control['kind'], x: number, y: number, type?: TerrainType): Control =>
  ({ id, kind, pos: [x, y], code: id, ...(type ? { feature: { type, conf: 1, source: 'kasin', ok: true } } : {}) }) as Control;
const course = (ids: string[], forks: [string, string[][]][] = []): Course =>
  ({ id: 'r', name: 'R', color: '#000', controlIds: ids, legs: {}, visible: true, lineWidthMm: 0.35, forks: forks.map(([fromId, bs], i) => ({ id: `f${i}`, fromId, branches: bs.map((controlIds, j) => ({ id: `b${i}${j}`, letter: 'ABCDEF'[j], controlIds })) })) }) as Course;
const leg = (id: string, series = 'Jukola', n = 1): TrainingLeg => ({ id, series, leg: n, mapFile: `${id}.png`, width: 2000, height: 1000, georef, forkings: null, branches: null });

// LP –100– L –200– 1 –(A: 300 | B: 100+300)– 2 –400– M, kaikki vaakasuoraan paitsi B:n mutka.
const base = () => [C('lp', 'mapissue', 0, 0), C('s', 'start', 100, 0), C('c1', 'control', 300, 0, 'kivi'), C('a', 'control', 450, 0, 'kivi'), C('b', 'control', 300, 400, 'suo'), C('c2', 'control', 600, 0, 'kivi'), C('m', 'finish', 1000, 0)];
const rec = (cs: Control[]) => Object.fromEntries(cs.map((c) => [c.id, c]));
const forked = () => course(['lp', 's', 'c1', 'c2', 'm'], [['c1', [['a'], ['b']]]]);

function race(id: string, legs: TrainingLeg[], reviews: Record<string, [Control[], Course]>, profiles = ['jukola'], lib = emptyLibrary()): Library {
  const r: TrainingRace = { id, name: id, year: 2025, site: '', importedAt: '', status: 'luonnos', legs };
  let l = addRace(lib, r, profiles);
  for (const [legId, [cs, c]] of Object.entries(reviews)) l = saveLegReview(l, id, legId, rec(cs), c);
  return setRaceStatus(l, id, 'hyvaksytty');
}
const jukola = (l: Library) => l.profiles.find((p) => p.id === 'jukola')!;

describe('osuuden tiivistelmä', () => {
  const l = race('k', [leg('j1')], { j1: [base(), forked()] }).races[0].legs[0];
  const s = summarizeLeg(l)!;

  it('laskee pituudet lähtöpaikasta maaliin haaroittain', () => {
    expect(s.variants).toHaveLength(2);
    expect(s.variants[0].length).toBeCloseTo(1000);
    expect(s.variants[1].length).toBeCloseTo(100 + 200 + 400 + 500 + 400);
    expect(s.variants[0]).toMatchObject({ controls: 3 });
    expect([s.variants[0].marked, s.variants[0].first, s.variants[0].last].map(Math.round)).toEqual([100, 200, 400]);
    expect(s.variants[0].legs.map(Math.round)).toEqual([150, 150]);
  });

  it('laskee suunnanmuutokset ja hajonnan', () => {
    expect(s.variants[0].turns.map(Math.round)).toEqual([0, 0, 0]);
    expect(Math.round(s.variants[1].turns[0])).toBe(90);
    expect(s.forks).toHaveLength(1);
    expect(s.forks[0]).toMatchObject({ branches: 2, controls: 1 });
    expect(s.forks[0].spread).toBeCloseTo(600);
    // Haarautumisrasti on 300 metrin kohdalla; radat ovat 1000 ja 1600 m.
    expect(s.forks[0].at).toBeCloseTo((0.3 + 300 / 1600) / 2);
  });

  it('jokainen haara on mukana yhtä usein, vaikka haarojen määrät eroavat', () => {
    const cs = [...base(), C('x', 'control', 700, 0), C('y', 'control', 700, 50), C('z', 'control', 700, 90)];
    const r = race('k2', [leg('j1')], { j1: [cs, course(['s', 'c1', 'c2', 'm'], [['c1', [['a'], ['b']]], ['c2', [['x'], ['y'], ['z']]]])] });
    expect(summarizeLeg(r.races[0].legs[0])!.variants).toHaveLength(6);
  });

  it('jättää pois osuuden ilman kohdistusta tai maalia', () => {
    expect(summarizeLeg({ ...l, georef: null })).toBeNull();
    const r = race('k3', [leg('j1')], { j1: [base(), course(['s', 'c1'])] });
    expect(summarizeLeg(r.races[0].legs[0])).toBeNull();
  });

  it('kupera alue', () => {
    expect(hullArea([[0, 0], [10, 0], [10, 10], [0, 10], [5, 5]])).toBe(100);
    expect(hullArea([[0, 0], [5, 0], [10, 0]])).toBe(0);
  });

  it('laskee kohteiden tarjonnan vain rastien läheltä', () => {
    const t = (type: TerrainType, pos: Point): TerrainFeature => ({ id: 'k', type, pos, conf: 1, source: 'paikallinen' });
    expect(nearbyTerrain(l, [t('kivi', [310, 10]), t('kivi', [600, 200]), t('suo', [1900, 900])])).toEqual({ kivi: 2 });
  });

  it('nousut haetaan jokaiselle rastivälille kerran, maaliväli pois lukien', async () => {
    // Korkeus kasvaa itään 1 m / 10 m.
    const fetcher = (async (url: string | URL | Request) => {
      const q = decodeURIComponent(String(url));
      const n = [...q.matchAll(/SUBSET=[EN]\((\d+)/gi)].map((m) => Number(m[1]));
      const x0 = n[0], y0 = n[1];
      const rows = Array.from({ length: 256 }, () => Array.from({ length: 256 }, (_, i) => ((x0 + i * 2 - 400000) / 10).toFixed(2)).join(' '));
      return new Response(`ncols 256\nnrows 256\nxllcorner ${x0}\nyllcorner ${y0}\ncellsize 2\nNODATA_value -9999\n${rows.join('\n')}`);
    }) as typeof fetch;
    const climbs = await legClimbs(l, 'avain', fetcher);
    expect(Object.keys(climbs).sort()).toEqual(['a>c2', 'b>c2', 'c1>a', 'c1>b', 's>c1']);
    expect(climbs['s>c1']).toBeGreaterThan(15);
    expect(climbs['c1>b']).toBeLessThan(3);
  });
});

describe('profiilin tilastot', () => {
  it('kvantiilit ja luokat painottuvat', () => {
    const s = [{ v: 1, w: 1 }, { v: 2, w: 1 }, { v: 10, w: 2 }];
    expect(quantile(s, 0.5)).toBe(6);
    expect(mean(s)).toBe(5.75);
    expect(histogram(s, [0, 2, 5])).toEqual([0.25, 0.25, 0.5]);
  });

  const straight = (n: number, length: number) => [C('s', 'start', 0, 0), ...Array.from({ length: n }, (_, i) => C(`c${i}`, 'control', ((i + 1) * length) / (n + 1), 0, i ? 'suo' : 'kivi')), C('m', 'finish', length, 0)];
  const plain = (cs: Control[]): [Control[], Course] => [cs, course(cs.map((c) => c.id))];

  it('jokainen kisa painaa yhtä paljon, ja luonnokset jäävät pois', () => {
    let lib = race('a', [leg('j1'), leg('j2', 'Jukola', 2)], { j1: plain(straight(4, 1000)), j2: plain(straight(4, 1000)) });
    lib = race('b', [leg('j1')], { j1: plain(straight(9, 3000)) }, ['jukola'], lib);
    expect(mean(learnProfile(lib, jukola(lib)).length)).toBeCloseTo(2000);
    expect(learnProfile(lib, jukola(lib), 2).races.map((r) => r.race.id)).toEqual(['a']);
    expect(learnableLegs(lib, jukola(lib))).toEqual([1, 2]);
    lib = setRaceStatus(lib, 'b', 'luonnos');
    expect(mean(learnProfile(lib, jukola(lib)).length)).toBeCloseTo(1000);
  });

  it('valintasuhde vertaa rastien kohteita kartan tarjontaan', () => {
    let lib = race('a', [leg('j1')], { j1: plain(straight(4, 1000)) });
    lib = setLegDerived(lib, 'a', 'j1', lib.races[0].legs[0].review!.reviewedAt, { nearby: { kivi: 90, suo: 10 } });
    expect(lib.races[0].status).toBe('hyvaksytty');
    const types = Object.fromEntries(learnProfile(lib, jukola(lib)).types.map((t) => [t.type, t]));
    expect(types.suo.ratio).toBeCloseTo(7.5);
    expect(types.kivi.ratio).toBeCloseTo(0.25 / 0.9);
    // Vanhentunut laskenta ei korvaa uutta tarkistusta.
    expect(setLegDerived(lib, 'a', 'j1', 'vanha', { nearby: {} }).races[0].legs[0].review!.nearby).toEqual({ kivi: 90, suo: 10 });
  });

  it('hajontaryhmien ja Venlan yhteiset rastit', () => {
    const v = [C('s', 'start', 0, 0), C('v1', 'control', 205, 5), C('m', 'finish', 1000, 0)];
    const legs = [{ ...leg('j1'), group: 'A' }, { ...leg('j3', 'Jukola', 3), group: 'A' }, leg('v1', 'Venla')];
    const other = straight(4, 1000).map((c) => (c.id === 'c3' ? { ...c, pos: [800, 300] as Point } : c));
    const lib = race('a', legs, { j1: plain(straight(4, 1000)), j3: plain(other), v1: plain(v) }, ['jukola', 'venla']);
    const s = learnProfile(lib, jukola(lib));
    expect(s.legs).toBe(2);
    expect(mean(s.groups!.common)).toBeCloseTo(0.75);
    expect(quantile(s.groups!.size, 0.5)).toBe(2);
    expect(mean(s.venla!.common)).toBeCloseTo(0.25);
    // Rasti on 200 metrin kohdalla; radat ovat 1000 m ja mutkan takia noin 1322 m.
    expect(mean(s.venla!.commonAt)).toBeCloseTo((0.2 + 200 / 1321.7) / 2);
    expect(learnProfile(lib, lib.profiles.find((p) => p.id === 'venla')!).venla).toBeNull();
  });

  it('merkitsee poikkeavan kisan vasta, kun kisoja on neljä', () => {
    let lib = emptyLibrary();
    for (const [id, len] of [['a', 1000], ['b', 1050], ['c', 2500]] as const) lib = race(id, [leg('j1')], { j1: plain(straight(4, len)) }, ['jukola'], lib);
    expect(learnProfile(lib, jukola(lib)).races.flatMap((r) => r.outliers)).toEqual([]);
    lib = race('d', [leg('j1')], { j1: plain(straight(4, 980)) }, ['jukola'], lib);
    expect(learnProfile(lib, jukola(lib)).races.filter((r) => r.outliers.includes('length')).map((r) => r.race.id)).toEqual(['c']);
  });
});
