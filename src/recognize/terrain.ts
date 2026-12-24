import type { Point } from '../geo/affine';
import type { TerrainType } from '../model/terrain';
import { isDarkPurple, isPurple, isPurpleOnWater, type RgbaImage } from './overprint';

/**
 * Maastokohteiden paikallinen tunnistus karttakuvasta (versio 3, vaihe 4).
 *
 * 1. Pikselit luokitellaan ISOM-väreihin (musta, ruskea, sininen, vihreä, keltainen, harmaa).
 * 2. Kunkin värin yhtenäiset kuviot mitataan, ja koko sekä muoto kertovat merkin. Koot ovat ISOM-millimetreinä.
 * 3. Rastin kohde päätellään rastiympyrän keskeltä: lähin merkki, suljettu käyrä, viiva tai kuvion reuna.
 *
 * mm = pikseleitä ISOM-millimetriä kohden. ISOM-merkkien mitat on annettu 1:15 000 -kartalle, ja 1:10 000 -kartassa
 * ne suurennetaan 150 %:iin, joten yksi ISOM-millimetri on metsäkartalla aina 15 metriä maastossa.
 */
export const ISOM_METERS_PER_MM = 15;
/** Tätä pienemmällä tarkkuudella pistemerkit ovat vain pari pikseliä, eikä niitä voi erottaa. */
export const MIN_PX_PER_MM = 6;

export interface FoundTerrain {
  type: TerrainType;
  pos: Point;
  conf: number;
}

export const enum Ink {
  Other,
  White,
  Black,
  Brown,
  Blue,
  Green,
  Yellow,
  Grey,
  Purple,
}

/** Kartan painoväri pikselin väristä. Pehmennyksen reunasävyt jäävät luokkaan Other. */
export function inkOf(r: number, g: number, b: number): Ink {
  if (isPurple(r, g, b) || isDarkPurple(r, g, b) || isPurpleOnWater(r, g, b)) return Ink.Purple;
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  if (min > 238) return Ink.White;
  // Tummansininen on pohjoisviiva, ei musta.
  if (max < 110) return b > 65 && b - r > 30 ? Ink.Other : Ink.Black;
  if (b - r > 60 && b > 150) return Ink.Blue;
  if (g - r > 12 && g - b > 8) return Ink.Green;
  if (r - b > 75 && r - g > 32 && g < 172 && g - b > 15) return Ink.Brown;
  if (r > 225 && g > 170 && r - b > 45) return Ink.Yellow;
  if (max - min < 14 && max > 150 && max < 228) return Ink.Grey;
  return Ink.Other;
}

export function inkMap(img: RgbaImage): Uint8Array {
  const n = img.width * img.height;
  const out = new Uint8Array(n);
  for (let i = 0, k = 0; i < n; i++, k += 4) out[i] = inkOf(img.data[k], img.data[k + 1], img.data[k + 2]);
  return out;
}

/** Yhtenäinen kuvio ja sen mitat pikseleinä. */
interface Blob {
  px: Int32Array;
  area: number;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  c: Point;
  /** Pituus ja leveys momenteista (tasapaksulla palkilla todelliset mitat) ja pituusakselin suunta. */
  len: number;
  wid: number;
  dir: Point;
}

function measure(px: Int32Array, w: number): Blob {
  let sx = 0, sy = 0, x0 = Infinity, y0 = Infinity, x1 = -1, y1 = -1;
  for (const i of px) {
    const x = i % w, y = (i / w) | 0;
    sx += x;
    sy += y;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (y < y0) y0 = y;
    if (y > y1) y1 = y;
  }
  const n = px.length, cx = sx / n, cy = sy / n;
  let xx = 0, yy = 0, xy = 0;
  for (const i of px) {
    const dx = (i % w) - cx, dy = ((i / w) | 0) - cy;
    xx += dx * dx;
    yy += dy * dy;
    xy += dx * dy;
  }
  xx = xx / n + 1 / 12;
  yy = yy / n + 1 / 12;
  xy /= n;
  const t = (xx + yy) / 2, d = Math.hypot((xx - yy) / 2, xy);
  const ang = 0.5 * Math.atan2(2 * xy, xx - yy);
  return { px, area: n, x0, y0, x1, y1, c: [cx, cy], len: Math.sqrt(12 * (t + d)), wid: Math.sqrt(12 * Math.max(0, t - d)), dir: [Math.cos(ang), Math.sin(ang)] };
}

