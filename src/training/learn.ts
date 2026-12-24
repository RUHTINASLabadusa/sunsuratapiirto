import type { Point } from '../geo/affine';
import type { TerrainType } from '../model/terrain';
import { profileRaces, type Library, type Profile, type TrainingLeg, type TrainingRace } from './library';
import { summarizeLeg, type LegSummary, type Variant } from './summary';

/**
 * Profiilin oppiminen (versio 3, vaihe 6): jakaumat hyväksytyistä opetuskisoista. Jokainen kisa painaa
 * yhtä paljon riippumatta osuuksien, hajontojen tai rastien määrästä.
 */

/** Painotettu otos. Yhden kisan painojen summa on 1. */
export type Samples = { v: number; w: number }[];

export const totalWeight = (s: Samples) => s.reduce((a, x) => a + x.w, 0);
export const mean = (s: Samples) => (s.length ? s.reduce((a, x) => a + x.v * x.w, 0) / totalWeight(s) : 0);

/** Painotettu kvantiili (q 0–1). */
export function quantile(s: Samples, q: number): number {
  if (!s.length) return 0;
  const sorted = [...s].sort((a, b) => a.v - b.v);
  const target = q * totalWeight(s);
  let acc = 0;
  for (let i = 0; i < sorted.length; i++) {
    acc += sorted[i].w;
    if (Math.abs(acc - target) < 1e-9 && sorted[i + 1]) return (sorted[i].v + sorted[i + 1].v) / 2;
    if (acc > target) return sorted[i].v;
  }
  return sorted[sorted.length - 1].v;
}

/** Osuudet luokittain; edges on luokkien alarajat, viimeinen luokka on avoin. */
export function histogram(s: Samples, edges: number[]): number[] {
  const total = totalWeight(s);
  const out = edges.map(() => 0);
  for (const x of s) out[Math.max(0, edges.filter((e) => x.v >= e).length - 1)] += total ? x.w / total : 0;
  return out;
}

export interface TypeShare {
  type: TerrainType;
  /** Osuus rasteista, joiden kohde tiedetään. */
  used: number;
  /** Osuus rastien lähellä olevista kohteista; null, jos paikallinen tunnistus ei löydä tyyppiä kartalta. */
  available: number | null;
  /** Valintasuhde: 1 = valitaan yhtä usein kuin sitä on kartalla, 2 = kaksi kertaa useammin. */
  ratio: number | null;
}

export interface RaceRow {
  race: TrainingRace;
  legs: number;
  /** Osuudet, joista ei voitu laskea tilastoja (ei kohdistusta, lähtöä tai maalia). */
  skipped: number;
  length: number;
  controls: number;
  legMedian: number;
  forks: number;
  /** Tunnusluvut, jotka poikkeavat selvästi muista kisoista. */
  outliers: ('length' | 'controls' | 'legMedian' | 'forks')[];
}

export interface Learned {
  races: RaceRow[];
  legs: number;
  length: Samples;
  controls: Samples;
  controlsPerKm: Samples;
  marked: Samples;
  first: Samples;
  last: Samples;
  legLengths: Samples;
  turns: Samples;
  longest: Samples;
  longestAt: Samples;
  /** Välejä, jotka ovat vähintään kaksi kertaa radan mediaanin pituisia. */
  longLegs: Samples;
  /** Vähintään kolmen peräkkäisen lyhyen välin sarjoja. */
  shortRuns: Samples;
  climbPerKm: Samples;
  forks: Samples;
  forkAt: Samples;
  branches: Samples;
  branchControls: Samples;
  forkSpread: Samples;
  courseSpread: Samples;
  types: TypeShare[];
  /** Rastit, joiden kohde tiedetään / kaikki. */
  typed: { known: number; all: number };
  nearest: Samples;
  mapUse: Samples;
  groups: { size: Samples; common: Samples } | null;
  venla: { common: Samples; commonAt: Samples; distance: Samples } | null;
}

const SHORT = 0.6;
const median = (xs: number[]) => quantile(xs.map((v) => ({ v, w: 1 })), 0.5);

function shortRuns(v: Variant): number {
  const limit = SHORT * median(v.legs);
  let runs = 0, n = 0;
  for (const l of [...v.legs, Infinity]) {
    if (l <= limit) n++;
    else {
      if (n >= 3) runs++;
      n = 0;
    }
  }
  return runs;
}

/** Sama rasti eri osuuksien kartoilla: kohdistukset poikkeavat hieman toisistaan. */
const SAME_M = 20;
const near = (p: Point, others: { pos: Point }[]) => others.reduce((m, o) => Math.min(m, Math.hypot(p[0] - o.pos[0], p[1] - o.pos[1])), Infinity);

interface Item {
  leg: TrainingLeg;
  sum: LegSummary;
}

