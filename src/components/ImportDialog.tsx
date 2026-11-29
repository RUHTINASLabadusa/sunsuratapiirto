import { useEffect, useRef, useState } from 'react';
import { loadMap, planImport, type ImportPlan, type LoadedMap } from '../import/loadMap';
import type { ClassifiedFile } from '../import/classify';
import { metersPerPixel } from '../geo/georef';
import { CRS_LABEL } from '../geo/crs';
import { formatBytes, formatNumber } from '../format';

interface Props {
  initialFiles: File[];
  onClose: () => void;
  onImport: (map: LoadedMap) => void;
}

const ACCEPT = '.jpg,.jpeg,.png,.gif,.webp,.pgw,.jgw,.pngw,.jpgw,.wld,.json,.kmz,.pdf,.ppen,.gpx,.xml';

type Preview = { status: 'idle' } | { status: 'loading' } | { status: 'ok'; map: LoadedMap } | { status: 'error'; message: string };

export function ImportDialog({ initialFiles, onClose, onImport }: Props) {
  const [files, setFiles] = useState<File[]>(initialFiles);
  const [preview, setPreview] = useState<Preview>({ status: 'idle' });
  const [dragOver, setDragOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const plan: ImportPlan = planImport(files);
  const imported = useRef(false);

  useEffect(() => {
    if (!plan.map) {
      setPreview({ status: 'idle' });
      return;
    }
    let cancelled = false;
    let made: LoadedMap | null = null;
    setPreview({ status: 'loading' });
    loadMap(plan)
      .then((map) => {
        made = map;
        if (!cancelled) setPreview({ status: 'ok', map });
      })
      .catch((err: Error) => !cancelled && setPreview({ status: 'error', message: err.message }));
    return () => {
      cancelled = true;
      // Esikatselukuva vapautetaan, jos sitä ei tuotu.
      if (made && !imported.current) URL.revokeObjectURL(made.url);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [files]);

  const addFiles = (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const incoming = Array.from(list);
    // Uusi kuva korvaa edellisen valinnan; pelkät kohdistustiedostot lisätään.
    const hasMap = incoming.some((f) => /\.(jpe?g|png|gif|webp|kmz)$/i.test(f.name));
    setFiles((prev) => (hasMap ? incoming : [...prev, ...incoming]));
  };

  const doImport = () => {
    if (preview.status !== 'ok') return;
    imported.current = true;
    onImport(preview.map);
  };

  const role = (f: ClassifiedFile) => {
    if (f === plan.map) return { label: 'Kartta', cls: 'badge-map', detail: mapDetail(f, preview) };
    if (f === plan.world) return { label: 'Kohdistus', cls: 'badge-geo', detail: 'World-tiedosto · liitetty karttakuvaan' };
    if (f === plan.json) return { label: 'Kohdistus', cls: 'badge-geo', detail: 'Kalibrointitiedosto' };
    const ig = plan.ignored.find((i) => i.file === f);
    return { label: 'Ohitetaan', cls: 'badge-skip', detail: ig?.reason ?? '' };
  };

  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div className="dialog import-dialog" role="dialog" aria-modal="true" aria-label="Tuo kartta" onClick={(e) => e.stopPropagation()}>
        <div className="dialog-head bordered">
          <h2>Tuo kartta</h2>
          <button className="icon-btn ghost" aria-label="Sulje" onClick={onClose}>×</button>
        </div>
        <div className="dialog-body">
          <div
            className={`drop-zone ${dragOver ? 'is-over' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setDragOver(true);
            }}
            onDragLeave={() => setDragOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setDragOver(false);
              addFiles(e.dataTransfer.files);
            }}
          >
            <span className="drop-title">Pudota kartta ja kohdistustiedostot tähän yhdellä kertaa</span>
            <span className="muted-2">
              tai{' '}
              <button className="link-inline" onClick={() => input.current?.click()}>
                valitse tiedostot koneelta
              </button>
            </span>
            <div className="format-chips">
              {['JPG', 'PNG', 'KMZ', 'PGW / JGW', 'JSON'].map((f) => (
                <span key={f}>{f}</span>
              ))}
            </div>
            <input
              ref={input}
              type="file"
              multiple
              accept={ACCEPT}
              hidden
              data-testid="file-input"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {plan.files.length > 0 && (
            <div className="file-list">
              <h3 className="section-label">Tunnistetut tiedostot</h3>
              {plan.files.map((f) => {
                const r = role(f);
                return (
                  <div className="file-row" key={f.file.name + f.file.size}>
                    <div className="grow col">
                      <span className="strong">{f.file.name}</span>
                      <span className="muted-2 small">{r.detail}</span>
                    </div>
                    <span className={`badge ${r.cls}`}>{r.label}</span>
                  </div>
                );
              })}
            </div>
          )}

          {plan.map && <GeorefStatus preview={preview} />}
        </div>
        <div className="dialog-foot">
          <span className="grow muted-2">Ei kohdistustiedostoja? Kartan voi kohdistaa pistepareilla tuonnin jälkeen.</span>
          <button className="btn-outline lg" onClick={onClose}>Peruuta</button>
          <button className="btn-accent lg" disabled={preview.status !== 'ok'} onClick={doImport}>
            Tuo kartta
          </button>
        </div>
      </div>
    </div>
  );
}

function mapDetail(f: ClassifiedFile, preview: Preview): string {
  const kind = f.role === 'kmz' ? 'KMZ-kartta' : 'Karttakuva';
  if (preview.status === 'ok') {
    return `${kind} · ${formatNumber(preview.map.width)} × ${formatNumber(preview.map.height)} px · ${formatBytes(preview.map.bytes)}`;
  }
  if (preview.status === 'loading') return `${kind} · avataan…`;
  return `${kind} · ${formatBytes(f.file.size)}`;
}

function GeorefStatus({ preview }: { preview: Preview }) {
  if (preview.status === 'loading') return <div className="status-box">Avataan karttaa…</div>;
  if (preview.status === 'error') return <div className="status-box is-error">{preview.message}</div>;
  if (preview.status !== 'ok') return null;
  const { map } = preview;
  if (!map.georef) {
    return (
      <div className="status-box is-warn">
        <span className="strong">Ei kohdistusta</span>
        <span className="small muted">Kartan voi tuoda ja sille voi piirtää. Pituuksia varten kohdista kartta tuonnin jälkeen pistepareilla (sivupaneelin painike).</span>
      </div>
    );
  }
  const mpp = metersPerPixel(map.georef, map.width, map.height);
  return (
    <div className="status-box is-ok">
      <span className="strong">Kohdistus löytyi</span>
      <span className="small muted">
        {CRS_LABEL[map.georef.crs]} · 1 px ≈ {formatNumber(mpp, 2)} m maastossa · reittien pituudet voidaan laskea
      </span>
      <span className="small muted-2">Lähde: {map.georef.source}</span>
    </div>
  );
}
