import type { LoadedMap } from '../import/loadMap';
import type { ProjectData } from '../model/project';
import { formatNumber } from '../format';
import { createAiClient } from '../recognize/ai';
import { getClaudeKey } from '../recognize/aiKey';
import { runAi, type AiOptions } from '../recognize/aiRun';
import type { Action } from './store';

let running: AbortController | null = null;

/** Keskeyttää ajon. Jo saadut vastaukset lisätään projektiin. */
export const cancelAi = () => running?.abort();

/** Dollarimäärä luettavana, esim. "0,45 $". */
export const dollars = (v: number) => (v > 0 && v < 0.01 ? 'alle 0,01 $' : `${formatNumber(v, 2)} $`);

export async function recognizeWithAi(project: ProjectData, map: LoadedMap, opts: AiOptions, dispatch: (a: Action) => void): Promise<void> {
  if (running) return;
  const ctrl = (running = new AbortController());
  dispatch({ type: 'setAiProgress', progress: { done: 0, total: 0 } });
  try {
    const client = await createAiClient(getClaudeKey());
    const r = await runAi(project, map, client, opts, (done, total) => dispatch({ type: 'setAiProgress', progress: { done, total } }), ctrl.signal);
    if (r.controls || r.forms) dispatch({ type: 'applyToMap', url: map.url, apply: r.apply });
    const parts = [
      ctrl.signal.aborted ? 'Tekoälytunnistus keskeytetty.' : r.error && !r.controls && !r.forms ? 'Tekoälytunnistus epäonnistui.' : 'Tekoälytunnistus valmis.',
      opts.controls && r.controls ? `Rasteja luettu ${r.controls}.` : '',
      opts.forms && r.forms ? `Maastonmuotoja löytyi ${formatNumber(r.forms)}.` : '',
      r.failed && (r.controls || r.forms) ? `${r.failed} pyyntöä epäonnistui.` : '',
      r.error ?? '',
      r.cost ? `Hinta ${r.failed ? 'vähintään ' : ''}${dollars(r.cost)}.` : '',
    ];
    dispatch({ type: 'notify', text: parts.filter(Boolean).join(' '), error: !!r.error });
  } catch (e) {
    dispatch({ type: 'notify', text: `Tekoälytunnistus epäonnistui: ${e instanceof Error ? e.message : String(e)}`, error: true });
  } finally {
    running = null;
    dispatch({ type: 'setAiProgress', progress: null });
  }
}
