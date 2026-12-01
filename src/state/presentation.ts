import { activeCourse, type ProjectData } from '../model/project';
import { courseGraph, courseVariations, forksOf, type CourseLeg } from '../model/forks';
import { legKey, type Course } from '../model/project';
import { routesOf, type Route } from '../model/routes';

/** Esitystilan tila. leg = näytettävän rastivälin järjestysnumero, null = koko rata. */
export interface Presentation {
  leg: number | null;
  /** true = pohjoinen ylös, false = rastiväli alhaalta ylös. */
  northUp: boolean;
  dim: boolean;
  /** Näytetäänkö jo käydyt rastivälit nykyisen lisäksi. */
  showPrevious: boolean;
  /** Nykyisen rastivälin piilotetut reitinvalinnat. */
  hiddenRoutes: string[];
  /** Nopeuskerroin siirtymille ja automaattiselle etenemiselle. */
  speed: number;
  /** Automaattinen eteneminen päällä. */
  playing: boolean;
  /** Välilyönti näyttää rastivälin kaikki reitinvalinnat kerralla (muuten yksi kerrallaan). */
  routesTogether: boolean;
  /** Piirretäänkö reitinvalinnat esitystilassa lainkaan. */
  showRoutes: boolean;
  /** Hajonnat: haara kerrallaan, rinnakkaiset haarat yhtä aikaa tai vain yksi hajontavariaatio. */
  forkMode: ForkMode;
  /** Valittu variaatio (courseVariations-indeksi), kun forkMode = 'single'. */
  variation: number;
}

export type ForkMode = 'sequence' | 'together' | 'single';
export const FORK_MODES: { id: ForkMode; label: string }[] = [
  { id: 'sequence', label: 'Haara kerrallaan' },
  { id: 'together', label: 'Hajonnat yhtä aikaa' },
  { id: 'single', label: 'Yksi hajonta' },
];

export const SPEED_MIN = 0.25;
export const SPEED_MAX = 4;

export const newPresentation = (): Presentation => ({
  leg: null,
  northUp: false,
  dim: false,
  showPrevious: false,
  hiddenRoutes: [],
  speed: 1,
  playing: false,
  routesTogether: false,
  showRoutes: true,
  forkMode: 'sequence',
  variation: 0,
});

/** Esitystilan askel: yksi tai useampi rinnakkain näytettävä rastiväli. */
export interface PresentStep {
  legs: CourseLeg[];
}

/** Hajontojen rinnakkaiset rastivälit samoihin askeliin: 1–2A, 1–2B ja 1–2C yhdessä, sitten 2A–3, 2B–3… */
function togetherKeys(p: ProjectData, c: Course): string[][] {
  const forkAt = new Map(forksOf(c).map((f) => [f.fromId, f]));
  const expanded = new Set<string>();
  const walk = (ids: string[], incoming: string[], mergeId: string | null): { steps: string[][]; tails: string[] } => {
    const steps: string[][] = [];
    let tails = incoming;
    const valid = ids.filter((id) => p.controls[id]);
    valid.forEach((id, i) => {
      if (tails.length) steps.push(tails.map((t) => legKey(t, id)));
      tails = [id];
      const fork = forkAt.get(id);
      if (!fork || expanded.has(fork.id)) return;
      expanded.add(fork.id);
      const next = valid[i + 1] ?? mergeId;
      const branches = fork.branches.map((b) => {
        const r = walk(b.controlIds, [id], next);
        const own = [...r.steps];
        if (next && r.tails.length) own.push(r.tails.map((t) => legKey(t, next)));
        return { steps: own, tails: r.tails };
      });
      const n = Math.max(0, ...branches.map((b) => b.steps.length));
      for (let k = 0; k < n; k++) steps.push(branches.flatMap((b) => b.steps[k] ?? []));
      tails = next ? [] : branches.flatMap((b) => b.tails);
    });
    return { steps, tails };
  };
  return walk(c.controlIds, [], null).steps;
}

/** Aktiivisen radan esitysaskeleet hajontatilan mukaan. */
export function presentationSteps(p: ProjectData, pr: Pick<Presentation, 'forkMode' | 'variation'>): PresentStep[] {
  const c = activeCourse(p);
  if (!c) return [];
  const legs = courseGraph(p, c).legs;
  if (!forksOf(c).length || pr.forkMode === 'sequence') return legs.map((l) => ({ legs: [l] }));
  const byKey = new Map(legs.map((l) => [l.key, l]));
  const seen = new Set<string>();
  const toStep = (keys: string[]): PresentStep => ({
    legs: keys.filter((k) => byKey.has(k) && !seen.has(k) && (seen.add(k), true)).map((k) => byKey.get(k)!),
  });
  let groups: string[][];
  if (pr.forkMode === 'single') {
    const vars = courseVariations(c);
    const v = vars[Math.min(Math.max(0, pr.variation), vars.length - 1)];
    groups = (v?.controlIds ?? []).slice(1).map((id, i) => [legKey(v.controlIds[i], id)]);
  } else groups = togetherKeys(p, c);
  return groups.map(toStep).filter((s) => s.legs.length > 0);
}

