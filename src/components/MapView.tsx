import { useEffect, useRef } from 'react';
import OlMap from 'ol/Map';
import View from 'ol/View';
import ImageLayer from 'ol/layer/Image';
import VectorLayer from 'ol/layer/Vector';
import VectorSource from 'ol/source/Vector';
import Static from 'ol/source/ImageStatic';
import Feature from 'ol/Feature';
import { fromExtent } from 'ol/geom/Polygon';
import Projection from 'ol/proj/Projection';
import { Fill, Style } from 'ol/style';
import { defaults as defaultInteractions } from 'ol/interaction/defaults';
import MouseWheelZoom from 'ol/interaction/MouseWheelZoom';
import type MapBrowserEvent from 'ol/MapBrowserEvent';
import 'ol/ol.css';
import type { AppState, Action } from '../state/store';
import { ZOOM_MAX, ZOOM_MIN } from '../state/store';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

const FIT_PADDING = [40, 40, 90, 40]; // alapalkki jää kartan alle

/**
 * OpenLayers-karttanäkymä. Kartta on kuvan pikselikoordinaatistossa, joten se näkyy aina
 * vääristymättä; kohdistusta käytetään vain etäisyyksien laskemiseen.
 */
export function MapView({ state, dispatch }: Props) {
  const el = useRef<HTMLDivElement>(null);
  const olMap = useRef<OlMap | null>(null);
  const imageLayer = useRef<ImageLayer<Static> | null>(null);
  const zoomRef = useRef(state.zoom);
  zoomRef.current = state.zoom;
  const map = state.map;

  // Kartta luodaan kerran.
  useEffect(() => {
    if (!el.current) return;
    const m = new OlMap({
      target: el.current,
      controls: [],
      interactions: defaultInteractions({
        altShiftDragRotate: false,
        pinchRotate: false,
        doubleClickZoom: false,
        keyboard: false,
        mouseWheelZoom: false,
      }).extend([
        // Alt+rulla kääntää ja Ctrl+rulla hienosäätää, joten tavallinen zoom vain ilman niitä.
        new MouseWheelZoom({
          condition: (e: MapBrowserEvent) => {
            const w = e.originalEvent as WheelEvent;
            return !w.altKey && !w.ctrlKey;
          },
        }),
      ]),
    });
    olMap.current = m;
    return () => {
      m.setTarget(undefined);
      olMap.current = null;
    };
  }, []);

  // Uusi kartta: oma pikseliprojektio, valkoinen paperi ja karttakuva.
  useEffect(() => {
    const m = olMap.current;
    if (!m || !map) return;
    const extent = [0, 0, map.width, map.height];
    const projection = new Projection({ code: `kuva-${map.url}`, units: 'pixels', extent });
    const paper = new VectorLayer({
      source: new VectorSource({ features: [new Feature(fromExtent(extent))] }),
      style: new Style({ fill: new Fill({ color: '#FFFFFF' }) }),
    });
    const image = new ImageLayer({
      source: new Static({ url: map.url, projection, imageExtent: extent, interpolate: true }),
      opacity: state.mapOpacity,
    });
    imageLayer.current = image;
    m.setLayers([paper, image]);
    const view = new View({
      projection,
      center: [map.width / 2, map.height / 2],
      resolution: 1,
      minResolution: 1 / ZOOM_MAX,
      maxResolution: 1 / ZOOM_MIN,
      constrainResolution: false,
      rotation: 0,
    });
    view.on('change:resolution', () => {
      const r = view.getResolution();
      if (!r) return;
      const z = 1 / r;
      if (Math.abs(z - zoomRef.current) > 1e-6) dispatch({ type: 'setZoom', zoom: z });
    });
    m.setView(view);
    return () => {
      imageLayer.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, dispatch]);

  // Tila → näkymä.
  useEffect(() => {
    const view = olMap.current?.getView();
    if (!view || !map) return;
    const rad = (state.rotation * Math.PI) / 180;
    if (Math.abs(view.getRotation() - rad) > 1e-9) view.setRotation(rad);
  }, [state.rotation, map]);

  useEffect(() => {
    const view = olMap.current?.getView();
    if (!view || !map) return;
    const r = 1 / state.zoom;
    const cur = view.getResolution();
    if (!cur || Math.abs(cur - r) / r > 1e-6) view.setResolution(r);
  }, [state.zoom, map]);

  useEffect(() => {
    imageLayer.current?.setOpacity(state.mapOpacity);
  }, [state.mapOpacity, map]);

  useEffect(() => {
    const m = olMap.current;
    if (!m || !map) return;
    m.updateSize();
    m.getView().fit([0, 0, map.width, map.height], { padding: FIT_PADDING, size: m.getSize() });
  }, [state.fitRequest, map]);

  // Kartta-alueen koko muuttuu (ikkunan koko).
  useEffect(() => {
    const node = el.current;
    if (!node) return;
    const ro = new ResizeObserver(() => olMap.current?.updateSize());
    ro.observe(node);
    return () => ro.disconnect();
  }, []);

  return <div ref={el} className="ol-target" data-testid="ol-map" />;
}
