import type { Georef } from '../geo/georef';
import { parseWorldFile } from '../geo/worldfile';
import { parseCalibrationJson } from '../geo/calibrationJson';
import { readKmz } from '../geo/kmz';
import { guessCrs } from '../geo/crs';
import { bestMatch, classify, splitName, type ClassifiedFile } from './classify';
import { DEFAULT_PDF_DPI, renderPdf } from './pdf';

export interface LoadedMap {
  name: string;
  url: string;
  width: number;
  height: number;
  bytes: number;
  georef: Georef | null;
  /** Kartan mittakaava, jos se saatiin kalibrointitiedostosta tai GeoPDF:stä. */
  mapScale?: number;
  /** PDF-kartan renderöintitiedot. */
  pdf?: { dpi: number; page: number; pageCount: number };
}

export interface LoadOptions {
  pdfDpi?: number;
  pdfPage?: number;
}

export interface ImportPlan {
  files: ClassifiedFile[];
  /** Tiedosto, josta kartta otetaan (kuva, KMZ tai PDF). */
  map?: ClassifiedFile;
  world?: ClassifiedFile;
  json?: ClassifiedFile;
  /** Tiedostot, joita ei käytetä, ja syy. */
  /** Ratatiedostot (Purple Pen, IOF XML), jotka tuodaan kartan kanssa. */
  courses: ClassifiedFile[];
  ignored: { file: ClassifiedFile; reason: string }[];
}

/** Päättää, mitä pudotetuista tiedostoista käytetään. Isoin kuva valitaan kartaksi. */
export function planImport(fileList: File[]): ImportPlan {
  const files = fileList.map(classify);
  const images = files.filter((f) => f.role === 'image').sort((a, b) => b.file.size - a.file.size);
  const kmz = files.find((f) => f.role === 'kmz');
  const pdf = files.filter((f) => f.role === 'pdf').sort((a, b) => b.file.size - a.file.size)[0];
  const map = images[0] ?? kmz ?? pdf;
  const plan: ImportPlan = { files, map, courses: files.filter((f) => f.role === 'courses'), ignored: [] };
  if (map && map.role === 'image') {
    plan.world = bestMatch(map.base, files.filter((f) => f.role === 'world'));
    plan.json = bestMatch(map.base, files.filter((f) => f.role === 'json'));
  }
  for (const f of files) {
    if (f === plan.map || f === plan.world || f === plan.json || plan.courses.includes(f)) continue;
    let reason = 'Tiedostomuotoa ei tunnisteta';
    if (f.role === 'later') reason = laterText(f.ext);
    else if (f.role === 'image' || f.role === 'kmz' || f.role === 'pdf') reason = 'Vain yksi kartta kerrallaan';
    else if (f.role === 'world' || f.role === 'json') reason = 'Kuuluu toiseen karttaan';
    plan.ignored.push({ file: f, reason });
  }
  return plan;
}

function laterText(ext: string): string {
  return (
    {
      ocd: 'OCAD-tiedostoja ei tueta',
      gpx: 'GPX-reitti tuodaan kartan tuonnin jälkeen (raahaa tiedosto kartalle tai GPX-työkalun painike)',
    }[ext] ?? 'Ei vielä tuettu'
  );
}

export type Measure = (blob: Blob) => Promise<{ width: number; height: number; url: string }>;

/** Selaimessa kuvan koko luetaan purkamalla kuva. */
export const measureImage: Measure = (blob) =>
  new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Kuvaa ei voitu avata'));
    };
    img.src = url;
  });

export async function loadMap(plan: ImportPlan, measure: Measure = measureImage, opts: LoadOptions = {}): Promise<LoadedMap> {
  const src = plan.map;
  if (!src) throw new Error('Valitse karttakuva (JPG, PNG), PDF- tai KMZ-tiedosto.');

  if (src.role === 'pdf') {
    let r;
    try {
      r = await renderPdf(src.file, { dpi: opts.pdfDpi ?? DEFAULT_PDF_DPI, page: opts.pdfPage ?? 1 });
    } catch (e) {
      throw new Error(e instanceof Error && /Kuva/.test(e.message) ? e.message : 'PDF-tiedostoa ei voitu avata.');
    }
    const m = await measure(r.image);
    return {
      name: niceName(src.file.name),
      url: m.url,
      width: m.width,
      height: m.height,
      bytes: r.image.size,
      georef: r.georef,
      mapScale: r.mapScale,
      pdf: { dpi: r.dpi, page: opts.pdfPage ?? 1, pageCount: r.pageCount },
    };
  }

  if (src.role === 'kmz') {
    const kmz = await readKmz(src.file);
    if (!kmz) throw new Error('KMZ-tiedostosta ei löytynyt karttakuvaa ja sijaintia.');
    const m = await measure(kmz.image);
    const affine = kmz.toAffine(m.width, m.height);
    return {
      name: src.base,
      url: m.url,
      width: m.width,
      height: m.height,
      bytes: kmz.image.size,
      georef: affine ? { affine, crs: 'EPSG:4326', source: 'KMZ' } : null,
    };
  }

  const m = await measure(src.file);
  let georef: Georef | null = null;
  let mapScale: number | undefined;
  if (plan.json) {
    const cal = parseCalibrationJson(await plan.json.file.text(), m.width, m.height);
    mapScale = cal?.mapScale;
  }
  if (plan.world) {
    const affine = parseWorldFile(await plan.world.file.text());
    if (affine) georef = { affine, crs: guessCrs([affine.c, affine.f]), source: plan.world.file.name };
  }
  if (!georef && plan.json) {
    const cal = parseCalibrationJson(await plan.json.file.text(), m.width, m.height);
    if (cal) georef = { affine: cal.affine, crs: cal.crs, source: `${plan.json.file.name} (${cal.kind})` };
  }
  return {
    name: niceName(src.file.name),
    url: m.url,
    width: m.width,
    height: m.height,
    bytes: src.file.size,
    georef,
    mapScale,
  };
}

/** "Turku-Rastit_Hirvensalo_kartta.png" → "Turku-Rastit Hirvensalo". */
export function niceName(fileName: string): string {
  const { base } = splitName(fileName);
  return base.replace(/_kartta$/i, '').replace(/_/g, ' ').trim() || base;
}