/** Yhtenäiset kuviot, joissa test(i) on tosi. Yli maxArea-kokoiset (esim. valkoinen tausta) jätetään pois. */
function blobs(w: number, h: number, test: (i: number) => boolean, opts: { minArea: number; maxArea?: number; diagonal?: boolean }): Blob[] {
  const seen = new Uint8Array(w * h);
  const out: Blob[] = [];
  const stack: number[] = [];
  const maxArea = opts.maxArea ?? Infinity;
  for (let s = 0; s < seen.length; s++) {
    if (seen[s] || !test(s)) continue;
    seen[s] = 1;
    stack.push(s);
    const px: number[] = [];
    let area = 0;
    while (stack.length) {
      const i = stack.pop()!;
      area++;
      if (area <= maxArea) px.push(i);
      const x = i % w, y = (i / w) | 0;
      for (let dy = -1; dy <= 1; dy++)
        for (let dx = -1; dx <= 1; dx++) {
          if ((!dx && !dy) || (!opts.diagonal && dx && dy)) continue;
          const nx = x + dx, ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
          const j = ny * w + nx;
          if (seen[j] || !test(j)) continue;
          seen[j] = 1;
          stack.push(j);
        }
    }
    if (area >= opts.minArea && area <= maxArea) out.push(measure(Int32Array.from(px), w));
  }
  return out;
}

/** Kuvion paksuin kohta: suurin etäisyys reunaan (pikseleinä) ja sen paikka. */
function thickest(b: Blob, w: number): { r: number; at: Point } {
  const bw = b.x1 - b.x0 + 3, bh = b.y1 - b.y0 + 3;
  const d = new Float32Array(bw * bh);
  for (const i of b.px) d[(((i / w) | 0) - b.y0 + 1) * bw + (i % w) - b.x0 + 1] = 1e6;
  const D = Math.SQRT2;
  for (let i = bw; i < d.length; i++) if (d[i]) d[i] = Math.min(d[i], d[i - 1] + 1, d[i - bw] + 1, d[i - bw - 1] + D, d[i - bw + 1] + D);
  let r = 0, at = 0;
  for (let i = d.length - bw - 1; i >= 0; i--) {
    if (!d[i]) continue;
    d[i] = Math.min(d[i], d[i + 1] + 1, d[i + bw] + 1, d[i + bw + 1] + D, d[i + bw - 1] + D);
    if (d[i] > r) {
      r = d[i];
      at = i;
    }
  }
  return { r: r - 0.5, at: [(at % bw) + b.x0 - 1, ((at / bw) | 0) + b.y0 - 1] };
}

/** Onko kuvio täysi ympyrä: pyöreä, umpinainen ja ilman ulokkeita. */
function isDisc(b: Blob): boolean {
  const bw = b.x1 - b.x0 + 1, bh = b.y1 - b.y0 + 1;
  const fill = b.area / (bw * bh);
  // Muutaman pikselin pisteessä pikselöinti vaihtelee täytettä neliöstä lähes vinoneliöön.
  const small = Math.max(bw, bh) <= 9;
  return Math.max(bw, bh) <= Math.min(bw, bh) * 1.3 + 1 && fill > (small ? 0.56 : 0.66) && (small || fill < 0.93);
}

const diameter = (b: Blob) => Math.sqrt((4 * b.area) / Math.PI);
const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

