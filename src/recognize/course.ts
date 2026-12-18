import type { Point } from '../geo/affine';

/**
 * Radan kokoaminen tunnistetuista kohteista ja rastiväleistä (versio 3, vaihe 2).
 *
 * Kartalla on yleensä joko yksi rata (rastit voivat toistua, esim. perhosilmukat) tai viestin osuus,
 * jonka kaikki hajonnat on painettu samaan kuvaan. Ensin kokeillaan, kulkeeko yksi reitti lähdöstä maaliin
 * jokaista rastiväliä tasan kerran (Eulerin polku). Jos ei, rata jaetaan kohtiin, joiden kautta jokainen
 * lähdöstä maaliin kulkeva reitti menee (yhteiset rastit), ja niiden välit ovat hajontoja.
 */

export interface CourseNode {
  pos: Point;
  kind: 'start' | 'control' | 'finish';
}

export interface RebuiltFork {
  /** Haarautumisrasti (solmun indeksi). */
  from: number;
  /** Yhdistymisrasti (solmun indeksi). */
  to: number;
  /** Haarojen rastit (ilman haarautumis- ja yhdistymisrastia). */
  branches: number[][];
  /** Haarojen kirjaimet, jos tiedetään (GPS-sivun hajontakoodeista). */
  letters?: string[];
}

export interface RebuiltCourse {
  /** Päälinjan solmut järjestyksessä lähdöstä maaliin. Haarojen rastit eivät ole tässä. */
  main: number[];
  forks: RebuiltFork[];
  /** Rastivälit (solmuparit), jotka jäivät käyttämättä. */
  unusedLegs: [number, number][];
  /** Lisätyt rastivälit (esim. puuttuva viitoitus maaliin). */
  addedLegs: [number, number][];
  warnings: string[];
}

const key = (a: number, b: number) => (a < b ? `${a}-${b}` : `${b}-${a}`);

function adjacency(n: number, legs: [number, number][]): number[][] {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const [a, b] of legs) {
    adj[a].push(b);
    adj[b].push(a);
  }
  return adj;
}

/** Eulerin polku from → to, joka käyttää jokaisen rastivälin tasan kerran, tai null. */
export function eulerPath(n: number, legs: [number, number][], from: number, to: number): number[] | null {
  if (legs.length === 0) return null;
  const adj = adjacency(n, legs);
  const odd = adj.map((a, i) => (a.length % 2 ? i : -1)).filter((i) => i >= 0);
  const expected = from === to ? [] : [from, to].sort((a, b) => a - b);
  if (odd.length !== expected.length || odd.some((v, i) => v !== expected[i])) return null;
  // Hierholzer. Rinnakkaisten valintojen järjestyksellä ei ole väliä polun kelpoisuudelle.
  const used = new Set<string>();
  const count = new Map<string, number>();
  for (const [a, b] of legs) count.set(key(a, b), (count.get(key(a, b)) ?? 0) + 1);
  const left = (a: number, b: number) => (count.get(key(a, b)) ?? 0) > 0;
  const stack = [from];
  const path: number[] = [];
  const ptr = new Array(n).fill(0);
  while (stack.length) {
    const v = stack[stack.length - 1];
    let moved = false;
    while (ptr[v] < adj[v].length) {
      const w = adj[v][ptr[v]++];
      if (!left(v, w)) continue;
      count.set(key(v, w), count.get(key(v, w))! - 1);
      used.add(key(v, w));
      stack.push(w);
      moved = true;
      break;
    }
    if (!moved) path.push(stack.pop()!);
  }
  if (path.length !== legs.length + 1) return null;
  path.reverse();
  return path[0] === from && path[path.length - 1] === to ? path : null;
}

function reachable(adj: number[][], from: number, blocked: Set<number>): Set<number> {
  const seen = new Set([from]);
  const q = [from];
  while (q.length) {
    const v = q.shift()!;
    for (const w of adj[v]) if (!seen.has(w) && !blocked.has(w)) {
      seen.add(w);
      q.push(w);
    }
  }
  return seen;
}

