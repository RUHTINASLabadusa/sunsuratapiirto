import { useCallback, useEffect, useRef, useState } from 'react';
import { emptyLibrary, type Library } from './library';
import { buildLibraryFile, LIBRARY_EXT, loadLegImage, loadLibrary, mergeLibraries, pruneImages, readLibraryFile, saveLegImages, saveLibrary } from './storage';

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

  /** Päivittää kirjaston; images = uusien osuuksien karttakuvat (osuuden tunniste → kuva). */
  const update = useCallback(async (next: Library, images?: { raceId: string; files: Record<string, Blob> }) => {
    if (images) await saveLegImages(images.raceId, images.files);
    setLibrary(next);
    ref.current = next;
    await saveLibrary(next);
    await pruneImages(next).catch(() => undefined);
  }, []);

  const exportFile = useCallback(() => buildLibraryFile(ref.current, loadLegImage), []);

  /** Tuo .sunsuprofiili-tiedoston ja yhdistää sen nykyiseen kirjastoon. */
  const importFile = useCallback(
    async (file: Blob) => {
      const { library: incoming, images } = await readLibraryFile(file);
      const merged = mergeLibraries(ref.current, incoming);
      const byRace: Record<string, Record<string, Blob>> = {};
      for (const [key, blob] of Object.entries(images)) {
        const [raceId, legId] = key.split('/');
        (byRace[raceId] ??= {})[legId] = blob;
      }
      for (const [raceId, files] of Object.entries(byRace)) await saveLegImages(raceId, files);
      await update(merged);
      return incoming.races.length;
    },
    [update],
  );

  return { library, ready, update, exportFile, importFile, ext: LIBRARY_EXT };
}
