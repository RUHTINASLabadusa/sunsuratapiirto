import Feature from 'ol/Feature';
import PointGeom from 'ol/geom/Point';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import { Circle, Fill, Stroke, Style } from 'ol/style';
import { pixelToOl } from '../geo/pixel';
import { SURE, terrainColor, terrainType, type TerrainFeature, type TerrainGroup } from '../model/terrain';
import type { HitInfo } from './courseLayer';

/**
 * Maastokohteiden kerros. Kohteita voi olla yli kymmenentuhatta, joten kerros päivitetään
 * muuttuneiden kohteiden osalta ja tyylit pidetään välimuistissa.
 */
export interface TerrainLayer {
  layer: VectorLayer;
  source: VectorSource;
  shown: Map<string, { data: TerrainFeature; feature: Feature }>;
  view: { selected: string | null; ppm: number; height: number };
}

const styles = new Map<string, Style>();

function styleOf(color: string, sure: boolean, selected: boolean, r: number): Style {
  const key = `${color}|${sure}|${selected}|${r}`;
  let s = styles.get(key);
  if (!s) {
    s = new Style({
      image: new Circle({
        radius: selected ? r + 3 : r,
        // Epävarma tunnistus on ontto rengas.
        fill: new Fill({ color: sure ? color : 'rgba(255, 255, 255, 0.35)' }),
        stroke: new Stroke({ color: selected ? '#140B0E' : sure ? '#FFFFFF' : color, width: selected ? 2.5 : sure ? 1 : 1.5 }),
      }),
      zIndex: selected ? 1 : 0,
    });
    styles.set(key, s);
  }
  return s;
}

export function createTerrainLayer(): TerrainLayer {
  const source = new VectorSource();
  const view: TerrainLayer['view'] = { selected: null, ppm: 1, height: 0 };
  const layer = new VectorLayer({
    source,
    style: (f, resolution) => {
      const d = f.get('data') as TerrainFeature;
      // Koko seuraa karttaa (säde 0,5 mm), mutta pysyy näkyvänä ja tartuttavana.
      const r = Math.round(Math.min(8, Math.max(2, (0.5 * view.ppm) / resolution)));
      return styleOf(terrainColor(d.type), d.conf >= SURE, d.id === view.selected, r);
    },
  });
  return { layer, source, shown: new Map(), view };
}

export function updateTerrainLayer(
  t: TerrainLayer,
  features: TerrainFeature[],
  { hidden, selected, height, ppm }: { hidden: TerrainGroup[]; selected: string | null; height: number; ppm: number },
) {
  if (t.view.height !== height) {
    t.source.clear(true);
    t.shown.clear();
  }
  Object.assign(t.view, { selected, ppm, height });
  const next = new Map<string, TerrainFeature>();
  for (const f of features) if (!hidden.includes(terrainType(f.type)?.group ?? 'rakenne')) next.set(f.id, f);
  const drop: Feature[] = [];
  for (const [id, { data, feature }] of t.shown)
    if (next.get(id) !== data) {
      drop.push(feature);
      t.shown.delete(id);
    }
  if (drop.length === t.source.getFeatures().length) t.source.clear(true);
  else for (const f of drop) t.source.removeFeature(f);
  const add: Feature[] = [];
  for (const [id, data] of next) {
    if (t.shown.has(id)) continue;
    const feature = new Feature(new PointGeom(pixelToOl(data.pos, height)));
    const hit: HitInfo = { role: 'terrain', terrainId: id, active: true };
    feature.setProperties({ data, hit }, true);
    t.shown.set(id, { data, feature });
    add.push(feature);
  }
  if (add.length) t.source.addFeatures(add);
  t.layer.changed();
}
