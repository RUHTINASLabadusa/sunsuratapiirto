import type { Point } from '../geo/affine';

/**
 * Ratapainatuksen tunnistus karttakuvasta (versio 3, vaihe 2).
 * Toimii puhtaasti kuvadatalla, joten sama koodi toimii selaimessa ja testeissä.
 *
 * 1. Violetit pikselit erotellaan värin perusteella (IOF-violetti ja sen sävyt).
 * 2. Rastiympyrät haetaan rengasmallilla: kehällä violettia, sisällä ei.
 *    Säde päätellään kuvasta (yleisin ympyräkoko), ellei sitä anneta.
 * 3. Maali on ympyrä, jonka ympärillä on toinen ympyrä (säde 1,4-kertainen).
 * 4. Lähtö on kolmio (sivu 7 mm, eli ympäröivän ympyrän säde noin 1,62 × rastiympyrän säde).
 * 5. Rastivälit ovat suoria violetteja viivoja kahden kohteen välillä.
 * 6. Kielletyt alueet ovat violetin tiheitä alueita, jotka eivät ole ympyröitä eivätkä viivoja.
 */

export interface RgbaImage {
  width: number;
  height: number;
  data: Uint8ClampedArray | Uint8Array;
}

export interface Mask {
  width: number;
  height: number;
  bits: Uint8Array;
}

export interface FoundCircle {
  pos: Point;
  r: number;
  score: number;
}

export interface OverprintResult {
  /** Rastiympyrän säde kuvapikseleinä. */
  radius: number;
  controls: FoundCircle[];
  start: FoundCircle | null;
  finish: FoundCircle | null;
  /** Rastivälit kohteiden indekseinä listaan nodes. */
  legs: [number, number][];
  /** Kaikki kohteet: 0 = lähtö (jos löytyi), sitten rastit, viimeisenä maali (jos löytyi). */
  nodes: { pos: Point; kind: 'start' | 'control' | 'finish' }[];
  forbidden: Point[][];
  /**
   * Muut lähtö- ja maaliehdokkaat parhausjärjestyksessä. Kun juoksijoiden GPS-reitit tunnetaan, lähdöksi ja
   * maaliksi valitaan ehdokas, jonka kautta reitit kulkevat ensimmäisenä ja viimeisenä.
   */
  startAlternatives?: FoundCircle[];
  finishAlternatives?: FoundCircle[];
}

/** Onko väri ratapainatuksen violettia tai magentaa (myös multiply-sekoitettuna kartan päälle). */
export function isPurple(r: number, g: number, b: number): boolean {
  if (r - g < 40 || b - g < 25) return false;
  // Sävy vaihtelee IOF-violetista (166, 44, 145) Jukolan magentaan (225, 0, 125), joten sininen saa jäädä
  // punaista selvästi pienemmäksi, kunhan se on vihreää selvästi suurempi.
  if (b - r > 80 || r - b > 130) return false;
  // Hyvin vaaleat sävyt ovat kartan omia (esim. vaaleanpunainen alue) tai pehmennyksen reunoja.
  return g < 150 && r + b > 150;
}

/**
 * Multiply-sekoitettu violetti tummalla pohjalla (esim. asuinalueen oliivinvihreä): punainen kanava jää
 * selvästi vihreää suuremmaksi, sininen ei ole vihreää pienempi, ja väri on tumma.
 * Käytetään vain rastiväliviivojen tarkistukseen, koska yksittäisinä pikseleinä sävy on epävarma.
 */
export function isDarkPurple(r: number, g: number, b: number): boolean {
  return r - g >= 70 && g < 70 && b >= g && b < r;
}

/**
 * Multiply-sekoitettu violetti veden (sininen) päällä: lähes musta tummansininen, esim. (20, 20, 90).
 * Tällaista sävyä ei ole kartan omissa väreissä (vesi on vaaleansininen, rantaviiva musta).
 */
export function isPurpleOnWater(r: number, g: number, b: number): boolean {
  return b >= 70 && b - r >= 50 && g <= 40 && r <= 50;
}

/** Maski rastiväliviivoille: violetti sekä tumman pohjan päälle painettu violetti. */
export function legMask(img: RgbaImage, water = false): Mask {
  const { width, height, data } = img;
  const bits = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < bits.length; p++, i += 4) {
    if (data[i + 3] < 128) continue;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    if (isPurple(r, g, b) || isDarkPurple(r, g, b) || (water && isPurpleOnWater(r, g, b))) bits[p] = 1;
  }
  return { width, height, bits };
}

export function purpleMask(img: RgbaImage): Mask {
  const { width, height, data } = img;
  const bits = new Uint8Array(width * height);
  for (let i = 0, p = 0; p < bits.length; p++, i += 4) {
    if (data[i + 3] < 128) continue;
    if (isPurple(data[i], data[i + 1], data[i + 2])) bits[p] = 1;
  }
  return { width, height, bits };
}

