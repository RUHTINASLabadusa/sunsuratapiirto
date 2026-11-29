import { useEffect, useMemo, useRef, useState } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import ImageLayer from 'ol/layer/Image';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Static from 'ol/source/ImageStatic';
import Feature from 'ol/Feature';
import Point from 'ol/geom/Point';
import Projection from 'ol/proj/Projection';
import { fromLonLat, toLonLat } from 'ol/proj';
import { Circle, Fill, Stroke, Style, Text } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import type TileLayer from 'ol/layer/Tile';
import 'ol/ol.css';
import type { LoadedMap } from '../import/loadMap';
import type { Georef } from '../geo/georef';
import { pixelToLonLat } from '../geo/georef';
import { applyAffine, type Point as P } from '../geo/affine';
import { addPoint, fitPairs, isComplete, undoPoint, type PointPair } from '../geo/pairs';
import { olToPixel, pixelToOl } from '../geo/pixel';
import { BACKGROUND_LABEL, backgroundLayer, getMmlKey, setMmlKey, type Background } from './background';
import { formatNumber } from '../format';

const COLORS = ['#F63A64', '#FF6E3E', '#00A14D', '#3D5AFE', '#EC058B', '#1FA9E8', '#00A17D'];
export const pairColor = (i: number) => COLORS[i % COLORS.length];

function markerStyle(i: number, pending: boolean) {
  return new Style({
    image: new Circle({
      radius: 13,
      fill: new Fill({ color: pending ? 'rgba(255,255,255,0.85)' : pairColor(i) }),
      stroke: new Stroke({ color: pending ? pairColor(i) : '#FFFFFF', width: 3, lineDash: pending ? [4, 3] : undefined }),
    }),
    text: new Text({
      text: String(i + 1),
      font: '700 12px Poppins, sans-serif',
      fill: new Fill({ color: pending ? pairColor(i) : '#FFFFFF' }),
    }),
  });
}

interface Props {
  map: LoadedMap;
  onCancel: () => void;
  onDone: (g: Georef) => void;
}