function bfsDist(adj: number[][], from: number): number[] {
  const d = new Array(adj.length).fill(Infinity);
  d[from] = 0;
  const q = [from];
  while (q.length) {
    const v = q.shift()!;
    for (const w of adj[v]) if (d[w] === Infinity) {
      d[w] = d[v] + 1;
      q.push(w);
    }
  }
  return d;
}

/** Yksinkertaiset polut a → b, joiden sisäsolmut ovat joukossa allowed (enintään limit kpl). */
function simplePaths(adj: number[][], a: number, b: number, allowed: Set<number>, limit = 64): number[][] {
  const out: number[][] = [];
  const path = [a];
  const on = new Set([a]);
  const go = (v: number) => {
    if (out.length >= limit) return;
    for (const w of adj[v]) {
      if (w === b) {
        out.push([...path, b]);
        continue;
      }
      if (on.has(w) || !allowed.has(w)) continue;
      on.add(w);
      path.push(w);
      go(w);
      path.pop();
      on.delete(w);
    }
  };
  go(a);
  // Sama polku voi tulla kahdesti, jos a ja b ovat suoraan yhteydessä useammalla rastivälillä.
  const seen = new Set<string>();
  return out.filter((p) => !seen.has(p.join(',')) && !!seen.add(p.join(',')));
}

/**
 * Pisin reitti from → to, joka käyttää kutakin rastiväliä enintään kerran (rajattu peruuttava haku).
 * Käytetään, kun rastivälejä puuttuu tai on liikaa eikä täydellistä reittiä ole.
 */
export function longestTrail(n: number, legs: [number, number][], from: number, to: number, budget = 50000): number[] | null {
  const adj: { w: number; e: number }[][] = Array.from({ length: n }, () => []);
  legs.forEach(([a, b], e) => {
    adj[a].push({ w: b, e });
    adj[b].push({ w: a, e });
  });
  const used = new Array(legs.length).fill(false);
  const path = [from];
  let best: number[] | null = null;
  let steps = 0;
  const go = (v: number) => {
    if (steps++ > budget) return;
    if (v === to && (!best || path.length > best.length)) best = [...path];
    for (const { w, e } of adj[v]) {
      if (used[e]) continue;
      used[e] = true;
      path.push(w);
      go(w);
      path.pop();
      used[e] = false;
    }
  };
  go(from);
  return best;
}

export interface RebuildOptions {
  /** Kartalla on viestin osuus, jonka kaikki hajonnat on painettu samaan kuvaan. */
  forks?: boolean;
}