interface Analysis {
  w: number;
  h: number;
  mm: number;
  ink: Uint8Array;
  found: FoundTerrain[];
  /** Jyrkänteet pikseleineen: rasti on usein jyrkänteen päässä tai juurella, ei sen keskellä. */
  cliffs: { b: Blob; conf: number }[];
  /** Suljetut käyrät: sisäalue. */
  loops: { b: Blob; type: TerrainType }[];
  /** Mustat viivat (polut, tiet, aidat) ja siniset viivat maskina. */
  line: Uint8Array;
  stream: Uint8Array;
  marsh: Uint8Array;
}

function analyse(img: RgbaImage, mm: number): Analysis {
  const { width: w, height: h } = img;
  const ink = inkMap(img);
  const found: FoundTerrain[] = [];
  const add = (type: TerrainType, pos: Point, conf: number) => found.push({ type, pos, conf });
  const line = new Uint8Array(w * h);
  const stream = new Uint8Array(w * h);
  const mm2 = mm * mm;
  const cliffs: Analysis['cliffs'] = [];

  // --- Musta: kivet, kiviryhmät, jyrkänteet, rakennukset, polut.
  const bars: { b: Blob; t: number }[] = [];
  const dots: Blob[] = [];
  for (const b of blobs(w, h, (i) => ink[i] === Ink.Black, { minArea: Math.max(3, 0.015 * mm2), diagonal: true })) {
    const d = diameter(b) / mm;
    const size = Math.max(b.x1 - b.x0, b.y1 - b.y0) / mm;
    if (isDisc(b) && d < 0.95) {
      if (d < 0.27) dots.push(b);
      else add(d < 0.54 ? 'kivi' : 'iso-kivi', b.c, d < 0.34 ? 0.85 : 0.95);
      continue;
    }
    const t = (2 * thickest(b, w).r) / mm;
    const fill = b.area / ((b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1));
    const aspect = b.len / Math.max(1, b.wid);
    const solid = b.area / (b.len * b.wid);
    if (size > 0.45 && size < 1.25 && aspect < 1.5 && isCross(b, w)) {
      add('rakenne', b.c, 0.85);
      continue;
    }
    if (size > 0.4 && size < 1.25 && aspect < 2.4 && t > 0.2 && fill < 0.8 && solid > 0.62 && taper(b, w) > 0.22) {
      add('kiviryhma', b.c, 0.7);
      continue;
    }
    if (t > 0.5 && solid > 0.75 && size > 0.5) {
      add('rakennus', b.c, 0.7);
      continue;
    }
    bars.push({ b, t });
  }
  const dashes = findDashes(bars.map((x) => x.b), mm);
  bars.forEach(({ b, t }, k) => {
    const size = Math.max(b.x1 - b.x0, b.y1 - b.y0) / mm;
    const bar = t >= 0.16 && size >= 0.4 && size <= 7 && b.area / (size * mm2) >= 0.15;
    if (bar && !dashes.has(k)) {
      const conf = t >= 0.27 ? 0.85 : 0.75;
      cliffs.push({ b, conf });
      add('jyrkanne', nearestPixel(b, b.c, w), conf);
      return;
    }
    if (size > 0.45) for (const i of b.px) line[i] = 1;
    // Polun lyhyt pala ja peräkkäiset pienet jyrkänteet näyttävät samalta. Rasti on kuitenkin harvoin
    // keskellä suoraa polkua, joten pala kelpaa rastin kohteeksi epävarmana jyrkänteenä.
    if (bar && size <= 1.6) cliffs.push({ b, conf: 0.55 });
  });
  // Pienten pisteiden tihentymä on kivikko, jono kasvillisuusraja.
  for (const g of cluster(dots, 0.75 * mm)) {
    if (g.length < 4) continue;
    const m = measure(Int32Array.from(g.map((b) => Math.round(b.c[1]) * w + Math.round(b.c[0]))), w);
    if (m.wid > 0.6 * mm && m.len < 8 * mm) add('kivikko', m.c, 0.6);
  }

  // --- Ruskea: pienet kumpareet, painanteet ja suljetut käyrät.
  const knolls = new Set<number>();
  const bows: { b: Blob; type: TerrainType }[] = [];
  for (const b of blobs(w, h, (i) => ink[i] === Ink.Brown, { minArea: 0.05 * mm2, maxArea: 1.2 * mm2, diagonal: true })) {
    const d = diameter(b) / mm;
    const bw = (b.x1 - b.x0 + 1) / mm, bh = (b.y1 - b.y0 + 1) / mm;
    const long = Math.max(bw, bh), short = Math.min(bw, bh);
    const round = isDisc(b) && d > 0.3 && d < 0.8 && b.len < 1.35 * b.wid;
    const oval = b.area / (b.len * b.wid) > 0.68 && b.wid / mm > 0.27 && b.wid / mm < 0.65 && b.len / mm > 0.5 && b.len / mm < 1.3;
    if (round || oval) {
      add(round ? 'pieni-kumpare' : 'pitka-kumpare', b.c, round ? 0.95 : 0.85);
      for (const i of b.px) knolls.add(i);
    } else if (long > 0.45 && long < 1.15 && short > 0.28 && thickest(b, w).r * 2 < 0.32 * mm && !enclosesHole(b, w)) {
      // Avoin U tai V: kaarevan viivan painopiste ei ole viivalla.
      if (dist(nearestPixel(b, b.c, w), b.c) > 0.1 * mm) bows.push({ b, type: short / long > 0.75 ? 'kuoppa' : 'painanne' });
    }
  }
  const loops = findLoops(ink, w, h, mm, knolls);
  for (const l of loops) add(l.type, l.b.c, l.type === 'kumpare' ? 0.8 : 0.6);
  // Kaari, joka on osa katkonaista suljettua käyrää, ei ole kuoppa.
  const loopsNear = grid(loops.map((l) => l.b), 5 * mm);
  for (const { b, type } of bows) if (!loopsNear(b.c).some((l) => holds(l, b.c, 0.35 * mm))) add(type, b.c, 0.5);

  // --- Sininen: suo, lammet, purot.
  const marsh = new Uint8Array(w * h);
  for (const b of blobs(w, h, (i) => ink[i] === Ink.Blue, { minArea: 0.02 * mm2, diagonal: true })) {
    if (b.y1 - b.y0 + 1 <= 0.26 * mm + 1 && b.x1 - b.x0 + 1 >= 0.35 * mm) {
      for (const i of b.px) marsh[i] = 1;
      continue;
    }
    const size = Math.max(b.x1 - b.x0, b.y1 - b.y0) / mm;
    const t = (2 * thickest(b, w).r) / mm;
    if (t > 0.45 && b.area > 0.3 * mm2) {
      if (b.area < 40 * mm2) add('lampi', b.c, 0.85);
    } else if (size > 0.45 && size < 1.1 && b.wid > 0.35 * mm && b.wid > 0.45 * b.len) add('vesikuoppa', b.c, 0.55);
    else if (size >= 0.45) for (const i of b.px) stream[i] = 1;
  }
  fillStripes(marsh, w, h, Math.round(0.55 * mm));
  for (const b of blobs(w, h, (i) => marsh[i] === 1, { minArea: 0.5 * mm2, maxArea: 10 * mm2 })) add('suo', b.c, 0.7);

  // --- Pienet pintakuviot: avokallio, aukea, tiheikkö. Käyrät, kivet ja puupisteet pilkkovat pinnat,
  // joten kuviot haetaan karkeasta ruudukosta.
  const patches: [Ink, TerrainType, number, number][] = [
    [Ink.Grey, 'avokallio', 0.35, 0.75],
    [Ink.Yellow, 'aukea', 0.4, 0.65],
    [Ink.Green, 'tiheikko', 0.6, 0.5],
  ];
  const q = Math.max(1, Math.round(0.22 * mm));
  const gw = Math.floor(w / q), gh = Math.floor(h / q);
  const cellArea = (q * q) / mm2;
  for (const [c, type, min, conf] of patches) {
    const cells = new Uint8Array(gw * gh);
    for (let y = 0; y < gh; y++)
      for (let x = 0; x < gw; x++) {
        let n = 0;
        for (let dy = 0; dy < q; dy++) for (let dx = 0; dx < q; dx++) if (ink[(y * q + dy) * w + x * q + dx] === c) n++;
        cells[y * gw + x] = n >= 0.45 * q * q ? 1 : 0;
      }
    for (const b of blobs(gw, gh, (i) => cells[i] === 1, { minArea: min / cellArea, maxArea: 10 / cellArea, diagonal: true })) {
      if ((2 * thickest(b, gw).r * q) / mm < 0.4) continue;
      const p = nearestPixel(b, b.c, gw);
      add(type, [(p[0] + 0.5) * q, (p[1] + 0.5) * q], conf);
    }
  }
  return { w, h, mm, ink, found, cliffs, loops, line, stream, marsh };
}