/** Pienentää maskin kertoimella f (pikseli on päällä, jos jokin alkuperäisistä on). */
export function downscaleMask(m: Mask, f: number): Mask {
  if (f <= 1) return m;
  const w = Math.ceil(m.width / f), h = Math.ceil(m.height / f);
  const bits = new Uint8Array(w * h);
  for (let y = 0; y < m.height; y++) {
    const row = y * m.width, ry = ((y / f) | 0) * w;
    for (let x = 0; x < m.width; x++) if (m.bits[row + x]) bits[ry + ((x / f) | 0)] = 1;
  }
  return { width: w, height: h, bits };
}

/** Maski, jossa jokainen päällä oleva pikseli on levitetty yhden pikselin verran (sallii pienen epätarkkuuden). */
export function dilate(m: Mask): Mask {
  const { width: w, height: h } = m;
  const bits = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      if (!m.bits[y * w + x]) continue;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx >= 0 && xx < w) bits[yy * w + xx] = 1;
        }
      }
    }
  return { width: w, height: h, bits };
}

const at = (m: Mask, x: number, y: number) => {
  const xi = Math.round(x), yi = Math.round(y);
  return xi >= 0 && yi >= 0 && xi < m.width && yi < m.height ? m.bits[yi * m.width + xi] : 0;
};

const ringCache = new Map<string, Point[]>();
function ringOffsets(r: number, n?: number): Point[] {
  const count = n ?? Math.max(24, Math.round((2 * Math.PI * r) / 2));
  const k = `${r}|${count}`;
  const hit = ringCache.get(k);
  if (hit) return hit;
  const pts = Array.from({ length: count }, (_, i) => {
    const a = (2 * Math.PI * i) / count;
    return [Math.cos(a) * r, Math.sin(a) * r] as Point;
  });
  if (ringCache.size > 5000) ringCache.clear();
  ringCache.set(k, pts);
  return pts;
}

/** Rengasmallin pisteet: kehä on violetti, sisäosa ei. Palauttaa -1, jos nopea esitarkistus hylkää. */
export function ringScore(m: Mask, cx: number, cy: number, ring: Point[], inner: Point[], minQuick = 3): number {
  // Esitarkistus: neljästä pääsuunnasta vähintään minQuick:ssa violettia.
  const q = ring.length / 4;
  let quick = 0;
  for (let k = 0; k < 4; k++) {
    const [dx, dy] = ring[Math.round(k * q) % ring.length];
    if (at(m, cx + dx, cy + dy)) quick++;
  }
  if (quick < minQuick) return -1;
  let on = 0;
  for (const [dx, dy] of ring) if (at(m, cx + dx, cy + dy)) on++;
  let inside = 0;
  for (const [dx, dy] of inner) if (at(m, cx + dx, cy + dy)) inside++;
  return on / ring.length - 0.8 * (inside / inner.length);
}

/** Etsii ympyrät annetulla säteellä. Palauttaa paikalliset maksimit, joiden pisteet ylittävät rajan. */
export function findCircles(m: Mask, r: number, threshold = 0.72, step = 1, minQuick = 3): FoundCircle[] {
  const ring = ringOffsets(r);
  const inner = [...ringOffsets(r * 0.5, 16), ...ringOffsets(r * 0.25, 8), [0, 0] as Point];
  const cands: FoundCircle[] = [];
  const margin = Math.ceil(r);
  for (let y = margin; y < m.height - margin; y += step)
    for (let x = margin; x < m.width - margin; x += step) {
      const s = ringScore(m, x, y, ring, inner, minQuick);
      if (s >= threshold) cands.push({ pos: [x, y], r, score: s });
    }
  const found = suppress(cands, r);
  if (step === 1) return found;
  // Harvalla haulla löydetyt tarkennetaan pikselin tarkkuudella.
  return found.map((c) => {
    let best = c;
    for (let dy = -step + 1; dy < step; dy++)
      for (let dx = -step + 1; dx < step; dx++) {
        const s = ringScore(m, c.pos[0] + dx, c.pos[1] + dy, ring, inner, minQuick);
        if (s > best.score) best = { pos: [c.pos[0] + dx, c.pos[1] + dy], r, score: s };
      }
    return best;
  });
}

/** Kuinka monta erillistä violettia viivaa lähtee ympyrän ulkopuolelta säteen suuntaan. */
export function spokes(m: Mask, c: Point, r: number): number {
  const n = 72;
  const hit: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n, ca = Math.cos(a), sa = Math.sin(a);
    let ok = true;
    for (const k of [1.4, 1.8, 2.2, 2.6]) if (!at(m, c[0] + ca * r * k, c[1] + sa * r * k)) ok = false;
    hit.push(ok);
  }
  // Yhtenäiset osumajaksot ovat yksi viiva; liian leveä jakso on alue tai teksti, ei viiva.
  let count = 0;
  for (let i = 0; i < n; i++) {
    if (!hit[i] || hit[(i + n - 1) % n]) continue;
    let len = 0;
    while (hit[(i + len) % n] && len < n) len++;
    if (len <= 6) count++;
  }
  return count;
}

