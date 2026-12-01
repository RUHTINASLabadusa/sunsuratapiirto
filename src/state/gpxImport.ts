import type { Action, AppState } from './store';
import { addTracks, parseGpx } from '../model/tracks';
import { splitName } from '../import/classify';

export const isGpxFile = (f: File) => /\.gpx$/i.test(f.name);

/** Tuo GPX-tiedostot projektiin. Vaatii kohdistetun kartan, jotta reitit osuvat oikeaan kohtaan. */
export async function importGpxFiles(state: AppState, dispatch: (a: Action) => void, files: File[]) {
  const gpx = files.filter(isGpxFile);
  if (gpx.length === 0) return;
  if (!state.map) return;
  if (!state.map.georef) {
    dispatch({ type: 'notify', text: 'GPX-reitin voi tuoda vain kohdistetulle kartalle. Kohdista kartta ensin (sivupaneelin Kartta-osio).', error: true });
    return;
  }
  const parsed = [];
  const failed: string[] = [];
  for (const f of gpx) {
    try {
      const tracks = parseGpx(await f.text(), splitName(f.name).base.replace(/_/g, ' '));
      if (tracks.length === 0) failed.push(f.name);
      parsed.push(...tracks);
    } catch {
      failed.push(f.name);
    }
  }
  if (parsed.length > 0) {
    const r = addTracks(state.project, parsed);
    dispatch({ type: 'setTool', tool: 'gpx', mode: 'reitit' });
    dispatch({ type: 'edit', project: r.project, selection: { kind: 'track', id: r.ids[0] } });
  }
  if (failed.length) dispatch({ type: 'notify', text: `Reittiä ei löytynyt: ${failed.join(', ')}`, error: true });
  else dispatch({ type: 'notify', text: parsed.length === 1 ? `GPX-reitti tuotu: ${parsed[0].name}` : `${parsed.length} GPX-reittiä tuotu` });
}
