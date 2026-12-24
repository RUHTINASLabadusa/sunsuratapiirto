import type { Affine } from '../geo/affine';
import type { Crs } from '../geo/crs';
import type { Point } from '../geo/affine';
import type { TerrainType } from '../model/terrain';
import { courseControlIds, newId, type Control, type Course } from '../model/project';

/**
 * Ratojen opetuksen kirjasto (versio 3). Profiili (Jukola, Venla, Viestiliiga tai oma) kokoaa
 * opetuskisoja. Opetuskisa on yhden kisan kaikki osuudet: karttakuva per osuus, kohdistus ja
 * GPS-seurannan hajontatiedot. Karttakuvat säilytetään erikseen (ks. training/storage), joten
 * kirjasto on pieni JSON, jonka voi viedä .sunsuprofiili-tiedostoksi.
 */

/** Sarja, jonka osuuksia kisassa on (Jukola, Venla tai muu nimi). */
export type Series = string;

export interface TrainingLeg {
  /** Tunniste kisan sisällä, esim. "jukola-3". */
  id: string;
  series: Series;
  leg: number;
  /** GPS-seurannan kisatunnus, esim. "2026juko3". */
  eventId?: string;
  /** Kisan nimi GPS-sivulla, esim. "Jukolan viesti, 3. osuus". */
  raceName?: string;
  /** Karttakuvan tiedostonimi ja koko. */
  mapFile: string;
  width: number;
  height: number;
  georef: { affine: Affine; crs: Crs; source: string } | null;
  /** Hajontakohdat rastinumeroina, esim. [[1, 2], [4]] (GPS:n FORKINGS). */
  forkings: number[][] | null;
  /** Haarat hajontakohdittain joukkueiden hajontakoodeista, esim. [["A", "B", "C"], ["D", "E"]]. */
  branches: string[][] | null;
  /** Juoksijoiden GPS-reittien määrä (reitit säilytetään erikseen, ks. training/storage). */
  tracks?: number;
  /** Hajontaryhmä (esim. "A"): saman ryhmän osuuksilla on yhteinen runko ja hajonnat jaetaan niiden kesken. */
  group?: string;
  /** Nicon tarkistama tulkinta (vaihe 3). Puuttuu, kunnes osuus on tarkistettu. */
  review?: LegReview;
}

/** Osuuden tarkistettu rata kartan pikseleinä: rastit, rata (lähtöpaikka, K-piste, hajonnat) ja kielletyt alueet. */
export interface LegReview {
  reviewedAt: string;
  controls: Record<string, Control>;
  course: Course;
  forbidden?: Point[][];
  /** Maastokohteet tyypeittäin rastien lähellä (vaihe 6). Lasketaan kerran, kun profiilin tilastot avataan. */
  nearby?: Partial<Record<TerrainType, number>>;
  /** Rastivälien nousut metreinä korkeusmallista (avain legKey). */
  climbs?: Record<string, number>;
}

export type RaceStatus = 'luonnos' | 'hyvaksytty';

export interface TrainingRace {
  id: string;
  /** Kisaryhmän nimi, esim. "Jukolan viesti 2026". */
  name: string;
  year: number | null;
  site: string;
  importedAt: string;
  /** Luonnos, kunnes Nico on tarkistanut tulkinnan (vaihe 3). */
  status: RaceStatus;
  legs: TrainingLeg[];
}

export interface Profile {
  id: string;
  name: string;
  /** Valmis profiili (Jukola, Venla, Viestiliiga): nimeä ei voi muuttaa eikä profiilia poistaa. */
  builtin: boolean;
  /** Sarjat, joiden osuuksista profiili oppii. Tyhjä = kaikki osuudet. */
  series: Series[];
  raceIds: string[];
}

export interface Library {
  format: 'sunsu-profiilit';
  version: 1;
  profiles: Profile[];
  races: TrainingRace[];
}

export const BUILTIN_PROFILES: Profile[] = [
  { id: 'jukola', name: 'Jukola', builtin: true, series: ['Jukola'], raceIds: [] },
  { id: 'venla', name: 'Venla', builtin: true, series: ['Venla'], raceIds: [] },
  { id: 'viestiliiga', name: 'Viestiliiga', builtin: true, series: [], raceIds: [] },
];