/** Aktiivisen radan hajontavariaatioiden kirjaimet (Yksi hajonta -valintaa varten). */
export function variationLabels(p: ProjectData): string[] {
  const c = activeCourse(p);
  return c && forksOf(c).length ? courseVariations(c).map((v) => v.letters) : [];
}

/** Aktiivisen radan rastivälit esitysjärjestyksessä (hajonnat haara kerrallaan). */
export function presentationLegs(p: ProjectData): CourseLeg[] {
  const c = activeCourse(p);
  return c ? courseGraph(p, c).legs : [];
}

const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/**
 * Rastiväli, jolle reitti kuuluu aktiivisella radalla. Ensisijaisesti reitin oma rastiväli;
 * jos reitti on piirretty ilman rastiväliä (tai toiselle radalle), se sijoitetaan välille,
 * jonka alku- ja loppurasti ovat lähimpänä reitin päitä.
 */
export function routeLegOnActive(p: ProjectData, r: Route, legs: CourseLeg[] = presentationLegs(p)): string | null {
  const c = activeCourse(p);
  if (!c || r.points.length < 2) return null;
  if (r.courseId === c.id && r.legKey && legs.some((l) => l.key === r.legKey)) return r.legKey;
  const a = r.points[0];
  const b = r.points[r.points.length - 1];
  let best: { key: string; score: number } | null = null;
  for (const l of legs) {
    const from = p.controls[l.fromId]?.pos;
    const to = p.controls[l.toId]?.pos;
    if (!from || !to) continue;
    const len = Math.max(1, dist(from, to));
    // Päiden on oltava lähellä rasteja suhteessa rastivälin pituuteen.
    const score = (dist(a, from) + dist(b, to)) / len;
    if (score < 0.35 && (!best || score < best.score)) best = { key: l.key, score };
  }
  return best?.key ?? null;
}

/** Rastivälin (tai askeleen rastivälien) näkyvät reitinvalinnat piirtojärjestyksessä (näppäimet 1–9). */
/** Esitystilassa näkyvät reitinvalinnat askeleella: ei mitään, jos reitit on kytketty pois. */
export function shownStepRoutes(p: ProjectData, pr: Presentation, step: PresentStep | undefined): Route[] {
  return pr.showRoutes ? legRoutes(p, step).filter((r) => !pr.hiddenRoutes.includes(r.id)) : [];
}

export function legRoutes(p: ProjectData, step: CourseLeg | PresentStep | undefined): Route[] {
  if (!step) return [];
  const keys = new Set('legs' in step ? step.legs.map((l) => l.key) : [step.key]);
  const legs = presentationLegs(p);
  return routesOf(p).filter((r) => {
    if (!r.visible || r.points.length < 2) return false;
    const k = routeLegOnActive(p, r, legs);
    return k !== null && keys.has(k);
  });
}

/** Rastivälit, jotka piirretään: nykyinen askel ja halutessa edelliset; koko rata, kun askelta ei ole valittu. */
export function shownLegKeys(p: ProjectData, pr: Presentation): Set<string> | null {
  const steps = presentationSteps(p, pr);
  if (pr.leg === null) return pr.forkMode === 'single' ? new Set(steps.flatMap((s) => s.legs.map((l) => l.key))) : null;
  const from = pr.showPrevious ? 0 : pr.leg;
  return new Set(steps.slice(from, pr.leg + 1).flatMap((s) => s.legs.map((l) => l.key)));
}