/** Onko piste kuvion rajauslaatikossa (marginaalin m verran väljennettynä). */
const holds = (b: Blob, p: Point, m = 0) => p[0] > b.x0 - m && p[0] < b.x1 + m && p[1] > b.y0 - m && p[1] < b.y1 + m;

/** Risti (X tai +): neljä haaraa keskipisteestä, keskikohta musta. */
function isCross(b: Blob, w: number): boolean {
  const set = new Set(b.px);
  const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
  const has = (x: number, y: number) => set.has(Math.round(y) * w + Math.round(x));
  if (!has(cx, cy)) return false;
  const r = Math.min(b.x1 - b.x0, b.y1 - b.y0) * 0.36;
  let runs = 0, on = 0;
  let prev = has(cx + r, cy);
  for (let k = 1; k <= 48; k++) {
    const a = (k / 48) * 2 * Math.PI;
    const v = has(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    if (v && !prev) runs++;
    if (v) on++;
    prev = v;
  }
  return runs === 4 && on < 30;
}

/** Kapeneeko kuvio pituussuunnassa: tasapaksulla palkilla 0, kolmiolla noin 0,57 (vinous). */
function taper(b: Blob, w: number): number {
  let m2 = 0, m3 = 0;
  for (const i of b.px) {
    const u = ((i % w) - b.c[0]) * b.dir[0] + (((i / w) | 0) - b.c[1]) * b.dir[1];
    m2 += u * u;
    m3 += u * u * u;
  }
  m2 /= b.area;
  return m2 > 0 ? Math.abs(m3 / b.area) / m2 ** 1.5 : 0;
}

function nearestPixel(b: Blob, p: Point, w: number): Point {
  let best: Point = b.c, bd = Infinity;
  for (const i of b.px) {
    const q: Point = [i % w, (i / w) | 0];
    const d = dist(q, p);
    if (d < bd) {
      bd = d;
      best = q;
    }
  }
  return best;
}

/** Onko kuvion sisällä reikä (suljettu viiva). */
function enclosesHole(b: Blob, w: number): boolean {
  const bw = b.x1 - b.x0 + 3, bh = b.y1 - b.y0 + 3;
  const g = new Uint8Array(bw * bh);
  for (const i of b.px) g[(((i / w) | 0) - b.y0 + 1) * bw + (i % w) - b.x0 + 1] = 1;
  const stack = [0];
  g[0] = 2;
  let outside = 1;
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % bw;
    for (const j of [x > 0 ? i - 1 : -1, x < bw - 1 ? i + 1 : -1, i - bw, i + bw]) {
      if (j < 0 || j >= g.length || g[j]) continue;
      g[j] = 2;
      outside++;
      stack.push(j);
    }
  }
  return outside + b.area < g.length;
}

