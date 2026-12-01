import { useCallback, useEffect, useRef } from 'react';
import type { Action, AppState } from '../state/store';
import { buildProjectFile, fromJson, isProjectFile, mapBlob, mapFileName, nameFromFile, projectJson, readProjectFile, PROJECT_EXT } from './file';
import { loadAutosave, saveImage, saveJson, savedImageKey } from './autosave';

/** Chromen tiedostojärjestelmä-API (ei vielä TypeScriptin oletustyypeissä). */
interface FileHandle {
  name: string;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
  getFile(): Promise<File>;
}
type PickerWindow = Window & {
  showSaveFilePicker?: (o: unknown) => Promise<FileHandle>;
  showOpenFilePicker?: (o: unknown) => Promise<FileHandle[]>;
};
const PICKER_TYPES = [{ description: 'SunSu Ratapiirto -projekti', accept: { 'application/zip': [PROJECT_EXT] } }];

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';

/** Tallennus, avaus ja automaattinen tallennus. */
export function useProjectFile(state: AppState, dispatch: (a: Action) => void) {
  const handle = useRef<FileHandle | null>(null);
  const stateRef = useRef(state);
  stateRef.current = state;
  const busy = useRef(false);

  // Uusi kartta tuotu: vanha tiedosto ei enää vastaa projektia, joten seuraava tallennus kysyy paikan.
  const mapUrl = state.map?.url ?? null;
  const openedUrl = useRef<string | null>(null);
  useEffect(() => {
    if (mapUrl !== openedUrl.current) handle.current = null;
  }, [mapUrl]);

  const save = useCallback(
    async (as = false) => {
      const st = stateRef.current;
      if (!st.map || busy.current) return;
      busy.current = true;
      try {
        const blob = await buildProjectFile({ projectName: st.projectName, map: st.map, project: st.project, rotation: st.rotation, mapOpacity: st.mapOpacity });
        const w = window as PickerWindow;
        let name = st.projectName;
        if (w.showSaveFilePicker) {
          if (!handle.current || as) {
            handle.current = await w.showSaveFilePicker({ suggestedName: `${st.projectName}${PROJECT_EXT}`, types: PICKER_TYPES });
            openedUrl.current = st.map.url;
          }
          const out = await handle.current.createWritable();
          await out.write(blob);
          await out.close();
          name = nameFromFile(handle.current.name);
        } else {
          // Varatapa: tavallinen lataus.
          const a = document.createElement('a');
          a.href = URL.createObjectURL(blob);
          a.download = `${st.projectName}${PROJECT_EXT}`;
          a.click();
          window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
        }
        dispatch({ type: 'markSaved', projectName: name });
        dispatch({ type: 'notify', text: `Tallennettu: ${name}${PROJECT_EXT}` });
      } catch (e) {
        if (!isAbort(e)) dispatch({ type: 'notify', text: `Tallennus epäonnistui: ${e instanceof Error ? e.message : e}`, error: true });
      } finally {
        busy.current = false;
      }
    },
    [dispatch],
  );

  const openFile = useCallback(
    async (file: File, h: FileHandle | null = null) => {
      try {
        const opened = await readProjectFile(file);
        opened.projectName = nameFromFile(file.name) || opened.projectName;
        handle.current = h;
        openedUrl.current = opened.map.url;
        dispatch({ type: 'loadProject', opened });
        dispatch({ type: 'notify', text: `Avattu: ${file.name}` });
      } catch (e) {
        dispatch({ type: 'notify', text: e instanceof Error ? e.message : 'Avaus epäonnistui.', error: true });
      }
    },
    [dispatch],
  );

  const inputRef = useRef<HTMLInputElement | null>(null);
  const open = useCallback(async () => {
    const st = stateRef.current;
    if (st.map && !st.saved && !window.confirm('Projektissa on tallentamattomia muutoksia. Avataanko silti toinen projekti?')) return;
    const w = window as PickerWindow;
    if (w.showOpenFilePicker) {
      try {
        const [h] = await w.showOpenFilePicker({ types: PICKER_TYPES, multiple: false });
        await openFile(await h.getFile(), h);
      } catch (e) {
        if (!isAbort(e)) dispatch({ type: 'notify', text: 'Avaus epäonnistui.', error: true });
      }
      return;
    }
    // Varatapa: piilotettu tiedostokenttä.
    if (!inputRef.current) {
      const input = document.createElement('input');
      input.type = 'file';
      input.accept = PROJECT_EXT;
      input.onchange = () => {
        const f = input.files?.[0];
        if (f) void openFile(f);
        input.value = '';
      };
      inputRef.current = input;
    }
    inputRef.current.click();
  }, [dispatch, openFile]);

  // Automaattinen tallennus selaimeen: sekunti muutoksen jälkeen.
  const { map, project, rotation, mapOpacity, projectName } = state;
  useEffect(() => {
    if (!map) return;
    const t = window.setTimeout(async () => {
      try {
        let img: Blob | null = null;
        if ((await savedImageKey()) !== map.url) {
          img = await mapBlob(map);
          await saveImage(map.url, img);
        }
        const blobName = img ? mapFileName(img) : 'kartta.png';
        await saveJson(projectJson({ projectName, map, project, rotation, mapOpacity }, blobName));
      } catch {
        // Automaattinen tallennus ei saa häiritä työtä; varsinainen tallennus kertoo virheistä.
      }
    }, 1000);
    return () => window.clearTimeout(t);
  }, [map, project, rotation, mapOpacity, projectName]);

  // Aloitus: kerrotaan, jos edellinen työ on palautettavissa.
  useEffect(() => {
    void loadAutosave().then((a) => {
      if (a && !stateRef.current.map) dispatch({ type: 'setRestorable', restorable: { projectName: a.json.projectName, savedAt: a.json.savedAt } });
    });
  }, [dispatch]);

  const restore = useCallback(async () => {
    const a = await loadAutosave();
    if (!a) {
      dispatch({ type: 'setRestorable', restorable: null });
      return;
    }
    try {
      const opened = fromJson(a.json, a.image);
      handle.current = null;
      openedUrl.current = opened.map.url;
      // Palautettu työ ei ole tallennettu tiedostoon.
      dispatch({ type: 'loadProject', opened, saved: false });
      dispatch({ type: 'notify', text: `Palautettu: ${opened.projectName}` });
    } catch {
      dispatch({ type: 'notify', text: 'Edellisen työn palautus epäonnistui.', error: true });
    }
  }, [dispatch]);

  // Varoitus, jos ikkunaa ollaan sulkemassa tallentamattomin muutoksin.
  const dirty = !!state.map && !state.saved;
  useEffect(() => {
    if (!dirty) return;
    const onBefore = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onBefore);
    return () => window.removeEventListener('beforeunload', onBefore);
  }, [dirty]);

  return { save, open, openFile, restore, isProjectFile };
}
