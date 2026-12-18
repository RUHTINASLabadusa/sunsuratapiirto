import { expandForkings } from '../recognize/course';
import { parseWorldFile } from '../geo/worldfile';
import { parseCalibrationJson } from '../geo/calibrationJson';
import { guessCrs } from '../geo/crs';
import { classify, splitName } from '../import/classify';
import { newId } from '../model/project';
import { parseTracks, type GpsTrack } from '../recognize/course';
import type { TrainingLeg, TrainingRace } from './library';

/**
 * Lukee latausskillin tekemän kisakansion: kisa.json ja jokaisesta osuudesta
 * <id>_kartta.(jpg|png), <id>_kartta.(jgw|pgw), <id>_kalibrointi.json ja (valinnainen) <id>_reitit.json.
 * Ilman kisa.json-tiedostoa osuudet kootaan kalibrointi-jsoneista, joissa on osuusnumero.
 */

export interface RaceFolderResult {
  race: TrainingRace;
  /** Karttakuvat osuuden tunnisteen mukaan. */
  images: Record<string, File>;
  /** Juoksijoiden GPS-reitit osuuden tunnisteen mukaan (<id>_reitit.json). */
  tracks: Record<string, GpsTrack[]>;
  /** Huomiot, jotka näytetään tuonnissa (esim. puuttuva kohdistus). */
  warnings: string[];
}

interface KisaJson {
  eventGroup?: string;
  site?: string;
  legs?: { id: string; series?: string; leg?: number }[];
}

interface LegJson {
  race?: string;
  eventGroup?: string;
  eventId?: string;
  series?: string;
  leg?: number;
  date?: string;
  site?: string;
  width?: number;
  height?: number;
  forkings?: number[][] | null;
  branches?: string[][] | null;
}

const fileName = (f: File) => f.name.split(/[\\/]/).pop() ?? f.name;

async function readJson<T>(f: File | undefined): Promise<T | null> {
  if (!f) return null;
  try {
    return JSON.parse(await f.text()) as T;
  } catch {
    return null;
  }
}

/** Vuosi kisan nimestä tai päivämäärästä ("13.06.2026"). */
export function yearOf(...texts: (string | undefined)[]): number | null {
  for (const t of texts) {
    const m = t?.match(/(19|20)\d{2}/);
    if (m) return Number(m[0]);
  }
  return null;
}

const isNumList = (v: unknown): v is number[][] => Array.isArray(v) && v.every((x) => Array.isArray(x) && x.every((n) => typeof n === 'number'));
const isStrList = (v: unknown): v is string[][] => Array.isArray(v) && v.every((x) => Array.isArray(x) && x.every((s) => typeof s === 'string'));

export async function readRaceFolder(files: File[], measure?: (f: File) => Promise<{ width: number; height: number }>): Promise<RaceFolderResult> {
  const byName = new Map(files.map((f) => [fileName(f).toLowerCase(), f]));
  const kisa = await readJson<KisaJson>(byName.get('kisa.json'));
  const warnings: string[] = [];

  // Osuuksien tunnisteet: kisa.jsonista tai kalibrointi-jsoneista, joissa on osuusnumero.
  let ids: string[] = kisa?.legs?.map((l) => l.id) ?? [];
  const legJsons = new Map<string, LegJson>();
  if (ids.length === 0) {
    for (const f of files) {
      const n = fileName(f);
      if (!/_kalibrointi\.json$/i.test(n)) continue;
      const j = await readJson<LegJson>(f);
      if (j && typeof j.leg === 'number') {
        const id = n.replace(/_kalibrointi\.json$/i, '');
        ids.push(id);
        legJsons.set(id, j);
      }
    }
  }
  ids = [...new Set(ids)];
  if (ids.length === 0) throw new Error('Kansiosta ei löytynyt kisa.json-tiedostoa eikä osuuksien kalibrointitiedostoja. Lataa kisa latausskillillä ("lataa kisan radat").');

  const legs: TrainingLeg[] = [];
  const images: Record<string, File> = {};
  const tracks: Record<string, GpsTrack[]> = {};
  for (const id of ids) {
    const lower = id.toLowerCase();
    const image = files.find((f) => classify(f).role === 'image' && splitName(fileName(f)).base.toLowerCase() === `${lower}_kartta`);
    if (!image) {
      warnings.push(`Osuuden ${id} karttakuva puuttuu, joten osuus ohitetaan.`);
      continue;
    }
    const world = files.find((f) => classify(f).role === 'world' && splitName(fileName(f)).base.toLowerCase() === `${lower}_kartta`);
    const jsonFile = byName.get(`${lower}_kalibrointi.json`);
    const j = legJsons.get(id) ?? (await readJson<LegJson>(jsonFile)) ?? {};
    const fromKisa = kisa?.legs?.find((l) => l.id === id);
    let width = j.width;
    let height = j.height;
    if ((!width || !height) && measure) ({ width, height } = await measure(image));
    if (!width || !height) {
      warnings.push(`Osuuden ${id} kartan kokoa ei tiedetä, joten osuus ohitetaan.`);
      continue;
    }

    let georef: TrainingLeg['georef'] = null;
    if (world) {
      const affine = parseWorldFile(await world.text());
      if (affine) georef = { affine, crs: guessCrs([affine.c, affine.f]), source: fileName(world) };
    }
    if (!georef && jsonFile) {
      const cal = parseCalibrationJson(await jsonFile.text(), width, height);
      if (cal) georef = { affine: cal.affine, crs: cal.crs, source: `${fileName(jsonFile)} (${cal.kind})` };
    }
    if (!georef) warnings.push(`Osuudella ${id} ei ole kohdistusta, joten metrit ja korkeusmalli eivät ole käytössä.`);

    const legTracks = parseTracks(await readJson<unknown>(byName.get(`${lower}_reitit.json`)));
    if (legTracks.length) tracks[id] = legTracks;

    const leg = j.leg ?? fromKisa?.leg ?? Number(id.match(/(\d+)$/)?.[1] ?? 0);
    const series = j.series ?? fromKisa?.series ?? (id.replace(/-?\d+$/, '') || 'Kisa');
    legs.push({
      id,
      series: series.charAt(0).toUpperCase() + series.slice(1),
      leg,
      eventId: j.eventId,
      raceName: j.race,
      mapFile: fileName(image),
      width,
      height,
      georef,
      forkings: isNumList(j.forkings) ? expandForkings(j.forkings) : null,
      branches: isStrList(j.branches) ? j.branches : null,
      ...(legTracks.length ? { tracks: legTracks.length } : {}),
    });
    images[id] = image;
  }
  if (legs.length === 0) throw new Error('Kansiosta ei löytynyt yhtään osuutta karttakuvineen.');
  legs.sort((a, b) => a.series.localeCompare(b.series, 'fi') || a.leg - b.leg);

  const first = legJsons.values().next().value as LegJson | undefined;
  const anyJson = first ?? (await readJson<LegJson>(byName.get(`${legs[0].id.toLowerCase()}_kalibrointi.json`))) ?? {};
  const name = kisa?.eventGroup ?? anyJson.eventGroup ?? anyJson.race ?? 'Nimetön kisa';
  const race: TrainingRace = {
    id: newId('k'),
    name,
    year: yearOf(name, anyJson.date),
    site: kisa?.site ?? anyJson.site ?? 'tiedostot',
    importedAt: new Date().toISOString(),
    status: 'luonnos',
    legs,
  };
  return { race, images, tracks, warnings };
}
