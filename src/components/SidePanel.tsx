import { useRef, useState } from 'react';
import { forkingsText } from '../training/openLeg';
import { importCourseFiles } from '../state/courseImport';
import { exportIofXml } from '../export/iofXml';
import { download, exportFileName } from '../export/render';
import type { Action, AppState } from '../state/store';
import { metersPerPixel } from '../geo/georef';
import { CRS_LABEL } from '../geo/crs';
import { formatNumber } from '../format';
import { toolsForMode } from '../state/tools';
import {
  IOF_PURPLE,
  activeCourse,
  DEFAULT_LEG_GAP_MM,
  addCourse,
  courseControlIds,
  resetNumberOffsets,
  deleteControl,
  selectCourse,
  removeCourse,
  removeFromCourse,
  setControlCode,
  setLegBends,
  updateCourseProps,
  type ProjectData,
  mapIssueOf,
  setLegFlagging,
  type Flagging,
} from '../model/project';
import { courseLengthRangePx, legLengthPx, markedStartLengthPx } from '../model/length';
import { addFork, controlLabels, courseGraph, forksOf, mergeCandidates, setMerge } from '../model/forks';
import { ColorField } from './ColorField';
import { Toggle } from './Toggle';
import { ForkPanel } from './ForkPanel';
import { RoutePanel } from './RoutePanel';
import { TrackPanel } from './TrackPanel';
import { MarkupPanel } from './MarkupPanel';
import { RecognizeSection } from './RecognizeSection';
import { TerrainSection } from './TerrainSection';
import { FeatureRow } from './ControlFeatures';
import { EyeClosed, EyeOpen } from './icons';
import { clearGaps, removeGap } from '../model/gaps';

const TOOL_HINTS: Record<string, string> = {
  valitse: 'Klikkaa rastia tai rastiväliä valitaksesi sen. Rasteja ja kulmapisteitä voi siirtää vetämällä.',
  lahto: 'Klikkaa kartalle lähtökolmion paikka. Kolmio osoittaa ensimmäiseen rastiin.',
  lahtopaikka: 'Klikkaa kartalle lähtöpaikka, josta alkuviitoitus kulkee lähtökolmioon. Himmeät lähtöpaikat ovat muilta radoilta, ja niitä voi käyttää uudelleen.',
  rasti: 'Klikkaa kartalle seuraavan rastin paikka. Jos rasti on valittuna, uusi tulee sen jälkeen. Himmeät rastit ovat muilta radoilta, ja niitä voi käyttää uudelleen.',
  kohde: 'Klikkaa kartalle maastokohteen paikka. Kohteen klikkaus valitsee sen.',
  maali: 'Klikkaa kartalle maalin paikka.',
  hajonta: 'Klikkaa radan rastia, josta hajonta alkaa. Haarat A ja B syntyvät, ja piirto jatkuu Rasti-työkalulla haaraan A. Jos rastista lähtee jo hajonta, klikkaus lisää uuden haaran.',
  reitti: 'Klikkaa reitin pisteet kartalle. Rastin kohdalla piste napsahtaa rastin keskelle. Enter tai kaksoisklikkaus päättää reitin.',
  gpx: 'Tuo GPX-tiedosto ja rajaa siitä näytettävä osa: klikkaa valittua reittiä ensin alun ja sitten lopun kohdalta tai vedä kahvoja.',
  teksti: 'Klikkaa kartalle tekstin paikka ja kirjoita teksti sivupaneeliin. Olemassa olevan tekstin klikkaus valitsee sen.',
  nuoli: 'Vedä kartalla nuolen alusta kärkeen. Pelkkä klikkaus tekee oletuspituisen nuolen.',
  korostus: 'Klikkaa käyrän pisteet kartalle. Alkupisteen klikkaus sulkee käyrän alueeksi; Enter tai kaksoisklikkaus päättää avoimena käyränä. Backspace poistaa viimeisen pisteen.',
};

export const COURSE_COLORS = [IOF_PURPLE, '#F63A64', '#EC058B', '#FF6E3E', '#00A14D', '#00A17D', '#3D5AFE', '#1FA9E8', '#140B0E'];
const SCALES = [4000, 5000, 7500, 10000, 15000];

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

