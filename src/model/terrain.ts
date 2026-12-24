import type { Point } from '../geo/affine';
import { newId, type ProjectData } from './project';

/**
 * Maastokohteet (versio 3, vaihe 4). Kohdelista perustuu ISOM 2017-2 -karttamerkkeihin ja
 * IOF-rastimääritteiden kohdesarakkeeseen, joten samaa tyyppiä voi käyttää myöhemmin rastimääritteenä.
 */
export type TerrainGroup = 'muoto' | 'kallio' | 'vesi' | 'kasvillisuus' | 'rakenne';

export interface TerrainTypeDef {
  id: string;
  label: string;
  /** ISOM 2017-2 -numero, jos kohteella on oma merkki. */
  isom?: string;
  group: TerrainGroup;
}

export const TERRAIN_GROUPS: { id: TerrainGroup; label: string; color: string }[] = [
  { id: 'muoto', label: 'Maastonmuodot', color: '#FF6E3E' },
  { id: 'kallio', label: 'Kallio ja kivet', color: '#F63A64' },
  { id: 'vesi', label: 'Vesi ja suo', color: '#3D5AFE' },
  { id: 'kasvillisuus', label: 'Kasvillisuus', color: '#00A14D' },
  { id: 'rakenne', label: 'Rakenteet', color: '#EC058B' },
];

export const TERRAIN_TYPES = [
  { id: 'kumpare', label: 'Kumpare', isom: '101', group: 'muoto' },
  { id: 'pieni-kumpare', label: 'Pieni kumpare', isom: '109', group: 'muoto' },
  { id: 'pitka-kumpare', label: 'Pitkänomainen kumpare', isom: '110', group: 'muoto' },
  { id: 'nena', label: 'Nenä', group: 'muoto' },
  { id: 'notko', label: 'Notko', group: 'muoto' },
  { id: 'satula', label: 'Satula', group: 'muoto' },
  { id: 'terassi', label: 'Terassi', group: 'muoto' },
  { id: 'rinne', label: 'Rinne', group: 'muoto' },
  { id: 'kayramuoto', label: 'Käyrän muoto', isom: '101', group: 'muoto' },
  { id: 'painanne', label: 'Painanne', isom: '111', group: 'muoto' },
  { id: 'kuoppa', label: 'Kuoppa', isom: '112', group: 'muoto' },
  { id: 'torma', label: 'Törmä', isom: '104', group: 'muoto' },
  { id: 'valli', label: 'Valli', isom: '105', group: 'muoto' },
  { id: 'uoma', label: 'Uoma', isom: '107', group: 'muoto' },
  { id: 'jyrkanne', label: 'Jyrkänne', isom: '202', group: 'kallio' },
  { id: 'kivi', label: 'Kivi', isom: '204', group: 'kallio' },
  { id: 'iso-kivi', label: 'Iso kivi', isom: '205', group: 'kallio' },
  { id: 'kiviryhma', label: 'Kiviryhmä', isom: '207', group: 'kallio' },
  { id: 'kivikko', label: 'Kivikko', isom: '208', group: 'kallio' },
  { id: 'luola', label: 'Kalliokuoppa tai luola', isom: '203', group: 'kallio' },
  { id: 'avokallio', label: 'Avokallio', isom: '214', group: 'kallio' },
  { id: 'lampi', label: 'Lampi', isom: '301', group: 'vesi' },
  { id: 'vesikuoppa', label: 'Vesikuoppa', isom: '303', group: 'vesi' },
  { id: 'puro', label: 'Puro tai oja', isom: '304', group: 'vesi' },
  { id: 'suo', label: 'Suo', isom: '308', group: 'vesi' },
  { id: 'suon-reuna', label: 'Suon reuna', isom: '308', group: 'vesi' },
  { id: 'lahde', label: 'Lähde', isom: '312', group: 'vesi' },
  { id: 'aukea', label: 'Aukea', isom: '401', group: 'kasvillisuus' },
  { id: 'aukean-reuna', label: 'Aukean reuna', isom: '401', group: 'kasvillisuus' },
  { id: 'tiheikko', label: 'Tiheikkö', isom: '408', group: 'kasvillisuus' },
  { id: 'tiheikon-reuna', label: 'Tiheikön reuna', isom: '408', group: 'kasvillisuus' },
  { id: 'kuvioraja', label: 'Kasvillisuusraja', isom: '416', group: 'kasvillisuus' },
  { id: 'puu', label: 'Erottuva puu', isom: '417', group: 'kasvillisuus' },
  { id: 'pensas', label: 'Pensas', isom: '418', group: 'kasvillisuus' },
  { id: 'polku', label: 'Polku tai tie', isom: '505', group: 'rakenne' },
  { id: 'risteys', label: 'Polkujen risteys', isom: '505', group: 'rakenne' },
  { id: 'voimalinja', label: 'Voimalinja', isom: '510', group: 'rakenne' },
  { id: 'aita', label: 'Aita tai muuri', isom: '516', group: 'rakenne' },
  { id: 'rakennus', label: 'Rakennus', isom: '521', group: 'rakenne' },
  { id: 'raunio', label: 'Raunio', isom: '523', group: 'rakenne' },
  { id: 'torni', label: 'Torni', isom: '524', group: 'rakenne' },
  { id: 'kiviraunio', label: 'Kiviraunio', isom: '526', group: 'rakenne' },
  { id: 'ruokintapaikka', label: 'Ruokintapaikka', isom: '527', group: 'rakenne' },
  { id: 'rakenne', label: 'Muu rakenne', isom: '531', group: 'rakenne' },
] as const satisfies readonly TerrainTypeDef[];

