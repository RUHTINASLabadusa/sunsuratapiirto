import { legKey, newId, type Course, type ProjectData } from './project';

/**
 * Hajonnat. Rata koostuu "jonoista": päälinja (course.controlIds) ja hajontojen haarat.
 * Hajonta alkaa haarautumisrastista, joka on jonkin jonon rasti. Yhdistymisrasti on aina
 * saman jonon seuraava rasti (tai, jos haarautumisrasti on haaran viimeinen, ylemmän
 * hajonnan yhdistymisrasti). Näin yhdistymisrastin voi asettaa missä vaiheessa tahansa
 * siirtämällä rasteja jonon ja haaran välillä, eikä erillistä viittausta tarvitse pitää ajan tasalla.
 */
export interface Branch {
  id: string;
  letter: string;
  /** Haaran oma väri; puuttuessa käytetään radan väriä. */
  color?: string;
  controlIds: string[];
}

export interface Fork {
  id: string;
  /** Haarautumisrasti. */
  fromId: string;
  branches: Branch[];
}

/** Haarojen oletusvärit (SunSu-paletti). */
export const BRANCH_COLORS = ['#F63A64', '#3D5AFE', '#00A14D', '#FF6E3E', '#1FA9E8', '#EC058B', '#00A17D', '#140B0E'];

/** Jono: päälinja (branchId null) tai haara. */
export interface SeqRef {
  forkId: string | null;
  branchId: string | null;
}
export const MAIN: SeqRef = { forkId: null, branchId: null };

export const forksOf = (c: Course): Fork[] => c.forks ?? [];

export function seqIds(c: Course, ref: SeqRef): string[] {
  if (!ref.branchId) return c.controlIds;
  return forksOf(c).find((f) => f.id === ref.forkId)?.branches.find((b) => b.id === ref.branchId)?.controlIds ?? [];
}

export function sameSeq(a: SeqRef | null, b: SeqRef | null): boolean {
  return (a?.branchId ?? null) === (b?.branchId ?? null);
}

/** Missä jonoissa rasti on (sama rasti voi olla useassa haarassa). */
export function seqsContaining(c: Course, id: string): SeqRef[] {
  const out: SeqRef[] = [];
  if (c.controlIds.includes(id)) out.push(MAIN);
  for (const f of forksOf(c)) for (const b of f.branches) if (b.controlIds.includes(id)) out.push({ forkId: f.id, branchId: b.id });
  return out;
}

function withSeq(c: Course, ref: SeqRef, ids: string[]): Course {
  if (!ref.branchId) return { ...c, controlIds: ids };
  return {
    ...c,
    forks: forksOf(c).map((f) =>
      f.id !== ref.forkId ? f : { ...f, branches: f.branches.map((b) => (b.id === ref.branchId ? { ...b, controlIds: ids } : b)) },
    ),
  };
}