export type PresentationAction =
  | { type: 'presentLeg'; leg: number | null }
  | { type: 'presentStep'; dir: 1 | -1 }
  | { type: 'presentAdvance' }
  | { type: 'presentToggle'; what: 'northUp' | 'dim' | 'showPrevious' | 'playing' | 'routesTogether' | 'showRoutes' }
  | { type: 'presentRoute'; index: number }
  | { type: 'presentSpeed'; factor: number }
  | { type: 'presentForkMode'; mode?: ForkMode }
  | { type: 'presentVariation'; index: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function goTo(p: ProjectData, pr: Presentation, leg: number | null, hideRoutes: boolean): Presentation {
  const legs = presentationSteps(p, pr);
  const target = leg === null || legs.length === 0 ? null : clamp(leg, 0, legs.length - 1);
  const hidden = hideRoutes && pr.showRoutes && target !== null ? legRoutes(p, legs[target]).map((r) => r.id) : [];
  return { ...pr, leg: target, hiddenRoutes: hidden };
}

export function presentationReducer(p: ProjectData, pr: Presentation, a: PresentationAction): Presentation {
  const legs = presentationSteps(p, pr);
  switch (a.type) {
    case 'presentLeg':
      return goTo(p, pr, a.leg, false);
    case 'presentStep': {
      // ← ja →: koko radasta ensimmäiseen väliin ja ensimmäisestä takaisin koko rataan.
      if (pr.leg === null) return a.dir === 1 ? goTo(p, pr, 0, false) : goTo(p, pr, legs.length - 1, false);
      const next = pr.leg + a.dir;
      return goTo(p, pr, next < 0 || next >= legs.length ? null : next, false);
    }
    case 'presentAdvance': {
      // Välilyönti: ensin piilotetut reitinvalinnat yksi kerrallaan, sitten seuraava väli
      // (reitit piilossa), viimeisen jälkeen koko rata ja taas alusta.
      if (pr.leg !== null && pr.showRoutes) {
        const hidden = legRoutes(p, legs[pr.leg]).find((r) => pr.hiddenRoutes.includes(r.id));
        if (hidden && pr.routesTogether) return { ...pr, hiddenRoutes: [] };
        if (hidden) return { ...pr, hiddenRoutes: pr.hiddenRoutes.filter((id) => id !== hidden.id) };
      }
      if (pr.leg === null) return goTo(p, pr, 0, true);
      if (pr.leg + 1 >= legs.length) return { ...goTo(p, pr, null, false), playing: false };
      return goTo(p, pr, pr.leg + 1, true);
    }
    case 'presentToggle':
      // Reitit takaisin päälle: nykyisen välin reitit näkyvät heti.
      if (a.what === 'showRoutes') return { ...pr, showRoutes: !pr.showRoutes, hiddenRoutes: [] };
      return { ...pr, [a.what]: !pr[a.what] };
    case 'presentRoute': {
      if (pr.leg === null || !pr.showRoutes) return pr;
      const r = legRoutes(p, legs[pr.leg])[a.index];
      if (!r) return pr;
      const hidden = pr.hiddenRoutes.includes(r.id) ? pr.hiddenRoutes.filter((id) => id !== r.id) : [...pr.hiddenRoutes, r.id];
      return { ...pr, hiddenRoutes: hidden };
    }
    case 'presentSpeed':
      return { ...pr, speed: Math.round(clamp(pr.speed * a.factor, SPEED_MIN, SPEED_MAX) * 100) / 100 };
    case 'presentForkMode': {
      // Ilman tilaa valitaan seuraava (H). Askeljako muuttuu, joten aloitetaan koko radasta.
      const i = FORK_MODES.findIndex((m) => m.id === pr.forkMode);
      const mode = a.mode ?? FORK_MODES[(i + 1) % FORK_MODES.length].id;
      return mode === pr.forkMode ? pr : goTo(p, { ...pr, forkMode: mode }, null, false);
    }
    case 'presentVariation':
      return goTo(p, { ...pr, forkMode: 'single', variation: Math.max(0, a.index) }, null, false);
  }
}

/** Esitystilan näppäimet. Palauttaa null, jos näppäin ei kuulu esitystilaan. */
export function presentationKey(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean }):
  | PresentationAction
  | { type: 'exitPresentation' }
  | { type: 'toggleShortcuts' }
  | { type: 'toggleAnimation' }
  | null {
  if (e.ctrlKey || e.metaKey || e.altKey) return null;
  switch (e.key) {
    case 'Escape':
    case 'f':
    case 'F':
      return { type: 'exitPresentation' };
    case 'ArrowRight':
    case 'PageDown':
      return { type: 'presentStep', dir: 1 };
    case 'ArrowLeft':
    case 'PageUp':
      return { type: 'presentStep', dir: -1 };
    case ' ':
      return { type: 'presentAdvance' };
    case 'Home':
    case '0':
      return { type: 'presentLeg', leg: null };
    case '+':
      return { type: 'presentSpeed', factor: 1.25 };
    case '-':
      return { type: 'presentSpeed', factor: 0.8 };
    case '?':
      return { type: 'toggleShortcuts' };
  }
  const k = e.key.toUpperCase();
  if (k === 'P') return { type: 'presentToggle', what: 'northUp' };
  if (k === 'D') return { type: 'presentToggle', what: 'dim' };
  if (k === 'V') return { type: 'presentToggle', what: 'showPrevious' };
  if (k === 'A') return { type: 'presentToggle', what: 'playing' };
  if (k === 'N') return { type: 'toggleAnimation' };
  if (k === 'R') return { type: 'presentToggle', what: 'routesTogether' };
  if (k === 'T') return { type: 'presentToggle', what: 'showRoutes' };
  if (k === 'H') return { type: 'presentForkMode' };
  if (/^[1-9]$/.test(e.key)) return { type: 'presentRoute', index: Number(e.key) - 1 };
  return null;
}