/** Ei-maksimien poisto: säilytetään paras ehdokas säteen r sisällä. */
export function suppress(cands: FoundCircle[], r: number): FoundCircle[] {
  cands.sort((a, b) => b.score - a.score);
  const out: FoundCircle[] = [];
  const r2 = r * r;
  for (const c of cands) if (!out.some((o) => (o.pos[0] - c.pos[0]) ** 2 + (o.pos[1] - c.pos[1]) ** 2 < r2)) out.push(c);
  return out;
}

/** Päättelee rastiympyrän säteen: säde, jolla löytyy eniten selviä ympyröitä. */
export function estimateRadius(m: Mask, minR = 4, maxR = 40): number | null {
  let best: { r: number; n: number; s: number } | null = null;
  for (let r = minR; r <= maxR; r++) {
    const found = findCircles(m, r, 0.82, r > 12 ? 2 : 1);
    const s = found.reduce((a, c) => a + c.score, 0);
    // Pienet säteet löytävät helposti numeroiden ja tekstien kirjaimia, joten suositaan selvästi parempaa.
    if (!best || s > best.s * 1.15 || (s > best.s * 0.85 && found.length >= best.n)) best = { r, n: found.length, s };
  }
  return best && best.n > 0 ? best.r : null;
}

const unitTri = new Map<number, Float64Array>();
/** Kolmion kärkien yksikkövektorit kulmalle (välimuistissa, koska samoja kulmia käytetään miljoonia kertoja). */
function triVerts(angle: number): Float64Array {
  let v = unitTri.get(angle);
  if (!v) {
    v = new Float64Array(6);
    for (let k = 0; k < 3; k++) {
      const a = angle + (k * 2 * Math.PI) / 3;
      v[k * 2] = Math.cos(a);
      v[k * 2 + 1] = Math.sin(a);
    }
    if (unitTri.size > 2000) unitTri.clear();
    unitTri.set(angle, v);
  }
  return v;
}

/** Kolmion pisteet: kolmion sivut violettia, keskusta ei. */
function triangleScore(m: Mask, cx: number, cy: number, R: number, angle: number, n: number, innerCheck: boolean): number {
  const u = triVerts(angle);
  let on = 0, total = 0;
  for (let k = 0; k < 3; k++) {
    const k2 = (k + 1) % 3;
    const ax = cx + u[k * 2] * R, ay = cy + u[k * 2 + 1] * R;
    const bx = cx + u[k2 * 2] * R, by = cy + u[k2 * 2 + 1] * R;
    for (let i = 1; i <= n; i++) {
      const t = i / (n + 1);
      total++;
      if (at(m, ax + (bx - ax) * t, ay + (by - ay) * t)) on++;
    }
  }
  if (!innerCheck) return on / total;
  let inside = 0;
  const inner = ringOffsets(R * 0.22, 8);
  for (const [dx, dy] of inner) if (at(m, cx + dx, cy + dy)) inside++;
  // Sivut ovat ohuita viivoja: sivujen vierestä (sisä- ja ulkopuolelta) ei saa löytyä violettia.
  // Tämä erottaa kolmion paksuista kirjaimista ja numeroista.
  let beside = 0, besideN = 0;
  const off = Math.max(3, R * 0.25);
  for (let k = 0; k < 3; k++) {
    const k2 = (k + 1) % 3;
    const ax = cx + u[k * 2] * R, ay = cy + u[k * 2 + 1] * R;
    const bx = cx + u[k2 * 2] * R, by = cy + u[k2 * 2 + 1] * R;
    const len = Math.hypot(bx - ax, by - ay);
    const nx = -(by - ay) / len, ny = (bx - ax) / len;
    for (const t of [0.3, 0.5, 0.7])
      for (const sgn of [-1, 1]) {
        besideN++;
        if (at(m, ax + (bx - ax) * t + nx * off * sgn, ay + (by - ay) * t + ny * off * sgn)) beside++;
      }
  }
  return on / total - 0.6 * (inside / inner.length) - 0.5 * (beside / besideN);
}

/** Integraalikuva violettien pikselien nopeaan laskemiseen suorakulmiosta. */
function integral(m: Mask): (x0: number, y0: number, x1: number, y1: number) => number {
  const w = m.width + 1;
  const sum = new Uint32Array(w * (m.height + 1));
  for (let y = 0; y < m.height; y++) {
    let row = 0;
    for (let x = 0; x < m.width; x++) {
      row += m.bits[y * m.width + x];
      sum[(y + 1) * w + x + 1] = sum[y * w + x + 1] + row;
    }
  }
  return (x0, y0, x1, y1) => {
    x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
    x1 = Math.min(m.width, Math.ceil(x1)); y1 = Math.min(m.height, Math.ceil(y1));
    if (x1 <= x0 || y1 <= y0) return 0;
    return sum[y1 * w + x1] - sum[y0 * w + x1] - sum[y1 * w + x0] + sum[y0 * w + x0];
  };
}

const near = (cs: { pos: Point; r: number }[], x: number, y: number, k: number) => cs.some((c) => (c.pos[0] - x) ** 2 + (c.pos[1] - y) ** 2 < (c.r * k) ** 2);