function updateCourse(p: ProjectData, id: string, f: (c: Course) => Course): ProjectData {
  return { ...p, courses: p.courses.map((c) => (c.id === id ? f(c) : c)) };
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

function nextLetters(c: Course, n: number): string[] {
  const used = new Set(forksOf(c).flatMap((f) => f.branches.map((b) => b.letter)));
  const out: string[] = [];
  for (const l of LETTERS) {
    if (out.length === n) break;
    if (!used.has(l)) out.push(l);
  }
  return out;
}

function newBranch(letter: string): Branch {
  return { id: newId('h'), letter, controlIds: [] };
}

/** Luo hajonnan rastista fromId (tai lisää haaran, jos rastista jo lähtee hajonta). */
export function addFork(p: ProjectData, courseId: string, fromId: string, branches = 2): { project: ProjectData; forkId: string; branchId: string } {
  const course = p.courses.find((c) => c.id === courseId)!;
  const existing = forksOf(course).find((f) => f.fromId === fromId);
  if (existing) return addBranch(p, courseId, existing.id);
  const fork: Fork = { id: newId('f'), fromId, branches: nextLetters(course, branches).map(newBranch) };
  return {
    project: updateCourse(p, courseId, (c) => ({ ...c, forks: [...forksOf(c), fork] })),
    forkId: fork.id,
    branchId: fork.branches[0].id,
  };
}

export function addBranch(p: ProjectData, courseId: string, forkId: string): { project: ProjectData; forkId: string; branchId: string } {
  const course = p.courses.find((c) => c.id === courseId)!;
  const [letter] = nextLetters(course, 1);
  const b = newBranch(letter ?? '?');
  return {
    project: updateCourse(p, courseId, (c) => ({
      ...c,
      forks: forksOf(c).map((f) => (f.id === forkId ? { ...f, branches: [...f.branches, b] } : f)),
    })),
    forkId,
    branchId: b.id,
  };
}

/** Poistaa haaran; viimeisen haaran mukana poistuu koko hajonta. */
export function removeBranch(p: ProjectData, courseId: string, forkId: string, branchId: string): ProjectData {
  const q = updateCourse(p, courseId, (c) => ({
    ...c,
    forks: forksOf(c)
      .map((f) => (f.id === forkId ? { ...f, branches: f.branches.filter((b) => b.id !== branchId) } : f))
      .filter((f) => f.branches.length > 0),
  }));
  return dropOrphanForks(q, courseId);
}

export function removeFork(p: ProjectData, courseId: string, forkId: string): ProjectData {
  const q = updateCourse(p, courseId, (c) => ({ ...c, forks: forksOf(c).filter((f) => f.id !== forkId) }));
  return dropOrphanForks(q, courseId);
}

/** Poistaa hajonnat, joiden haarautumisrasti ei enää ole radalla (esim. poistetun haaran sisäkkäiset hajonnat). */
export function dropOrphanForks(p: ProjectData, courseId: string): ProjectData {
  return updateCourse(p, courseId, (c) => {
    let forks = forksOf(c);
    for (;;) {
      const onCourse = new Set([...c.controlIds, ...forks.flatMap((f) => f.branches.flatMap((b) => b.controlIds))]);
      const kept = forks.filter((f) => onCourse.has(f.fromId));
      if (kept.length === forks.length) break;
      forks = kept;
    }
    return { ...c, forks };
  });
}

/** Lisää rastin jonoon: valitun rastin jälkeen tai jonon loppuun (päälinjalla ennen maalia). */
export function insertIntoSeq(p: ProjectData, courseId: string, ref: SeqRef, id: string, afterId: string | null): ProjectData {
  return updateCourse(p, courseId, (c) => {
    const ids = [...seqIds(c, ref)];
    const after = afterId ? ids.lastIndexOf(afterId) : -1;
    let at: number;
    if (after >= 0 && p.controls[ids[after]]?.kind !== 'finish') {
      at = after + 1;
      // Lähtöpaikan ja lähdön väliin ei tule rasteja.
      if (p.controls[ids[after]]?.kind === 'mapissue' && p.controls[ids[at]]?.kind === 'start') at += 1;
    }
    else at = ids.length > 0 && p.controls[ids[ids.length - 1]]?.kind === 'finish' ? ids.length - 1 : ids.length;
    ids.splice(at, 0, id);
    return withSeq(c, ref, ids);
  });
}

/** Poistaa rastin kaikista radan jonoista; jos se oli haarautumisrasti, hajonta poistuu. */
export function removeEverywhere(c: Course, id: string): Course {
  return {
    ...c,
    controlIds: c.controlIds.filter((x) => x !== id),
    forks: forksOf(c)
      .filter((f) => f.fromId !== id)
      .map((f) => ({ ...f, branches: f.branches.map((b) => ({ ...b, controlIds: b.controlIds.filter((x) => x !== id) })) })),
  };
}

/**
 * Asettaa hajonnan yhdistymisrastin. Rasti voi olla
 * - haarautumisrastin jonossa myöhemmin: välissä olevat rastit siirtyvät haaraan A (tai annettuun haaraan),
 * - jonkin haaran rasti: se ja sen jälkeiset rastit siirtyvät haarasta jonoon heti haarautumisrastin jälkeen.
 */
export function setMerge(p: ProjectData, courseId: string, forkId: string, controlId: string, intoBranchId?: string): ProjectData {
  return updateCourse(p, courseId, (c) => {
    const fork = forksOf(c).find((f) => f.id === forkId);
    if (!fork) return c;
    const parent = seqsContaining(c, fork.fromId)[0];
    if (!parent) return c;
    const parentIds = seqIds(c, parent);
    const fi = parentIds.indexOf(fork.fromId);
    const mi = parentIds.indexOf(controlId);
    if (mi > fi) {
      const between = parentIds.slice(fi + 1, mi);
      const target = intoBranchId ?? fork.branches[0].id;
      let out = withSeq(c, parent, [...parentIds.slice(0, fi + 1), ...parentIds.slice(mi)]);
      out = withSeq(out, { forkId, branchId: target }, [...seqIds(out, { forkId, branchId: target }), ...between]);
      return out;
    }
    const b = fork.branches.find((x) => x.controlIds.includes(controlId));
    if (!b) return c;
    const bi = b.controlIds.indexOf(controlId);
    const moved = b.controlIds.slice(bi);
    let out = withSeq(c, { forkId, branchId: b.id }, b.controlIds.slice(0, bi));
    const ids = seqIds(out, parent);
    out = withSeq(out, parent, [...ids.slice(0, fi + 1), ...moved, ...ids.slice(fi + 1)]);
    return out;
  });
}

/** Rata solmuina ja rastiväleinä kulkujärjestyksessä. */
export interface CourseNode {
  controlId: string;
  /** Rastin tunniste kartalla (esim. "3", "3A" tai rastikoodi), lähdöllä ja maalilla null. */
  label: string | null;
  color: string;
  seq: SeqRef;
  letter: string | null;
  /** Esiintymän tunniste (sama rasti voi olla radalla useasti): `${controlId}|${haara}|${n}`. */
  key: string;
}
export interface CourseLeg {
  key: string;
  fromId: string;
  toId: string;
  color: string;
  branchId: string | null;
  /** Rastiesiintymät (CourseNode.key), joiden välillä rastiväli kulkee; sama rasti voi olla radalla useasti. */
  nodeKeys: string[];
}
export interface CourseGraph {
  nodes: CourseNode[];
  legs: CourseLeg[];
  /** Hajontojen yhdistymisrastit forkId → controlId | null. */
  merges: Record<string, string | null>;
}

/** Käy radan läpi: päälinja ja hajonnat (myös sisäkkäiset). */
export function courseGraph(p: ProjectData, c: Course, numbering: 'order' | 'code' = c.numbering ?? 'order'): CourseGraph {
  const forks = forksOf(c);
  const forkAt = new Map(forks.map((f) => [f.fromId, f]));
  const nodes: CourseNode[] = [];
  const legs: CourseLeg[] = [];
  const merges: Record<string, string | null> = {};
  const occurrences = new Map<string, number>();
  const expanded = new Set<string>();
  /** Rastin viimeisin esiintymä ja rastivälit, jotka odottavat kohderastinsa esiintymää. */
  const lastKey = new Map<string, string>();
  const pending: CourseLeg[] = [];
  const leg = (fromId: string, toId: string | null, color: string, branchId: string | null) => {
    if (!toId || !p.controls[fromId] || !p.controls[toId]) return;
    const key = legKey(fromId, toId);
    let l = legs.find((x) => x.key === key);
    if (!l) {
      l = { key, fromId, toId, color, branchId, nodeKeys: [] };
      legs.push(l);
    }
    const from = lastKey.get(fromId);
    if (from && !l.nodeKeys.includes(from)) l.nodeKeys.push(from);
    if (!pending.includes(l)) pending.push(l);
  };

  /**
   * Käy jonon läpi. lastIds: rastit, joista viiva tulee jonon ensimmäiseen rastiin.
   * mergeId: mihin jonon loppu yhdistyy. Palauttaa juoksevan numeron ja viimeiset rastit.
   */
  const walk = (
    ids: string[],
    num: number,
    ref: SeqRef,
    color: string,
    letter: string | null,
    incoming: string[],
    mergeId: string | null,
  ): { num: number; tails: string[] } => {
    let tails = incoming;
    const branchId = ref.branchId;
    const valid = ids.filter((id) => p.controls[id]);
    valid.forEach((id, i) => {
      for (const t of tails) leg(t, id, color, branchId);
      const ctrl = p.controls[id];
      let label: string | null = null;
      if (ctrl.kind === 'control') {
        num += 1;
        label = numbering === 'code' ? ctrl.code : `${num}${letter ?? ''}`;
      }
      const base = `${id}|${ref.branchId ?? ''}`;
      const n = occurrences.get(base) ?? 0;
      occurrences.set(base, n + 1);
      const nodeKey = `${base}|${n}`;
      nodes.push({ controlId: id, label, color, seq: ref, letter, key: nodeKey });
      lastKey.set(id, nodeKey);
      for (let j = pending.length - 1; j >= 0; j--) {
        if (pending[j].toId !== id) continue;
        if (!pending[j].nodeKeys.includes(nodeKey)) pending[j].nodeKeys.push(nodeKey);
        pending.splice(j, 1);
      }
      tails = [id];
      const fork = forkAt.get(id);
      if (fork && !expanded.has(fork.id)) {
        expanded.add(fork.id);
        const next = valid[i + 1] ?? mergeId;
        merges[fork.id] = next ?? null;
        let maxNum = num;
        const forkTails: string[] = [];
        for (const b of fork.branches) {
          const bColor = b.color ?? c.color;
          const r = walk(b.controlIds, num, { forkId: fork.id, branchId: b.id }, bColor, b.letter, [id], next ?? null);
          maxNum = Math.max(maxNum, r.num);
          forkTails.push(...r.tails);
          // Haaran viimeisestä rastista viiva yhdistymisrastiin haaran värillä.
          if (next) for (const t of r.tails) leg(t, next, bColor, b.id);
        }
        num = maxNum;
        // Seuraavaan rastiin ei piirretä suoraa viivaa haarautumisrastista, koska haarat hoitavat sen.
        tails = next ? [] : forkTails;
      }
    });
    return { num, tails };
  };
  walk(c.controlIds, 0, MAIN, c.color, null, [], null);
  return { nodes, legs, merges };
}

/** Hajonnan tiivis kuvaus sivupaneeliin: haaran rastien tunnisteet. */
export function branchSummary(g: CourseGraph, branchId: string): string[] {
  return g.nodes.filter((n) => n.seq.branchId === branchId && n.label).map((n) => n.label!);
}

export function setBranchColor(p: ProjectData, courseId: string, forkId: string, branchId: string, color: string): ProjectData {
  return updateCourse(p, courseId, (c) => ({
    ...c,
    forks: forksOf(c).map((f) => (f.id !== forkId ? f : { ...f, branches: f.branches.map((b) => (b.id === branchId ? { ...b, color } : b)) })),
  }));
}

/** Hajonnat, joiden yhdistymisrastiksi rasti voidaan asettaa. */
export function mergeCandidates(p: ProjectData, c: Course, controlId: string): Fork[] {
  const g = courseGraph(p, c);
  return forksOf(c).filter((f) => {
    if (g.merges[f.id] === controlId || f.fromId === controlId) return false;
    if (f.branches.some((b) => b.controlIds.includes(controlId))) return true;
    const parent = seqsContaining(c, f.fromId)[0];
    if (!parent) return false;
    const ids = seqIds(c, parent);
    return ids.indexOf(controlId) > ids.indexOf(f.fromId);
  });
}

/** Rastin tunniste radalla (L, M, 3, 3A…) kaikista haaroista. */
export function controlLabels(p: ProjectData, g: CourseGraph, controlId: string): string {
  const kind = p.controls[controlId]?.kind;
  if (kind === 'mapissue') return 'LP';
  if (kind === 'start') return 'L';
  if (kind === 'finish') return 'M';
  return g.nodes
    .filter((n) => n.controlId === controlId && n.label)
    .map((n) => n.label)
    .join('/');
}

/**
 * Siirtää rastin esiintymän jonosta toiseen tai saman jonon sisällä (järjestelytila).
 * toIndex on paikka kohdejonossa ennen siirtoa. Lähtö pysyy päälinjan alussa ja maali lopussa.
 */
export function moveInCourse(p: ProjectData, courseId: string, from: SeqRef, fromIndex: number, to: SeqRef, toIndex: number): ProjectData {
  const q = updateCourse(p, courseId, (c) => {
    const src = [...seqIds(c, from)];
    const [id] = src.splice(fromIndex, 1);
    if (!id) return c;
    let out = withSeq(c, from, src);
    const dst = [...seqIds(out, to)];
    let at = sameSeq(from, to) && fromIndex < toIndex ? toIndex - 1 : toIndex;
    if (!to.branchId) {
      // Lähtöpaikka ja lähtö pysyvät päälinjan alussa.
      let head = 0;
      while (head < dst.length && ['mapissue', 'start'].includes(p.controls[dst[head]]?.kind ?? '')) head++;
      at = Math.max(head, at);
      if (dst.length > 0 && p.controls[dst[dst.length - 1]]?.kind === 'finish') at = Math.min(dst.length - 1, at);
    }
    at = Math.max(0, Math.min(dst.length, at));
    dst.splice(at, 0, id);
    out = withSeq(out, to, dst);
    return out;
  });
  return dropOrphanForks(q, courseId);
}

/** Hajontavariaatioiden enimmäismäärä (vienti ja esitystila). */
export const MAX_VARIATIONS = 500;

export interface Variation {
  /** Radan nimi ja haarakirjaimet (esim. "Rata 1 AB"); ilman hajontoja pelkkä nimi. */
  name: string;
  /** Haarakirjaimet kulkujärjestyksessä (esim. "AB"). */
  letters: string;
  controlIds: string[];
}

/** Radan kaikki kulkujärjestykset haarayhdistelmittäin. Sama hajonta avataan vain ensimmäisellä kerralla. */
export function courseVariations(c: Course): Variation[] {
  const forkAt = new Map(forksOf(c).map((f) => [f.fromId, f]));
  const out: Omit<Variation, 'name'>[] = [];
  const go = (queue: string[], acc: string[], letters: string, used: Set<string>) => {
    if (out.length >= MAX_VARIATIONS) return;
    const i = queue.findIndex((id) => {
      const f = forkAt.get(id);
      return f && !used.has(f.id) && f.branches.length > 0;
    });
    if (i < 0) {
      out.push({ letters, controlIds: [...acc, ...queue] });
      return;
    }
    const fork = forkAt.get(queue[i])!;
    const prefix = [...acc, ...queue.slice(0, i + 1)];
    const rest = queue.slice(i + 1);
    const nextUsed = new Set(used).add(fork.id);
    for (const b of fork.branches) go([...b.controlIds, ...rest], prefix, letters + b.letter, nextUsed);
  };
  go(c.controlIds, [], '', new Set());
  return out.map((v) => ({ ...v, name: out.length > 1 ? `${c.name} ${v.letters}` : c.name }));
}