/** Profiilin hyväksytyt kisat ja niiden osuusnumerot, joista voi oppia. */
export function learnableLegs(lib: Library, profile: Profile): number[] {
  return [...new Set(profileRaces(lib, profile).filter((r) => r.race.status === 'hyvaksytty').flatMap((r) => r.legs.map((l) => l.leg)))].sort((a, b) => a - b);
}

/** Laskee profiilin tilastot. legNo rajaa yhteen osuuteen, null ottaa kaikki. */
export function learnProfile(lib: Library, profile: Profile, legNo: number | null = null): Learned {
  const out: Learned = {
    races: [], legs: 0, length: [], controls: [], controlsPerKm: [], marked: [], first: [], last: [], legLengths: [], turns: [], longest: [], longestAt: [], longLegs: [], shortRuns: [],
    climbPerKm: [], forks: [], forkAt: [], branches: [], branchControls: [], forkSpread: [], courseSpread: [], types: [], typed: { known: 0, all: 0 }, nearest: [], mapUse: [], groups: null, venla: null,
  };
  const groups = { size: [] as Samples, common: [] as Samples };
  const venla = { common: [] as Samples, commonAt: [] as Samples, distance: [] as Samples };
  const used = new Map<TerrainType, number>(), offered = new Map<TerrainType, number>();
  let usedRaces = 0, offeredRaces = 0;

  for (const { race, legs } of profileRaces(lib, profile)) {
    if (race.status !== 'hyvaksytty') continue;
    const all = new Map(race.legs.flatMap((leg) => {
      const sum = summarizeLeg(leg);
      return sum ? [[leg.id, { leg, sum }] as [string, Item]] : [];
    }));
    const wanted = legs.filter((l) => legNo === null || l.leg === legNo);
    const items = wanted.flatMap((l) => all.get(l.id) ?? []);
    if (!wanted.length) continue;
    if (!items.length) {
      out.races.push({ race, legs: 0, skipped: wanted.length, length: 0, controls: 0, legMedian: 0, forks: 0, outliers: [] });
      continue;
    }
    out.legs += items.length;
    /** Lisää kisan arvot niin, että niiden yhteispaino on 1. */
    const add = (to: Samples, values: Samples) => {
      const t = totalWeight(values);
      if (t) for (const x of values) to.push({ v: x.v, w: x.w / t });
    };
    /** Osuudet painavat kisassa yhtä paljon, samoin osuuden muunnelmat. */
    const perVariant = (f: (v: Variant) => number | number[]): Samples =>
      items.flatMap(({ sum }) =>
        sum.variants.flatMap((v) => {
          const x = f(v);
          const list = Array.isArray(x) ? x : [x];
          return list.map((value) => ({ v: value, w: 1 / sum.variants.length / list.length }));
        }),
      );
    const perLeg = (f: (i: Item) => number | number[]): Samples =>
      items.flatMap((i) => {
        const x = f(i);
        const list = Array.isArray(x) ? x : [x];
        return list.map((v) => ({ v, w: 1 / list.length }));
      });

    const legLengths = perVariant((v) => v.legs);
    add(out.length, perVariant((v) => v.length));
    add(out.controls, perVariant((v) => v.controls));
    add(out.controlsPerKm, perVariant((v) => v.controls / (v.length / 1000)));
    add(out.marked, perVariant((v) => (v.marked ? v.marked : [])));
    add(out.first, perVariant((v) => v.first));
    add(out.last, perVariant((v) => v.last));
    add(out.legLengths, legLengths);
    add(out.turns, perVariant((v) => v.turns));
    add(out.longest, perVariant((v) => v.longest.length));
    add(out.longestAt, perVariant((v) => v.longest.at));
    add(out.longLegs, perVariant((v) => v.legs.filter((l) => l >= 2 * median(v.legs)).length));
    add(out.shortRuns, perVariant(shortRuns));
    // Nousu lasketaan vain muunnelmista, joiden kaikki välit löytyvät korkeusmallista.
    add(out.climbPerKm, perVariant((v) => (v.climbs.length === v.legs.length + 1 ? v.climbs.reduce((a, b) => a + b, 0) / ((v.first + v.legs.reduce((a, b) => a + b, 0)) / 1000) : [])));
    add(out.forks, perLeg((i) => i.sum.forks.length));
    add(out.forkAt, perLeg((i) => i.sum.forks.map((f) => f.at)));
    add(out.branches, perLeg((i) => i.sum.forks.map((f) => f.branches)));
    add(out.branchControls, perLeg((i) => i.sum.forks.map((f) => f.controls)));
    add(out.forkSpread, perLeg((i) => i.sum.forks.map((f) => f.spread)));
    add(out.courseSpread, perLeg((i) => (i.sum.forks.length ? i.sum.spread : [])));
    add(out.nearest, perLeg((i) => i.sum.nearest));
    add(out.mapUse, perLeg((i) => i.sum.mapUse));

    const share = (to: Map<TerrainType, number>, counts: [TerrainType, number][]) => {
      const t = counts.reduce((a, [, n]) => a + n, 0);
      for (const [k, n] of counts) to.set(k, (to.get(k) ?? 0) + n / t);
      return t > 0;
    };
    const known = items.flatMap((i) => i.sum.controls.flatMap((c): [TerrainType, number][] => (c.type ? [[c.type, 1]] : [])));
    out.typed.known += known.length;
    out.typed.all += items.reduce((a, i) => a + i.sum.controls.length, 0);
    if (share(used, known)) usedRaces++;
    if (share(offered, items.flatMap((i) => Object.entries(i.leg.review?.nearby ?? {}) as [TerrainType, number][]))) offeredRaces++;

    // Hajontaryhmät: ryhmän koko ja osuuden rasteista ne, jotka ovat myös ryhmän muilla osuuksilla.
    const inGroups = items.flatMap((i) => {
      const mates = [...all.values()].filter((o) => o.leg.id !== i.leg.id && o.leg.series === i.leg.series && o.leg.group && o.leg.group === i.leg.group);
      return mates.length ? [{ i, mates }] : [];
    });
    add(groups.size, inGroups.map(({ mates }) => ({ v: mates.length + 1, w: 1 / (mates.length + 1) })));
    add(groups.common, inGroups.map(({ i, mates }) => ({ v: commonShare(i.sum, mates), w: 1 })));

    if (!profile.series.includes('Venla')) {
      const v = [...all.values()].filter((o) => o.leg.series === 'Venla').flatMap((o) => o.sum.controls);
      const rest = items.filter((i) => i.leg.series !== 'Venla');
      if (v.length && rest.length) {
        const w = (i: Item) => 1 / i.sum.controls.length;
        add(venla.common, rest.map((i) => ({ v: i.sum.controls.filter((c) => near(c.pos, v) <= SAME_M).length * w(i), w: 1 })));
        add(venla.commonAt, rest.flatMap((i) => i.sum.controls.filter((c) => near(c.pos, v) <= SAME_M).map((c) => ({ v: c.at, w: w(i) }))));
        add(venla.distance, rest.flatMap((i) => i.sum.controls.map((c) => ({ v: near(c.pos, v), w: w(i) }))));
      }
    }

    out.races.push({
      race,
      legs: items.length,
      skipped: wanted.length - items.length,
      length: mean(perVariant((v) => v.length)),
      controls: mean(perVariant((v) => v.controls)),
      legMedian: quantile(legLengths, 0.5),
      forks: mean(perLeg((i) => i.sum.forks.length)),
      outliers: [],
    });
  }

  if (groups.size.length) out.groups = groups;
  if (venla.common.length) out.venla = venla;
  out.types = typeShares(used, usedRaces, offered, offeredRaces);
  markOutliers(out.races);
  return out;
}