/** Kuviot ruudukossa: palauttaa pisteen lähellä (enintään noin ruudun päässä) olevat kuviot. */
function grid(bs: Blob[], cell: number): (p: Point) => Blob[] {
  const g = new Map<string, Blob[]>();
  const key = (x: number, y: number) => `${Math.floor(x / cell)},${Math.floor(y / cell)}`;
  for (const b of bs) {
    const k = key(...b.c), list = g.get(k);
    if (list) list.push(b);
    else g.set(k, [b]);
  }
  return (p) => [-1, 0, 1].flatMap((dx) => [-1, 0, 1].flatMap((dy) => g.get(key(p[0] + dx * cell, p[1] + dy * cell)) ?? []));
}

/** Naapuruuksista yhtenäiset ryhmät. */
function groups(bs: Blob[], next: (b: Blob) => Iterable<Blob>): Blob[][] {
  const seen = new Set<Blob>();
  const out: Blob[][] = [];
  for (const s of bs) {
    if (seen.has(s)) continue;
    seen.add(s);
    const g = [s];
    for (let k = 0; k < g.length; k++)
      for (const o of next(g[k]))
        if (!seen.has(o)) {
          seen.add(o);
          g.push(o);
        }
    out.push(g);
  }
  return out;
}

/** Ryhmittelee kuviot, joiden keskipisteet ovat enintään d:n päässä toisistaan. */
function cluster(bs: Blob[], d: number): Blob[][] {
  const near = grid(bs, d);
  return groups(bs, (b) => near(b.c).filter((o) => dist(o.c, b.c) <= d));
}

