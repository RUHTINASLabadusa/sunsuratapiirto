import JSZip from 'jszip';
import type { LoadedMap } from '../import/loadMap';
import type { ProjectData } from '../model/project';

/** Projektitiedoston (.sunsu) sisältö: radat, reitit, merkinnät ja kartan tiedot. Itse karttakuva on zipissä omana tiedostonaan. */
export interface ProjectFileJson {
  format: 'sunsu-ratapiirto';
  version: 1;
  savedAt: string;
  projectName: string;
  map: {
    name: string;
    file: string;
    width: number;
    height: number;
    georef: LoadedMap['georef'];
    mapScale?: number;
    pdf?: LoadedMap['pdf'];
  };
  view: { rotation: number; mapOpacity: number };
  project: ProjectData;
}

export interface SaveInput {
  projectName: string;
  map: LoadedMap;
  project: ProjectData;
  rotation: number;
  mapOpacity: number;
}

export interface OpenedProject {
  projectName: string;
  map: LoadedMap;
  project: ProjectData;
  rotation: number;
  mapOpacity: number;
}

export const PROJECT_EXT = '.sunsu';

const EXT_BY_TYPE: Record<string, string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif' };
const TYPE_BY_EXT: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif' };

/** Projektin JSON-osa. */
export function projectJson(input: SaveInput, mapFile: string, now = new Date()): ProjectFileJson {
  const { map } = input;
  return {
    format: 'sunsu-ratapiirto',
    version: 1,
    savedAt: now.toISOString(),
    projectName: input.projectName,
    map: { name: map.name, file: mapFile, width: map.width, height: map.height, georef: map.georef, mapScale: map.mapScale, pdf: map.pdf },
    view: { rotation: input.rotation, mapOpacity: input.mapOpacity },
    project: input.project,
  };
}

/** Kartan kuvatiedosto muistista (blob-osoitteesta). */
export async function mapBlob(map: LoadedMap): Promise<Blob> {
  const res = await fetch(map.url);
  return res.blob();
}

export function mapFileName(blob: Blob): string {
  return `kartta.${EXT_BY_TYPE[blob.type] ?? 'png'}`;
}

/** Tekee .sunsu-tiedoston (zip). Karttakuva tallennetaan sellaisenaan, joten laatu ei heikkene. */
export async function buildProjectFile(input: SaveInput, image?: Blob): Promise<Blob> {
  const img = image ?? (await mapBlob(input.map));
  const name = mapFileName(img);
  const zip = new JSZip();
  zip.file('projekti.json', JSON.stringify(projectJson(input, name), null, 1));
  // Kuva on jo pakattu, joten sitä ei pakata uudelleen (nopeampi tallennus).
  zip.file(name, img, { compression: 'STORE' });
  return zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/zip' });
}

/** Tarkistaa JSON-osan ja palauttaa sen. */
export function checkProjectJson(data: unknown): ProjectFileJson {
  const j = data as ProjectFileJson;
  if (!j || j.format !== 'sunsu-ratapiirto') throw new Error('Tiedosto ei ole SunSu Ratapiirto -projekti.');
  if (j.version > 1) throw new Error('Projekti on tallennettu uudemmalla versiolla. Päivitä sovellus.');
  if (!j.map?.file || !j.project) throw new Error('Projektitiedosto on puutteellinen.');
  return j;
}

/** Avaa .sunsu-tiedoston. */
export async function readProjectFile(file: Blob): Promise<OpenedProject> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(file);
  } catch {
    throw new Error('Tiedostoa ei voi avata. Se ei ole SunSu Ratapiirto -projekti.');
  }
  const jsonFile = zip.file('projekti.json');
  if (!jsonFile) throw new Error('Tiedosto ei ole SunSu Ratapiirto -projekti.');
  const j = checkProjectJson(JSON.parse(await jsonFile.async('string')));
  const imgFile = zip.file(j.map.file);
  if (!imgFile) throw new Error('Projektista puuttuu karttakuva.');
  const ext = j.map.file.split('.').pop()?.toLowerCase() ?? 'png';
  const bytes = await imgFile.async('arraybuffer');
  const image = new Blob([bytes], { type: TYPE_BY_EXT[ext] ?? 'image/png' });
  return fromJson(j, image);
}

/** Rakentaa avatun projektin JSON-osasta ja kuvasta. */
export function fromJson(j: ProjectFileJson, image: Blob): OpenedProject {
  const map: LoadedMap = {
    name: j.map.name,
    url: URL.createObjectURL(image),
    width: j.map.width,
    height: j.map.height,
    bytes: image.size,
    georef: j.map.georef,
    mapScale: j.map.mapScale,
    pdf: j.map.pdf,
  };
  return {
    projectName: j.projectName,
    map,
    project: j.project,
    rotation: j.view?.rotation ?? 0,
    mapOpacity: j.view?.mapOpacity ?? 0.85,
  };
}

/** Projektin nimi tiedostonimestä. */
export const nameFromFile = (fileName: string) => fileName.replace(/\.sunsu$/i, '');

export const isProjectFile = (f: File) => f.name.toLowerCase().endsWith(PROJECT_EXT);
