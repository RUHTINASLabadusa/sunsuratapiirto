import { useEffect, useRef, useState } from 'react';
import {
  addProfile,
  addRace,
  canApprove,
  findSameRace,
  profileRaces,
  removeProfile,
  removeRace,
  renameProfile,
  setRaceInProfile,
  setRaceStatus,
  suggestedProfiles,
  type Library,
  type TrainingLeg,
  type TrainingRace,
} from '../training/library';
import { readRaceFolder, type RaceFolderResult } from '../training/raceFolder';
import { forkingsText } from '../training/openLeg';
import type { DirHandleLike, FileHandleLike } from '../project/driveFolder';
import type { NewLegData } from '../training/useLibrary';
import { ProfileStats } from './ProfileStats';

interface Props {
  library: Library;
  ready: boolean;
  onChange: (next: Library, images?: NewLegData) => Promise<void>;
  onOpenLeg: (race: TrainingRace, leg: TrainingLeg) => void;
  onExport: () => void;
  onImportLibrary: (file: File) => void;
  onClose: () => void;
}

type PickerWindow = Window & { showDirectoryPicker?: (o: unknown) => Promise<DirHandleLike> };

/** Kansion tiedostot (myös yksi alikansiotaso, jos käyttäjä valitsee kisakansion yläkansion). */
async function folderFiles(dir: DirHandleLike, depth = 1): Promise<File[]> {
  const out: File[] = [];
  for await (const e of dir.values()) {
    if (e.kind === 'file') out.push(await (e as FileHandleLike).getFile());
    else if (depth > 0) out.push(...(await folderFiles(e as DirHandleLike, depth - 1)));
  }
  return out;
}

const measure = (f: File) =>
  new Promise<{ width: number; height: number }>((resolve, reject) => {
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => {
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
      URL.revokeObjectURL(url);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('Kuvaa ei voitu avata'));
    };
    img.src = url;
  });

type Pending = { status: 'reading' } | { status: 'error'; message: string } | { status: 'ok'; result: RaceFolderResult; profileIds: string[] };