/** Kokoaa radan. Solmuista enintään yksi lähtö ja yksi maali. */
export function rebuildCourse(nodes: CourseNode[], legs0: [number, number][], opts: RebuildOptions = {}): RebuiltCourse {
  const warnings: string[] = [];
  const start = nodes.findIndex((n) => n.kind === 'start');
  const finish = nodes.findIndex((n) => n.kind === 'finish');
  const legs = legs0.map(([a, b]) => [a, b] as [number, number]);
  const addedLegs: [number, number][] = [];
  if (start < 0 || finish < 0) {
    warnings.push(start < 0 ? 'Lähtökolmiota ei löytynyt.' : 'Maalia ei löytynyt.');
    return { main: [], forks: [], unusedLegs: legs, addedLegs, warnings };
  }
  // Puuttuva viiva lähtöön tai maaliin (esim. kaareva viitoitus maaliin): yhdistetään lähimpään sopivaan rastiin.
  const degree = (v: number) => legs.filter(([a, b]) => a === v || b === v).length;
  const dist = (a: number, b: number) => Math.hypot(nodes[a].pos[0] - nodes[b].pos[0], nodes[a].pos[1] - nodes[b].pos[1]);
  for (const end of [finish, start]) {
    if (degree(end) > 0) continue;
    const other = end === finish ? start : finish;
    const cands = nodes.map((_, i) => i).filter((i) => i !== end && i !== other);
    // Ensisijaisesti rasti, jolla on pariton määrä rastivälejä (viiva päättyy siihen), muuten lähin.
    const odd = cands.filter((i) => degree(i) % 2 === 1);
    const pool = odd.length ? odd : cands;
    if (!pool.length) continue;
    const best = pool.reduce((a, b) => (dist(end, a) <= dist(end, b) ? a : b));
    const leg: [number, number] = end === finish ? [best, end] : [end, best];
    legs.push(leg);
    addedLegs.push(leg);
    warnings.push(end === finish ? 'Maaliin johtavaa viivaa ei löytynyt; viimeinen rastiväli on arvattu.' : 'Lähdöstä lähtevää viivaa ei löytynyt; ensimmäinen rastiväli on arvattu.');
  }

  const n = nodes.length;
  const adj = adjacency(n, legs);
  const fromStart = reachable(adj, start, new Set());
  if (!fromStart.has(finish)) {
    warnings.push('Lähdöstä ei pääse maaliin tunnistettuja rastivälejä pitkin. Tarkista puuttuvat rastit ja rastivälit.');
    return { main: [start, finish], forks: [], unusedLegs: legs, addedLegs, warnings };
  }
  // Vain lähdöstä saavutettava osa kuuluu rataan.
  const courseLegs = legs.filter(([a]) => fromStart.has(a));
  const strayLegs = legs.filter(([a]) => !fromStart.has(a));

  const loopNote = (path: number[]) => {
    if (new Set(path).size < path.length) warnings.push('Rata käy samassa rastissa useasti. Silmukoiden järjestys ja kiertosuunta on päätelty kuvasta, tarkista numerot.');
  };
  if (!opts.forks) {
    // 1) Yksi rata, jokainen rastiväli kerran.
    const euler = eulerPath(n, courseLegs, start, finish);
    if (euler) {
      loopNote(euler);
      return { main: euler, forks: [], unusedLegs: strayLegs, addedLegs, warnings };
    }
    // Täydellistä reittiä ei ole: pisin mahdollinen reitti ja varoitus.
    const trail = longestTrail(n, courseLegs, start, finish) ?? [start, finish];
    loopNote(trail);
    const usedK = new Set(trail.slice(1).map((v, i) => key(trail[i], v)));
    const unused = [...strayLegs, ...courseLegs.filter(([a, b]) => !usedK.has(key(a, b)))];
    const odd = adjacency(n, courseLegs)
      .map((a, i) => (a.length % 2 === 1 && i !== start && i !== finish ? i : -1))
      .filter((i) => i >= 0).length;
    warnings.push(`Rataa ei saatu koottua kokonaan: ${unused.length} rastiväliä jäi käyttämättä${odd ? ` ja ${odd} rastiin päättyy pariton määrä rastivälejä (viiva puuttuu tai on ylimääräinen)` : ''}.`);
    return { main: trail, forks: [], unusedLegs: unused, addedLegs, warnings };
  }

  // 2) Hajonnat: yhteiset rastit ovat solmuja, joiden poistaminen katkaisee yhteyden lähdöstä maaliin.
  const cadj = adjacency(n, courseLegs);
  const d = bfsDist(cadj, start);
  const cuts = [...fromStart].filter((v) => v !== start && v !== finish && !reachable(cadj, start, new Set([v])).has(finish));
  const main = [start, ...cuts.sort((a, b) => d[a] - d[b]), finish];
  const forks: RebuiltFork[] = [];
  const usedKeys = new Set<string>();
  const mainSet = new Set(main);
  const seq: number[] = [main[0]];
  for (let k = 0; k + 1 < main.length; k++) {
    const u = main[k], v = main[k + 1];
    // Välin solmut: u:sta saavutettavat ohittamatta muita päälinjan rasteja.
    const between = new Set([...reachable(cadj, u, new Set([...mainSet].filter((x) => x !== u))) ].filter((x) => !mainSet.has(x)));
    const segLegs = courseLegs.filter(([a, b]) => (a === u || between.has(a) || a === v) && (b === u || between.has(b) || b === v) && !(a === u && b === u));
    const segEuler = eulerPath(n, segLegs, u, v);
    if (segEuler && segEuler.length > 2 && new Set(segEuler.slice(1, -1)).size < segEuler.length - 2 && !segEuler.slice(1, -1).includes(v)) {
      // Silmukat (palataan samaan rastiin ennen seuraavaa yhteistä rastia) ilman hajontaa: osa päälinjaa.
      loopNote(segEuler);
      seq.push(...segEuler.slice(1));
      segLegs.forEach(([a, b]) => usedKeys.add(key(a, b)));
      continue;
    }
    const paths = simplePaths(cadj, u, v, between);
    if (paths.length <= 1) {
      const p = paths[0] ?? segEuler ?? [u, v];
      seq.push(...p.slice(1));
      for (let i = 0; i + 1 < p.length; i++) usedKeys.add(key(p[i], p[i + 1]));
      continue;
    }
    if (paths.length >= 64) warnings.push('Hajontaverkko on hyvin monimutkainen; kaikkia haaroja ei ehkä löytynyt.');
    forks.push({ from: u, to: v, branches: paths.map((p) => p.slice(1, -1)) });
    for (const p of paths) for (let i = 0; i + 1 < p.length; i++) usedKeys.add(key(p[i], p[i + 1]));
    seq.push(v);
  }
  const unusedLegs = [...strayLegs, ...courseLegs.filter(([a, b]) => !usedKeys.has(key(a, b)))];
  if (unusedLegs.length) warnings.push(`${unusedLegs.length} rastiväliä jäi radan ulkopuolelle.`);
  return { main: seq, forks, unusedLegs, addedLegs, warnings };
}

