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