export type TerrainType = (typeof TERRAIN_TYPES)[number]['id'];

/** Kuka kohteen on merkinnyt: paikallinen tunnistus, tekoäly (vaihe 5) tai käyttäjä. */
export type TerrainSource = 'paikallinen' | 'tekoaly' | 'kasin';

export interface TerrainFeature {
  id: string;
  type: TerrainType;
  pos: Point;
  /** Varmuus 0–1. */
  conf: number;
  source: TerrainSource;
}

/** Rastin kohde: ehdotus, kunnes käyttäjä vahvistaa sen (ok). */
export interface ControlFeature {
  type: TerrainType;
  conf: number;
  source: TerrainSource;
  ok?: boolean;
}

const BY_ID = new Map<string, TerrainTypeDef>(TERRAIN_TYPES.map((t) => [t.id, t]));
const COLOR = new Map(TERRAIN_GROUPS.map((g) => [g.id, g.color]));

export const terrainType = (id: string): TerrainTypeDef | undefined => BY_ID.get(id);
export const terrainLabel = (id: string) => BY_ID.get(id)?.label ?? id;
export const terrainColor = (id: string) => COLOR.get(BY_ID.get(id)?.group ?? 'rakenne')!;

/** Tätä epävarmemmat ehdotukset merkitään tarkistettaviksi. */
export const SURE = 0.6;

export function addTerrain(p: ProjectData, pos: Point, type: TerrainType): { project: ProjectData; id: string } {
  const id = newId('k');
  return { project: { ...p, terrain: [...(p.terrain ?? []), { id, type, pos, conf: 1, source: 'kasin' }] }, id };
}

/** Käsin muutettu kohde on varma, eikä uusi tunnistus korvaa sitä. */
export function updateTerrain(p: ProjectData, id: string, patch: Partial<Pick<TerrainFeature, 'type' | 'pos'>>): ProjectData {
  return { ...p, terrain: (p.terrain ?? []).map((f) => (f.id === id ? { ...f, ...patch, conf: 1, source: 'kasin' } : f)) };
}

export function removeTerrain(p: ProjectData, id: string): ProjectData {
  return { ...p, terrain: (p.terrain ?? []).filter((f) => f.id !== id) };
}

/**
 * Uusi tunnistus korvaa saman lähteen aiemmat kohteet (replace), mutta käsin merkityt ja toisen lähteen kohteet
 * säilyvät. Uusi kohde jää pois, jos samassa paikassa on jo käsin merkitty tai samantyyppinen kohde.
 */