/** Parhaat ehdokkaat toisistaan erillään (ei-maksimien poisto). */
function topCandidates(cands: FoundCircle[], k: number): FoundCircle[] {
  cands.sort((a, b) => b.score - a.score);
  const out: FoundCircle[] = [];
  for (const c of cands) {
    if (out.some((o) => Math.hypot(o.pos[0] - c.pos[0], o.pos[1] - c.pos[1]) < Math.max(o.r, c.r))) continue;
    out.push(c);
    if (out.length >= k) break;
  }
  return out;
}

/**
 * Lähtökolmion ehdokkaat. Kolmion koko vaihtelee kartoittain, joten ympäröivän ympyrän sädettä haetaan
 * välillä 0,5–1,9 × rastiympyrän säde. Haku tehdään pienennetyllä maskilla, tarkennus täydellä.
 */
export function startCandidates(m: Mask, r: number, exclude: FoundCircle[], k = 8, minScore = 0.75): FoundCircle[] {
  const box = integral(m);
  const angles = Array.from({ length: 30 }, (_, i) => (i * (2 * Math.PI) / 3) / 30);
  const sizes = [0.5, 0.65, 0.8, 0.95, 1.1, 1.3, 1.5, 1.7, 1.9].map((q) => q * r);
  const cands: FoundCircle[] = [];
  for (const R of sizes) {
    const margin = Math.ceil(R) + 1;
    const minCount = 2.5 * R;
    for (let y = margin; y < m.height - margin; y++)
      for (let x = margin; x < m.width - margin; x++) {
        if (box(x - R, y - R, x + R, y + R) < minCount) continue;
        if (near(exclude, x, y, 1.1)) continue;
        let best = 0, bestA = 0;
        for (const a of angles) {
          if (triangleScore(m, x, y, R, a, 1, false) < 1) continue;
          const s = triangleScore(m, x, y, R, a, 8, true);
          if (s > best) {
            best = s;
            bestA = a;
          }
        }
        if (best > minScore) cands.push({ pos: [x, y], r: R, score: best, angle: bestA } as FoundCircle);
      }
  }
  return topCandidates(cands, k);
}

/** Tarkentaa lähtökolmion täydellä tarkkuudella: paikka ±d, koko ±20 %, kulma tarkemmin. */
export function refineStart(m: Mask, c: FoundCircle & { angle?: number }, d: number): FoundCircle {
  let best: FoundCircle = { ...c, score: -1 };
  // Kulma tunnetaan karkeasta hausta noin 4 asteen tarkkuudella; tarkennetaan sen ympäriltä.
  const angles =
    c.angle === undefined
      ? Array.from({ length: 60 }, (_, i) => (i * (2 * Math.PI)) / 3 / 60)
      : Array.from({ length: 9 }, (_, i) => c.angle! + ((i - 4) * 2 * Math.PI) / 180);
  const step = Math.max(1, Math.round(d / 3));
  for (let q = 0.8; q <= 1.21; q += 0.05) {
    const R = c.r * q;
    const n = Math.max(8, Math.round((R * Math.sqrt(3)) / 3));
    for (let dy = -d; dy <= d; dy += step)
      for (let dx = -d; dx <= d; dx += step)
        for (const a of angles) {
          const x = c.pos[0] + dx, y = c.pos[1] + dy;
          if (triangleScore(m, x, y, R, a, 2, false) < 0.66) continue;
          const s = triangleScore(m, x, y, R, a, n, true);
          if (s > best.score) best = { pos: [x, y], r: R, score: s };
        }
  }
  return best;
}

/** Kaksoisympyrän pisteet: sisempi ja ulompi kehä violettia, keskusta ja kehien väli ei. */
interface DoubleRing {
  inner: Point[];
  outer: Point[];
  centre: Point[];
  between: Point[];
}
function doubleRing(ri: number, ro: number, n?: number): DoubleRing {
  return { inner: ringOffsets(ri, n), outer: ringOffsets(ro, n), centre: ringOffsets(ri * 0.4, 8), between: ringOffsets((ri + ro) / 2, 24) };
}
function doubleRingScore(m: Mask, x: number, y: number, { inner, outer, centre, between }: DoubleRing): number {
  const frac = (pts: Point[]) => pts.reduce((a, [dx, dy]) => a + at(m, x + dx, y + dy), 0) / pts.length;
  const fi = frac(inner), fo = frac(outer);
  // Toinen kehä voi jäädä osittain mustan kohteen alle (esim. rakennukset), joten käytetään keskiarvoa ja alarajaa.
  if (Math.min(fi, fo) < 0.3) return 0;
  // Kehien välin pitää olla tyhjä, muuten kyse on yhdestä paksusta ympyrästä.
  return (fi + fo) / 2 - 0.6 * frac(centre) - Math.max(0, frac(between) - 0.3);
}

