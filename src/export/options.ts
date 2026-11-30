/** Kuvaviennin asetukset. */
export type Aspect = '16:9' | '9:16' | '1:1' | '4:3' | 'A4' | 'free';
export type ExportFormat = 'png' | 'jpg' | 'pdf';

export interface ExportContent {
  map: boolean;
  transparent: boolean;
  courses: boolean;
  routes: boolean;
  infoBoxes: boolean;
  markups: boolean;
}

export interface ExportOptions {
  aspect: Aspect;
  /** Pidemmän sivun pituus pikseleinä. */
  longSide: number;
  format: ExportFormat;
  content: ExportContent;
}

/** Rajauskehys kartta-alueen CSS-pikseleinä. */
export interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const ASPECTS: { id: Aspect; label: string }[] = [
  { id: '16:9', label: '16:9' },
  { id: '9:16', label: '9:16' },
  { id: '1:1', label: '1:1' },
  { id: '4:3', label: '4:3' },
  { id: 'A4', label: 'A4' },
  { id: 'free', label: 'Vapaa' },
];

export const DEFAULT_EXPORT: ExportOptions = {
  aspect: '16:9',
  longSide: 3840,
  format: 'png',
  content: { map: true, transparent: false, courses: true, routes: true, infoBoxes: true, markups: true },
};

/** A4:n sivusuhde (297 × 210 mm), vaakasuunnassa. */
const A4 = 297 / 210;

/** Leveys/korkeus-suhde. Vapaassa rajauksessa käytetään kehyksen omaa suhdetta. */
export function aspectRatio(aspect: Aspect, crop?: CropRect | null): number {
  switch (aspect) {
    case '16:9':
      return 16 / 9;
    case '9:16':
      return 9 / 16;
    case '1:1':
      return 1;
    case '4:3':
      return 4 / 3;
    case 'A4':
      // A4 seuraa kehyksen suuntaa: vaaka tai pysty.
      return crop && crop.h > crop.w ? 1 / A4 : A4;
    case 'free':
      return crop && crop.h > 0 ? crop.w / crop.h : 16 / 9;
  }
}

/** Resoluutiovaihtoehdot: tavalliset näyttö- ja videokoot tai A4:n tulostustarkkuudet. */
export function resolutionOptions(aspect: Aspect): { longSide: number; label: string }[] {
  if (aspect === 'A4') {
    return [
      { longSide: 1754, label: '150 dpi' },
      { longSide: 3508, label: '300 dpi' },
      { longSide: 7016, label: '600 dpi' },
    ];
  }
  return [
    { longSide: 1280, label: 'HD' },
    { longSide: 1920, label: 'Full HD' },
    { longSide: 2560, label: 'QHD' },
    { longSide: 3840, label: '4K' },
    { longSide: 5120, label: '5K' },
    { longSide: 7680, label: '8K' },
  ];
}

/** Lähin tarjolla oleva resoluutio, kun kuvasuhde vaihtuu. */
export function nearestLongSide(aspect: Aspect, longSide: number): number {
  const opts = resolutionOptions(aspect);
  return opts.reduce((best, o) => (Math.abs(o.longSide - longSide) < Math.abs(best.longSide - longSide) ? o : best), opts[0]).longSide;
}

/** Vietävän kuvan koko pikseleinä. */
export function outputSize(opts: ExportOptions, crop?: CropRect | null): { width: number; height: number } {
  const r = aspectRatio(opts.aspect, crop);
  if (r >= 1) return { width: opts.longSide, height: Math.max(1, Math.round(opts.longSide / r)) };
  return { width: Math.max(1, Math.round(opts.longSide * r)), height: opts.longSide };
}

/** Suurin kehys, joka mahtuu alueeseen (marginaalin kanssa) annetulla sivusuhteella, keskitettynä. */
export function fitCrop(areaW: number, areaH: number, ratio: number, margin = 48): CropRect {
  const w0 = Math.max(40, areaW - 2 * margin);
  const h0 = Math.max(40, areaH - 2 * margin);
  let w = w0;
  let h = w / ratio;
  if (h > h0) {
    h = h0;
    w = h * ratio;
  }
  return { x: (areaW - w) / 2, y: (areaH - h) / 2, w, h };
}

/**
 * Kehyksen muutos vedettäessä. handle = 'move' tai kulma ('nw', 'ne', 'sw', 'se').
 * Lukitulla sivusuhteella kulmaveto säilyttää suhteen ja vastakkainen kulma pysyy paikallaan.
 */
export function dragCrop(start: CropRect, handle: 'move' | 'nw' | 'ne' | 'sw' | 'se', dx: number, dy: number, ratio: number | null, area: { w: number; h: number }): CropRect {
  if (handle === 'move') {
    const x = Math.min(Math.max(start.x + dx, -start.w + 40), area.w - 40);
    const y = Math.min(Math.max(start.y + dy, -start.h + 40), area.h - 40);
    return { ...start, x, y };
  }
  const left = handle === 'nw' || handle === 'sw';
  const top = handle === 'nw' || handle === 'ne';
  // Kiinteä vastakkainen kulma.
  const ax = left ? start.x + start.w : start.x;
  const ay = top ? start.y + start.h : start.y;
  let w = Math.max(40, (left ? -dx : dx) + start.w);
  let h = Math.max(40, (top ? -dy : dy) + start.h);
  if (ratio) {
    // Suurempi suhteellinen muutos ratkaisee.
    if (w / ratio > h) h = w / ratio;
    else w = h * ratio;
  }
  return { x: left ? ax - w : ax, y: top ? ay - h : ay, w, h };
}
