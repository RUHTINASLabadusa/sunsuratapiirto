import JSZip from 'jszip';
import type { GpsTrack } from '../recognize/course';
import { parseTracks } from '../recognize/course';
import { parseTerrain, type TerrainFeature } from '../model/terrain';
import { checkLibrary, emptyLibrary, normalizeLibrary, type Library } from './library';

/**
 * Profiilikirjasto selaimen tietokannassa (IndexedDB): kirjaston JSON ja osuuksien karttakuvat.
 * Kirjaston voi viedä .sunsuprofiili-tiedostoksi (zip: kirjasto.json + kartat) ja tuoda takaisin,
 * esimerkiksi Drive-kansion kautta toiselle koneelle.
 */
const DB = 'sunsu-profiilit';
const META = 'meta';
const IMAGES = 'images';
/** Osuuksien GPS-reitit (versio 2): hajontojen kokoaminen tunnistuksessa. */
const TRACKS = 'tracks';
/** Osuuksien maastokohteet (versio 3): tunnistetaan kerran per kartta. */
const TERRAIN = 'terrain';
export const LIBRARY_EXT = '.sunsuprofiili';

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB ei ole käytettävissä'));
      return;
    }
    const req = indexedDB.open(DB, 3);
    req.onupgradeneeded = () => {
      const db = req.result;
      for (const s of [META, IMAGES, TRACKS, TERRAIN]) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s);
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const t = db.transaction(store, mode);
    const req = fn(t.objectStore(store));
    t.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

export const imageKey = (raceId: string, legId: string) => `${raceId}/${legId}`;

export async function loadLibrary(): Promise<Library> {
  try {
    const lib = await tx<Library>(META, 'readonly', (s) => s.get('library'));
    return lib ? normalizeLibrary(lib) : emptyLibrary();
  } catch {
    return emptyLibrary();
  }
}

export async function saveLibrary(lib: Library): Promise<void> {
  await tx(META, 'readwrite', (s) => {
    s.put(lib, 'library');
  });
}

export async function saveLegImages(raceId: string, images: Record<string, Blob>): Promise<void> {
  await tx(IMAGES, 'readwrite', (s) => {
    for (const [legId, blob] of Object.entries(images)) s.put(blob, imageKey(raceId, legId));
  });
}

export async function loadLegImage(raceId: string, legId: string): Promise<Blob | null> {
  return (await tx<Blob>(IMAGES, 'readonly', (s) => s.get(imageKey(raceId, legId)))) ?? null;
}

export async function saveLegTracks(raceId: string, tracks: Record<string, GpsTrack[]>): Promise<void> {
  await tx(TRACKS, 'readwrite', (s) => {
    for (const [legId, t] of Object.entries(tracks)) s.put(t, imageKey(raceId, legId));
  });
}

export async function loadLegTracks(raceId: string, legId: string): Promise<GpsTrack[] | null> {
  try {
    return (await tx<GpsTrack[]>(TRACKS, 'readonly', (s) => s.get(imageKey(raceId, legId)))) ?? null;
  } catch {
    return null;
  }
}

export async function saveLegTerrain(raceId: string, legId: string, terrain: TerrainFeature[]): Promise<void> {
  await tx(TERRAIN, 'readwrite', (s) => {
    s.put(terrain, imageKey(raceId, legId));
  });
}

export async function loadLegTerrain(raceId: string, legId: string): Promise<TerrainFeature[] | null> {
  try {
    return (await tx<TerrainFeature[]>(TERRAIN, 'readonly', (s) => s.get(imageKey(raceId, legId)))) ?? null;
  } catch {
    return null;
  }
}

/** Poistaa karttakuvat, reitit ja maastokohteet kisoilta, joita kirjastossa ei enää ole. */
export async function pruneImages(lib: Library): Promise<void> {
  const keep = new Set(lib.races.flatMap((r) => r.legs.map((l) => imageKey(r.id, l.id))));
  for (const store of [IMAGES, TRACKS, TERRAIN]) {
    const keys = (await tx<IDBValidKey[]>(store, 'readonly', (s) => s.getAllKeys())) ?? [];
    const drop = keys.filter((k) => !keep.has(String(k)));
    if (drop.length) await tx(store, 'readwrite', (s) => drop.forEach((k) => s.delete(k)));
  }
}