/** Katkoviivojen palat (polut): vähintään kolme suoraa, samanlaista palaa peräkkäin samassa linjassa. */
function findDashes(bs: Blob[], mm: number): Set<number> {
  const index = new Map(bs.map((b, i) => [b, i]));
  const cand = bs.filter((b) => b.len > 0.5 * mm && b.len < 4 * mm && b.wid < 0.45 * b.len);
  const near = grid(cand, 5 * mm);
  const ends = (b: Blob) => [-1, 1].map((s): Point => [b.c[0] + (s * b.dir[0] * b.len) / 2, b.c[1] + (s * b.dir[1] * b.len) / 2]);
  const linked = (b: Blob, o: Blob) => {
    if (o === b || Math.abs(o.dir[0] * b.dir[0] + o.dir[1] * b.dir[1]) < 0.8) return false;
    if (Math.max(o.len, b.len) > 1.8 * Math.min(o.len, b.len)) return false;
    return ends(b).some((e, k) =>
      ends(o).some((f) => {
        const gap = dist(e, f);
        const along = ((f[0] - e[0]) * b.dir[0] + (f[1] - e[1]) * b.dir[1]) * (k ? 1 : -1);
        return gap <= 0.75 * mm && along >= 0.75 * gap;
      }),
    );
  };
  const out = new Set<number>();
  for (const g of groups(cand, (b) => near(b.c).filter((o) => linked(b, o) || linked(o, b)))) if (g.length >= 3) for (const b of g) out.add(index.get(b)!);
  return out;
}

/**
 * Suljetut käyrät: ruskean viivan rajaamat pienet alueet. Sisin rengas on huippu (tai painanteen pohja).
 * Apukäyrät ovat katkoviivaa, joten toisella kierroksella viivaa levennetään niin, että katkot umpeutuvat.
 */
function findLoops(ink: Uint8Array, w: number, h: number, mm: number, knolls: Set<number>): { b: Blob; type: TerrainType }[] {
  const inside: Blob[] = [];
  for (const [mask, min] of [[ink, 0.07], [widen(ink, w, h, 0.13 * mm), 0.12]] as const) {
    const wall = (i: number) => mask[i] === Ink.Brown || mask[i] === Ink.Black;
    const found = blobs(w, h, (i) => !wall(i), { minArea: min * mm * mm, maxArea: 14 * mm * mm }).filter((b) => {
      if (b.x0 === 0 || b.y0 === 0 || b.x1 === w - 1 || b.y1 === h - 1) return false;
      let brown = 0, all = 0;
      for (const i of b.px)
        for (const j of [i - 1, i + 1, i - w, i + w])
          if (wall(j)) {
            all++;
            if (mask[j] === Ink.Brown) brown++;
          }
      return brown >= 0.65 * all && b.area > 0.3 * (b.x1 - b.x0 + 1) * (b.y1 - b.y0 + 1);
    });
    const known = grid(inside, 5 * mm);
    inside.push(...found.filter((b) => !known(b.c).some((o) => holds(b, o.c))));
  }
  const near = grid(inside, 5 * mm);
  return inside
    .filter((b) => !near(b.c).some((o) => o !== b && o.area < b.area && holds(b, o.c)))
    .map((b) => ({ b, type: b.area < 6 * mm * mm && hasInnerTick(b, ink, w, mm, knolls) ? ('painanne' as const) : ('kumpare' as const) }));
}