/**
 * Hajontakohdat rastinumeroina GPS:n FORKINGS-muodossa ([[1, 2], [4]] = rastit 1–2 ja 4).
 * Rastinumero lasketaan päälinjasta; haaran rastit saavat numeronsa haarautumisrastin jälkeen.
 */
export function forkingsOf(c: RebuiltCourse): number[][] {
  const out: number[][] = [];
  let num = 0;
  for (let i = 0; i < c.main.length; i++) {
    const v = c.main[i];
    if (i > 0 && i < c.main.length - 1) num++;
    const f = c.forks.find((x) => x.from === v);
    if (!f || i === c.main.length - 1) continue;
    const len = Math.max(...f.branches.map((b) => b.length));
    if (len > 0) {
      out.push(Array.from({ length: len }, (_, k) => num + 1 + k));
      num += len;
    }
  }
  return out;
}

/** Vertailee tunnistettuja hajontakohtia GPS-sivun tietoon. Palauttaa varoitustekstin tai null. */
export function compareForkings(found: number[][], expected: number[][] | null): string | null {
  if (!expected || expected.length === 0) return null;
  const fmt = (f: number[][]) => f.map((x) => (x.length > 1 ? `${x[0]}–${x[x.length - 1]}` : String(x[0]))).join(', ') || 'ei hajontoja';
  if (fmt(found) === fmt(expected)) return null;
  return `Tunnistetut hajontakohdat (${fmt(found)}) poikkeavat GPS-sivun tiedosta (${fmt(expected)}). Tarkista hajonnat.`;
}

/** GPS-reitti kartan pikseleinä: pts = [aika lähdöstä (s), x, y, aika, x, y, …]. */
export interface GpsTrack {
  id?: string;
  /** Joukkueen hajontakoodi (esim. AFIMO), kirjain per hajontakohta. */
  forking?: string;
  pts: number[];
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  return s.length % 2 ? s[(s.length - 1) / 2] : (s[s.length / 2 - 1] + s[s.length / 2]) / 2;
};

/** Lukee latausskillin <osuus>_reitit.json-tiedoston sisällön (taulukko tai { tracks: [...] }). */
export function parseTracks(data: unknown): GpsTrack[] {
  const arr = Array.isArray(data) ? data : (data as { tracks?: unknown })?.tracks;
  if (!Array.isArray(arr)) return [];
  return arr
    .filter((t): t is GpsTrack => !!t && Array.isArray((t as GpsTrack).pts) && (t as GpsTrack).pts.every((n) => typeof n === 'number'))
    .map((t) => ({ id: t.id != null ? String(t.id) : undefined, forking: typeof t.forking === 'string' ? t.forking : undefined, pts: t.pts }));
}