/** Tekee .sunsuprofiili-tiedoston. getImage antaa osuuden karttakuvan (puuttuva jätetään pois), getTracks reitit ja getTerrain maastokohteet. */
export async function buildLibraryFile(
  lib: Library,
  getImage: (raceId: string, legId: string) => Promise<Blob | null>,
  getTracks: (raceId: string, legId: string) => Promise<GpsTrack[] | null> = async () => null,
  getTerrain: (raceId: string, legId: string) => Promise<TerrainFeature[] | null> = async () => null,
): Promise<Blob> {
  const zip = new JSZip();
  zip.file('kirjasto.json', JSON.stringify(lib, null, 1));
  for (const r of lib.races)
    for (const l of r.legs) {
      const img = await getImage(r.id, l.id);
      if (img) zip.file(`kartat/${r.id}/${l.mapFile}`, img, { compression: 'STORE' });
      const t = await getTracks(r.id, l.id);
      if (t?.length) zip.file(`reitit/${r.id}/${l.id}.json`, JSON.stringify(t));
      const k = await getTerrain(r.id, l.id);
      if (k?.length) zip.file(`kohteet/${r.id}/${l.id}.json`, JSON.stringify(k));
    }
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/zip' });
}

const TYPE_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

/** Avaa .sunsuprofiili-tiedoston: kirjasto, karttakuvat, reitit ja maastokohteet avaimella raceId/legId. */
export async function readLibraryFile(file: Blob): Promise<{ library: Library; images: Record<string, Blob>; tracks: Record<string, GpsTrack[]>; terrain: Record<string, TerrainFeature[]> }> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error('Tiedosto ei ole SunSu-profiilikirjasto.');
  }
  const json = zip.file('kirjasto.json');
  if (!json) throw new Error('Tiedosto ei ole SunSu-profiilikirjasto.');
  const library = checkLibrary(JSON.parse(await json.async('string')));
  const images: Record<string, Blob> = {};
  const tracks: Record<string, GpsTrack[]> = {};
  const terrain: Record<string, TerrainFeature[]> = {};
  for (const r of library.races)
    for (const l of r.legs) {
      const tf = zip.file(`reitit/${r.id}/${l.id}.json`);
      if (tf) {
        const t = parseTracks(JSON.parse(await tf.async('string')));
        if (t.length) tracks[imageKey(r.id, l.id)] = t;
      }
      const kf = zip.file(`kohteet/${r.id}/${l.id}.json`);
      if (kf) terrain[imageKey(r.id, l.id)] = parseTerrain(JSON.parse(await kf.async('string')));
      const f = zip.file(`kartat/${r.id}/${l.mapFile}`);
      if (!f) continue;
      const ext = l.mapFile.split('.').pop()?.toLowerCase() ?? 'png';
      images[imageKey(r.id, l.id)] = new Blob([await f.async('arraybuffer')], { type: TYPE_BY_EXT[ext] ?? 'image/png' });
    }
  return { library, images, tracks, terrain };
}

/** Yhdistää tuodun kirjaston nykyiseen: samat profiilit (id) yhdistetään, kisat lisätään. */
export function mergeLibraries(a: Library, b: Library): Library {
  const races = [...a.races, ...b.races.filter((r) => !a.races.some((x) => x.id === r.id))];
  const profiles = a.profiles.map((p) => {
    const q = b.profiles.find((x) => x.id === p.id);
    return q ? { ...p, raceIds: [...new Set([...p.raceIds, ...q.raceIds])] } : p;
  });
  for (const q of b.profiles) if (!profiles.some((p) => p.id === q.id)) profiles.push(q);
  return normalizeLibrary({ ...a, profiles, races });
}