/** Profiilit ja opetuskisat (versio 3, vaihe 1): kisakansion tuonti, profiilien hallinta, osuuden avaus. */
export function ProfilesDialog({ library, ready, onChange, onOpenLeg, onExport, onImportLibrary, onClose }: Props) {
  const [selected, setSelected] = useState(library.profiles[0]?.id ?? 'jukola');
  const [tab, setTab] = useState<'races' | 'stats'>('races');
  const [pending, setPending] = useState<Pending | null>(null);
  const [newName, setNewName] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const dirInput = useRef<HTMLInputElement>(null);
  const libInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (pending) setPending(null);
      else onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, pending]);

  const profile = library.profiles.find((p) => p.id === selected) ?? library.profiles[0];
  const races = profile ? profileRaces(library, profile) : [];

  const readFiles = async (files: File[]) => {
    setPending({ status: 'reading' });
    try {
      const result = await readRaceFolder(files, measure);
      const suggested = suggestedProfiles(library, result.race);
      const profileIds = profile && !profile.builtin ? [...new Set([...suggested, profile.id])] : suggested.length ? suggested : profile ? [profile.id] : [];
      setPending({ status: 'ok', result, profileIds });
    } catch (e) {
      setPending({ status: 'error', message: e instanceof Error ? e.message : String(e) });
    }
  };

  const pickFolder = async () => {
    const w = window as PickerWindow;
    if (!w.showDirectoryPicker) {
      dirInput.current?.click();
      return;
    }
    try {
      const dir = await w.showDirectoryPicker({ id: 'sunsu-kisat', mode: 'read' });
      await readFiles(await folderFiles(dir));
    } catch (e) {
      if (!(e instanceof DOMException && e.name === 'AbortError')) setPending({ status: 'error', message: 'Kansion lukeminen epäonnistui.' });
    }
  };

  const confirmImport = async () => {
    if (pending?.status !== 'ok') return;
    const { result, profileIds } = pending;
    const same = findSameRace(library, result.race);
    let lib = library;
    if (same) lib = removeRace(lib, same.id);
    await onChange(addRace(lib, result.race, profileIds), { raceId: result.race.id, files: result.images, tracks: result.tracks });
    if (profileIds.length && !profileIds.includes(selected)) setSelected(profileIds[0]);
    setPending(null);
  };

  const createProfile = async () => {
    const r = addProfile(library, newName ?? '');
    await onChange(r.library);
    setSelected(r.id);
    setNewName(null);
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog import-dialog profiles-dialog" role="dialog" aria-modal="true" aria-label="Profiilit" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head bordered">
          <h2>Profiilit ja opetuskisat</h2>
          <button className="icon-btn ghost" aria-label="Sulje" onClick={onClose}>×</button>
        </div>

        {pending ? (
          <ImportReview
            pending={pending}
            library={library}
            onToggle={(id, on) =>
              pending.status === 'ok' &&
              setPending({ ...pending, profileIds: on ? [...pending.profileIds, id] : pending.profileIds.filter((x) => x !== id) })
            }
          />
        ) : (
          <div className="profiles-body">
            <nav className="profiles-list" aria-label="Profiilit">
              {library.profiles.map((p) => (
                <button key={p.id} className={`profile-item ${p.id === profile?.id ? 'is-active' : ''}`} onClick={() => setSelected(p.id)}>
                  <span className="grow strong">{p.name}</span>
                  <span className="muted-2 small">{p.raceIds.length}</span>
                </button>
              ))}
              {newName === null ? (
                <button className="chip-btn" onClick={() => setNewName('')}>+ Uusi profiili</button>
              ) : (
                <form
                  className="profile-new"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void createProfile();
                  }}
                >
                  <input className="inline-input" autoFocus placeholder="Profiilin nimi" aria-label="Uuden profiilin nimi" value={newName} onChange={(e) => setNewName(e.target.value)} onBlur={() => !newName && setNewName(null)} />
                  <button className="chip-btn" type="submit">Luo</button>
                </form>
              )}
            </nav>

            <section className="profiles-main">
              {profile && (
                <div className="profile-head">
                  {renaming === profile.id ? (
                    <input
                      className="inline-input grow"
                      autoFocus
                      aria-label="Profiilin nimi"
                      defaultValue={profile.name}
                      onBlur={(e) => {
                        void onChange(renameProfile(library, profile.id, e.target.value));
                        setRenaming(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setRenaming(null);
                        }
                      }}
                    />
                  ) : (
                    <h3 className="grow" onDoubleClick={() => !profile.builtin && setRenaming(profile.id)} title={profile.builtin ? undefined : 'Nimeä uudelleen kaksoisklikkaamalla'}>
                      {profile.name}
                    </h3>
                  )}
                  {!profile.builtin && (
                    <button
                      className="chip-btn danger"
                      onClick={() => {
                        if (window.confirm(`Poistetaanko profiili ${profile.name}? Kisat, jotka eivät kuulu muihin profiileihin, poistuvat samalla.`)) {
                          void onChange(removeProfile(library, profile.id));
                          setSelected('jukola');
                        }
                      }}
                    >
                      Poista profiili
                    </button>
                  )}
                  <button className="btn-accent" disabled={!ready} onClick={() => void pickFolder()}>Tuo kisa…</button>
                </div>
              )}
              {profile && profile.series.length > 0 && <p className="muted-2 small profile-note">Oppii osuuksista: {profile.series.join(', ')}</p>}
              {ready && races.length > 0 && (
                <div className="segmented" role="group" aria-label="Näkymä">
                  <button className={tab === 'races' ? 'is-active' : ''} aria-pressed={tab === 'races'} onClick={() => setTab('races')}>Opetuskisat</button>
                  <button className={tab === 'stats' ? 'is-active' : ''} aria-pressed={tab === 'stats'} onClick={() => setTab('stats')}>Opitut tilastot</button>
                </div>
              )}

              {!ready ? (
                <div className="status-box">Luetaan kirjastoa…</div>
              ) : races.length === 0 ? (
                <p className="empty-text">
                  Profiilissa ei vielä ole kisoja. Lataa kisa latausskillillä (esim. ”lataa Jukolan 2026 radat”) ja tuo sen kansio tästä. Kisa tulee luonnoksena:
                  avaa sen osuudet, tarkista rata ja hyväksy kisa, jotta se vaikuttaa profiiliin.
                </p>
              ) : tab === 'stats' && profile ? (
                <ProfileStats key={profile.id} library={library} profile={profile} onChange={onChange} />
              ) : (
                <ul className="race-list" data-testid="race-list">
                  {races.map(({ race, legs }) => (
                    <li key={race.id} className="race-card">
                      <div className="race-head">
                        <span className="grow strong">{race.name}</span>
                        <span className="muted-2 small">
                          {race.legs.filter((l) => l.review).length}/{race.legs.length} tarkistettu
                        </span>
                        <span className={`badge ${race.status === 'hyvaksytty' ? 'badge-map' : 'badge-skip'}`}>{race.status === 'hyvaksytty' ? 'Hyväksytty' : 'Luonnos'}</span>
                        {race.status !== 'hyvaksytty' && canApprove(race) && (
                          <button className="chip-btn" onClick={() => void onChange(setRaceStatus(library, race.id, 'hyvaksytty'))}>
                            Hyväksy kisa
                          </button>
                        )}
                        <button
                          className="chip-btn"
                          title="Irrota kisa tästä profiilista"
                          onClick={() => {
                            const others = library.profiles.filter((p) => p.id !== profile!.id && p.raceIds.includes(race.id));
                            if (others.length || window.confirm(`${race.name} ei kuulu muihin profiileihin, joten se poistuu kirjastosta karttoineen. Jatketaanko?`))
                              void onChange(setRaceInProfile(library, race.id, profile!.id, false));
                          }}
                        >
                          Poista
                        </button>
                      </div>
                      <div className="leg-chips">
                        {legs.map((l) => (
                          <button
                            key={l.id}
                            className={`leg-chip ${l.review ? 'is-reviewed' : ''}`}
                            onClick={() => onOpenLeg(race, l)}
                            title={`Avaa ${l.series} ${l.leg}. osuuden kartta${l.forkings ? `\nHajontakohdat: ${forkingsText(l.forkings)}` : ''}${l.georef ? '' : '\nEi kohdistusta'}`}
                          >
                            {l.review && <span className="leg-check" aria-label="Tarkistettu">✓ </span>}
                            {l.series} {l.leg}.
                            {l.group && <span className="muted-2"> · ryhmä {l.group}</span>}
                            {l.forkings && <span className="muted-2"> · {l.forkings.length === 1 ? '1 hajonta' : `${l.forkings.length} hajontaa`}</span>}
                          </button>
                        ))}
                      </div>
                      {legs.length < race.legs.length && (
                        <p className="muted-2 small">Kisassa on myös {race.legs.length - legs.length} muun sarjan osuutta, joista profiili ei opi.</p>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}

        {pending ? (
          <div className="dialog-foot">
            <span className="grow muted-2 small">{pending.status === 'ok' ? 'Kisa lisätään luonnoksena. Avaa sen jälkeen osuudet, tarkista radat ja hyväksy kisa.' : ''}</span>
            <button className="btn-outline lg" onClick={() => setPending(null)}>{pending.status === 'ok' ? 'Peruuta' : 'Takaisin'}</button>
            {pending.status === 'ok' && (
              <button className="btn-accent lg" disabled={pending.profileIds.length === 0} onClick={() => void confirmImport()}>
                Lisää kirjastoon
              </button>
            )}
          </div>
        ) : (
          <div className="dialog-foot">
            <span className="grow muted-2 small">Kirjasto tallentuu tähän selaimeen. Vie se tiedostoksi varmuuskopioksi tai toiselle koneelle.</span>
            <button className="btn-outline" onClick={() => libInput.current?.click()}>Tuo kirjasto…</button>
            <button className="btn-outline" disabled={library.races.length === 0} onClick={onExport}>Vie kirjasto…</button>
          </div>
        )}

        <input
          ref={dirInput}
          type="file"
          hidden
          multiple
          // Varatapa ilman kansiovalitsinta: selaimen oma kansion valinta.
          {...({ webkitdirectory: '' } as object)}
          onChange={(e) => {
            const list = Array.from(e.target.files ?? []);
            e.target.value = '';
            if (list.length) void readFiles(list);
          }}
        />
        <input
          ref={libInput}
          type="file"
          hidden
          accept=".sunsuprofiili"
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) onImportLibrary(f);
          }}
        />
      </div>
    </div>
  );
}

function ImportReview({
  pending,
  library,
  onToggle,
}: {
  pending: Pending;
  library: Library;
  onToggle: (id: string, on: boolean) => void;
}) {
  if (pending.status === 'reading') return <div className="dialog-body"><div className="status-box">Luetaan kisakansiota…</div></div>;
  if (pending.status === 'error')
    return (
      <div className="dialog-body">
        <div className="status-box is-error">{pending.message}</div>
      </div>
    );
  const { race, warnings } = pending.result;
  const same = findSameRace(library, race);
  return (
    <div className="dialog-body" data-testid="race-review">
      <div>
        <h3 className="race-title">{race.name}</h3>
        <p className="muted-2 small">
          {race.legs.length} osuutta · {race.site}
          {race.year ? ` · ${race.year}` : ''}
        </p>
      </div>
      <table className="leg-table">
        <thead>
          <tr>
            <th>Osuus</th>
            <th>Kartta</th>
            <th>Kohdistus</th>
            <th>Hajontakohdat</th>
            <th>GPS-reitit</th>
          </tr>
        </thead>
        <tbody>
          {race.legs.map((l) => (
            <tr key={l.id}>
              <td className="strong">{l.series} {l.leg}.</td>
              <td className="muted-2">{l.width} × {l.height} px</td>
              <td>{l.georef ? 'Kyllä' : <span className="warn-text">Ei</span>}</td>
              <td>
                {l.forkings ? forkingsText(l.forkings) : <span className="muted-2">ei tietoa</span>}
                {l.branches && <span className="muted-2"> · haarat {l.branches.map((b) => b.length).join('/')}</span>}
              </td>
              <td>{l.tracks ? l.tracks : <span className="muted-2">ei</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {warnings.length > 0 && (
        <div className="status-box is-warn">
          {warnings.map((w) => (
            <span key={w}>{w}</span>
          ))}
        </div>
      )}
      {same && <div className="status-box is-warn">Sama kisa on jo kirjastossa. Tuonti korvaa sen (myös sen tarkistetut tiedot).</div>}
      <fieldset className="profile-pick">
        <legend className="strong">Lisää profiileihin</legend>
        {library.profiles.map((p) => (
          <label key={p.id} className="check-row">
            <input type="checkbox" checked={pending.profileIds.includes(p.id)} onChange={(e) => onToggle(p.id, e.target.checked)} />
            <span>{p.name}</span>
            {p.series.length > 0 && <span className="muted-2 small">oppii: {p.series.join(', ')}</span>}
          </label>
        ))}
      </fieldset>
    </div>
  );
}
