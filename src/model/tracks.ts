import type { Point } from '../geo/affine';
import { haversine } from '../geo/crs';
import { newId, type ProjectData } from './project';

/** GPX-reitin piste: [lon, lat, aika sekunteina reitin alusta tai null]. */
export type TrackPoint = [number, number, number | null];

export interface Track {
  id: string;
  name: string;
  color: string;
  /** 'color' = yksi väri, 'pace' = vauhdin mukaan vihreä → keltainen → punainen. */
  colorMode: 'color' | 'pace';
  /** Vihreän ja punaisen raja, sekuntia per kilometri. */
  paceFast: number;
  paceSlow: number;
  widthMm: number;
  opacity: number;
  visible: boolean;
  /** Reitin alkuaika (ISO), jos tiedossa. */
  startTime: string | null;
  points: TrackPoint[];
  /** Näytettävä osa: pisteindeksit (mukaan lukien). */
  start: number;
  end: number;
}

export const TRACK_COLORS = ['#3D5AFE', '#1FA9E8', '#EC058B', '#FF6E3E', '#00A17D', '#F63A64', '#00A14D', '#1A1A1A'];
export const PACE_FAST_DEFAULT = 5 * 60;
export const PACE_SLOW_DEFAULT = 12 * 60;
/** Vauhti lasketaan liukuvasta ikkunasta, jotta GPS-kohina ei värjää viivaa kirjavaksi. */
const PACE_WINDOW_S = 20;

export const tracksOf = (p: ProjectData): Track[] => p.tracks ?? [];

/** Lukee GPX-tiedoston reitit (jokainen trk on oma reittinsä; myös rte ja pelkät wpt-pisteet ohitetaan). */
export function parseGpx(xml: string, fallbackName: string): { name: string; startTime: string | null; points: TrackPoint[] }[] {
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new Error('GPX-tiedostoa ei voitu lukea.');
  const out: { name: string; startTime: string | null; points: TrackPoint[] }[] = [];
  const trks = Array.from(doc.getElementsByTagName('trk'));
  trks.forEach((trk, ti) => {
    const pts = Array.from(trk.getElementsByTagName('trkpt'));
    if (pts.length < 2) return;
    const times = pts.map((el) => {
      const t = el.getElementsByTagName('time')[0]?.textContent;
      const ms = t ? Date.parse(t) : NaN;
      return isNaN(ms) ? null : ms;
    });
    const t0 = times.find((t) => t !== null) ?? null;
    const points: TrackPoint[] = [];
    pts.forEach((el, i) => {
      const lat = Number(el.getAttribute('lat'));
      const lon = Number(el.getAttribute('lon'));
      if (!isFinite(lat) || !isFinite(lon)) return;
      const t = times[i];
      points.push([lon, lat, t !== null && t0 !== null ? Math.round((t - t0) / 100) / 10 : null]);
    });
    if (points.length < 2) return;
    const nameEl = Array.from(trk.children).find((c) => c.localName === 'name');
    const base = nameEl?.textContent?.trim();
    const name = trks.length > 1 ? `${fallbackName} ${ti + 1}` : fallbackName || base || 'GPX';
    out.push({ name: name || base || 'GPX', startTime: t0 !== null ? new Date(t0).toISOString() : null, points });
  });
  return out;
}

export function addTracks(p: ProjectData, parsed: { name: string; startTime: string | null; points: TrackPoint[] }[]): { project: ProjectData; ids: string[] } {
  const all = [...tracksOf(p)];
  const ids: string[] = [];
  for (const t of parsed) {
    const used = new Set(all.map((x) => x.color));
    const color = TRACK_COLORS.find((c) => !used.has(c)) ?? TRACK_COLORS[all.length % TRACK_COLORS.length];
    const track: Track = {
      id: newId('gpx'),
      name: t.name,
      color,
      colorMode: 'color',
      paceFast: PACE_FAST_DEFAULT,
      paceSlow: PACE_SLOW_DEFAULT,
      widthMm: 0.6,
      opacity: 0.9,
      visible: true,
      startTime: t.startTime,
      points: t.points,
      start: 0,
      end: t.points.length - 1,
    };
    all.push(track);
    ids.push(track.id);
  }
  return { project: { ...p, tracks: all }, ids };
}

export function updateTrack(p: ProjectData, id: string, patch: Partial<Track>): ProjectData {
  return { ...p, tracks: tracksOf(p).map((t) => (t.id === id ? { ...t, ...patch } : t)) };
}

export function removeTrack(p: ProjectData, id: string): ProjectData {
  return { ...p, tracks: tracksOf(p).filter((t) => t.id !== id) };
}

/** Asettaa rajauksen toisen pään; päät eivät voi mennä ristiin. */
export function setTrackEnd(p: ProjectData, id: string, which: 'start' | 'end', index: number): ProjectData {
  const t = tracksOf(p).find((x) => x.id === id);
  if (!t) return p;
  const last = t.points.length - 1;
  const i = Math.max(0, Math.min(last, Math.round(index)));
  if (which === 'start') return updateTrack(p, id, { start: Math.min(i, t.end - 1) });
  return updateTrack(p, id, { end: Math.max(i, t.start + 1) });
}

