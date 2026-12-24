import { importGpxFiles, isGpxFile } from './state/gpxImport';
import { addCourseFiles, importCourseFiles, isCourseFile } from './state/courseImport';
import type { LoadedMap } from './import/loadMap';
import { removeTrack } from './model/tracks';
import { useEffect, useReducer, useRef, useState } from 'react';
import { initialState, reducer, type AppState } from './state/store';
import { deleteControl, emptyProject, removeFromCourse, setLegBends } from './model/project';
import { removeRoute, updateRoute } from './model/routes';
import { removeMarkup } from './model/markups';
import { finishCurve, finishRoute } from './state/routeDraft';
import { removeGap } from './model/gaps';
import { removeTerrain } from './model/terrain';
import { actionForKey, isTypingTarget } from './state/keyboard';
import { presentationKey } from './state/presentation';
import { useProjectFile } from './project/useProjectFile';
import { useRouteClimbs } from './state/climbs';
import { isProjectFile } from './project/file';
import { Notice } from './components/Notice';
import { TopBar } from './components/TopBar';
import { ToolBar } from './components/ToolBar';
import { MapArea } from './components/MapArea';
import { SidePanel } from './components/SidePanel';
import { ExportHeader, ExportPanel } from './components/ExportPanel';
import { ShortcutsDialog } from './components/ShortcutsDialog';
import { ImportDialog } from './components/ImportDialog';
import { ProjectsDialog } from './components/ProjectsDialog';
import { GeorefView } from './georef/GeorefView';
import { ProfilesDialog } from './components/ProfilesDialog';
import { ReviewCard } from './components/ReviewCard';
import { useLibrary } from './training/useLibrary';
import { loadLegImage, loadLegTerrain } from './training/storage';
import { legProject } from './training/openLeg';
import type { TrainingLeg, TrainingRace } from './training/library';

const EXPORT_KEYS = ['closeOverlays', 'toggleShortcuts', 'fit', 'zoomIn', 'zoomOut', 'rotateBy', 'northUp', 'undo', 'redo', 'openExport'];