export function GeorefView({ map, onCancel, onDone }: Props) {
  const [pairs, setPairs] = useState<PointPair[]>([]);
  const [history, setHistory] = useState<('pixel' | 'world')[]>([]);
  const [bg, setBg] = useState<Background>(getMmlKey() ? 'maastokartta' : 'osm');
  const [key, setKey] = useState(getMmlKey());
  const [keyOpen, setKeyOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [searchMsg, setSearchMsg] = useState('');
  const fit = useMemo(() => fitPairs(pairs), [pairs]);

  const leftEl = useRef<HTMLDivElement>(null);
  const rightEl = useRef<HTMLDivElement>(null);
  const left = useRef<OlMap | null>(null);
  const right = useRef<OlMap | null>(null);
  const leftMarkers = useRef(new VectorSource());
  const rightMarkers = useRef(new VectorSource());
  const bgLayer = useRef<TileLayer | null>(null);
  const fitRef = useRef(fit);
  fitRef.current = fit;

  // Kartat luodaan kerran.
  useEffect(() => {
    if (!leftEl.current || !rightEl.current) return;
    const extent = [0, 0, map.width, map.height];
    const projection = new Projection({ code: `kohdistus-${map.url}`, units: 'pixels', extent });
    const interactions = () => defaultInteractions({ altShiftDragRotate: false, pinchRotate: false, doubleClickZoom: false, keyboard: false });
    const l = new OlMap({
      target: leftEl.current,
      controls: [],
      interactions: interactions(),
      layers: [
        new ImageLayer({ source: new Static({ url: map.url, projection, imageExtent: extent }) }),
        new VectorLayer({ source: leftMarkers.current }),
      ],
      view: new View({ projection, center: [map.width / 2, map.height / 2], resolution: 1, maxResolution: 50, minResolution: 0.05 }),
    });
    l.getView().fit(extent, { padding: [20, 20, 20, 20] });

    const start = map.georef ? pixelToLonLat(map.georef, [map.width / 2, map.height / 2]) : [25.5, 64.5];
    bgLayer.current = backgroundLayer(bg, key);
    const r = new OlMap({
      target: rightEl.current,
      controls: [],
      interactions: interactions(),
      layers: [bgLayer.current, new VectorLayer({ source: rightMarkers.current })],
      view: new View({ center: fromLonLat(start), zoom: map.georef ? 15 : 5, maxZoom: 19 }),
    });

    l.on('singleclick', (e) => {
      const px = olToPixel(e.coordinate, map.height);
      setPairs((ps) => addPoint(ps, 'pixel', px));
      setHistory((h) => [...h, 'pixel']);
      // Kun kohdistus on jo laskettavissa, taustakartta siirtyy ennustettuun kohtaan.
      const f = fitRef.current;
      if (f) r.getView().animate({ center: fromLonLat(applyAffine(f.affine, px)), duration: 250 });
    });
    r.on('singleclick', (e) => {
      const ll = toLonLat(e.coordinate) as P;
      setPairs((ps) => addPoint(ps, 'world', ll));
      setHistory((h) => [...h, 'world']);
    });
    left.current = l;
    right.current = r;
    return () => {
      l.setTarget(undefined);
      r.setTarget(undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  // Taustakartan vaihto.
  useEffect(() => {
    const r = right.current;
    if (!r || !bgLayer.current) return;
    const layers = r.getLayers();
    const next = backgroundLayer(bg, key);
    layers.setAt(0, next);
    bgLayer.current = next;
  }, [bg, key]);

  // Merkit.
  useEffect(() => {
    const ls = leftMarkers.current;
    const rs = rightMarkers.current;
    ls.clear();
    rs.clear();
    pairs.forEach((p, i) => {
      const pending = !isComplete(p);
      if (p.pixel) {
        const f = new Feature(new Point(pixelToOl(p.pixel, map.height)));
        f.setStyle(markerStyle(i, pending));
        ls.addFeature(f);
      }
      if (p.world) {
        const f = new Feature(new Point(fromLonLat(p.world)));
        f.setStyle(markerStyle(i, pending));
        rs.addFeature(f);
      }
    });
  }, [pairs, map.height]);

  const undo = () => {
    setPairs((ps) => undoPoint(ps, history[history.length - 1]));
    setHistory((h) => h.slice(0, -1));
  };

  const search = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!query.trim()) return;
    setSearchMsg('Haetaan…');
    try {
      const res = await fetch(
        `https://nominatim.openstreetmap.org/search?format=json&limit=1&countrycodes=fi,se,no,ee&q=${encodeURIComponent(query)}`,
      );
      const data = (await res.json()) as { lat: string; lon: string; display_name: string }[];
      if (!data.length) {
        setSearchMsg('Paikkaa ei löytynyt');
        return;
      }
      right.current?.getView().animate({ center: fromLonLat([Number(data[0].lon), Number(data[0].lat)]), zoom: 14, duration: 400 });
      setSearchMsg('');
    } catch {
      setSearchMsg('Haku ei onnistunut');
    }
  };

  const doneCount = pairs.filter(isComplete).length;
  const next = pairs.findIndex((p) => !isComplete(p));
  const nextIndex = next === -1 ? pairs.length : next;
  const nextSide = next === -1 ? 'pixel' : pairs[next].pixel ? 'world' : 'pixel';

  const finish = () => {
    if (!fit) return;
    onDone({
      affine: fit.affine,
      crs: 'EPSG:4326',
      source: `Pisteparikohdistus · ${doneCount} paria · keskivirhe ${formatNumber(fit.rms, 1)} m`,
    });
  };

  return (
    <div className="georef" role="dialog" aria-label="Kohdista kartta pistepareilla">
      <header className="georef-head">
        <button className="icon-btn" aria-label="Takaisin" onClick={onCancel}>
          ‹
        </button>
        <h1>Kohdista kartta pistepareilla</h1>
        <form className="georef-search" onSubmit={search}>
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Hae paikkaa taustakartalta" aria-label="Hae paikkaa" />
          {searchMsg && <span className="muted-2 small">{searchMsg}</span>}
        </form>
        <span className="muted-2">Taustakartta</span>
        <div className="segmented small-seg">
          {(['maastokartta', 'ortokuva', 'osm'] as Background[]).map((b) => (
            <button
              key={b}
              className={bg === b ? 'is-active' : ''}
              disabled={b !== 'osm' && !key}
              title={b !== 'osm' && !key ? 'Vaatii MML:n API-avaimen' : undefined}
              onClick={() => setBg(b)}
            >
              {BACKGROUND_LABEL[b]}
            </button>
          ))}
        </div>
        <button className="chip-btn" onClick={() => setKeyOpen((o) => !o)}>
          {key ? 'MML-avain ✓' : 'MML-avain'}
        </button>
      </header>
      {keyOpen && (
        <div className="georef-key">
          <span>Maanmittauslaitoksen API-avain tallennetaan vain tähän selaimeen.</span>
          <input
            defaultValue={key}
            aria-label="MML API-avain"
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const v = (e.target as HTMLInputElement).value.trim();
                setMmlKey(v);
                setKey(v);
                if (v) setBg('maastokartta');
                setKeyOpen(false);
              }
            }}
            placeholder="Liitä avain ja paina Enter"
          />
        </div>
      )}
      <div className="georef-hint">
        <span className="hint-dot">i</span>
        <span>
          Klikkaa tunnistettava kohta <b>omalta kartalta</b> (vasen) ja sitten <b>sama kohta taustakartalta</b> (oikea). Vähintään 3 pisteparia,
          mieluiten kartan eri reunoilta.
        </span>
      </div>
      <div className="georef-maps">
        <section className="georef-pane" aria-label="Oma kartta">
          <div ref={leftEl} className="ol-target" data-testid="georef-left" />
          <span className="pane-label">Oma kartta</span>
          {nextSide === 'pixel' && <span className="pane-prompt">Klikkaa pisteen {nextIndex + 1} kohta</span>}
        </section>
        <section className="georef-pane" aria-label="Taustakartta">
          <div ref={rightEl} className="ol-target" data-testid="georef-right" />
          <span className="pane-label">Taustakartta</span>
          {nextSide === 'world' && <span className="pane-prompt">Klikkaa pisteen {nextIndex + 1} pari</span>}
        </section>
      </div>
      <footer className="georef-foot">
        <div className="pair-chips">
          {pairs.map((p, i) => {
            const done = isComplete(p);
            const err = done && fit ? fit.errors[pairs.slice(0, i).filter(isComplete).length] : undefined;
            return (
              <span key={i} className={`pair-chip ${done ? '' : 'is-pending'}`}>
                <span className="dot" style={{ background: pairColor(i) }} />
                Pari {i + 1} {done ? (err !== undefined ? `· ${formatNumber(err, 1)} m` : '✓') : 'kesken'}
              </span>
            );
          })}
        </div>
        <span className="grow muted-2">
          {fit ? (
            <>
              Keskivirhe <b className={fit.rms > 15 ? 'warn' : 'ok-text'}>{formatNumber(fit.rms, 1)} m</b>
              {fit.rms > 15 ? ' · tarkista pisteet, joiden virhe on suuri' : ''}
            </>
          ) : (
            'Keskivirhe näytetään, kun pareja on vähintään 3'
          )}
        </span>
        <button className="btn-outline lg" onClick={undo} disabled={history.length === 0}>
          Kumoa piste
        </button>
        <button className="btn-accent lg" onClick={finish} disabled={!fit}>
          Valmis
        </button>
      </footer>
    </div>
  );
}
