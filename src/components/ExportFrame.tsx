import { useEffect, useRef } from 'react';
import type { Action, AppState } from '../state/store';
import { aspectRatio, dragCrop, fitCrop, outputSize, type CropRect } from '../export/options';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  children?: React.ReactNode;
}

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se';

/** Rajauskehys kartan päällä. Reunasta siirretään, kulmista venytetään; kartta liikkuu kehyksen sisällä normaalisti. */
export function ExportFrame({ state, dispatch, children }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const crop = state.exportCrop;
  const opts = state.exportOpts;

  // Ensimmäinen kehys (tai kuvasuhteen vaihto): suurin mahtuva kehys keskelle.
  useEffect(() => {
    if (crop) return;
    const area = ref.current?.parentElement;
    if (!area) return;
    dispatch({ type: 'setExportCrop', crop: fitCrop(area.clientWidth, area.clientHeight, aspectRatio(opts.aspect, null)) });
  }, [crop, opts.aspect, dispatch]);

  const drag = useRef<{ id: number; handle: Handle; x: number; y: number; start: CropRect } | null>(null);
  const onDown = (handle: Handle) => (e: React.PointerEvent) => {
    if (!crop || e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    drag.current = { id: e.pointerId, handle, x: e.clientX, y: e.clientY, start: crop };
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    const area = ref.current?.parentElement;
    if (!d || d.id !== e.pointerId || !area) return;
    const ratio = opts.aspect === 'free' ? null : aspectRatio(opts.aspect, d.start);
    dispatch({ type: 'setExportCrop', crop: dragCrop(d.start, d.handle, e.clientX - d.x, e.clientY - d.y, ratio, { w: area.clientWidth, h: area.clientHeight }) });
  };
  const onUp = (e: React.PointerEvent) => {
    if (drag.current?.id === e.pointerId) drag.current = null;
  };

  const size = outputSize(opts, crop);
  const label = `${opts.aspect === 'free' ? 'Vapaa' : opts.aspect} · ${size.width} × ${size.height}`;
  return (
    <div ref={ref} className="export-layer">
      {crop && (
        <div className="export-frame" style={{ left: crop.x, top: crop.y, width: crop.w, height: crop.h }} data-testid="export-frame">
          {children}
          {(['n', 's', 'w', 'e'] as const).map((side) => (
            <div key={side} className={`frame-edge edge-${side}`} title="Siirrä kehystä" onPointerDown={onDown('move')} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
          ))}
          {(['nw', 'ne', 'sw', 'se'] as const).map((c) => (
            <div key={c} className={`frame-handle handle-${c}`} title="Muuta kokoa" onPointerDown={onDown(c)} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp} />
          ))}
          <span className="frame-label" onPointerDown={onDown('move')} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
            {label}
          </span>
        </div>
      )}
    </div>
  );
}
