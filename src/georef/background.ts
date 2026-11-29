import TileLayer from 'ol/layer/Tile';
import XYZ from 'ol/source/XYZ';
import OSM from 'ol/source/OSM';

export type Background = 'maastokartta' | 'ortokuva' | 'osm';

export const BACKGROUND_LABEL: Record<Background, string> = {
  maastokartta: 'Maastokartta',
  ortokuva: 'Ilmakuva',
  osm: 'OpenStreetMap',
};

const KEY_STORAGE = 'sunsu.mmlApiKey';

/** MML:n API-avain: ensin tämän koneen asetuksista, sitten .env.local-tiedostosta. */
export function getMmlKey(): string {
  try {
    const stored = localStorage.getItem(KEY_STORAGE);
    if (stored) return stored;
  } catch {
    /* selaimen tallennus ei käytössä */
  }
  return (import.meta.env.VITE_MML_API_KEY as string | undefined) ?? '';
}

export function setMmlKey(key: string) {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key);
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    /* ohitetaan */
  }
}

export function backgroundLayer(bg: Background, key: string): TileLayer {
  if (bg === 'osm' || !key) return new TileLayer({ source: new OSM() });
  return new TileLayer({
    source: new XYZ({
      url: `https://avoin-karttakuva.maanmittauslaitos.fi/avoin/wmts/1.0.0/${bg}/default/WGS84_Pseudo-Mercator/{z}/{y}/{x}.${bg === 'ortokuva' ? 'jpg' : 'png'}?api-key=${encodeURIComponent(key)}`,
      attributions: '© Maanmittauslaitos',
      maxZoom: bg === 'ortokuva' ? 19 : 16,
      crossOrigin: 'anonymous',
    }),
  });
}