export function SidePanel({ state, dispatch }: Props) {
  const tool = state.tool === 'lahtopaikka' ? { label: 'Lähtöpaikka' } : state.tool === 'kohde' ? { label: 'Kohde' } : toolsForMode(state.mode).find((t) => t.id === state.tool);
  const p = state.project;
  const map = state.map;
  const mpp = map?.georef ? metersPerPixel(map.georef, map.width, map.height) : null;
  const edit = (project: ProjectData, history = true, selection?: AppState['selection']) => dispatch({ type: 'edit', project, history, selection });
  const [renaming, setRenaming] = useState<string | null>(null);
  const courseInput = useRef<HTMLInputElement>(null);

  const km = (px: number) => (mpp ? `${formatNumber((px * mpp) / 1000, 1)} km` : null);
  // Hajonnallisen radan pituus lukuvälinä lyhimmästä pisimpään, 100 metrin tarkkuudella.
  const kmRange = ({ min, max }: { min: number; max: number }) => {
    if (!mpp) return null;
    const a = formatNumber((min * mpp) / 1000, 1);
    const b = formatNumber((max * mpp) / 1000, 1);
    return a === b ? `${b} km` : `${a}–${b} km`;
  };

  return (
    <aside className="side-panel" aria-label="Ominaisuudet">
      {state.mode === 'rata' ? (
        <section className="panel-section">
          <div className="section-head">
            <h2>Radat</h2>
            <div className="row-gap">
              <button
                className="link-btn"
                disabled={!map}
                title="Tuo radat Purple Penistä (.ppen) tai IOF XML -tiedostosta"
                aria-label="Tuo radat"
                onClick={() => courseInput.current?.click()}
              >
                Tuo
              </button>
              <button
                className="link-btn"
                disabled={!map || p.courses.length === 0}
                title="Vie radat IOF XML 3.0 -tiedostoksi (esim. Liveloxiin tai Purple Peniin)"
                aria-label="Vie radat"
                onClick={() => {
                  if (!map) return;
                  const r = exportIofXml(p, map, state.projectName);
                  download(new Blob([r.xml], { type: 'application/xml' }), exportFileName(state.projectName, 'xml'));
                  const more = r.truncated ? ' Hajontavariaatioita oli niin paljon, että osa jäi pois.' : '';
                  const geo = map.georef ? '' : ' Kartta ei ole kohdistettu, joten koordinaatteja ei ole mukana.';
                  dispatch({ type: 'notify', text: `IOF XML viety: ${r.courses} ${r.courses === 1 ? 'rata' : 'rataa'}.${geo}${more}`, error: r.truncated });
                }}
              >
                Vie
              </button>
              <button className="link-btn" disabled={!map} onClick={() => edit(addCourse(p))}>
                + Uusi rata
              </button>
            </div>
            <input
              ref={courseInput}
              type="file"
              accept=".ppen,.xml"
              multiple
              hidden
              data-testid="course-input"
              onChange={(e) => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = '';
                if (files.length) void importCourseFiles(state, dispatch, files);
              }}
            />
          </div>
          <div
            className={`course-row is-dashed ${p.showAll ? 'is-active' : ''}`}
            onClick={() => map && !p.showAll && edit({ ...p, showAll: true }, false, null)}
            data-testid="all-controls-row"
          >
            <svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true">
              <circle cx="6" cy="6" r="4.5" fill="none" stroke={IOF_PURPLE} strokeWidth="1.6" />
            </svg>
            <span className={`grow ${p.showAll ? 'strong' : 'muted'}`}>Kaikki rastit · {Object.values(p.controls).filter((c) => c.kind === 'control').length}</span>
          </div>
          {p.courses.map((c) => {
            const isActive = !p.showAll && c.id === p.activeCourseId;
            const len = kmRange(courseLengthRangePx(p, c));
            const marked = markedStartLengthPx(p, c);
            return (
              <div
                key={c.id}
                className={`course-row ${isActive ? 'is-active' : ''}`}
                onClick={() => !isActive && edit(selectCourse(p, c.id), false, null)}
                data-testid="course-row"
              >
                <span className="course-dot" style={{ background: c.color }} />
                {renaming === c.id ? (
                  <input
                    className="inline-input grow"
                    autoFocus
                    defaultValue={c.name}
                    aria-label="Radan nimi"
                    onBlur={(e) => {
                      edit(updateCourseProps(p, c.id, { name: e.target.value.trim() || c.name }));
                      setRenaming(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setRenaming(null);
                    }}
                  />
                ) : (
                  <span
                    className={`grow ${isActive ? 'strong' : 'muted'}`}
                    onDoubleClick={() => setRenaming(c.id)}
                    title={`Kaksoisklikkaa nimetäksesi${len && marked > 0 && mpp ? `. Pituus sisältää alkuviitoituksen ${formatNumber(Math.round(marked * mpp))} m.` : ''}`}
                  >
                    {c.name}
                    {len ? ` · ${len}` : ''}
                  </span>
                )}
                <button
                  className="eye-btn"
                  aria-label={c.visible ? 'Piilota rata' : 'Näytä rata'}
                  onClick={(e) => {
                    e.stopPropagation();
                    edit(updateCourseProps(p, c.id, { visible: !c.visible }), false);
                  }}
                >
                  {c.visible ? <EyeOpen /> : <EyeClosed />}
                </button>
              </div>
            );
          })}
          {p.courses.length === 0 && (
            <p className="empty-text">{map ? 'Ei vielä ratoja. Valitse Lähtö (S) tai Rasti (C) ja klikkaa kartalle, niin rata syntyy.' : 'Ei vielä ratoja. Tuo ensin kartta.'}</p>
          )}
        </section>
      ) : (
        <>
          <RoutePanel state={state} dispatch={dispatch} mpp={mpp} />
          <TrackPanel state={state} dispatch={dispatch} />
        </>
      )}

      {map && <MarkupPanel state={state} dispatch={dispatch} />}
      {state.mode === 'rata' && map && state.selection?.kind !== 'markup' && state.selection?.kind !== 'terrain' && <SelectionPanel state={state} dispatch={dispatch} km={km} mpp={mpp} />}
      {state.mode === 'rata' && map && <ForkPanel state={state} dispatch={dispatch} mpp={mpp} />}

      {state.mode === 'rata' && map && (
        <section className="panel-section">
          <div className="section-head">
            <h2>Työkalu</h2>
            <span className="strong">{tool?.label}</span>
          </div>
          <p className="empty-text">{TOOL_HINTS[state.tool]}</p>
        </section>
      )}

      {state.mode === 'rata' && map && <TerrainSection state={state} dispatch={dispatch} />}

      {map && (
        <section className="panel-section">
          <div className="section-head">
            <h2>Kartta</h2>
          </div>
          <span className="strong">{map.name}</span>
          {state.project.relay && (
            <span className="muted small" data-testid="relay-info">
              Opetuskisa: {state.project.relay.raceName}, {state.project.relay.series} {state.project.relay.leg}. osuus
              {state.project.relay.forkings ? ` · hajontakohdat ${forkingsText(state.project.relay.forkings)}` : ''}
            </span>
          )}
          <span className="muted small">
            {formatNumber(map.width)} × {formatNumber(map.height)} px
          </span>
          <RecognizeSection state={state} dispatch={dispatch} />
          {map.georef && mpp ? (
            <span className="muted small">
              {CRS_LABEL[map.georef.crs]} · 1 px ≈ {formatNumber(mpp, 2)} m
            </span>
          ) : (
            <span className="warn small">Ei kohdistusta, joten pituuksia ei voi laskea</span>
          )}
          <label className="prop-row">
            <span className="prop-label">Mittakaava</span>
            <select
              className="select"
              value={p.mapScale}
              onChange={(e) => edit({ ...p, mapScale: Number(e.target.value) })}
              aria-label="Kartan mittakaava"
            >
              {[...new Set([...SCALES, p.mapScale])].sort((a, b) => a - b).map((s) => (
                <option key={s} value={s}>
                  1:{formatNumber(s)}
                </option>
              ))}
            </select>
          </label>
          <label className="prop-row">
            <span className="prop-label">Symbolien koko</span>
            <input
              type="range"
              className="range grow"
              min={40}
              max={250}
              value={Math.round(p.symbolScale * 100)}
              style={{ ['--fill' as string]: `${((p.symbolScale * 100 - 40) / 210) * 100}%` }}
              onChange={(e) => edit({ ...p, symbolScale: Number(e.target.value) / 100 }, false)}
              aria-label="Symbolien koko"
            />
            <span className="prop-value">{Math.round(p.symbolScale * 100)} %</span>
          </label>
          <div className="prop-row">
            <span className="prop-label">Ratapainatus</span>
            <div className="segmented grow" role="group" aria-label="Ratapainatus">
              <button className={(p.overprint ?? 'normal') === 'normal' ? 'is-active' : ''} onClick={() => edit({ ...p, overprint: 'normal' })}>
                Peittävä
              </button>
              <button className={p.overprint === 'multiply' ? 'is-active' : ''} onClick={() => edit({ ...p, overprint: 'multiply' })}>
                Multiply
              </button>
            </div>
          </div>
          <label className="prop-row">
            <span className="prop-label">Radan peittävyys</span>
            <input
              type="range"
              className="range grow"
              min={20}
              max={100}
              value={Math.round((p.courseOpacity ?? 1) * 100)}
              style={{ ['--fill' as string]: `${(((p.courseOpacity ?? 1) * 100 - 20) / 80) * 100}%` }}
              onChange={(e) => edit({ ...p, courseOpacity: Number(e.target.value) / 100 }, false)}
              aria-label="Radan peittävyys"
            />
            <span className="prop-value">{Math.round((p.courseOpacity ?? 1) * 100)} %</span>
          </label>
          <span className="muted small">Multiply sekoittaa radan karttaan kuin painettu ylipainatus: kartan mustat ja ruskeat näkyvät radan läpi.</span>
          <button className={map.georef ? 'chip-btn' : 'btn-accent'} onClick={() => dispatch({ type: 'openGeoref' })}>
            {map.georef ? 'Muuta kohdistusta' : 'Kohdista pistepareilla'}
          </button>
        </section>
      )}

      {!map && (
        <section className="panel-section">
          <div className="section-head">
            <h2>Työkalu</h2>
            <span className="strong">{tool?.label}</span>
          </div>
          <p className="empty-text">{TOOL_HINTS[state.tool]}</p>
        </section>
      )}
    </aside>
  );
}

