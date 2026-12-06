import { useState } from 'react';
import type { Action, AppState } from '../state/store';
import { activeCourse } from '../model/project';
import { MAIN, courseGraph, forksOf, controlLabels, moveInCourse, type SeqRef } from '../model/forks';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

interface DragData {
  ref: SeqRef;
  index: number;
}

/**
 * Järjestelytila: radan päälinja ja hajontojen haarat riveinä. Rastia raahaamalla muutetaan
 * järjestystä tai siirretään rasti haarasta toiseen. Rastin klikkaus valitsee sen kartalla.
 */
export function CourseDiagram({ state, dispatch }: Props) {
  const p = state.project;
  const course = activeCourse(p);
  const [drag, setDrag] = useState<DragData | null>(null);
  const [over, setOver] = useState<string | null>(null);
  if (!course || p.showAll) return null;
  const g = courseGraph(p, course);
  const forks = forksOf(course);

  const rows: { ref: SeqRef; title: string; color: string; ids: string[] }[] = [
    { ref: MAIN, title: course.name, color: course.color, ids: course.controlIds.filter((id) => p.controls[id]) },
  ];
  for (const f of forks) {
    for (const b of f.branches) {
      rows.push({
        ref: { forkId: f.id, branchId: b.id },
        title: `Haara ${b.letter} · rastilta ${controlLabels(p, g, f.fromId) || '?'}`,
        color: b.color ?? course.color,
        ids: b.controlIds.filter((id) => p.controls[id]),
      });
    }
  }

  // Valittu haara: Rasti-työkalu piirtää seuraavan rastin tähän haaraan (valitun rastin perään).
  const target = state.target?.courseId === course.id ? state.target : null;
  const isTarget = (ref: SeqRef) => (ref.branchId ?? null) === (target?.branchId ?? null);
  const pickRow = (ref: SeqRef) =>
    dispatch({ type: 'setTarget', target: ref.branchId ? { courseId: course.id, forkId: ref.forkId!, branchId: ref.branchId } : null });

  const labelsFor = (ref: SeqRef) => g.nodes.filter((n) => (n.seq.branchId ?? null) === (ref.branchId ?? null));
  const drop = (ref: SeqRef, index: number) => {
    if (!drag) return;
    dispatch({ type: 'edit', project: moveInCourse(p, course.id, drag.ref, drag.index, ref, index) });
    setDrag(null);
    setOver(null);
  };
  const slotProps = (ref: SeqRef, index: number) => {
    const id = `${ref.branchId ?? 'main'}:${index}`;
    return {
      className: `diagram-slot ${over === id ? 'is-over' : ''}`,
      onDragOver: (e: React.DragEvent) => {
        if (!drag) return;
        e.preventDefault();
        setOver(id);
      },
      onDragLeave: () => setOver((o) => (o === id ? null : o)),
      onDrop: (e: React.DragEvent) => {
        e.preventDefault();
        drop(ref, index);
      },
      'data-testid': `slot-${id}`,
    };
  };

  return (
    <section className="course-diagram" aria-label="Ratakaavio" style={{ height: state.diagramHeight }}>
      <div
        className="diagram-resize"
        role="separator"
        aria-orientation="horizontal"
        aria-label="Muuta järjestelytilan korkeutta"
        title="Raahaa muuttaaksesi korkeutta"
        data-testid="diagram-resize"
        onPointerDown={(e) => {
          e.preventDefault();
          const el = e.currentTarget;
          el.setPointerCapture(e.pointerId);
          const area = el.closest('.map-area') as HTMLElement | null;
          const max = area ? area.clientHeight - 80 : 2000;
          const startY = e.clientY;
          const startH = state.diagramHeight;
          const move = (ev: PointerEvent) => dispatch({ type: 'setDiagramHeight', height: Math.min(max, startH + (startY - ev.clientY)) });
          const up = () => {
            el.removeEventListener('pointermove', move);
            el.removeEventListener('pointerup', up);
            el.removeEventListener('pointercancel', up);
          };
          el.addEventListener('pointermove', move);
          el.addEventListener('pointerup', up);
          el.addEventListener('pointercancel', up);
        }}
        onDoubleClick={() => dispatch({ type: 'setDiagramHeight', height: 230 })}
      />
      <div className="diagram-head">
        <span className="strong">Järjestelytila</span>
        <span className="muted small">Raahaa rasteja järjestykseen tai haarasta toiseen. Rastin tai rivin klikkaus valitsee haaran, johon seuraava rasti piirretään.</span>
        <button className="chip-btn" onClick={() => dispatch({ type: 'toggleDiagram', open: false })}>
          Sulje
        </button>
      </div>
      <div className="diagram-rows">
        {rows.map((row) => {
          const nodes = labelsFor(row.ref);
          return (
            <div className={`diagram-row ${isTarget(row.ref) ? 'is-target' : ''}`} key={row.ref.branchId ?? 'main'} data-testid="diagram-row">
              <button
                className="diagram-title"
                style={{ color: row.color }}
                onClick={() => pickRow(row.ref)}
                title={row.ref.branchId ? 'Klikkaa piirtääksesi tähän haaraan' : 'Klikkaa piirtääksesi päälinjalle'}
              >
                {row.title}
              </button>
              <div className="diagram-chips">
                {row.ids.map((id, i) => {
                  const c = p.controls[id];
                  const fixed = c.kind === 'mapissue' || c.kind === 'start' || c.kind === 'finish';
                  const label = c.kind === 'mapissue' ? 'LP' : c.kind === 'start' ? 'L' : c.kind === 'finish' ? 'M' : (nodes[i]?.label ?? '?');
                  const selected = state.selection?.kind === 'control' && state.selection.id === id;
                  const forkHere = forks.some((f) => f.fromId === id);
                  return (
                    <div className="diagram-cell" key={`${id}-${i}`}>
                      <div {...slotProps(row.ref, i)} />
                      <button
                        className={`diagram-chip ${selected ? 'is-selected' : ''} ${fixed ? 'is-fixed' : ''}`}
                        style={{ borderColor: row.color }}
                        draggable={!fixed}
                        onDragStart={(e) => {
                          e.dataTransfer.effectAllowed = 'move';
                          e.dataTransfer.setData('text/plain', id);
                          setDrag({ ref: row.ref, index: i });
                        }}
                        onDragEnd={() => {
                          setDrag(null);
                          setOver(null);
                        }}
                        onDragOver={(e) => {
                          if (!drag) return;
                          e.preventDefault();
                        }}
                        onDrop={(e) => {
                          e.preventDefault();
                          drop(row.ref, i);
                        }}
                        onClick={() => {
                          // Rastin valinta valitsee myös sen rivin: seuraava rasti piirretään sen perään tähän haaraan.
                          // Haarautumisrasti päälinjalla ei vaihda jo valittua haaraa.
                          const fromForkOfTarget = !row.ref.branchId && target && forks.some((f) => f.id === target.forkId && f.fromId === id);
                          if (!fromForkOfTarget) pickRow(row.ref);
                          dispatch({ type: 'select', selection: { kind: 'control', id } });
                        }}
                        title={`${label} · koodi ${c.code}`}
                        data-testid="diagram-chip"
                      >
                        <span className="chip-label">{label}</span>
                        <span className="chip-code">{c.code}</span>
                        {forkHere && <span className="chip-fork" aria-label="Hajonta alkaa">⑂</span>}
                      </button>
                    </div>
                  );
                })}
                <div {...slotProps(row.ref, row.ids.length)} className={`diagram-slot is-end ${over === `${row.ref.branchId ?? 'main'}:${row.ids.length}` ? 'is-over' : ''}`} />
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}