/** Paras jako: jokaiselle kirjaimelle `per` solmua niin, että kustannusten summa on pienin (pienet joukot, täyshaku). */
function bestAssignment(nodes: number[], letters: string[], per: number, cost: (node: number, letter: string) => number): Map<string, number[]> | null {
  const slots = letters.flatMap((L) => Array.from({ length: per }, () => L));
  if (slots.length !== nodes.length || nodes.length > 10) return null;
  let best = Infinity;
  let bestPick: number[] = [];
  const pick: number[] = [];
  const used = new Array(nodes.length).fill(false);
  const go = (s: number, sum: number) => {
    if (sum >= best) return;
    if (s === slots.length) {
      best = sum;
      bestPick = [...pick];
      return;
    }
    // Saman kirjaimen paikat ovat keskenään vaihdettavissa: valitaan solmut nousevassa järjestyksessä.
    const minIdx = s > 0 && slots[s - 1] === slots[s] ? pick[s - 1] + 1 : 0;
    for (let n = minIdx; n < nodes.length; n++) {
      if (used[n]) continue;
      used[n] = true;
      pick.push(n);
      go(s + 1, sum + cost(nodes[n], slots[s]));
      pick.pop();
      used[n] = false;
    }
  };
  go(0, 0);
  if (!bestPick.length) return null;
  const out = new Map<string, number[]>();
  bestPick.forEach((n, s) => out.set(slots[s], [...(out.get(slots[s]) ?? []), nodes[n]]));
  return out;
}

/**
 * Viestin osuuden rata GPS-reiteistä ja GPS-sivun hajontatiedosta. Hajontarastit ovat usein juoksureitin
 * varrella, jolloin kaikki juoksijat ohittavat ne läheltä; siksi pelkkä läheisyys ei kerro haaraa. Rastit
 * järjestetään ohitusaikojen mukaan ja jaetaan FORKINGS-tiedon mukaisiin paloihin (yhteiset rastit ja
 * hajontakohdat), ja hajontakohdan rastit jaetaan kirjaimille niin, että kunkin kirjaimen juoksijat kulkevat
 * omien rastiensa kautta mahdollisimman läheltä.
 */