/** Leventää ruskeaa viivaa säteen r verran (ei mustan päälle). */
function widen(ink: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = ink.slice();
  const R = Math.floor(r);
  const off: number[] = [];
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) if (Math.hypot(dx, dy) <= r) off.push(dy * w + dx);
  for (let y = R; y < h - R; y++)
    for (let x = R; x < w - R; x++) {
      const i = y * w + x;
      if (ink[i] === Ink.Brown) for (const o of off) if (ink[i + o] !== Ink.Black) out[i + o] = Ink.Brown;
    }
  return out;
}

/** Painanteen käyrässä on sisäänpäin osoittava rinneviiva: ruskea kiila, jonka molemmin puolin on sisäaluetta. */
function hasInnerTick(b: Blob, ink: Uint8Array, w: number, mm: number, knolls: Set<number>): boolean {
  const set = new Set(b.px);
  const reach = Math.max(2, Math.round(0.22 * mm));
  let n = 0;
  for (let y = b.y0; y <= b.y1; y++)
    for (let x = b.x0; x <= b.x1; x++) {
      const i = y * w + x;
      if (ink[i] !== Ink.Brown || knolls.has(i)) continue;
      const both = (dx: number, dy: number) => {
        let a = false, c = false;
        for (let k = 1; k <= reach; k++) {
          a ||= set.has(i + k * (dx + dy * w));
          c ||= set.has(i - k * (dx + dy * w));
        }
        return a && c;
      };
      if (both(1, 0) || both(0, 1) || both(1, 1) || both(1, -1)) n++;
    }
  // Rinneviiva on noin 0,14 × 0,4 mm.
  return n >= 0.025 * mm * mm && n <= 0.12 * mm * mm;
}

/** Suon vaakaviivat yhtenäiseksi alueeksi: täytetään päällekkäisten viivojen välit. */
function fillStripes(m: Uint8Array, w: number, h: number, gap: number) {
  for (let x = 0; x < w; x++) {
    let last = -1;
    for (let y = 0; y < h; y++) {
      const i = y * w + x;
      if (!m[i]) continue;
      if (last >= 0 && y - last > 1 && y - last <= gap) for (let k = last + 1; k < y; k++) m[k * w + x] = 1;
      last = y;
    }
  }
}

/** Kaikki kartan maastokohteet. */
export function recognizeTerrain(img: RgbaImage, mm: number): FoundTerrain[] {
  return analyse(img, mm).found;
}

/** Ehdotus rastin kohteeksi pisteessä p, tai null, jos keskellä ei ole tunnistettavaa. */
export function suggestAt(img: RgbaImage, mm: number, p: Point): { type: TerrainType; conf: number } | null {
  const half = Math.ceil(5 * mm);
  const x0 = Math.max(0, Math.round(p[0]) - half), y0 = Math.max(0, Math.round(p[1]) - half);
  const x1 = Math.min(img.width, Math.round(p[0]) + half), y1 = Math.min(img.height, Math.round(p[1]) + half);
  if (x1 - x0 < mm || y1 - y0 < mm) return null;
  const w = x1 - x0, h = y1 - y0;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x1) * 4), y * w * 4);
  return decide(analyse({ width: w, height: h, data }, mm), [p[0] - x0, p[1] - y0]);
}

/** Pistemerkit, jotka ovat tarkasti ympyrän keskellä. */
const POINT_TYPES = new Set<TerrainType>(['kivi', 'iso-kivi', 'kiviryhma', 'pieni-kumpare', 'pitka-kumpare', 'painanne', 'kuoppa', 'vesikuoppa', 'rakenne', 'rakennus']);
const PATCH_TYPES = new Set<TerrainType>(['avokallio', 'aukea', 'tiheikko', 'suo', 'lampi', 'kivikko']);