export function App() {
  const [state, dispatch] = useReducer(reducer, initialState);
  useRouteClimbs(state, dispatch);
  const georefOpenRef = useRef(false);
  georefOpenRef.current = state.georefOpen;
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;
  const files = useProjectFile(state, dispatch);
  const filesRef = useRef(files);
  filesRef.current = files;
  const training = useLibrary();
  const [profilesOpen, setProfilesOpen] = useState(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // Pelkkä Alt ei saa siirtää Chromen kohdistusta selaimen valikkoon, koska Alt+rulla ja Alt+raahaus kiertävät karttaa.
      if (e.key === 'Alt') {
        e.preventDefault();
        return;
      }
      // Tallennus ja avaus toimivat myös kenttään kirjoitettaessa (estää selaimen oman tallennuksen).
      const k = e.key.toLowerCase();
      if ((e.ctrlKey || e.metaKey) && !e.altKey && (k === 's' || k === 'o')) {
        e.preventDefault();
        if (georefOpenRef.current) return;
        if (k === 's') void filesRef.current.save(e.shiftKey);
        else void filesRef.current.open();
        return;
      }
      if (isTypingTarget(e.target)) return;
      // Kohdistusnäkymässä karttanäkymän pikanäppäimet eivät ole käytössä.
      if (georefOpenRef.current) return;
      // Esitystilassa on omat näppäimensä; muokkausnäppäimet eivät ole käytössä.
      if (stateRef.current.presentation) {
        const pa = presentationKey(e);
        if (pa) {
          e.preventDefault();
          // Esc sulkee ensin pikanäppäinlistan.
          if (pa.type === 'exitPresentation' && e.key === 'Escape' && stateRef.current.shortcutsOpen) dispatch({ type: 'closeOverlays' });
          else dispatch(pa);
        }
        return;
      }
      // Keskeneräinen reitinvalinta: Enter päättää, Backspace poistaa viimeisen pisteen.
      const draft = stateRef.current.routeDraft;
      if (draft && (e.key === 'Enter' || e.key === 'Backspace')) {
        e.preventDefault();
        if (e.key === 'Enter') finishRoute(stateRef.current, dispatch);
        else dispatch({ type: 'setRouteDraft', points: draft.length > 1 ? draft.slice(0, -1) : null });
        return;
      }
      // Keskeneräinen korostuskäyrä: Enter päättää avoimena käyränä, Backspace poistaa viimeisen pisteen.
      const curve = stateRef.current.curveDraft;
      if (curve && (e.key === 'Enter' || e.key === 'Backspace')) {
        e.preventDefault();
        if (e.key === 'Enter') finishCurve(stateRef.current, dispatch, false);
        else dispatch({ type: 'setCurveDraft', points: curve.length > 1 ? curve.slice(0, -1) : null });
        return;
      }
      // Delete ja Backspace poistavat valitun kohteen.
      if ((e.key === 'Delete' || e.key === 'Backspace') && !e.ctrlKey && !e.metaKey) {
        const st = stateRef.current;
        const sel = st.selection;
        if (!sel) return;
        e.preventDefault();
        if (sel.kind === 'markup') {
          dispatch({ type: 'edit', project: removeMarkup(st.project, sel.id), selection: null });
        } else if (sel.kind === 'route') {
          const r = (st.project.routes ?? []).find((x) => x.id === sel.id);
          if (r && sel.vertex !== undefined && r.points.length > 2) {
            dispatch({ type: 'edit', project: updateRoute(st.project, r.id, { points: r.points.filter((_, i) => i !== sel.vertex) }), selection: { kind: 'route', id: r.id } });
          } else dispatch({ type: 'edit', project: removeRoute(st.project, sel.id), selection: null });
        } else if (sel.kind === 'track') {
          dispatch({ type: 'edit', project: removeTrack(st.project, sel.id), selection: null });
        } else if (sel.kind === 'terrain') {
          dispatch({ type: 'edit', project: removeTerrain(st.project, sel.id), selection: null });
        } else if (sel.kind === 'gap') {
          dispatch({ type: 'edit', project: removeGap(st.project, sel.controlId, sel.index), selection: { kind: 'control', id: sel.controlId } });
        } else if (sel.kind === 'control') {
          dispatch({ type: 'edit', project: st.project.showAll ? deleteControl(st.project, sel.id) : removeFromCourse(st.project, sel.id), selection: null });
        } else {
          const c = st.project.courses.find((x) => x.id === sel.courseId);
          const bends = c?.legs[sel.key]?.bends ?? [];
          const next = sel.kind === 'bend' ? bends.filter((_, i) => i !== sel.index) : [];
          dispatch({ type: 'edit', project: setLegBends(st.project, sel.courseId, sel.key, next), selection: null });
        }
        return;
      }
      const action = actionForKey(e);
      if (!action) return;
      // Kuvavientinäkymässä vain näkymää säätävät näppäimet ovat käytössä.
      if (stateRef.current.exportOpen && !EXPORT_KEYS.includes(action.type)) return;
      e.preventDefault();
      dispatch(action);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Esitystila koko näytölle. Jos käyttäjä poistuu koko näytöstä selaimen omalla Esc:llä,
  // poistutaan samalla esitystilasta.
  const presenting = state.presentation !== null;
  useEffect(() => {
    if (!presenting) return;
    const doc = document as Document & { fullscreenElement?: Element | null };
    let entered = false;
    const onChange = () => {
      if (doc.fullscreenElement) entered = true;
      else if (entered) dispatch({ type: 'exitPresentation' });
    };
    document.addEventListener('fullscreenchange', onChange);
    document.documentElement.requestFullscreen?.().catch(() => undefined);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      if (doc.fullscreenElement) document.exitFullscreen?.().catch(() => undefined);
    };
  }, [presenting]);

  // Automaattinen eteneminen: seuraava askel, kun edellinen on ehtinyt näkyä.
  const pr = state.presentation;
  useEffect(() => {
    if (!pr?.playing) return;
    const t = window.setTimeout(() => dispatch({ type: 'presentAdvance' }), 3500 / pr.speed);
    return () => window.clearTimeout(t);
  }, [pr?.playing, pr?.leg, pr?.hiddenRoutes, pr?.speed]);

  // Tiedostojen raahaus mihin tahansa ikkunaan avaa tuonnin.
  const importOpen = state.importDialog !== null;
  useEffect(() => {
    const isFiles = (e: DragEvent) => Array.from(e.dataTransfer?.types ?? []).includes('Files');
    const onOver = (e: DragEvent) => {
      if (isFiles(e)) e.preventDefault();
    };
    const onDrop = (e: DragEvent) => {
      if (!isFiles(e)) return;
      e.preventDefault();
      const dropped = Array.from(e.dataTransfer?.files ?? []);
      // Projektitiedosto avataan suoraan, muut tiedostot menevät tuontiin.
      const proj = dropped.find(isProjectFile);
      if (proj) {
        const st = stateRef.current;
        if (st.map && !st.saved && !window.confirm('Projektissa on tallentamattomia muutoksia. Avataanko silti toinen projekti?')) return;
        void filesRef.current.openFile(proj);
        return;
      }
      // GPX-tiedostot lisätään reiteiksi ja ratatiedostot radoiksi avoimelle kartalle.
      const st = stateRef.current;
      if (st.map && !importOpen && dropped.length && dropped.every((f) => isGpxFile(f) || isCourseFile(f))) {
        const gpx = dropped.filter(isGpxFile);
        const courses = dropped.filter(isCourseFile);
        void (async () => {
          if (courses.length) await importCourseFiles(stateRef.current, dispatch, courses);
          // Odotetaan, että radat ovat tilassa ennen reittien lisäämistä.
          if (courses.length && gpx.length) await new Promise((r) => setTimeout(r, 0));
          if (gpx.length) await importGpxFiles(stateRef.current, dispatch, gpx);
        })();
        return;
      }
      if (!importOpen && dropped.length) dispatch({ type: 'openImport', files: dropped });
    };
    window.addEventListener('dragover', onOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [importOpen]);

  // Uusi kartta; kartan kanssa pudotetut ratatiedostot tuodaan samalla.
  const importMap = async (map: LoadedMap, courseFiles: File[]) => {
    const base = { ...emptyProject, mapScale: map.mapScale ?? emptyProject.mapScale };
    const r = courseFiles.length ? await addCourseFiles(base, map, courseFiles) : null;
    dispatch({ type: 'setMap', map, project: r?.project });
    if (!r) return;
    if (r.project !== base) dispatch({ type: 'setMode', mode: 'rata' });
    dispatch({ type: 'notify', text: r.text, error: r.error });
  };

  // Opetuskisan osuus avataan projektiksi (kartta, kohdistus ja relay-tieto).
  const openLeg = async (race: TrainingRace, leg: TrainingLeg) => {
    const st = stateRef.current;
    if (st.map && !st.saved && !window.confirm('Projektissa on tallentamattomia muutoksia. Avataanko silti osuuden kartta?')) return;
    const image = await loadLegImage(race.id, leg.id).catch(() => null);
    if (!image) {
      dispatch({ type: 'notify', text: 'Osuuden karttakuvaa ei löytynyt. Tuo kisa uudelleen.', error: true });
      return;
    }
    const terrain = await loadLegTerrain(race.id, leg.id);
    setProfilesOpen(false);
    dispatch({ type: 'loadProject', opened: legProject(race, leg, image, terrain), saved: false });
    dispatch({ type: 'notify', text: `Avattu: ${race.name}, ${leg.series} ${leg.leg}. osuus` });
  };

  const exportLibrary = async () => {
    try {
      const blob = await training.exportFile();
      const name = `SunSu-profiilit${training.ext}`;
      const w = window as Window & { showSaveFilePicker?: (o: unknown) => Promise<{ name: string; createWritable(): Promise<{ write(b: Blob): Promise<void>; close(): Promise<void> }> }> };
      if (w.showSaveFilePicker) {
        const h = await w.showSaveFilePicker({
          suggestedName: name,
          types: [{ description: 'SunSu-profiilikirjasto', accept: { 'application/zip': [training.ext] } }],
          ...(files.driveFolder ? { startIn: files.driveFolder } : {}),
        });
        const out = await h.createWritable();
        await out.write(blob);
        await out.close();
        dispatch({ type: 'notify', text: `Kirjasto viety: ${h.name}` });
      } else {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = name;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(a.href), 2000);
      }
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) dispatch({ type: 'notify', text: 'Kirjaston vienti epäonnistui.', error: true });
    }
  };

  const importLibrary = async (file: File) => {
    try {
      const n = await training.importFile(file);
      dispatch({ type: 'notify', text: `Kirjasto tuotu: ${n} kisaa` });
    } catch (e) {
      dispatch({ type: 'notify', text: e instanceof Error ? e.message : 'Kirjaston tuonti epäonnistui.', error: true });
    }
  };

  // Edellisen kartan kuva vapautetaan muistista, kun uusi tuodaan.
  const prevUrl = useRef<string | null>(null);
  useEffect(() => {
    const url = state.map?.url ?? null;
    if (prevUrl.current && prevUrl.current !== url) URL.revokeObjectURL(prevUrl.current);
    prevUrl.current = url;
  }, [state.map]);

  return (
    <div className={`app ${presenting ? 'is-presenting' : ''} ${state.exportOpen ? 'is-exporting' : ''}`}>
      {state.exportOpen ? <ExportHeader state={state} dispatch={dispatch} /> : <TopBar state={state} dispatch={dispatch} inDrive={files.inDrive} onSave={() => void files.save()} onOpen={() => void files.open()} onProfiles={() => setProfilesOpen(true)} />}
      {!state.exportOpen && <ToolBar state={state} dispatch={dispatch} />}
      <MapArea
        state={state}
        dispatch={dispatch}
        onOpen={() => void files.open()}
        onRestore={() => void files.restore()}
        overlay={
          state.project.relay ? (
            <ReviewCard state={state} dispatch={dispatch} library={training.library} onChange={(l) => training.update(l)} onOpenLeg={(race, leg) => void openLeg(race, leg)} />
          ) : null
        }
      />
      <Notice state={state} dispatch={dispatch} />
      {state.exportOpen ? <ExportPanel state={state} dispatch={dispatch} /> : <SidePanel state={state} dispatch={dispatch} />}
      {files.projectsOpen && (
        <ProjectsDialog
          folder={files.driveFolder}
          onPick={(p) => void files.openDriveProject(p)}
          onBrowse={() => void files.browse()}
          onChooseFolder={() => void files.chooseDriveFolder()}
          onForgetFolder={() => void files.forgetDriveFolder()}
          onClose={files.closeProjects}
        />
      )}
      {profilesOpen && (
        <ProfilesDialog
          library={training.library}
          ready={training.ready}
          onChange={training.update}
          onOpenLeg={(race, leg) => void openLeg(race, leg)}
          onExport={() => void exportLibrary()}
          onImportLibrary={(f) => void importLibrary(f)}
          onClose={() => setProfilesOpen(false)}
        />
      )}
      {state.shortcutsOpen && <ShortcutsDialog onClose={() => dispatch({ type: 'closeOverlays' })} />}
      {state.georefOpen && state.map && (
        <GeorefView
          map={state.map}
          onCancel={() => dispatch({ type: 'closeGeoref' })}
          onDone={(georef) => dispatch({ type: 'setGeoref', georef })}
        />
      )}
      {state.importDialog && (
        <ImportDialog
          initialFiles={state.importDialog.files}
          onClose={() => dispatch({ type: 'closeOverlays' })}
          onImport={(map, courseFiles) => void importMap(map, courseFiles)}
        />
      )}
    </div>
  );
}
