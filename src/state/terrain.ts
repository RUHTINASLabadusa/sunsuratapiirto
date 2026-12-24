import type { LoadedMap } from '../import/loadMap';
import type { ProjectData } from '../model/project';
import { runTerrain } from '../recognize/terrainRun';
import { formatNumber } from '../format';
import type { Action } from './store';

/** Ajaa maastokohteiden tunnistuksen taustalla ja lisää tuloksen projektiin. */
export async function recognizeTerrainOf(project: ProjectData, map: LoadedMap, dispatch: (a: Action) => void): Promise<void> {
  dispatch({ type: 'setTerrainBusy', busy: true });
  try {
    const r = await runTerrain(project, map);
    dispatch({ type: 'applyToMap', url: map.url, apply: r.apply });
    dispatch({ type: 'notify', text: [`Kartalta tunnistettiin ${formatNumber(r.count)} maastokohdetta.`, ...r.warnings].join(' '), error: r.warnings.length > 0 });
  } catch (e) {
    dispatch({ type: 'notify', text: `Kohdetunnistus epäonnistui: ${e instanceof Error ? e.message : String(e)}`, error: true });
  } finally {
    dispatch({ type: 'setTerrainBusy', busy: false });
  }
}
