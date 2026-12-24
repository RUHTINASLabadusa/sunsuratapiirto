import type { Point } from '../geo/affine';
import { metersPerPixel, type Georef } from '../geo/georef';
import { landformsAt } from '../geo/landform';
import { getMmlKey } from '../georef/background';
import { activeCourse, courseControlIds, newId, type ProjectData } from '../model/project';
import { applySuggestions, mergeTerrain, type TerrainType } from '../model/terrain';
import { ISOM_METERS_PER_MM, MIN_PX_PER_MM, type FoundTerrain } from './terrain';

export interface TerrainRequest {
  url: string;
  width: number;
  /** ISOM-millimetri kartan pikseleinä. */
  mm: number;
  /** Rastit, joille ehdotetaan kohde (kartan pikseleinä). */
  points: Record<string, Point>;
}

type Suggestion = { type: TerrainType; conf: number };

export interface TerrainResult {
  suggestions: Record<string, Suggestion | null>;
  found: FoundTerrain[];
}

interface MapInfo {
  url: string;
  width: number;
  height: number;
  georef: Georef | null;
}

/**
 * Karttamerkkien millimetri kartan pikseleinä. Metsäkartan merkit on mitoitettu mittakaavaan 1:15 000
 * ja suurennettu muihin, joten millimetri on aina 15 m maastossa. Sprinttikartassa merkit ovat
 * kartan omassa mittakaavassa. Ilman kohdistusta oletetaan 300 dpi:n kuva.
 */
export function symbolMm(p: ProjectData, map: Pick<MapInfo, 'width' | 'height' | 'georef'>): number {
  const metres = p.mapScale <= 5000 ? p.mapScale / 1000 : ISOM_METERS_PER_MM;
  const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : ((p.mapScale / 1000) * 25.4) / 300;
  return metres / mpp;
}

function runWorker(req: TerrainRequest): Promise<TerrainResult> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./terrainWorker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (e: MessageEvent<{ ok: boolean; result?: TerrainResult; error?: string }>) => {
      worker.terminate();
      if (e.data.ok) resolve(e.data.result!);
      else reject(new Error(e.data.error));
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message || 'Kohdetunnistus epäonnistui.'));
    };
    worker.postMessage(req);
  });
}

export interface TerrainRun {
  /** Lisää tuloksen projektiin (sen hetkiseen, koska projekti voi muuttua tunnistuksen aikana). */
  apply: (p: ProjectData) => ProjectData;
  count: number;
  warnings: string[];
}

/** Tunnistaa kartan maastokohteet ja ehdottaa kohteen aktiivisen radan rasteille. */
export async function runTerrain(p: ProjectData, map: MapInfo): Promise<TerrainRun> {
  const course = activeCourse(p);
  const ids = (course ? courseControlIds(course) : []).filter((id) => p.controls[id]?.kind === 'control' && !p.controls[id].feature?.ok);
  const points = Object.fromEntries(ids.map((id) => [id, p.controls[id].pos]));
  const mm = symbolMm(p, map);
  const warnings: string[] = [];
  if (mm < MIN_PX_PER_MM) warnings.push('Karttakuvan tarkkuus on pieni, joten pienimmät merkit voivat jäädä tunnistamatta.');
  const r = await runWorker({ url: map.url, width: map.width, mm, points });
  const suggestions = await refine(r.suggestions, points, map.georef, warnings);
  const found = r.found.map((f) => ({ id: newId('k'), type: f.type, pos: f.pos.map((v) => Math.round(v * 10) / 10) as Point, conf: Math.round(f.conf * 100) / 100, source: 'paikallinen' as const }));
  return {
    count: found.length,
    warnings,
    apply: (now) => applySuggestions({ ...now, terrain: mergeTerrain(now.terrain, found, 0.5 * mm) }, suggestions),
  };
}

/** Pelkän käyrän tai tyhjän kohdalla maastonmuoto päätellään korkeusmallista, jos kartalla on kohdistus ja MML-avain. */
async function refine(s: TerrainResult['suggestions'], points: Record<string, Point>, georef: Georef | null, warnings: string[]): Promise<TerrainResult['suggestions']> {
  const open = Object.keys(s).filter((id) => !s[id] || s[id].type === 'kayramuoto');
  const key = getMmlKey();
  if (!open.length || !georef || !key) return s;
  try {
    const forms = await landformsAt(georef, Object.fromEntries(open.map((id) => [id, points[id]])), key);
    return { ...s, ...Object.fromEntries(open.map((id) => [id, forms[id] ?? s[id]])) };
  } catch (e) {
    warnings.push(`Maastonmuotoja ei voitu lukea korkeusmallista: ${e instanceof TypeError ? 'verkkovirhe' : e instanceof Error ? e.message : String(e)}`);
    return s;
  }
}