function SelectionPanel({ state, dispatch, km, mpp }: Props & { km: (px: number) => string | null; mpp: number | null }) {
  const p = state.project;
  const sel = state.selection;
  const course = activeCourse(p);
  const edit = (project: ProjectData, selection?: AppState['selection']) => dispatch({ type: 'edit', project, selection });
  // Katkon valinta näyttää saman rastin paneelin.
  const ctrlId = sel?.kind === 'control' ? sel.id : sel?.kind === 'gap' ? sel.controlId : null;
  const gapRow = (id: string) => {
    const gaps = p.controls[id]?.gaps ?? [];
    if (p.controls[id]?.kind === 'start' || p.controls[id]?.kind === 'mapissue') return null;
    return (
      <div className="gap-box">
        <div className="prop-row">
          <span className="prop-label">Ympyrän katkot</span>
          <span className="grow">{gaps.length ? `${gaps.length} kpl` : 'Ei katkoja'}</span>
          {sel?.kind === 'gap' && (
            <button className="chip-btn" onClick={() => edit(removeGap(p, id, sel.index), { kind: 'control', id })}>
              Poista valittu
            </button>
          )}
          {gaps.length > 0 && (
            <button className="chip-btn" onClick={() => edit(clearGaps(p, id), { kind: 'control', id })}>
              Poista kaikki
            </button>
          )}
        </div>
        <span className="muted small">Alt+klikkaus ympyrään tekee katkon siihen kohtaan. Katkon päitä voi vetää kehää pitkin.</span>
      </div>
    );
  };

  if (p.showAll) {
    const c = ctrlId ? p.controls[ctrlId] : undefined;
    if (!c) {
      return (
        <section className="panel-section">
          <div className="section-head">
            <h2>Kaikki rastit</h2>
          </div>
          <span className="muted small">
            Näkymässä ovat kaikki rastit ilman ratoja. Lähtö-, Rasti- ja Maali-työkaluilla voit lisätä radattomia rasteja, ja Valitse-työkalulla
            voit siirtää niitä. Valitse rata yläpuolelta palataksesi ratapiirtoon.
          </span>
        </section>
      );
    }
    const usedOn = p.courses.filter((x) => courseControlIds(x).includes(c.id));
    return (
      <section className="panel-section">
        <div className="section-head">
          <h2>Valittu</h2>
          <span className="strong">{c.kind === 'mapissue' ? 'Lähtöpaikka' : c.kind === 'start' ? 'Lähtö' : c.kind === 'finish' ? 'Maali' : `Rasti ${c.code}`}</span>
        </div>
        <label className="prop-row">
          <span className="prop-label">Rastikoodi</span>
          <input
            key={c.id}
            className="text-input grow"
            defaultValue={c.code}
            aria-label="Rastikoodi"
            onBlur={(e) => e.target.value.trim() && e.target.value !== c.code && edit(setControlCode(p, c.id, e.target.value.trim()))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <span className="muted small">{usedOn.length > 0 ? `Radoilla: ${usedOn.map((x) => x.name).join(', ')}` : 'Ei millään radalla'}</span>
        {gapRow(c.id)}
        <button className="chip-btn danger" onClick={() => edit(deleteControl(p, c.id), null)}>
          Poista rasti kaikilta radoilta (Delete)
        </button>
      </section>
    );
  }
  if (!course) return null;

  if (ctrlId && p.controls[ctrlId]) {
    const c = p.controls[ctrlId];
    const g = courseGraph(p, course);
    if (c.kind === 'mapissue') {
      const marked = markedStartLengthPx(p, course);
      return (
        <section className="panel-section">
          <div className="section-head">
            <h2>Valittu</h2>
            <span className="strong">Lähtöpaikka</span>
          </div>
          <span className="muted small">
            Alkuviitoitus kulkee lähtöpaikasta lähtökolmioon katkoviivana.
            {mpp && marked > 0 ? ` Pituus ${formatNumber(Math.round(marked * mpp))} m, ja se sisältyy radan pituuteen.` : ''} Siirrä lähtöpaikkaa vetämällä ja lisää
            alkuviitoitukseen kulmapisteitä Alt+klikkaamalla viivaa.
          </span>
          <span className="muted small">
            {p.courses.filter((x) => x.controlIds.includes(c.id)).length > 1 ? `Käytössä ${p.courses.filter((x) => x.controlIds.includes(c.id)).length} radalla` : 'Vain tällä radalla'}
          </span>
          <button className="chip-btn" onClick={() => edit(removeFromCourse(p, c.id), null)}>
            Poista alkuviitoitus (Delete)
          </button>
        </section>
      );
    }
    const title = c.kind === 'start' ? 'Lähtö' : c.kind === 'finish' ? 'Maali' : `Rasti ${controlLabels(p, g, c.id)}`;
    const usedCount = p.courses.filter((x) => courseControlIds(x).includes(c.id)).length;
    const candidates = mergeCandidates(p, course, c.id);
    const startsFork = forksOf(course).some((f) => f.fromId === c.id);
    return (
      <section className="panel-section">
        <div className="section-head">
          <h2>Valittu</h2>
          <span className="strong">{title}</span>
        </div>
        {c.kind === 'control' && <FeatureRow project={p} control={c} label="Kohde" onEdit={(project) => edit(project)} />}
        <label className="prop-row">
          <span className="prop-label">Rastikoodi</span>
          <input
            key={c.id}
            className="text-input grow"
            defaultValue={c.code}
            aria-label="Rastikoodi"
            onBlur={(e) => e.target.value.trim() && e.target.value !== c.code && edit(setControlCode(p, c.id, e.target.value.trim()))}
            onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          />
        </label>
        <span className="muted small">
          {usedCount > 1 ? `Käytössä ${usedCount} radalla` : 'Vain tällä radalla'}
        </span>
        {gapRow(c.id)}
        {c.kind === 'start' && course.controlIds.includes(c.id) && !mapIssueOf(p, course) && (
          <button className="chip-btn" onClick={() => dispatch({ type: 'setTool', tool: 'lahtopaikka' })}>
            Lisää alkuviitoitus
          </button>
        )}
        {Object.keys(course.numberOffsets ?? {}).some((k) => k.startsWith(`${c.id}|`)) && (
          <button className="chip-btn" onClick={() => edit(resetNumberOffsets(p, course.id, c.id))}>
            Palauta numeron automaattinen paikka
          </button>
        )}
        {candidates.map((f) => (
          <button key={f.id} className="chip-btn" onClick={() => edit(setMerge(p, course.id, f.id, c.id))}>
            Aseta hajonnan {controlLabels(p, g, f.fromId)} yhdistymisrastiksi
          </button>
        ))}
        {c.kind !== 'finish' && courseControlIds(course).includes(c.id) && (
          <button
            className="chip-btn"
            onClick={() => {
              const r = addFork(p, course.id, c.id);
              edit(r.project);
              dispatch({ type: 'setTarget', target: { courseId: course.id, forkId: r.forkId, branchId: r.branchId } });
              dispatch({ type: 'setTool', tool: 'rasti' });
            }}
          >
            {startsFork ? 'Lisää haara tähän hajontaan' : 'Aloita hajonta tästä rastista'}
          </button>
        )}
        <button className="chip-btn" onClick={() => edit(removeFromCourse(p, c.id), null)}>
          Poista radalta (Delete)
        </button>
      </section>
    );
  }

  if ((sel?.kind === 'leg' || sel?.kind === 'bend') && sel.courseId === course.id) {
    const [fromId, toId] = sel.key.split('>');
    const g = courseGraph(p, course);
    const leg = g.legs.find((l) => l.key === sel.key);
    if (!leg) return null;
    const lbl = (id: string) => controlLabels(p, g, id);
    const bends = course.legs[sel.key]?.bends ?? [];
    const len = legLengthPx(p, course, fromId, toId);
    const isMarkedStart = p.controls[fromId]?.kind === 'mapissue';
    const flagging = course.legs[sel.key]?.flagging ?? '';
    const legSel = { kind: 'leg' as const, courseId: course.id, key: sel.key };
    return (
      <section className="panel-section">
        <div className="section-head">
          <h2>Valittu</h2>
          <span className="strong">{isMarkedStart ? 'Alkuviitoitus' : `Rastiväli ${lbl(fromId)}–${lbl(toId)}`}</span>
        </div>
        {mpp && <span className="muted small">Pituus {formatNumber(len * mpp)} m (kulmapisteiden kautta)</span>}
        {!mpp && km(len) === null && <span className="muted small">Pituus näkyy, kun kartta on kohdistettu</span>}
        <div className="prop-row">
          <span className="prop-label">Kulmapisteet</span>
          <span className="grow">{bends.length}</span>
          {bends.length > 0 && (
            <button className="chip-btn" onClick={() => edit(setLegBends(p, course.id, sel.key, []), { kind: 'leg', courseId: course.id, key: sel.key })}>
              Poista kaikki
            </button>
          )}
        </div>
        <span className="muted small">Lisää kulmapiste Alt+klikkaamalla viivaa. Siirrä vetämällä, poista Deletellä.</span>
        {isMarkedStart ? (
          <span className="muted small">Alkuviitoitus piirretään aina katkoviivana, ja sen pituus sisältyy radan pituuteen.</span>
        ) : (
          <>
            <label className="prop-row">
              <span className="prop-label">Viitoitus</span>
              <select
                className="select"
                value={flagging}
                aria-label="Viitoitus"
                onChange={(e) => edit(setLegFlagging(p, course.id, sel.key, (e.target.value || null) as Flagging | null, course.legs[sel.key]?.flagAt), legSel)}
              >
                <option value="">Ei viitoitusta</option>
                <option value="all">Koko rastiväli</option>
                <option value="begin">Alkuosa</option>
                <option value="end">Loppuosa</option>
              </select>
            </label>
            {(flagging === 'begin' || flagging === 'end') && (
              <span className="muted small">Viitoitettu osuus piirretään katkoviivana. Siirrä viitoituksen rajaa vetämällä kolmiokahvaa viivaa pitkin.</span>
            )}
          </>
        )}
      </section>
    );
  }

  // Ei valintaa: aktiivisen radan asetukset.
  return (
    <section className="panel-section">
      <div className="section-head">
        <h2>Rata</h2>
        <span className="strong">{course.name}</span>
      </div>
      <div className="prop-row">
        <span className="prop-label">Väri</span>
        <div className="swatches">
          {COURSE_COLORS.map((col) => (
            <button
              key={col}
              className={`swatch ${course.color.toLowerCase() === col.toLowerCase() ? 'is-active' : ''}`}
              style={{ background: col }}
              aria-label={`Väri ${col}`}
              onClick={() => edit(updateCourseProps(p, course.id, { color: col }))}
            />
          ))}
        </div>
      </div>
      <div className="prop-row">
        <span className="prop-label">Oma väri</span>
        <ColorField
          value={course.color}
          label="Radan väri"
          onChange={(col, merge) => dispatch({ type: 'edit', project: updateCourseProps(p, course.id, { color: col }), history: !merge })}
        />
      </div>
      <label className="prop-row">
        <span className="prop-label">Rastitunnus</span>
        <select
          className="select"
          value={course.numbering ?? 'order'}
          onChange={(e) => edit(updateCourseProps(p, course.id, { numbering: e.target.value as 'order' | 'code' }))}
          aria-label="Rastitunnus"
        >
          <option value="order">Järjestysnumero (1, 2A…)</option>
          <option value="code">Rastikoodi</option>
        </select>
      </label>
      <div className="prop-row">
        <span className="prop-label" />
        <Toggle
          checked={!course.hideNumbers}
          label="Näytä rastinumerot"
          onChange={() => edit(updateCourseProps(p, course.id, { hideNumbers: course.hideNumbers ? undefined : true }))}
        />
      </div>
      <label className="prop-row">
        <span className="prop-label">Paksuus</span>
        <input
          type="range"
          className="range grow"
          min={15}
          max={100}
          value={Math.round(course.lineWidthMm * 100)}
          style={{ ['--fill' as string]: `${((course.lineWidthMm * 100 - 15) / 85) * 100}%` }}
          onChange={(e) => dispatch({ type: 'edit', project: updateCourseProps(p, course.id, { lineWidthMm: Number(e.target.value) / 100 }), history: false })}
          aria-label="Viivan paksuus"
        />
        <span className="prop-value">{formatNumber(course.lineWidthMm, 2)} mm</span>
      </label>
      <label className="prop-row">
        <span className="prop-label">Numeron koko</span>
        <input
          type="range"
          className="range grow"
          min={20}
          max={80}
          step={1}
          value={Math.round((course.numberSizeMm ?? 4) * 10)}
          style={{ ['--fill' as string]: `${(((course.numberSizeMm ?? 4) * 10 - 20) / 60) * 100}%` }}
          onChange={(e) => dispatch({ type: 'edit', project: updateCourseProps(p, course.id, { numberSizeMm: Number(e.target.value) / 10 }), history: false })}
          aria-label="Rastinumeron koko"
        />
        <span className="prop-value">{formatNumber(course.numberSizeMm ?? 4, 1)} mm</span>
      </label>
      <label className="prop-row">
        <span className="prop-label">Katko</span>
        <input
          type="range"
          className="range grow"
          min={0}
          max={150}
          step={5}
          value={Math.round((course.legGapMm ?? DEFAULT_LEG_GAP_MM) * 100)}
          style={{ ['--fill' as string]: `${(((course.legGapMm ?? DEFAULT_LEG_GAP_MM) * 100) / 150) * 100}%` }}
          onChange={(e) => dispatch({ type: 'edit', project: updateCourseProps(p, course.id, { legGapMm: Number(e.target.value) / 100 }), history: false })}
          aria-label="Katko viivan ja rastin välissä"
          title="Tyhjä väli rastiväliviivan päiden ja rastisymbolin välissä"
        />
        <span className="prop-value">{formatNumber(course.legGapMm ?? DEFAULT_LEG_GAP_MM, 2)} mm</span>
      </label>
      <div className="prop-row">
        <button className="chip-btn" onClick={() => dispatch({ type: 'toggleDiagram' })}>
          {state.diagramOpen ? 'Sulje järjestelytila' : 'Järjestä rasteja'}
        </button>
        <button className="chip-btn danger" onClick={() => edit(removeCourse(p, course.id), null)}>
          Poista rata
        </button>
      </div>
    </section>
  );
}