function decide(a: Analysis, c: Point): { type: TerrainType; conf: number } | null {
  const { w, h, mm, ink } = a;
  const cands: { type: TerrainType; conf: number }[] = [];
  const add = (type: TerrainType, conf: number, d: number, reach: number) => {
    if (d <= reach) cands.push({ type, conf: conf * (1 - 0.6 * (d / reach) ** 2) });
  };
  for (const f of a.found) if (POINT_TYPES.has(f.type)) add(f.type, f.conf, dist(f.pos, c) / mm, 0.7);
  for (const { b, conf } of a.cliffs) add('jyrkanne', conf, dist(nearestPixel(b, c, w), c) / mm, 0.6);
  for (const { b, type } of a.loops) {
    const d = dist(b.c, c) / mm;
    if (b.px.includes(Math.round(c[1]) * w + Math.round(c[0]))) add(type, 0.85, d, 2.2);
    else add(type, 0.75, d, 0.8);
  }
  for (const f of a.found) if (PATCH_TYPES.has(f.type)) add(f.type, f.conf * 0.85, dist(f.pos, c) / mm, 0.8);

  // Viivat ja kuvioiden reunat keskipisteen lähellä.
  const near = (r: number, test: (i: number) => boolean) => {
    const R = Math.ceil(r * mm);
    let n = 0, all = 0, d = Infinity;
    for (let y = Math.max(0, Math.round(c[1]) - R); y <= Math.min(h - 1, Math.round(c[1]) + R); y++)
      for (let x = Math.max(0, Math.round(c[0]) - R); x <= Math.min(w - 1, Math.round(c[0]) + R); x++) {
        const q = Math.hypot(x - c[0], y - c[1]);
        if (q > r * mm) continue;
        all++;
        if (!test(y * w + x)) continue;
        n++;
        d = Math.min(d, q / mm);
      }
    return { frac: all ? n / all : 0, d };
  };
  const road = near(0.35, (i) => a.line[i] === 1);
  if (road.frac > 0) {
    const cross = ringRuns(a, c, 1.1) >= 3;
    add(cross ? 'risteys' : 'polku', cross ? 0.6 : 0.45, road.d, 0.35);
  }
  const water = near(0.35, (i) => a.stream[i] === 1);
  if (water.frac > 0) add('puro', 0.65, water.d, 0.35);
  const edge = (type: TerrainType, conf: number, test: (i: number) => boolean) => {
    const f = near(0.7, test).frac;
    if (f > 0.15 && f < 0.75) cands.push({ type, conf });
  };
  edge('suon-reuna', 0.5, (i) => a.marsh[i] === 1);
  edge('aukean-reuna', 0.45, (i) => ink[i] === Ink.Yellow);
  edge('tiheikon-reuna', 0.35, (i) => ink[i] === Ink.Green);
  const contour = near(0.6, (i) => ink[i] === Ink.Brown);
  if (contour.frac > 0.02) cands.push({ type: 'kayramuoto', conf: 0.4 });
  cands.sort((x, y) => y.conf - x.conf);
  return cands[0] ?? null;
}

/** Montako viivaa leikkaa ympyrän (säde mm): vähintään kolme on risteys. */
function ringRuns(a: Analysis, c: Point, r: number): number {
  let runs = 0, prev = false, first = false;
  const N = 120;
  for (let k = 0; k <= N; k++) {
    const t = (k / N) * 2 * Math.PI;
    const x = Math.round(c[0] + Math.cos(t) * r * a.mm), y = Math.round(c[1] + Math.sin(t) * r * a.mm);
    let v = false;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) v ||= a.line[(y + dy) * a.w + x + dx] === 1;
    if (k === 0) first = v;
    else if (v && !prev) runs++;
    prev = v;
  }
  return runs + (first && runs === 0 ? 1 : 0);
}
