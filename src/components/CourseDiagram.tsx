import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Action, AppState } from '../state/store';
import { activeCourse } from '../model/project';
import { MAIN, courseGraph, forksOf, moveInCourse, type Fork, type SeqRef } from '../model/forks';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
}

interface DragData {
  ref: SeqRef;
  index: number;
}

interface Line {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  color: string;
}

const seqKey = (ref: SeqRef) => ref.branchId ?? 'main';

/**
 * Järjestelytila hajontakaaviona: päälinjan rastit vasemmalta oikealle, ja hajonnan kohdalla
 * haarautumisrasti omana sarakkeenaan, haarat allekkain riveinä ja yhdistymisrasti omana sarakkeenaan
 * haarojen jälkeen. Viivat yhdistävät haarautumisrastin haarojen alkuun ja haarojen lopun
 * yhdistymisrastiin. Sama rasti voi päättää hajonnan ja aloittaa seuraavan. Rastia raahaamalla
 * muutetaan järjestystä tai siirretään rasti haarasta toiseen. Rastin klikkaus valitsee sen kartalla.
 */
export function CourseDiagram({ state, dispatch }: Props) {
  const p = state.project;
  const course = activeCourse(p);
  const [drag, setDrag] = useState<DragData | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [lines, setLines] = useState<Line[]>([]);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const canvasRef = useRef<HTMLDivElement>(null);
  const edgesRef = useRef<{ from: string; to: string; color: string }[]>([]);

  // Viivat mitataan piirron jälkeen rastien todellisista paikoista.
  useLayoutEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      const find = (k: string) => el.querySelector<HTMLElement>(`[data-node="${CSS.escape(k)}"]`)?.getBoundingClientRect();
      const out: Line[] = [];
      for (const e of edgesRef.current) {
        const a = find(e.from), b = find(e.to);
        if (!a || !b) continue;
        out.push({ x1: a.right - box.left, y1: a.top + a.height / 2 - box.top, x2: b.left - box.left, y2: b.top + b.height / 2 - box.top, color: e.color });
      }
      setLines(out);
      setSize({ w: el.scrollWidth, h: el.scrollHeight });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [p, course?.id, state.diagramHeight]);

  if (!course || p.showAll) return null;
  const g = courseGraph(p, course);
  const forks = forksOf(course);
  const forkAt = new Map(forks.map((f) => [f.fromId, f]));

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
  const slotProps = (ref: SeqRef, index: number, end = false) => {
    const id = `${seqKey(ref)}:${index}`;
    return {
      className: `diagram-slot ${end ? 'is-end' : ''} ${over === id ? 'is-over' : ''}`,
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

  const chip = (ref: SeqRef, color: string, id: string, i: number, nodeKey: string) => {
    const c = p.controls[id];
    const fixed = c.kind === 'mapissue' || c.kind === 'start' || c.kind === 'finish';
    const label = c.kind === 'mapissue' ? 'LP' : c.kind === 'start' ? 'L' : c.kind === 'finish' ? 'M' : (labelsFor(ref)[i]?.label ?? '?');
    const selected = state.selection?.kind === 'control' && state.selection.id === id;
    const forkHere = forkAt.has(id);
    return (
      <button
        className={`diagram-chip ${selected ? 'is-selected' : ''} ${fixed ? 'is-fixed' : ''}`}
        style={{ borderColor: color }}
        data-node={nodeKey}
        draggable={!fixed}
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', id);
          setDrag({ ref, index: i });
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
          drop(ref, i);
        }}
        onClick={() => {
          // Rastin valinta valitsee myös sen jonon: seuraava rasti piirretään sen perään tähän haaraan.
          // Haarautumisrasti päälinjalla ei vaihda jo valittua haaraa.
          const fromForkOfTarget = !ref.branchId && target && forks.some((f) => f.id === target.forkId && f.fromId === id);
          if (!fromForkOfTarget) pickRow(ref);
          dispatch({ type: 'select', selection: { kind: 'control', id } });
        }}
        title={`${label} · koodi ${c.code}`}
        data-testid="diagram-chip"
      >
        <span className="chip-label">{label}</span>
        <span className="chip-code">{c.code}</span>
        {forkHere && <span className="chip-fork" aria-label="Hajonta alkaa">⑂</span>}
      </button>
    );
  };

  // Kaavio rakennetaan samassa järjestyksessä kuin courseGraph käy radan läpi (sisäkkäiset hajonnat mukaan lukien).
  const edges: { from: string; to: string; color: string }[] = [];
  const expanded = new Set<string>();
  const occ = new Map<string, number>();

  /** Piirtää jonon. incoming: kohteet, joista viiva tulee jonon ensimmäiseen rastiin; mergeKey: mihin jonon loppu yhdistyy. */
  const renderSeq = (ref: SeqRef, ids: string[], color: string, incoming: string[], mergeKey: string | null, mergeColorFromBranch: boolean): ReactNode[] => {
    const out: ReactNode[] = [];
    const valid = ids.map((id, i) => ({ id, i })).filter((x) => p.controls[x.id]);
    let tails = incoming;
    // Jonon rastien solmuavaimet etukäteen, jotta hajonnan yhdistymisrasti tiedetään.
    const keys = valid.map(({ id }) => {
      const base = `${id}|${seqKey(ref)}`;
      const n = occ.get(base) ?? 0;
      occ.set(base, n + 1);
      return `${base}|${n}`;
    });
    valid.forEach(({ id, i }, k) => {
      const key = keys[k];
      for (const t of tails) edges.push({ from: t, to: key, color });
      out.push(
        <div className="diagram-cell" key={`c-${key}`}>
          <div {...slotProps(ref, i)} />
          {chip(ref, color, id, i, key)}
        </div>,
      );
      tails = [];
      const fork: Fork | undefined = forkAt.get(id);
      if (fork && !expanded.has(fork.id)) {
        expanded.add(fork.id);
        const next = keys[k + 1] ?? mergeKey;
        out.push(
          <div className="diagram-fork" key={`f-${fork.id}`}>
            {fork.branches.map((b) => {
              const bRef: SeqRef = { forkId: fork.id, branchId: b.id };
              const bColor = b.color ?? course.color;
              const emptyKey = `tyhja|${b.id}`;
              const inner = renderSeq(bRef, b.controlIds, bColor, [key], next, true);
              const empty = !b.controlIds.some((x) => p.controls[x]);
              if (empty) {
                edges.push({ from: key, to: emptyKey, color: bColor });
                if (next) edges.push({ from: emptyKey, to: next, color: bColor });
              }
              return (
                <div className={`diagram-branch ${isTarget(bRef) ? 'is-target' : ''}`} key={b.id} data-testid="diagram-row">
                  <button
                    className="diagram-letter"
                    style={{ color: bColor, borderColor: bColor }}
                    onClick={() => pickRow(bRef)}
                    title={`Haara ${b.letter}: klikkaa piirtääksesi tähän haaraan`}
                  >
                    {b.letter}
                  </button>
                  {inner}
                  <div {...slotProps(bRef, b.controlIds.length, true)} data-node={empty ? emptyKey : undefined} />
                </div>
              );
            })}
          </div>,
        );
      } else {
        tails = [key];
      }
    });
    // Jonon viimeisestä rastista viiva yhdistymisrastiin (haaran värillä).
    if (mergeColorFromBranch && mergeKey) for (const t of tails) edges.push({ from: t, to: mergeKey, color });
    return out;
  };
  const mainItems = renderSeq(MAIN, course.controlIds, course.color, [], null, false);
  // Vierekkäisten rastien välille ei piirretä viivaa, vain hajontojen haarautumiset ja yhdistymiset.
  edgesRef.current = edges.filter((e) => {
    const from = e.from.split('|')[1], to = e.to.split('|')[1];
    return from !== to || e.from.startsWith('tyhja') || e.to.startsWith('tyhja');
  });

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
        <div className={`diagram-canvas ${drag ? 'is-dragging' : ''}`} ref={canvasRef}>
          <svg className="diagram-lines" width={size.w} height={size.h} aria-hidden="true">
            {lines.map((l, i) => (
              <line key={i} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} stroke={l.color} strokeWidth={2} strokeLinecap="round" />
            ))}
          </svg>
          <div className={`diagram-main ${isTarget(MAIN) ? 'is-target' : ''}`} data-testid="diagram-main">
            <button className="diagram-title" style={{ color: course.color }} onClick={() => pickRow(MAIN)} title="Klikkaa piirtääksesi päälinjalle">
              {course.name}
            </button>
            {mainItems}
            <div {...slotProps(MAIN, course.controlIds.length, true)} />
          </div>
        </div>
      </div>
    </section>
  );
}
