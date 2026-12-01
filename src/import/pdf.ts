import { fitAffine } from '../geo/affine';
import type { Georef } from '../geo/georef';
import { metersPerPixel } from '../geo/georef';
import { findGeoViewports, mainViewport, scaleFromResolution, viewportUserPairs } from '../geo/geopdf';

export const PDF_DPI_OPTIONS = [150, 200, 300, 400] as const;
export const DEFAULT_PDF_DPI = 300;
/** Selaimen canvasin turvallinen yläraja (noin 120 Mpx). */
const MAX_PIXELS = 120_000_000;

export interface PdfInfo {
  pageCount: number;
  /** Sivun koko pisteinä (1/72 tuumaa). */
  widthPt: number;
  heightPt: number;
}

export interface RenderedPdf {
  image: Blob;
  width: number;
  height: number;
  dpi: number;
  pageCount: number;
  georef: Georef | null;
  mapScale?: number;
}

let pdfjsPromise: Promise<typeof import('pdfjs-dist')> | null = null;
/** pdf.js ladataan vasta, kun PDF avataan, jotta sovelluksen käynnistys pysyy nopeana. */
function pdfjs() {
  if (!pdfjsPromise) {
    pdfjsPromise = Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]).then(([lib, worker]) => {
      lib.GlobalWorkerOptions.workerSrc = worker.default;
      return lib;
    });
  }
  return pdfjsPromise;
}

/** Kuvan koko pikseleinä annetulla tarkkuudella. */
export function pdfPixelSize(info: Pick<PdfInfo, 'widthPt' | 'heightPt'>, dpi: number): { width: number; height: number } {
  return { width: Math.round((info.widthPt * dpi) / 72), height: Math.round((info.heightPt * dpi) / 72) };
}

/** Renderöi PDF:n sivun karttakuvaksi (PNG) ja lukee GeoPDF-kohdistuksen, jos sellainen on. */
export async function renderPdf(file: Blob, opts: { dpi: number; page?: number }): Promise<RenderedPdf> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const lib = await pdfjs();
  // pdf.js siirtää puskurin workerille, joten sille annetaan kopio; alkuperäisestä luetaan kohdistus.
  const task = lib.getDocument({ data: bytes.slice() });
  const doc = await task.promise;
  try {
    const pageNo = Math.min(Math.max(1, opts.page ?? 1), doc.numPages);
    const page = await doc.getPage(pageNo);
    const base = page.getViewport({ scale: 1 });
    let dpi = opts.dpi;
    const px = (base.width * base.height * dpi * dpi) / (72 * 72);
    if (px > MAX_PIXELS) dpi = Math.floor(72 * Math.sqrt(MAX_PIXELS / (base.width * base.height)));
    const viewport = page.getViewport({ scale: dpi / 72 });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width);
    canvas.height = Math.round(viewport.height);
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Kuvaa ei voitu luoda. Kokeile pienempää tarkkuutta.');
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    await page.render({ canvas, canvasContext: ctx, viewport }).promise;
    const image = await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Kuvaa ei voitu tallentaa. Kokeile pienempää tarkkuutta.'))), 'image/png'),
    );

    let georef: Georef | null = null;
    let mapScale: number | undefined;
    // GeoPDF: näkymät ovat tiedoston sivusanakirjoissa sivujärjestyksessä; monisivuisessa valitaan sivun mukainen.
    const vps = findGeoViewports(bytes);
    const vp = vps.length === doc.numPages ? mainViewport([vps[pageNo - 1]]) : mainViewport(vps);
    if (vp) {
      const pairs = viewportUserPairs(vp).map(({ user, world }) => {
        const [x, y] = viewport.convertToViewportPoint(user[0], user[1]);
        return { pixel: [x, y] as [number, number], world };
      });
      const affine = fitAffine(pairs);
      if (affine) {
        georef = { affine, crs: 'EPSG:4326', source: 'GeoPDF' };
        mapScale = scaleFromResolution(metersPerPixel(georef, canvas.width, canvas.height), dpi);
      }
    }
    // Vapautetaan canvasin muisti heti.
    canvas.width = 0;
    canvas.height = 0;
    return { image, width: Math.round(viewport.width), height: Math.round(viewport.height), dpi, pageCount: doc.numPages, georef, mapScale };
  } finally {
    await task.destroy();
  }
}
