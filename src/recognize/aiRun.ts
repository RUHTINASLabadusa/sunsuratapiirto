import type { Point } from '../geo/affine';
import type { LoadedMap } from '../import/loadMap';
import { activeCourse, courseControlIds, newId, type ProjectData } from '../model/project';
import { applyAiControls, mergeTerrain, type TerrainFeature } from '../model/terrain';
import { AiFatalError, askControls, askForms, CONTROL_CROP, costOf, TILE, tilesOf, type AiClient, type AiControl, type AiUsage } from './ai';
import { cropImage, squareAt } from './aiImages';
import { symbolMm } from './terrainRun';

export interface AiOptions {
  controls: boolean;
  forms: boolean;
}

const PARALLEL = 3;

/** Radan rastit, joiden kohde tai numero kysytään: vahvistettujen kohteita ei enää muuteta, mutta numero luetaan. */
export function aiControlIds(p: ProjectData): string[] {
  const course = activeCourse(p);
  return (course ? courseControlIds(course) : []).filter((id) => p.controls[id]?.kind === 'control' && !(p.controls[id].feature?.ok && p.controls[id].mapNumber));
}

/** Palojen määrät hinta-arviota varten. */
export function aiPlan(p: ProjectData, map: LoadedMap): { controls: number; tiles: number } {
  return { controls: aiControlIds(p).length, tiles: tilesOf(map.width, map.height, symbolMm(p, map)).length };
}

export interface AiRun {
  apply: (p: ProjectData) => ProjectData;
  controls: number;
  forms: number;
  /** Toteutunut hinta dollareina. */
  cost: number;
  failed: number;
  error: string | null;
}

/** Ajaa tehtävät muutama kerrallaan. Yksittäinen epäonnistuminen ei keskeytä muita, avainvirhe keskeyttää. */
export async function runPool(jobs: (() => Promise<void>)[], onDone: () => void, signal: AbortSignal): Promise<{ failed: number; error: string | null }> {
  let next = 0, failed = 0;
  let error: string | null = null, fatal = false;
  const worker = async () => {
    while (next < jobs.length && !fatal && !signal.aborted) {
      const job = jobs[next++];
      try {
        await job();
      } catch (e) {
        if (signal.aborted) return;
        failed++;
        error ??= e instanceof Error ? e.message : String(e);
        if (e instanceof AiFatalError) {
          fatal = true;
          error = e.message;
        }
      }
      onDone();
    }
  };
  await Promise.all(Array.from({ length: PARALLEL }, worker));
  return { failed, error };
}

export async function runAi(p: ProjectData, map: LoadedMap, client: AiClient, opts: AiOptions, onProgress: (done: number, total: number) => void, signal: AbortSignal): Promise<AiRun> {
  const bitmap = await createImageBitmap(await (await fetch(map.url)).blob());
  // Kuvan oma koko voi poiketa kartan koosta (esim. PDF).
  const k = map.width / bitmap.width;
  const mm = symbolMm(p, map);
  const usage: AiUsage = { input: 0, output: 0 };
  const count = (u: AiUsage) => {
    usage.input += u.input;
    usage.output += u.output;
  };
  const answers: Record<string, AiControl> = {};
  const found: TerrainFeature[] = [];
  const jobs: (() => Promise<void>)[] = [];

  if (opts.controls) {
    const ids = aiControlIds(p);
    for (let i = 0; i < ids.length; i += CONTROL_CROP.perRequest) {
      const part = ids.slice(i, i + CONTROL_CROP.perRequest);
      jobs.push(async () => {
        const images = await Promise.all(part.map(async (id) => (await cropImage(bitmap, k, squareAt(p.controls[id].pos, CONTROL_CROP.mm * mm), CONTROL_CROP.px, CONTROL_CROP.px)).image));
        const r = await askControls(client, images, signal);
        count(r.usage);
        r.controls.forEach((c, j) => c && (answers[part[j]] = c));
      });
    }
  }
  if (opts.forms)
    for (const t of tilesOf(map.width, map.height, mm))
      jobs.push(async () => {
        const s = TILE.px / Math.max(t.w, t.h);
        const size = { width: Math.round(t.w * s), height: Math.round(t.h * s) };
        const { image, blank } = await cropImage(bitmap, k, t, size.width, size.height);
        if (blank) return;
        const r = await askForms(client, image, size, signal);
        count(r.usage);
        for (const f of r.forms) {
          const pos: Point = [t.x + f.pos[0] / s, t.y + f.pos[1] / s];
          // Palat menevät päällekkäin, joten sama muoto voi löytyä kahdesti.
          if (found.some((o) => o.type === f.type && Math.hypot(o.pos[0] - pos[0], o.pos[1] - pos[1]) < 2 * mm)) continue;
          found.push({ id: newId('k'), type: f.type, pos: pos.map((v) => Math.round(v * 10) / 10) as Point, conf: f.conf, source: 'tekoaly' });
        }
      });

  let done = 0;
  onProgress(0, jobs.length);
  const { failed, error } = await runPool(jobs, () => onProgress(++done, jobs.length), signal);
  bitmap.close();
  // Aiemman ajon muodot korvataan vain, kun koko kartta on käyty läpi.
  const complete = !failed && !error && !signal.aborted;
  return {
    controls: Object.keys(answers).length,
    forms: found.length,
    cost: costOf(usage),
    failed,
    error,
    apply: (now) => {
      const next = applyAiControls(now, answers);
      return found.length ? { ...next, terrain: mergeTerrain(next.terrain, found, mm, 'tekoaly', complete) } : next;
    },
  };
}