/** Maalin ehdokkaat: kaksi sisäkkäistä ympyrää (ulomman säde 1,25–1,55 × sisemmän). Haku pienennetyllä maskilla. */
export function finishCandidates(m: Mask, r: number, k = 60): FoundCircle[] {
  const box = integral(m);
  const cands: FoundCircle[] = [];
  for (const q of [0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2]) {
    const ri = q * r;
    const inner = ringOffsets(ri);
    const centre = ringOffsets(ri * 0.4, 8);
    for (const ratio of [1.25, 1.4, 1.55]) {
      const outer = ringOffsets(ri * ratio);
      const between = ringOffsets((ri * (1 + ratio)) / 2, 16);
      const ro = ri * ratio;
      const margin = Math.ceil(ro) + 1;
      for (let y = margin; y < m.height - margin; y++)
        for (let x = margin; x < m.width - margin; x++) {
          if (box(x - ro, y - ro, x + ro, y + ro) < 8 * ri) continue;
          const a = ringScore(m, x, y, inner, centre, 2);
          if (a < 0.3) continue;
          let on = 0;
          for (const [dx, dy] of outer) if (at(m, x + dx, y + dy)) on++;
          const fo = on / outer.length;
          if (fo <= 0.3) continue;
          let mid = 0;
          for (const [dx, dy] of between) if (at(m, x + dx, y + dy)) mid++;
          // Kehien välin tyhjyys tarkistetaan vain, jos väli erottuu pienennetyssä maskissa.
          const s = (a + fo) / 2 - (ro - ri >= 4 ? 0.5 * (mid / between.length) : 0);
          if (s > 0.5) cands.push({ pos: [x, y], r: ro, score: s, inner: ri } as FoundCircle & { inner: number });
        }
    }
  }
  return topCandidates(cands, k);
}

/** Tarkentaa maalin täydellä tarkkuudella. Palautettava r on ulomman ympyrän säde. */
export function refineFinish(m: Mask, c: FoundCircle, d: number, r: number): FoundCircle {
  let best: FoundCircle & { inner: number } = { ...c, score: -1, inner: r };
  // Pienennetyssä maskissa sisemmän ympyrän koko on epätarkka, joten se haetaan uudelleen koko sallitulta väliltä:
  // ensin harva haku laajemmalta alueelta, sitten tarkka haku parhaan ympäriltä.
  const search = (cx: number, cy: number, dist: number, step: number, inners: number[], n?: number) => {
    for (const ri of inners)
      for (const ratio of [1.3, 1.4, 1.5, 1.6]) {
        const ro = ri * ratio;
        const shape = doubleRing(ri, ro, n);
        for (let dy = -dist; dy <= dist; dy += step)
          for (let dx = -dist; dx <= dist; dx += step) {
            const x = cx + dx, y = cy + dy;
            const s = doubleRingScore(m, x, y, shape);
            if (s > best.score) best = { pos: [x, y], r: ro, score: s, inner: ri };
          }
      }
  };
  search(c.pos[0], c.pos[1], d, Math.max(2, Math.round(d / 6)), Array.from({ length: 15 }, (_, i) => r * (0.55 + i * 0.05)), 32);
  const coarse = best;
  best = { ...best, score: -1 };
  search(coarse.pos[0], coarse.pos[1], Math.max(2, Math.round(d / 6)), 1, [0.95, 1, 1.05].map((q) => q * coarse.inner));
  return { pos: best.pos, r: best.r, score: best.score };
}

/** Kuinka suuri osa janasta on violettia (päistä jätetään ympyrän verran pois). */
export function lineCoverage(m: Mask, a: Point, b: Point, skipA: number, skipB: number): number {
  return lineStats(m, a, b, skipA, skipB).coverage;
}

/** Janan violetti osuus ja pisin katko pikseleinä. */
export function lineStats(m: Mask, a: Point, b: Point, skipA: number, skipB: number): { coverage: number; maxGap: number } {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const len = Math.hypot(dx, dy);
  const from = skipA, to = len - skipB;
  if (to - from < 4) return { coverage: 0, maxGap: len };
  const ux = dx / len, uy = dy / len;
  let on = 0, n = 0, gap = 0, maxGap = 0;
  const step = 1.5;
  for (let t = from; t <= to; t += step) {
    n++;
    if (at(m, a[0] + ux * t, a[1] + uy * t)) {
      on++;
      gap = 0;
    } else {
      gap += step;
      if (gap > maxGap) maxGap = gap;
    }
  }
  return { coverage: n ? on / n : 0, maxGap };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b[0] - a[0], dy = b[1] - a[1];
  const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(p[0] - (a[0] + t * dx), p[1] - (a[1] + t * dy));
}

/**
 * Rastivälit: kohdeparit, joiden välillä kulkee lähes yhtenäinen violetti viiva eikä muuta kohdetta ole välissä.
 * Viiva saa katketa mustien kohteiden ja tummien pintojen (esim. asuinalue) kohdalla, mutta ei kovin pitkältä matkalta.
 */
