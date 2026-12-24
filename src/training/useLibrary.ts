import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyLibrary, type Library } from './library';
import type { GpsTrack } from '../recognize/course';
import { buildLibraryFile, LIBRARY_EXT, loadLegImage, loadLegTerrain, loadLegTracks, loadLibrary, mergeLibraries, pruneImages, readLibraryFile, saveLegImages, saveLegTerrain, saveLegTracks, saveLibrary } from './storage';

export interface NewLegData {
  raceId: string;
  files: Record<string, Blob>;
  tracks?: Record<string, GpsTrack[]>;
}

/** Profiilikirjasto muistissa ja selaimen tietokannassa. Muutokset tallentuvat heti. */
export function useLibrary() {
  const [library, setLibrary] = useState<Library>(emptyLibrary);
  const [ready, setReady] = useState(false);
  const ref = useRef(library);
  ref.current = library;

  useEffect(() => {
    let live = true;
    void loadLibrary().then((l) => {
      if (!live) return;
      setLibrary(l);
      setReady(true);
    });
    return () => {
      live = false;
    };
  }, []);

  /** Päivittää kirjaston; images = uusien osuuksien karttakuvat ja reitit (osuuden tunniste → kuva/reitit). */
  const update = useCallback(async (next: Library, images?: NewLegData) => {
    if (images) {
      await saveLegImages(images.raceId, images.files);
      if (images.tracks && Object.keys(images.tracks).length) await saveLegTracks(images.raceId, images.tracks);
    }
    setLibrary(next);
    ref.current = next;
    await saveLibrary(next);
    await pruneImages(next).catch(() => undefined);
  }, []);

  const exportFile = useCallback(() => buildLibraryFile(ref.current, loadLegImage, loadLegTracks, loadLegTerrain), []);

  /** Tuo .sunsuprofiili-tiedoston ja yhdistää sen nykyiseen kirjastoon. */
  const importFile = useCallback(
    async (file: Blob) => {
      const { library: incoming, images, tracks, terrain } = await readLibraryFile(file);
      const merged = mergeLibraries(ref.current, incoming);
      const byRace: Record<string, Record<string, Blob>> = {};
      for (const [key, blob] of Object.entries(images)) {
        const [raceId, legId] = key.split('/');
        (byRace[raceId] ??= {})[legId] = blob;
      }
      for (const [raceId, files] of Object.entries(byRace)) await saveLegImages(raceId, files);
      const tracksByRace: Record<string, Record<string, GpsTrack[]>> = {};
      for (const [key, t] of Object.entries(tracks)) {
        const [raceId, legId] = key.split('/');
        (tracksByRace[raceId] ??= {})[legId] = t;
      }
      for (const [raceId, t] of Object.entries(tracksByRace)) await saveLegTracks(raceId, t);
      for (const [key, t] of Object.entries(terrain)) {
        const [raceId, legId] = key.split('/');
        await saveLegTerrain(raceId, legId, t);
      }
      await update(merged);
      return incoming.races.length;
    },
    [update],
  );

  return { library, ready, update, exportFile, importFile, ext: LIBRARY_EXT };
}