const dist = (a: TrackPoint, b: TrackPoint) => haversine([a[0], a[1]], [b[0], b[1]]);

/** Rajatun osan pituus (m), kesto (s) ja keskivauhti (s/km). */
export function trackStats(t: Track): { meters: number; seconds: number | null; pace: number | null } {
  let meters = 0;
  for (let i = t.start + 1; i <= t.end; i++) meters += dist(t.points[i - 1], t.points[i]);
  const a = t.points[t.start][2];
  const b = t.points[t.end][2];
  const seconds = a !== null && b !== null ? b - a : null;
  const pace = seconds !== null && meters > 0 ? seconds / (meters / 1000) : null;
  return { meters, seconds, pace };
}

/**
 * Vauhti jokaisessa pisteessä (s/km), laskettuna ±PACE_WINDOW_S/2 sekunnin ikkunasta.
 * Ilman aikaleimoja palauttaa null.
 */
export function paceSeries(points: TrackPoint[]): (number | null)[] | null {
  if (points.some((p) => p[2] === null)) return null;
  const cum: number[] = [0];
  for (let i = 1; i < points.length; i++) cum.push(cum[i - 1] + dist(points[i - 1], points[i]));
  const out: (number | null)[] = [];
  let lo = 0;
  let hi = 0;
  const half = PACE_WINDOW_S / 2;
  for (let i = 0; i < points.length; i++) {
    const t = points[i][2]!;
    while (points[lo][2]! < t - half) lo++;
    while (hi < points.length - 1 && points[hi + 1][2]! <= t + half) hi++;
    // Harvaan tallennetussa reitissä ikkunaan ei välttämättä osu muita pisteitä: käytetään naapureita.
    const a = lo === hi ? Math.max(0, i - 1) : lo;
    const b = lo === hi ? Math.min(points.length - 1, i + 1) : hi;
    const dt = points[b][2]! - points[a][2]!;
    const dm = cum[b] - cum[a];
    out.push(dt > 0 && dm > 0.5 ? dt / (dm / 1000) : null);
  }
  return out;
}

const PACE_STOPS: [number, [number, number, number]][] = [
  [0, [0x00, 0xa1, 0x4d]],
  [0.5, [0xff, 0xc4, 0x00]],
  [1, [0xf6, 0x3a, 0x64]],
];

/** Vauhdin väri: 0 = nopea (vihreä), 0,5 = keltainen, 1 = hidas (punainen). */
export function paceColor(f: number): string {
  const x = Math.max(0, Math.min(1, f));
  const i = x <= 0.5 ? 0 : 1;
  const [a, ca] = PACE_STOPS[i];
  const [b, cb] = PACE_STOPS[i + 1];
  const k = (x - a) / (b - a);
  const c = ca.map((v, j) => Math.round(v + (cb[j] - v) * k));
  return `#${c.map((v) => v.toString(16).padStart(2, '0')).join('')}`.toUpperCase();
}

/** Montako värisävyä vauhtiväritys käyttää; peräkkäiset saman sävyn pisteet yhdistetään yhdeksi viivaksi. */
export const PACE_BUCKETS = 24;

/** Pilkkoo rajatun osan saman värisiksi pätkiksi. */
export function paceRuns(t: Track, series: (number | null)[]): { from: number; to: number; bucket: number }[] {
  const runs: { from: number; to: number; bucket: number }[] = [];
  const span = Math.max(1, t.paceSlow - t.paceFast);
  let prev = 0;
  for (let i = t.start; i < t.end; i++) {
    const p = series[i] ?? series[i + 1];
    const bucket = p === null || p === undefined ? prev : Math.round(((p - t.paceFast) / span) * (PACE_BUCKETS - 1));
    const b = Math.max(0, Math.min(PACE_BUCKETS - 1, bucket));
    prev = b;
    const last = runs[runs.length - 1];
    if (last && last.bucket === b) last.to = i + 1;
    else runs.push({ from: i, to: i + 1, bucket: b });
  }
  return runs;
}

/** Lähin reitin piste kuvapikseleinä annettuun pisteeseen; palauttaa indeksin ja etäisyyden. */
export function nearestTrackIndex(px: Point[], p: Point, from = 0, to = px.length - 1): { index: number; dist: number } {
  let best = from;
  let bd = Infinity;
  for (let i = from; i <= to; i++) {
    const d = (px[i][0] - p[0]) ** 2 + (px[i][1] - p[1]) ** 2;
    if (d < bd) {
      bd = d;
      best = i;
    }
  }
  return { index: best, dist: Math.sqrt(bd) };
}

/** "m:ss" tai "h:mm:ss". */
export function formatDuration(s: number): string {
  const total = Math.round(s);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(sec)}` : `${m}:${pad(sec)}`;
}

/** Vauhti muodossa "6:05 min/km". */
export function formatPace(sPerKm: number): string {
  const total = Math.round(sPerKm);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')} min/km`;
}
