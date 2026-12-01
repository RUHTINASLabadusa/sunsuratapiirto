import { activeCourse, type ProjectData } from '../model/project';
import { courseGraph, type CourseLeg } from '../model/forks';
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
}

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
});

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

/** Rastivälin näkyvät reitinvalinnat piirtojärjestyksessä (näppäimet 1–9). */
export function legRoutes(p: ProjectData, leg: CourseLeg | undefined): Route[] {
  if (!leg) return [];
  const legs = presentationLegs(p);
  return routesOf(p).filter((r) => r.visible && r.points.length > 1 && routeLegOnActive(p, r, legs) === leg.key);
}

/** Rastivälit, jotka piirretään: nykyinen ja halutessa edelliset; koko rata, kun väliä ei ole valittu. */
export function shownLegKeys(p: ProjectData, pr: Presentation): Set<string> | null {
  if (pr.leg === null) return null;
  const legs = presentationLegs(p);
  const from = pr.showPrevious ? 0 : pr.leg;
  return new Set(legs.slice(from, pr.leg + 1).map((l) => l.key));
}

export type PresentationAction =
  | { type: 'presentLeg'; leg: number | null }
  | { type: 'presentStep'; dir: 1 | -1 }
  | { type: 'presentAdvance' }
  | { type: 'presentToggle'; what: 'northUp' | 'dim' | 'showPrevious' | 'playing' | 'routesTogether' }
  | { type: 'presentRoute'; index: number }
  | { type: 'presentSpeed'; factor: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

function goTo(p: ProjectData, pr: Presentation, leg: number | null, hideRoutes: boolean): Presentation {
  const legs = presentationLegs(p);
  const target = leg === null || legs.length === 0 ? null : clamp(leg, 0, legs.length - 1);
  const hidden = hideRoutes && target !== null ? legRoutes(p, legs[target]).map((r) => r.id) : [];
  return { ...pr, leg: target, hiddenRoutes: hidden };
}

export function presentationReducer(p: ProjectData, pr: Presentation, a: PresentationAction): Presentation {
  const legs = presentationLegs(p);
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
      if (pr.leg !== null) {
        const hidden = legRoutes(p, legs[pr.leg]).find((r) => pr.hiddenRoutes.includes(r.id));
        if (hidden && pr.routesTogether) return { ...pr, hiddenRoutes: [] };
        if (hidden) return { ...pr, hiddenRoutes: pr.hiddenRoutes.filter((id) => id !== hidden.id) };
      }
      if (pr.leg === null) return goTo(p, pr, 0, true);
      if (pr.leg + 1 >= legs.length) return { ...goTo(p, pr, null, false), playing: false };
      return goTo(p, pr, pr.leg + 1, true);
    }
    case 'presentToggle':
      return { ...pr, [a.what]: !pr[a.what] };
    case 'presentRoute': {
      if (pr.leg === null) return pr;
      const r = legRoutes(p, legs[pr.leg])[a.index];
      if (!r) return pr;
      const hidden = pr.hiddenRoutes.includes(r.id) ? pr.hiddenRoutes.filter((id) => id !== r.id) : [...pr.hiddenRoutes, r.id];
      return { ...pr, hiddenRoutes: hidden };
    }
    case 'presentSpeed':
      return { ...pr, speed: Math.round(clamp(pr.speed * a.factor, SPEED_MIN, SPEED_MAX) * 100) / 100 };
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
  if (/^[1-9]$/.test(e.key)) return { type: 'presentRoute', index: Number(e.key) - 1 };
  return null;
}