export function emptyLibrary(): Library {
  return { format: 'sunsu-profiilit', version: 1, profiles: BUILTIN_PROFILES.map((p) => ({ ...p, raceIds: [] })), races: [] };
}

/** Varmistaa, että valmiit profiilit ovat mukana (esim. vanhassa tai tuodussa kirjastossa). */
export function normalizeLibrary(lib: Library): Library {
  const profiles = [...lib.profiles];
  for (const b of BUILTIN_PROFILES) if (!profiles.some((p) => p.id === b.id)) profiles.push({ ...b, raceIds: [] });
  const ids = new Set(lib.races.map((r) => r.id));
  return { ...lib, profiles: profiles.map((p) => ({ ...p, raceIds: p.raceIds.filter((id) => ids.has(id)) })) };
}

export function checkLibrary(data: unknown): Library {
  const l = data as Library;
  if (!l || l.format !== 'sunsu-profiilit' || !Array.isArray(l.profiles) || !Array.isArray(l.races)) throw new Error('Tiedosto ei ole SunSu-profiilikirjasto.');
  if (l.version > 1) throw new Error('Profiilit on tallennettu uudemmalla versiolla. Päivitä sovellus.');
  return normalizeLibrary(l);
}

export function addProfile(lib: Library, name: string): { library: Library; id: string } {
  const id = newId('p');
  const clean = name.trim() || `Profiili ${lib.profiles.length + 1}`;
  return { library: { ...lib, profiles: [...lib.profiles, { id, name: clean, builtin: false, series: [], raceIds: [] }] }, id };
}

export function renameProfile(lib: Library, id: string, name: string): Library {
  const clean = name.trim();
  if (!clean) return lib;
  return { ...lib, profiles: lib.profiles.map((p) => (p.id === id && !p.builtin ? { ...p, name: clean } : p)) };
}

/** Poistaa oman profiilin. Kisat säilyvät, jos ne kuuluvat johonkin toiseen profiiliin. */
export function removeProfile(lib: Library, id: string): Library {
  const p = lib.profiles.find((x) => x.id === id);
  if (!p || p.builtin) return lib;
  const profiles = lib.profiles.filter((x) => x.id !== id);
  return { ...lib, profiles, races: lib.races.filter((r) => profiles.some((x) => x.raceIds.includes(r.id))) };
}

/** Sarjat, joita kisassa on, esim. ["Jukola", "Venla"]. */
export const seriesOf = (race: TrainingRace): Series[] => [...new Set(race.legs.map((l) => l.series))];

/** Profiilit, joihin kisa ehdotetaan: ne, joiden sarja löytyy kisasta. Jos mikään ei sovi, ei ehdotusta. */
export function suggestedProfiles(lib: Library, race: TrainingRace): string[] {
  const s = seriesOf(race);
  return lib.profiles.filter((p) => p.series.length > 0 && p.series.some((x) => s.includes(x))).map((p) => p.id);
}

/** Lisää kisan kirjastoon ja valittuihin profiileihin. */
export function addRace(lib: Library, race: TrainingRace, profileIds: string[]): Library {
  return {
    ...lib,
    races: [...lib.races.filter((r) => r.id !== race.id), race],
    profiles: lib.profiles.map((p) => (profileIds.includes(p.id) && !p.raceIds.includes(race.id) ? { ...p, raceIds: [...p.raceIds, race.id] } : p)),
  };
}

/** Liittää kisan profiiliin tai irrottaa siitä. Kisa poistuu kirjastosta, kun se ei ole yhdessäkään profiilissa. */
export function setRaceInProfile(lib: Library, raceId: string, profileId: string, on: boolean): Library {
  const profiles = lib.profiles.map((p) =>
    p.id !== profileId ? p : { ...p, raceIds: on ? (p.raceIds.includes(raceId) ? p.raceIds : [...p.raceIds, raceId]) : p.raceIds.filter((x) => x !== raceId) },
  );
  return { ...lib, profiles, races: lib.races.filter((r) => profiles.some((p) => p.raceIds.includes(r.id))) };
}

export function removeRace(lib: Library, raceId: string): Library {
  return { ...lib, races: lib.races.filter((r) => r.id !== raceId), profiles: lib.profiles.map((p) => ({ ...p, raceIds: p.raceIds.filter((x) => x !== raceId) })) };
}

