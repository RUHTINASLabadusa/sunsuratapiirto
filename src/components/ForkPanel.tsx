import type { Action, AppState } from '../state/store';
import { activeCourse, type ProjectData } from '../model/project';
import { addBranch, controlLabels, courseGraph, forksOf, removeBranch, removeFork, setBranchColor, branchSummary } from '../model/forks';
import { branchLengthPx } from '../model/length';
import { formatNumber } from '../format';
import { ColorField } from './ColorField';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  mpp: number | null;
}

/** Aktiivisen radan hajonnat: haarat tiivistettynä, piirrettävän haaran valinta, värit ja poisto. */
export function ForkPanel({ state, dispatch, mpp }: Props) {
  const p = state.project;
  const course = activeCourse(p);
  if (!course || p.showAll) return null;
  const forks = forksOf(course);
  const g = courseGraph(p, course);
  const target = state.target?.courseId === course.id ? state.target : null;
  const edit = (project: ProjectData, history = true) => dispatch({ type: 'edit', project, history });
  const setTarget = (forkId: string, branchId: string) => dispatch({ type: 'setTarget', target: { courseId: course.id, forkId, branchId } });
  const targetBranch = target && forks.find((f) => f.id === target.forkId)?.branches.find((b) => b.id === target.branchId);

  return (
    <section className="panel-section" aria-label="Hajonnat">
      <div className="section-head">
        <h2>Hajonnat</h2>
        <button className="link-btn" onClick={() => dispatch({ type: 'toggleDiagram' })}>
          {state.diagramOpen ? 'Sulje kaavio' : 'Avaa kaavio'}
        </button>
      </div>
      {forks.length === 0 ? (
        <span className="muted small">
          Valitse Hajonta (H) ja klikkaa rastia, josta hajonta alkaa. Haarat A ja B syntyvät, ja voit piirtää niihin rasteja Rasti-työkalulla.
        </span>
      ) : (
        <>
          <div className="target-line">
            <span className="muted">Piirretään:</span>
            {targetBranch ? (
              <>
                <span className="color-chip" style={{ background: targetBranch.color ?? course.color }} />
                <span className="strong">Haara {targetBranch.letter}</span>
                <button className="chip-btn" onClick={() => dispatch({ type: 'setTarget', target: null })}>
                  Päälinjalle (Esc)
                </button>
              </>
            ) : (
              <span className="strong">Päälinja</span>
            )}
          </div>
          {forks.map((f) => {
            const merge = g.merges[f.id];
            return (
              <div className="fork-card" key={f.id} data-testid="fork-card">
                <div className="fork-head">
                  <span className="strong grow">
                    {controlLabels(p, g, f.fromId) || '?'} → {merge ? controlLabels(p, g, merge) || '?' : 'ei yhdistymisrastia'}
                  </span>
                  <button className="chip-btn" onClick={() => edit(addBranch(p, course.id, f.id).project)}>
                    + Haara
                  </button>
                  <button className="chip-btn danger" onClick={() => { edit(removeFork(p, course.id, f.id)); dispatch({ type: 'setTarget', target: null }); }}>
                    Poista
                  </button>
                </div>
                {f.branches.map((b) => {
                  const labels = branchSummary(g, b.id);
                  const len = mpp ? branchLengthPx(p, course, b.id) * mpp : null;
                  const isTarget = target?.branchId === b.id;
                  return (
                    <div
                      key={b.id}
                      className={`branch-row ${isTarget ? 'is-target' : ''}`}
                      onClick={() => setTarget(f.id, b.id)}
                      title="Klikkaa piirtääksesi tähän haaraan"
                      data-testid="branch-row"
                    >
                      <ColorField
                        compact
                        value={b.color ?? course.color}
                        label={`Haaran ${b.letter} väri`}
                        onChange={(col, merge) => edit(setBranchColor(p, course.id, f.id, b.id, col), !merge)}
                      />
                      <span className="branch-letter" style={{ color: b.color ?? course.color }}>
                        {b.letter}
                      </span>
                      <span className="branch-summary muted">
                        {labels.length === 0
                          ? 'ei rasteja'
                          : labels.length <= 2
                            ? labels.join(', ')
                            : `${labels[0]} … ${labels[labels.length - 1]}, ${labels.length} rastia`}
                        {len !== null && len > 0 ? ` · ${formatNumber(len)} m` : ''}
                      </span>
                      <button
                        className="icon-x"
                        aria-label={`Poista haara ${b.letter}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          edit(removeBranch(p, course.id, f.id, b.id));
                          if (isTarget) dispatch({ type: 'setTarget', target: null });
                        }}
                      >
                        ×
                      </button>
                    </div>
                  );
                })}
              </div>
            );
          })}
          <span className="muted small">
            Klikkaa haaraa ja lisää rasteja Rasti-työkalulla. Yhdistymisrastin voit vaihtaa valitsemalla rastin ja painamalla
            "Aseta yhdistymisrastiksi".
          </span>
        </>
      )}
    </section>
  );
}