export function mergeTerrain(old: TerrainFeature[] | undefined, found: TerrainFeature[], tolPx: number, source: TerrainSource = 'paikallinen', replace = true): TerrainFeature[] {
  const kept = (old ?? []).filter((f) => !replace || f.source !== source);
  // Vain näihin tyyppeihin tai käsin merkittyihin voi osua, joten vertailu pysyy nopeana.
  const types = new Set(found.map((f) => f.type));
  const near = kept.filter((f) => f.source === 'kasin' || types.has(f.type));
  const taken = (f: TerrainFeature) => near.some((m) => (m.source === 'kasin' || m.type === f.type) && Math.hypot(m.pos[0] - f.pos[0], m.pos[1] - f.pos[1]) <= tolPx);
  return [...found.filter((f) => !taken(f)), ...kept];
}

/** Asettaa rastin kohteen. null poistaa sen. */
export function setControlFeature(p: ProjectData, controlId: string, feature: ControlFeature | null): ProjectData {
  const c = p.controls[controlId];
  if (!c) return p;
  const { feature: _old, ...rest } = c;
  return { ...p, controls: { ...p.controls, [controlId]: feature ? { ...rest, feature } : rest } };
}

/** Lisää ehdotukset rasteille, joiden kohdetta käyttäjä ei ole vielä vahvistanut eikä tekoäly tulkinnut. */
export function applySuggestions(p: ProjectData, s: Record<string, { type: TerrainType; conf: number } | null>): ProjectData {
  let next = p;
  for (const [id, x] of Object.entries(s)) {
    const c = next.controls[id];
    if (!c || c.feature?.ok || c.feature?.source === 'tekoaly') continue;
    next = setControlFeature(next, id, x ? { ...x, source: 'paikallinen' } : null);
  }
  return next;
}

/** Paikallinen tunnistus on varma selvistä pistemerkeistä: jos tekoäly on eri mieltä, käyttäjä ratkaisee. */
const LOCAL_CLEAR = 0.8;

/**
 * Yhdistää tekoälyn vastaukset paikallisiin ehdotuksiin. Sama tulos vahvistaa ehdotusta, ja muuten tekoälyn
 * tulkinta korvaa sen, paitsi selvän pistemerkin kohdalla. Vahvistettuja kohteita ei muuteta.
 */
export function applyAiControls(p: ProjectData, answers: Record<string, { type: TerrainType | null; conf: number; number: string | null }>): ProjectData {
  const controls = { ...p.controls };
  for (const [id, a] of Object.entries(answers)) {
    const c = controls[id];
    if (!c) continue;
    const old = c.feature;
    let feature = old;
    if (a.type && !old?.ok) {
      if (old?.type === a.type) feature = { ...old, conf: Math.max(old.conf, a.conf, 0.95 * Math.min(1, old.conf + a.conf)) };
      else if (old?.source === 'paikallinen' && old.conf >= LOCAL_CLEAR) feature = { ...old, conf: SURE - 0.05 };
      else feature = { type: a.type, conf: a.conf, source: 'tekoaly' };
    }
    controls[id] = { ...c, ...(feature ? { feature } : {}), ...(a.number ? { mapNumber: a.number } : {}) };
  }
  return { ...p, controls };
}

/** Vahvistaa rastien ehdotukset, joiden varmuus on vähintään minConf. */
export function confirmFeatures(p: ProjectData, ids: string[], minConf = 0): ProjectData {
  let next = p;
  for (const id of ids) {
    const f = next.controls[id]?.feature;
    if (f && !f.ok && f.conf >= minConf) next = setControlFeature(next, id, { ...f, ok: true });
  }
  return next;
}

/** Kohteiden määrät tyypeittäin, yleisin ensin. */
export function terrainCounts(features: TerrainFeature[]): { type: TerrainType; count: number }[] {
  const m = new Map<TerrainType, number>();
  for (const f of features) m.set(f.type, (m.get(f.type) ?? 0) + 1);
  return [...m].map(([type, count]) => ({ type, count })).sort((a, b) => b.count - a.count);
}

/** Tarkistaa tiedostosta luetut maastokohteet; tuntemattomat ja vialliset jätetään pois. */
export function parseTerrain(data: unknown): TerrainFeature[] {
  if (!Array.isArray(data)) return [];
  return data.filter(
    (f): f is TerrainFeature =>
      !!f && typeof f.id === 'string' && BY_ID.has(f.type) && Array.isArray(f.pos) && f.pos.length === 2 && f.pos.every(Number.isFinite) && typeof f.conf === 'number',
  );
}