export function findLegs(m: Mask, nodes: { pos: Point; r: number }[], minCoverage = 0.75, maxGapR = 3): [number, number][] {
  const legs: [number, number][] = [];
  for (let i = 0; i < nodes.length; i++)
    for (let j = i + 1; j < nodes.length; j++) {
      const a = nodes[i], b = nodes[j];
      const d = Math.hypot(a.pos[0] - b.pos[0], a.pos[1] - b.pos[1]);
      if (d < (a.r + b.r) * 1.2) continue;
      const ok = (p: { pos: Point; r: number }, q: { pos: Point; r: number }) => {
        const dd = Math.hypot(p.pos[0] - q.pos[0], p.pos[1] - q.pos[1]);
        const st = lineStats(m, p.pos, q.pos, p.r * 1.25, q.r * 1.25);
        return st.coverage >= minCoverage && st.maxGap <= Math.max(maxGapR * Math.max(p.r, q.r), 0.25 * dd);
      };
      if (!ok(a, b)) continue;
      // Jos välissä on kohde ja viiva jatkuu sen molemmin puolin, kyse on kahdesta rastivälistä (a → c → b).
      // Pelkkä läheltä ohittava viiva (esim. ympyrän reunan ohi) on silti oma rastivälinsä.
      if (nodes.some((c, k) => k !== i && k !== j && distToSegment(c.pos, a.pos, b.pos) < c.r * 0.5 && ok(a, c) && ok(c, b))) continue;
      legs.push([i, j]);
    }
  return legs;
}

/** Viivan suunnat, joihin ympyrän ulkopuolelta lähtee violettia (asteina 0–360, idästä myötäpäivään kuvakoordinaateissa). */
export function spokeAngles(m: Mask, c: Point, r: number): number[] {
  const n = 180;
  const hit: boolean[] = [];
  for (let i = 0; i < n; i++) {
    const a = (2 * Math.PI * i) / n, ca = Math.cos(a), sa = Math.sin(a);
    let ok = true;
    for (const k of [1.35, 1.6, 1.85]) if (!at(m, c[0] + ca * r * k, c[1] + sa * r * k)) ok = false;
    hit.push(ok);
  }
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    if (!hit[i] || hit[(i + n - 1) % n]) continue;
    let len = 0;
    while (hit[(i + len) % n] && len < n) len++;
    // Kapea osumajakso on viiva; leveä jakso on alue tai teksti.
    if (len <= 12) out.push(((i + (len - 1) / 2) * 360) / n);
  }
  return out;
}

/**
 * Seuraa viivaa ympyrän reunalta annettuun suuntaan. Suunta tarkentuu matkalla, joten viiva saa osoittaa
 * hieman ohi ympyrän keskipisteen (ratamestarin siirtämä viiva). Palauttaa viivan loppupään.
 */
export function traceLine(m: Mask, c: Point, r: number, angleDeg: number, maxGap: number, stop?: (x: number, y: number) => boolean): Point | null {
  const a = (angleDeg * Math.PI) / 180;
  let dx = Math.cos(a), dy = Math.sin(a);
  const start: Point = [c[0] + dx * r * 1.35, c[1] + dy * r * 1.35];
  let x = start[0], y = start[1];
  let last: Point | null = null;
  let gap = 0, travelled = 0;
  const step = 1.5;
  while (gap <= maxGap) {
    x += dx * step;
    y += dy * step;
    travelled += step;
    if (x < 0 || y < 0 || x >= m.width || y >= m.height) break;
    // Toisen kohteen ympyrään tultaessa viiva päättyy (muuten seuranta jatkuisi ympyrän kautta seuraavaan rastiväliin).
    if (stop?.(x, y)) return [x, y];
    // Etsitään viiva kohtisuoraan pienen matkan päästä ja keskitetään siihen.
    let found = false;
    for (const o of [0, -1, 1, -2, 2]) {
      const px = x - dy * o, py = y + dx * o;
      if (at(m, px, py)) {
        x = px;
        y = py;
        found = true;
        break;
      }
    }
    if (found) {
      last = [x, y];
      gap = 0;
      // Suunta lähtöpisteestä nykyiseen tasoittaa sivuttaisen hapuilun.
      if (travelled > 20) {
        const ux = x - start[0], uy = y - start[1];
        const l = Math.hypot(ux, uy);
        dx = ux / l;
        dy = uy / l;
      }
    } else gap += step;
  }
  return last && Math.hypot(last[0] - start[0], last[1] - start[1]) > r ? last : null;
}

/**
 * Rastivälit viivoja seuraamalla: jokaisesta kohteesta lähtevä viiva seurataan loppuun, ja sen pää liitetään
 * lähimpään kohteeseen. Löytää myös viivat, jotka eivät osoita tarkasti ympyrän keskelle.
 */
export function findLegsByTracing(m: Mask, nodes: { pos: Point; r: number }[], maxGapR = 3): [number, number][] {
  const legs = new Set<string>();
  nodes.forEach((a, i) => {
    for (const ang of spokeAngles(m, a.pos, a.r)) {
      const end = traceLine(m, a.pos, a.r, ang, maxGapR * a.r, (x, y) =>
        nodes.some((b, j) => j !== i && Math.hypot(b.pos[0] - x, b.pos[1] - y) < b.r * 1.15),
      );
      if (!end) continue;
      let best = -1, bestD = Infinity;
      nodes.forEach((b, j) => {
        if (j === i) return;
        const d = Math.hypot(b.pos[0] - end[0], b.pos[1] - end[1]);
        if (d < b.r * 2.2 && d < bestD) {
          best = j;
          bestD = d;
        }
      });
      if (best >= 0) legs.add(i < best ? `${i}-${best}` : `${best}-${i}`);
    }
  });
  return [...legs].map((k) => k.split('-').map(Number) as [number, number]);
}

