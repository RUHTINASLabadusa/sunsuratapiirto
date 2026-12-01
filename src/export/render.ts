import type OlMap from 'ol/Map';
import type { CropRect, ExportOptions } from './options';
import { jpegToPdf, pdfPageSize } from './pdf';

export interface LegendItem {
  name: string;
  meta: string | null;
  color: string;
}

/** Odottaa, että kartta on piirretty valmiiksi (tai korkeintaan ms millisekuntia). */
function rendered(m: OlMap, ms = 10000): Promise<void> {
  return new Promise((resolve) => {
    const t = window.setTimeout(resolve, ms);
    m.once('rendercomplete', () => {
      window.clearTimeout(t);
      resolve();
    });
    m.render();
  });
}

/** Kokoaa karttatasojen canvasit yhdeksi kuvaksi (OpenLayersin vientiesimerkin mukaan). */
function compose(m: OlMap, width: number, height: number, dpr: number, background: string | null): HTMLCanvasElement {
  const out = document.createElement('canvas');
  out.width = width;
  out.height = height;
  const ctx = out.getContext('2d')!;
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, width, height);
  }
  const canvases = (m.getViewport() as HTMLElement).querySelectorAll<HTMLCanvasElement>('.ol-layer canvas, canvas.ol-layer');
  canvases.forEach((canvas) => {
    if (canvas.width === 0) return;
    const parent = canvas.parentElement as HTMLElement | null;
    const opacity = parent?.style.opacity || canvas.style.opacity || '';
    ctx.globalAlpha = opacity === '' ? 1 : Number(opacity);
    // Ratapainatuksen multiply-tila (CSS mix-blend-mode) myös vietävään kuvaan.
    ctx.globalCompositeOperation = parent?.style.mixBlendMode === 'multiply' ? 'multiply' : 'source-over';
    const tr = canvas.style.transform;
    const match = tr && tr.match(/^matrix\(([^(]*)\)$/);
    const matrix = match
      ? match[1].split(',').map(Number)
      : [parseFloat(canvas.style.width) / canvas.width, 0, 0, parseFloat(canvas.style.height) / canvas.height, 0, 0];
    // Canvasin pikselit → CSS-pikselit → vietävän kuvan pikselit.
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.transform(matrix[0], matrix[1], matrix[2], matrix[3], matrix[4], matrix[5]);
    ctx.drawImage(canvas, 0, 0);
  });
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-over';
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  return out;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Reitinvalintojen tietolaatikot vasempaan alakulmaan samassa mittakaavassa kuin näytöllä. */
export function drawLegend(ctx: CanvasRenderingContext2D, items: LegendItem[], height: number, k: number) {
  const pad = 16 * k;
  const gap = 6 * k;
  let y = height - pad;
  for (const it of [...items].reverse()) {
    ctx.font = `700 ${15 * k}px Poppins, sans-serif`;
    const nameW = ctx.measureText(it.name).width;
    ctx.font = `500 ${13 * k}px Poppins, sans-serif`;
    const metaW = it.meta ? ctx.measureText(it.meta).width : 0;
    const w = Math.max(nameW, metaW) + 24 * k;
    const h = (it.meta ? 44 : 30) * k;
    y -= h;
    ctx.save();
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 14 * k;
    ctx.shadowOffsetY = 4 * k;
    ctx.fillStyle = it.color;
    roundRect(ctx, pad, y, w, h, 8 * k);
    ctx.fill();
    ctx.restore();
    ctx.fillStyle = '#FFFFFF';
    ctx.textBaseline = 'alphabetic';
    ctx.font = `700 ${15 * k}px Poppins, sans-serif`;
    ctx.fillText(it.name, pad + 12 * k, y + 22 * k);
    if (it.meta) {
      ctx.font = `500 ${13 * k}px Poppins, sans-serif`;
      ctx.globalAlpha = 0.95;
      ctx.fillText(it.meta, pad + 12 * k, y + 38 * k);
      ctx.globalAlpha = 1;
    }
    y -= gap;
  }
}

const toBlob = (c: HTMLCanvasElement, type: string, quality?: number) =>
  new Promise<Blob>((resolve, reject) => c.toBlob((b) => (b ? resolve(b) : reject(new Error('Kuvan muodostus epäonnistui'))), type, quality));

/**
 * Piirtää rajauskehyksen alueen annettuun kokoon. Kartta piirretään hetkeksi isoon
 * piilotettuun kokoon, jotta viivat ja tekstit ovat terävät, ja näkymä palautetaan lopuksi.
 */
export async function renderExport(
  m: OlMap,
  crop: CropRect,
  size: { width: number; height: number },
  opts: ExportOptions,
  legend: LegendItem[],
): Promise<Blob> {
  const view = m.getView();
  const el = m.getTargetElement() as HTMLElement;
  const dpr = window.devicePixelRatio || 1;
  const saved = { center: view.getCenter(), resolution: view.getResolution()!, style: el.getAttribute('style') ?? '' };
  const center = m.getCoordinateFromPixel([crop.x + crop.w / 2, crop.y + crop.h / 2]);
  const cssW = size.width / dpr;
  const cssH = size.height / dpr;
  try {
    el.style.inset = 'auto';
    el.style.left = '0px';
    el.style.top = '0px';
    el.style.width = `${cssW}px`;
    el.style.height = `${cssH}px`;
    m.updateSize();
    view.setCenter(center);
    view.setResolution(saved.resolution * (crop.w / cssW));
    await rendered(m);
    const transparent = opts.content.transparent && opts.format === 'png';
    const bg = transparent ? null : '#FFFFFF';
    const canvas = compose(m, size.width, size.height, dpr, bg);
    if (opts.content.routes && opts.content.infoBoxes && legend.length) {
      drawLegend(canvas.getContext('2d')!, legend, size.height, size.width / crop.w);
    }
    if (opts.format === 'png') return await toBlob(canvas, 'image/png');
    const jpeg = await toBlob(canvas, 'image/jpeg', 0.92);
    if (opts.format === 'jpg') return jpeg;
    const page = pdfPageSize(opts.aspect === 'A4', size.width, size.height);
    const pdf = jpegToPdf(new Uint8Array(await jpeg.arrayBuffer()), size.width, size.height, page.w, page.h);
    return new Blob([pdf], { type: 'application/pdf' });
  } finally {
    el.setAttribute('style', saved.style);
    m.updateSize();
    view.setCenter(saved.center);
    view.setResolution(saved.resolution);
  }
}

/** Tallentaa tiedoston selaimen latauksena. */
export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** Tiedostonimi projektin nimestä ilman kiellettyjä merkkejä. */
export function exportFileName(projectName: string, format: string): string {
  const base = projectName.replace(/[\\/:*?"<>|]+/g, '').trim() || 'kartta';
  return `${base}.${format}`;
}