export function rebuildFromTracksWithForkings(nodes: CourseNode[], tracks: GpsTrack[], radius: number, forkings: number[][]): RebuiltCourse | null {
  const usable = tracks.filter((t) => t.pts.length >= 30 && t.forking && t.forking.length === forkings.length);
  if (usable.length < 2 || forkings.length === 0) return null;
  const start = nodes.findIndex((n) => n.kind === 'start');
  const finish = nodes.findIndex((n) => n.kind === 'finish');
  if (start < 0 || finish < 0) return null;
  // Lähin kohta jokaiselle rastille ja reitille.
  const near = nodes.map((n) =>
    usable.map((t) => {
      let d = Infinity, time = 0;
      for (let k = 0; k + 2 < t.pts.length; k += 3) {
        const dd = Math.hypot(t.pts[k + 1] - n.pos[0], t.pts[k + 2] - n.pos[1]);
        if (dd < d) {
          d = dd;
          time = t.pts[k];
        }
      }
      return { d, time };
    }),
  );
  const visitedTimes = (i: number) => near[i].filter((v) => v.d <= radius).map((v) => v.time);
  // Rastit, joiden kautta kulkee useampi juoksija; muut (esim. logot tai muiden ratojen ympyrät) jäävät pois.
  const cands = nodes
    .map((_, i) => i)
    .filter((i) => nodes[i].kind === 'control' && visitedTimes(i).length >= Math.min(2, usable.length))
    .sort((a, b) => median(visitedTimes(a)) - median(visitedTimes(b)));

  const letters = forkings.map((_, f) => [...new Set(usable.map((t) => t.forking![f]))].sort());
  // Palat: yhteisten rastien määrä ennen kutakin hajontakohtaa ja hajontakohdan koko.
  const pieces: ({ common: number } | { fork: number; per: number })[] = [];
  let num = 1;
  forkings.forEach((r, f) => {
    if (r[0] > num) pieces.push({ common: r[0] - num });
    pieces.push({ fork: f, per: r.length });
    num = r[r.length - 1] + 1;
  });
  const forkSize = pieces.reduce((a, p) => a + ('fork' in p ? p.per * letters[p.fork].length : p.common), 0);
  const tail = cands.length - forkSize;
  if (tail < 0) return null;
  pieces.push({ common: tail });

  const main = [start];
  const forks: RebuiltFork[] = [];
  const warnings: string[] = [];
  let pos = 0;
  let pending: { fork: number; branches: number[][]; letters: string[] } | null = null;
  for (const p of pieces) {
    if ('common' in p) {
      const chunk = cands.slice(pos, pos + p.common);
      pos += p.common;
      if (pending && chunk.length) {
        forks.push({ from: main[main.length - 1], to: chunk[0], branches: pending.branches, letters: pending.letters });
        pending = null;
      }
      main.push(...chunk);
      continue;
    }
    const chunk = cands.slice(pos, pos + p.per * letters[p.fork].length);
    pos += chunk.length;
    const f = p.fork;
    const inL = (k: number, L: string) => usable[k].forking![f] === L;
    // Kustannus: kirjaimen juoksijoiden keskimääräinen etäisyys rastista (katkaistu, jotta yksi harhareitti ei ratkaise).
    const cost = (i: number, L: string) => {
      const ds = near[i].filter((_, k) => inL(k, L)).map((v) => Math.min(v.d, radius * 3));
      return ds.length ? ds.reduce((a, b) => a + b, 0) / ds.length : radius * 3;
    };
    const pick = bestAssignment(chunk, letters[f], p.per, cost);
    if (!pick) {
      warnings.push(`Hajontakohdan ${f + 1} rasteja ei voitu jakaa haaroille.`);
      return null;
    }
    const branches = letters[f].map((L) =>
      (pick.get(L) ?? []).sort((a, b) => {
        const t = (i: number) => median(near[i].filter((_, k) => inL(k, L)).map((v) => v.time));
        return t(a) - t(b);
      }),
    );
    if (pending) {
      // Kaksi hajontakohtaa peräkkäin ilman yhteistä rastia välissä: sisäkkäisiä hajontoja ei vielä tueta.
      warnings.push(`Hajontakohdat ${pending.fork + 1} ja ${f + 1} ovat peräkkäin ilman yhteistä rastia; tarkista hajonnat.`);
    }
    pending = { fork: f, branches, letters: letters[f] };
  }
  if (pending) forks.push({ from: main[main.length - 1], to: finish, branches: pending.branches, letters: pending.letters });
  main.push(finish);
  return { main, forks, unusedLegs: [], addedLegs: [], warnings };
}

/**
 * Viestin osuuden rata GPS-reiteistä ja joukkueiden hajontakoodeista, kun GPS-sivu ei kerro hajontakohtia
 * (FORKINGS puuttuu esim. Jukolasta 2024 ja vanhemmista). Hajontarasti tunnistetaan siitä, että yhden
 * hajontakohdan yhden kirjaimen juoksijat kulkevat sen kautta selvästi lähempää kuin muut. Kirjaimet voivat
 * sattumalta kulkea pareittain (esim. kaikilla H-joukkueilla myös L), joten hajontakohta valitaan ehdokkaista
 * radan järjestyksessä: hajontakohdat ovat koodissa samassa järjestyksessä kuin radalla. Yhteisiä ovat rastit,
 * joiden kautta lähes kaikki kulkevat; muut ympyrät (esim. toisten osuuksien rastit) jäävät radan ulkopuolelle.
 */
