import { useEffect, useState } from 'react';
import { hasPermission, listDriveProjects, type DirHandleLike, type DriveProject } from '../project/driveFolder';
import { formatBytes } from '../format';

interface Props {
  folder: DirHandleLike | null;
  onPick: (p: DriveProject) => void;
  onBrowse: () => void;
  onChooseFolder: () => void;
  onForgetFolder: () => void;
  onClose: () => void;
}

type ListState = { status: 'loading' } | { status: 'denied' } | { status: 'error'; message: string } | { status: 'ok'; items: DriveProject[] };

const dateFmt = new Intl.DateTimeFormat('fi-FI', { day: 'numeric', month: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });

/** Avaa projekti: Google Drive -kansion projektit uusimmasta alkaen sekä tavallinen tiedostoselain. */
export function ProjectsDialog({ folder, onPick, onBrowse, onChooseFolder, onForgetFolder, onClose }: Props) {
  const [list, setList] = useState<ListState>({ status: 'loading' });
  const [filter, setFilter] = useState('');
  const [reload, setReload] = useState(0);

  useEffect(() => {
    if (!folder) return;
    let live = true;
    setList({ status: 'loading' });
    (async () => {
      if (!(await hasPermission(folder, false))) {
        if (live) setList({ status: 'denied' });
        return;
      }
      const items = await listDriveProjects(folder);
      if (live) setList({ status: 'ok', items });
    })().catch((e) => live && setList({ status: 'error', message: e instanceof Error ? e.message : String(e) }));
    return () => {
      live = false;
    };
  }, [folder, reload]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const q = filter.trim().toLowerCase();
  const items = list.status === 'ok' ? list.items.filter((p) => !q || p.path.toLowerCase().includes(q)) : [];

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog import-dialog projects-dialog" role="dialog" aria-modal="true" aria-label="Avaa projekti" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head bordered">
          <h2>Avaa projekti</h2>
          <button className="icon-btn ghost" aria-label="Sulje" onClick={onClose}>×</button>
        </div>
        <div className="dialog-body">
          {!folder ? (
            <div className="drive-empty">
              <p className="strong">Google Drive -kansio</p>
              <p className="muted-2">
                Valitse kansio, jonka Google Drive for desktop synkronoi (esimerkiksi G:\Oma Drive\SunSu). Sen jälkeen projektit tallentuvat sinne ja näkyvät tässä
                listana, ja ne ovat käytettävissä myös muilla koneilla.
              </p>
              <div>
                <button className="btn-accent lg" onClick={onChooseFolder}>Valitse Drive-kansio</button>
              </div>
            </div>
          ) : (
            <>
              <div className="drive-head">
                <span className="drive-badge">Google Drive</span>
                <span className="grow strong" title="Drive-kansio">{folder.name}</span>
                <button className="chip-btn" onClick={() => setReload((n) => n + 1)} title="Päivitä lista">Päivitä</button>
                <button className="chip-btn" onClick={onChooseFolder}>Vaihda kansio</button>
                <button className="chip-btn" onClick={onForgetFolder} title="Unohda Drive-kansio tällä koneella (tiedostot säilyvät)">Unohda kansio</button>
              </div>
              {list.status === 'loading' && <div className="status-box">Luetaan Drive-kansiota…</div>}
              {list.status === 'error' && <div className="status-box is-error">Kansion lukeminen epäonnistui: {list.message}</div>}
              {list.status === 'denied' && (
                <div className="status-box is-warn drive-denied">
                  <span className="grow">Selain tarvitsee luvan lukea Drive-kansiota.</span>
                  <button
                    className="chip-btn"
                    onClick={async () => {
                      if (await hasPermission(folder, true).catch(() => false)) setReload((n) => n + 1);
                    }}
                  >
                    Salli
                  </button>
                </div>
              )}
              {list.status === 'ok' && (
                <>
                  {list.items.length > 6 && (
                    <input className="inline-input" placeholder="Hae nimellä…" aria-label="Hae projektia" value={filter} onChange={(e) => setFilter(e.target.value)} autoFocus />
                  )}
                  {list.items.length === 0 ? (
                    <p className="empty-text">Kansiossa ei vielä ole projekteja. Tallenna projekti, niin tallennusikkuna avautuu suoraan tähän kansioon.</p>
                  ) : (
                    <ul className="project-list" data-testid="drive-projects">
                      {items.map((p) => (
                        <li key={p.path}>
                          <button className="project-item" onClick={() => onPick(p)} title={p.path}>
                            <span className="grow">
                              <span className="strong">{p.name}</span>
                              {p.path.includes('/') && <span className="muted-2 small"> · {p.path.slice(0, p.path.lastIndexOf('/'))}</span>}
                            </span>
                            <span className="muted-2 small">{dateFmt.format(p.modified)}</span>
                            <span className="muted-2 small project-size">{formatBytes(p.size)}</span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </>
          )}
        </div>
        <div className="dialog-foot">
          <span className="grow muted-2">{folder ? 'Uusin ensin. Myös alikansiot näytetään.' : ''}</span>
          <button className="btn-outline lg" onClick={onBrowse}>Selaa tiedostoja…</button>
          <button className="btn-outline lg" onClick={onClose}>Peruuta</button>
        </div>
      </div>
    </div>
  );
}