function mergeLegs(...lists: [number, number][][]): [number, number][] {
  const seen = new Set<string>();
  const out: [number, number][] = [];
  for (const [a, b] of lists.flat()) {
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(a < b ? [a, b] : [b, a]);
  }
  return out;
}

/** Poistaa maskista ympyrät ja viivat, jotta jäljelle jää muu violetti (kielletyt alueet, tekstit). */
function eraseKnown(m: Mask, nodes: { pos: Point; r: number }[], legs: [number, number][], lineHalf: number): Mask {
  const bits = m.bits.slice();
  const { width: w, height: h } = m;
  const clear = (x: number, y: number, rad: number) => {
    for (let yy = Math.max(0, Math.floor(y - rad)); yy <= Math.min(h - 1, Math.ceil(y + rad)); yy++)
      for (let xx = Math.max(0, Math.floor(x - rad)); xx <= Math.min(w - 1, Math.ceil(x + rad)); xx++)
        if ((xx - x) ** 2 + (yy - y) ** 2 <= rad * rad) bits[yy * w + xx] = 0;
  };
  for (const n of nodes) clear(n.pos[0], n.pos[1], n.r * 1.5);
  for (const [i, j] of legs) {
    const a = nodes[i].pos, b = nodes[j].pos;
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let t = 0; t <= len; t += 1) clear(a[0] + ((b[0] - a[0]) * t) / len, a[1] + ((b[1] - a[1]) * t) / len, lineHalf);
  }
  return { width: w, height: h, bits };
}

/** Kupera verho (monotone chain). */
export function convexHull(points: Point[]): Point[] {
  const p = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Point[] = [];
  for (const q of [...p].reverse()) {
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** Kielletyt alueet: ruudukon solut, joissa on paljon violettia, kootaan yhtenäisiksi alueiksi. */
export function findForbidden(m: Mask, cell: number, minCells = 4): Point[][] {
  const cw = Math.ceil(m.width / cell), ch = Math.ceil(m.height / cell);
  const dense = new Uint8Array(cw * ch);
  for (let cy = 0; cy < ch; cy++)
    for (let cx = 0; cx < cw; cx++) {
      let on = 0, n = 0;
      for (let y = cy * cell; y < Math.min(m.height, (cy + 1) * cell); y += 2)
        for (let x = cx * cell; x < Math.min(m.width, (cx + 1) * cell); x += 2) {
          n++;
          on += m.bits[y * m.width + x];
        }
      if (n && on / n > 0.12) dense[cy * cw + cx] = 1;
    }
  const seen = new Uint8Array(cw * ch);
  const out: Point[][] = [];
  for (let i = 0; i < dense.length; i++) {
    if (!dense[i] || seen[i]) continue;
    const stack = [i];
    const cells: number[] = [];
    seen[i] = 1;
    while (stack.length) {
      const k = stack.pop()!;
      cells.push(k);
      const x = k % cw, y = (k / cw) | 0;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const xx = x + dx, yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= cw || yy >= ch) continue;
        const kk = yy * cw + xx;
        if (dense[kk] && !seen[kk]) {
          seen[kk] = 1;
          stack.push(kk);
        }
      }
    }
    if (cells.length < minCells) continue;
    const corners: Point[] = cells.flatMap((k) => {
      const x = (k % cw) * cell, y = ((k / cw) | 0) * cell;
      return [[x, y], [x + cell, y], [x, y + cell], [x + cell, y + cell]] as Point[];
    });
    out.push(convexHull(corners));
  }
  return out;
}

export interface RecognizeOptions {
  /** Rastiympyrän säde kuvapikseleinä, jos tiedetään (muuten päätellään). */
  radius?: number;
}