export function rebuildFromTracksWithoutForkings(nodes: CourseNode[], tracks: GpsTrack[], radius: number): RebuiltCourse | null {
  const withCode = tracks.filter((t) => t.pts.length >= 30 && t.forking);
  if (withCode.length < 4) return null;
  const nf = withCode[0].forking!.length;
  const usable = withCode.filter((t) => t.forking!.length === nf);
  if (nf === 0 || usable.length < 4) return null;
  const start = nodes.findIndex((n) => n.kind === 'start');
  const finish = nodes.findIndex((n) => n.kind === 'finish');
  if (start < 0 || finish < 0) return null;
  const letters = Array.from({ length: nf }, (_, f) => [...new Set(usable.map((t) => t.forking![f]))].sort());
  // Ohitusaika suhteessa juoksijan maaliaikaan: juoksijoiden vauhtierot eivät sekoita rastien järjestystä.
  const total = usable.map((t) => {
    let d = Infinity, time = t.pts[t.pts.length - 3];
    for (let k = 0; k + 2 < t.pts.length; k += 3) {
      const dd = Math.hypot(t.pts[k + 1] - nodes[finish].pos[0], t.pts[k + 2] - nodes[finish].pos[1]);
      if (dd < d) {
        d = dd;
        time = t.pts[k];
      }
    }
    return Math.max(1, time);
  });
  const near = nodes.map((n) =>
    usable.map((t, ti) => {
      let d = Infinity, time = 0;
      for (let k = 0; k + 2 < t.pts.length; k += 3) {
        const dd = Math.hypot(t.pts[k + 1] - n.pos[0], t.pts[k + 2] - n.pos[1]);
        if (dd < d) {
          d = dd;
          time = t.pts[k];
        }
      }
      return { d, time: time / total[ti] };
    }),
  );
  type Opt = { f: number; L: string; sc: number };
  type Item = { i: number; time: number; opts: Opt[] | null };
  const items: Item[] = [];
  // Hajontarasti: yhden kirjaimen juoksijat kulkevat sen kautta (70 % säteen sisällä) ja selvästi lähempää
  // kuin muut (keskietäisyyksien ero, katkaistu 3 säteeseen). Yhteinen rasti: kaikki kulkevat läheltä eikä
  // mikään kirjain erotu. Ohi kulkeminen on tavallista, joten pelkkä läheisyys ei riitä hajontarastiin.
  const q = (xs: number[], p: number) => {
    const v = [...xs].sort((x, y) => x - y);
    return v[Math.min(v.length - 1, Math.floor(p * v.length))];
  };
  const mean = (xs: number[]) => xs.reduce((x, y) => x + Math.min(y, 3), 0) / xs.length;
  nodes.forEach((n, i) => {
    if (n.kind !== 'control') return;
    const ds = near[i].map((v) => v.d / radius);
    const allK = usable.map((_, k) => k);
    const timeOf = (ks: number[]) => median(ks.filter((k) => ds[k] <= 1).map((k) => near[i][k].time));
    const opts: Opt[] = [];
    for (let f = 0; f < nf; f++) {
      if (letters[f].length < 2) continue;
      for (const L of letters[f]) {
        const a = allK.filter((k) => usable[k].forking![f] === L).map((k) => ds[k]);
        const b = allK.filter((k) => usable[k].forking![f] !== L).map((k) => ds[k]);
        if (!a.length || !b.length) continue;
        const sep = mean(b) - mean(a);
        if (sep >= 0.4 && q(a, 0.7) <= 0.6) opts.push({ f, L, sc: sep });
      }
    }
    if (opts.length && Math.max(...opts.map((o) => o.sc)) >= 0.5) {
      const o = [...opts].sort((x, y) => y.sc - x.sc)[0];
      items.push({ i, time: timeOf(allK.filter((k) => usable[k].forking![o.f] === o.L)), opts });
      return;
    }
    if (q(ds, 0.7) <= 1) items.push({ i, time: timeOf(allK), opts: null });
  });
  items.sort((a, b) => a.time - b.time);

  // Hajontakohta valitaan radan järjestyksessä. Kohta sulkeutuu, kun sen jälkeen on tullut kaksi yhteistä
  // rastia; yksittäinen yhteinen rasti voi ajoittua haarojen väliin, koska haarojen juoksuajat vaihtelevat.
  const assigned = new Map<number, Item[]>();
  const lastSeen = new Map<number, number>();
  let commonsSeen = 0;
  let cur = 0;
  const commons: Item[] = [];
  for (const it of items) {
    if (!it.opts) {
      commons.push(it);
      commonsSeen++;
      continue;
    }
    // Kohta on valmis, kun yhteinen rasti on tullut ja kaikilla kirjaimilla on yhtä monta rastia.
    const complete = (f: number) => {
      const its = assigned.get(f) ?? [];
      const c = letters[f].map((L) => its.filter((x) => x.opts![0].L === L).length);
      return c[0] > 0 && c.every((x) => x === c[0]);
    };
    const isOpen = (f: number) => commonsSeen - lastSeen.get(f)! < 2 && !(commonsSeen > lastSeen.get(f)! && complete(f));
    const fs = [...new Set(it.opts.map((o) => o.f))]
      .filter((f) => !lastSeen.has(f) || isOpen(f))
      .filter((f) => assigned.has(f) || f >= cur)
      .sort((x, y) => x - y);
    if (!fs.length) continue;
    const f = fs.find((x) => assigned.has(x)) ?? fs[0];
    const o = it.opts.filter((x) => x.f === f).sort((x, y) => y.sc - x.sc)[0];
    assigned.set(f, [...(assigned.get(f) ?? []), { ...it, opts: [o] }]);
    lastSeen.set(f, commonsSeen);
    cur = Math.max(cur, f);
  }
  // Hajontakohta lohkona haarojen ohitusaikojen mediaanin kohdalle yhteisten rastien väliin.
  type Block = { time: number; common?: number; fork?: number };
  const blocks: Block[] = commons.map((c) => ({ time: c.time, common: c.i }));
  for (const [f, its] of assigned) blocks.push({ time: median(its.map((x) => x.time)), fork: f });
  blocks.sort((x, y) => x.time - y.time);
  const main = [start];
  const forks: RebuiltFork[] = [];
  const warnings: string[] = ['GPS-sivulla ei ollut hajontakohtia, joten ne pääteltiin reiteistä ja joukkueiden hajontakoodeista. Tarkista hajonnat.'];
  let pending: RebuiltFork | null = null;
  for (const bl of blocks) {
    if (bl.common != null) {
      if (pending) {
        pending.to = bl.common;
        forks.push(pending);
        pending = null;
      }
      main.push(bl.common);
      continue;
    }
    const f = bl.fork!;
    const ls = letters[f];
    const its = assigned.get(f)!;
    const branches = ls.map((L) => its.filter((x) => x.opts![0].L === L).sort((x, y) => x.time - y.time).map((x) => x.i));
    const sizes = new Set(branches.map((x) => x.length));
    if (sizes.size > 1) warnings.push(`Hajontakohdan ${f + 1} haaroissa on eri määrä rasteja; tarkista hajonnat.`);
    if (pending) {
      warnings.push(`Hajontakohdat ${pending.letters!.join('')} ja ${ls.join('')} ovat peräkkäin ilman yhteistä rastia; tarkista hajonnat.`);
      pending.to = main[main.length - 1];
      forks.push(pending);
    }
    pending = { from: main[main.length - 1], to: finish, branches, letters: ls };
  }
  if (pending) forks.push(pending);
  main.push(finish);
  if (!forks.length) return null;
  const found = new Set(forks.map((x) => letters.findIndex((ls) => ls === x.letters)));
  for (let f = 0; f < nf; f++) if (letters[f].length >= 2 && !found.has(f)) warnings.push(`Hajontakohtaa ${f + 1} ei löytynyt GPS-reiteistä; tarkista hajonnat.`);
  return { main, forks, unusedLegs: [], addedLegs: [], warnings };
}

/**
 * GPS-sivun FORKINGS-väli rastinumeroiksi: "12-14" tallentuu päätepisteinä [12, 14], mutta tarkoittaa
 * rasteja 12, 13 ja 14.
 */
export function expandForkings(f: number[][] | null): number[][] | null {
  if (!f) return null;
  return f.map((r) => (r.length === 2 && r[1] > r[0] + 1 ? Array.from({ length: r[1] - r[0] + 1 }, (_, k) => r[0] + k) : r));
}