/** Profiilin kisat ja niiden osuudet, joista profiili oppii (sarjan mukaan). */
export function profileRaces(lib: Library, profile: Profile): { race: TrainingRace; legs: TrainingLeg[] }[] {
  return profile.raceIds
    .map((id) => lib.races.find((r) => r.id === id))
    .filter((r): r is TrainingRace => !!r)
    .map((race) => ({ race, legs: race.legs.filter((l) => profile.series.length === 0 || profile.series.includes(l.series)) }))
    .sort((a, b) => (b.race.year ?? 0) - (a.race.year ?? 0) || a.race.name.localeCompare(b.race.name, 'fi'));
}

/** Kisa on jo kirjastossa, jos sen osuuksien GPS-tunnukset ovat samat. */
export function findSameRace(lib: Library, race: TrainingRace): TrainingRace | undefined {
  const key = (r: TrainingRace) => r.legs.map((l) => l.eventId ?? l.id).sort().join('|');
  return lib.races.find((r) => r.name === race.name && key(r) === key(race));
}

export const legLabel = (l: TrainingLeg) => `${l.series} ${l.leg}.`;

function updateLeg(lib: Library, raceId: string, legId: string, f: (l: TrainingLeg) => TrainingLeg): Library {
  return { ...lib, races: lib.races.map((r) => (r.id !== raceId ? r : { ...r, legs: r.legs.map((l) => (l.id === legId ? f(l) : l)) })) };
}

/** Tallentaa osuuden tarkistetun radan. Vain radan käyttämät rastit tallennetaan. Kisa palaa luonnokseksi, jos se oli hyväksytty. */
export function saveLegReview(lib: Library, raceId: string, legId: string, controls: Record<string, Control>, course: Course, forbidden?: Point[][]): Library {
  const used = courseControlIds(course).filter((id) => controls[id]);
  const review: LegReview = {
    reviewedAt: new Date().toISOString(),
    controls: Object.fromEntries(used.map((id) => [id, controls[id]])),
    course: { ...course, visible: true },
    ...(forbidden?.length ? { forbidden } : {}),
  };
  const next = updateLeg(lib, raceId, legId, (l) => ({ ...l, review }));
  return setRaceStatus(next, raceId, 'luonnos');
}

export function clearLegReview(lib: Library, raceId: string, legId: string): Library {
  return setRaceStatus(
    updateLeg(lib, raceId, legId, ({ review: _r, ...l }) => l),
    raceId,
    'luonnos',
  );
}

export function setLegGroup(lib: Library, raceId: string, legId: string, group: string | null): Library {
  return updateLeg(lib, raceId, legId, ({ group: _g, ...l }) => (group ? { ...l, group } : l));
}

/** Lisää tarkistettuun osuuteen lasketut tiedot. Kisan hyväksyntä säilyy, ja sillä välin muuttunut tulkinta ohitetaan. */
export function setLegDerived(lib: Library, raceId: string, legId: string, reviewedAt: string, data: Pick<LegReview, 'nearby' | 'climbs'>): Library {
  return updateLeg(lib, raceId, legId, (l) => (l.review?.reviewedAt === reviewedAt ? { ...l, review: { ...l.review, ...data } } : l));
}

/** Kisan voi hyväksyä, kun kaikki sen osuudet on tarkistettu. */
export const canApprove = (race: TrainingRace) => race.legs.length > 0 && race.legs.every((l) => !!l.review);

export function setRaceStatus(lib: Library, raceId: string, status: RaceStatus): Library {
  return {
    ...lib,
    races: lib.races.map((r) => (r.id !== raceId || r.status === status || (status === 'hyvaksytty' && !canApprove(r)) ? r : { ...r, status })),
  };
}

/** Kisan seuraava tarkistamaton osuus annetun osuuden jälkeen (kiertäen alkuun). */
export function nextUnreviewed(race: TrainingRace, afterLegId?: string): TrainingLeg | null {
  const i = race.legs.findIndex((l) => l.id === afterLegId);
  const order = [...race.legs.slice(i + 1), ...race.legs.slice(0, Math.max(0, i + 1))];
  return order.find((l) => !l.review && l.id !== afterLegId) ?? null;
}