/** Koko tunnistus. Koordinaatit ovat annetun kuvan pikseleinä. */
export function recognizeOverprint(img: RgbaImage, opts: RecognizeOptions = {}): OverprintResult | null {
  const full = purpleMask(img);
  const mask = dilate(full);
  // Säde arvioidaan pienennetystä maskista (nopeampi), tarkennetaan täydellä tarkkuudella.
  let radius = opts.radius ?? null;
  if (!radius) {
    const f = Math.max(1, Math.round(Math.max(img.width, img.height) / 900));
    const small = downscaleMask(full, f);
    const rs = estimateRadius(small);
    if (!rs) return null;
    // Laajennettu maski hyväksyy muutaman pikselin virheen säteessä, joten valitaan parhaiden säteiden keskikohta.
    const scores: { r: number; s: number }[] = [];
    for (let r = Math.max(3, Math.round(rs * f * 0.85)); r <= Math.round(rs * f * 1.15); r++) {
      scores.push({ r, s: findCircles(mask, r, 0.75, 2).filter((c) => c.score >= 0.95).length });
    }
    const top = Math.max(...scores.map((x) => x.s));
    const good = scores.filter((x) => x.s >= top * 0.75);
    const best = { r: good.length ? Math.round(good.reduce((a, x) => a + x.r, 0) / good.length) : rs * f };
    radius = best.r;
  }
  const r = radius;
  // Selvät ympyrät hyväksytään suoraan. Osittain peittyneet (esim. kartoittajan katkaisemat tai tumman pinnan
  // päällä olevat) hyväksytään, jos niistä lähtee vähintään kaksi rastiväliviivaa.
  const all = findCircles(mask, r, 0.45, 2, 2);
  const circles = all.filter((c) => c.score >= 0.72 || (c.score >= 0.5 && spokes(mask, c.pos, r) >= 2));
  // Lähtö ja maali haetaan pienennetyllä maskilla (rastiympyrän säde noin 7 px), sijainti tarkennetaan täydellä tarkkuudella.
  const f = Math.max(1, Math.round(r / 7));
  const small = dilate(downscaleMask(full, f));
  const scaleDown = (c: FoundCircle) => ({ ...c, pos: [c.pos[0] / f, c.pos[1] / f] as Point, r: c.r / f });
  const exclude = circles.filter((c) => c.score >= 0.9).map(scaleDown);
  const fine = (c: FoundCircle): FoundCircle => ({ ...c, pos: [c.pos[0] * f + f / 2, c.pos[1] * f + f / 2] as Point, r: c.r * f });
  // Maali: paras tarkennettu kaksoisympyrä. Sen sisempi ympyrä löytyy usein myös rastina, joten rasteja ei suljeta pois haussa.
  let finish: FoundCircle | null = null;
  const finishAlts: FoundCircle[] = [];
  for (const c of finishCandidates(small, r / f)) {
    const fc = refineFinish(mask, fine(c), 3 * f + 2, r);
    if (fc.score > 0.45) finishAlts.push(fc);
    if (fc.score > 0.5 && (!finish || fc.score > finish.score)) finish = fc;
  }
  let controls = circles.filter((c) => !finish || Math.hypot(c.pos[0] - finish.pos[0], c.pos[1] - finish.pos[1]) > finish.r * 0.8);
  // Lähtö: paras tarkennettu kolmio, joka ei ole rastin tai maalin kohdalla.
  let start: FoundCircle | null = null;
  const notStart = [...exclude, ...(finish ? [scaleDown(finish)] : [])];
  // Lähtökolmio on usein veden tai tumman pinnan päällä (Jukola), joten sen haussa käytetään laajempaa maskia.
  const startFull = legMask(img, true);
  const startMask = dilate(startFull);
  const startSmall = dilate(downscaleMask(startFull, f));
  const startAlts: FoundCircle[] = [];
  // Ehdokkaiksi kelpaavat heikommatkin kolmiot (esim. multiply-sekoitettuna veden päällä), mutta lähdöksi
  // valitaan ilman GPS-reittejä vain selvä kolmio.
  for (const c of startCandidates(startSmall, r / f, notStart, 80, 0.45)) {
    const sc = refineStart(startMask, fine(c), f + 1);
    if (sc.score > 0.6) startAlts.push({ pos: sc.pos, r: sc.r, score: sc.score });
    if (sc.score > 0.7 && (!start || sc.score > start.score)) start = { pos: sc.pos, r: sc.r, score: sc.score };
  }
  // Kolmion sisältä voi löytyä heikko "ympyrä"; se ei ole rasti.
  if (start) controls = controls.filter((c) => Math.hypot(c.pos[0] - start!.pos[0], c.pos[1] - start!.pos[1]) > start!.r * 0.8);

  const nodes: OverprintResult['nodes'] = [];
  const geo: { pos: Point; r: number }[] = [];
  if (start) {
    nodes.push({ pos: start.pos, kind: 'start' });
    geo.push({ pos: start.pos, r: start.r });
  }
  for (const c of controls) {
    nodes.push({ pos: c.pos, kind: 'control' });
    geo.push({ pos: c.pos, r: c.r });
  }
  if (finish) {
    nodes.push({ pos: finish.pos, kind: 'finish' });
    geo.push({ pos: finish.pos, r: finish.r });
  }
  const lm = dilate(legMask(img));
  const legs = mergeLegs(findLegs(dilate(lm), geo), findLegsByTracing(lm, geo));
  const rest = eraseKnown(full, geo, legs, Math.max(2, r * 0.2));
  const forbidden = findForbidden(rest, Math.max(8, Math.round(r * 1.5)));
  const byScore = (a: FoundCircle, b: FoundCircle) => b.score - a.score;
  return {
    radius: r,
    controls,
    start,
    finish,
    legs,
    nodes,
    forbidden,
    startAlternatives: dedupe(startAlts.sort(byScore)).slice(0, 8),
    finishAlternatives: dedupe(finishAlts.sort(byScore)).slice(0, 8),
  };
}

/** Poistaa päällekkäiset ehdokkaat (paremman säilyttäen). */
function dedupe(cs: FoundCircle[]): FoundCircle[] {
  const out: FoundCircle[] = [];
  for (const c of cs) if (!out.some((o) => Math.hypot(o.pos[0] - c.pos[0], o.pos[1] - c.pos[1]) < Math.max(o.r, c.r))) out.push(c);
  return out;
}