const commonShare = (s: LegSummary, mates: Item[]) => {
  const others = mates.flatMap((m) => m.sum.controls);
  return s.controls.filter((c) => near(c.pos, others) <= SAME_M).length / s.controls.length;
};

/** Harvinaisemman tarjonnan perusteella suhde olisi sattumaa. */
const MIN_OFFER = 0.003;

function typeShares(used: Map<TerrainType, number>, usedRaces: number, offered: Map<TerrainType, number>, offeredRaces: number): TypeShare[] {
  // Suhde verrataan vain tyyppeihin, jotka paikallinen tunnistus löytää koko kartalta.
  const comparable = [...used].filter(([t]) => offered.has(t)).reduce((a, [, n]) => a + n, 0) / (usedRaces || 1);
  return [...new Set([...used.keys(), ...offered.keys()])]
    .map((type): TypeShare => {
      const u = (used.get(type) ?? 0) / (usedRaces || 1);
      const a = offered.has(type) ? offered.get(type)! / offeredRaces : null;
      return { type, used: u, available: a, ratio: a !== null && a >= MIN_OFFER && comparable ? u / comparable / a : null };
    })
    .sort((x, y) => y.used - x.used || (y.available ?? 0) - (x.available ?? 0));
}

/** Kisa poikkeaa, kun arvo on kaukana mediaanista sekä hajontaan nähden että suhteellisesti. Vaatii vähintään neljä kisaa. */
function markOutliers(rows: RaceRow[]) {
  const usable = rows.filter((r) => r.legs > 0);
  if (usable.length < 4) return;
  for (const key of ['length', 'controls', 'legMedian', 'forks'] as const) {
    const m = median(usable.map((r) => r[key]));
    const mad = median(usable.map((r) => Math.abs(r[key] - m)));
    for (const r of usable) if (Math.abs(r[key] - m) > Math.max(4.5 * mad, 0.2 * m, key === 'forks' ? 1.5 : 0)) r.outliers.push(key);
  }
}
