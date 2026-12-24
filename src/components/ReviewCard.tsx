import { useState } from 'react';
import type { Action, AppState } from '../state/store';
import { activeCourse } from '../model/project';
import { canApprove, clearLegReview, nextUnreviewed, saveLegReview, setLegGroup, setRaceStatus, type Library, type TrainingLeg, type TrainingRace } from '../training/library';
import { canApproveLeg, reviewChecks } from '../training/review';
import { saveLegTerrain } from '../training/storage';
import { RecognizeSection } from './RecognizeSection';
import { ControlFeatures } from './ControlFeatures';

interface Props {
  state: AppState;
  dispatch: (a: Action) => void;
  library: Library;
  onChange: (next: Library) => Promise<void>;
  onOpenLeg: (race: TrainingRace, leg: TrainingLeg) => void;
}

const GROUPS = ['A', 'B', 'C', 'D', 'E', 'F'];
const ICON = { ok: '✓', warn: '!', error: '✕' } as const;

/**
 * Opetuskisan osuuden tarkistus (versio 3, vaihe 3): tarkistuslista, hajontaryhmä ja hyväksyntä.
 * Näkyy kartan päällä, kun auki on profiilikirjaston osuus. Rataa korjataan tavallisilla työkaluilla.
 */
export function ReviewCard({ state, dispatch, library, onChange, onOpenLeg }: Props) {
  const [open, setOpen] = useState(true);
  const relay = state.project.relay;
  const race = relay ? library.races.find((r) => r.id === relay.raceId) : undefined;
  const leg = race?.legs.find((l) => l.id === relay?.legId);
  if (!relay || !race || !leg) return null;

  const p = state.project;
  const course = activeCourse(p);
  const checks = reviewChecks(p, course, relay);
  const ok = canApproveLeg(checks);
  const reviewed = race.legs.filter((l) => l.review).length;
  const next = nextUnreviewed(race, leg.id);
  const legIndex = race.legs.findIndex((l) => l.id === leg.id);
  const following = race.legs[legIndex + 1] ?? null;

  const approve = async () => {
    if (!course) return;
    // Kohteet ensin: profiilin tilastot lasketaan niistä heti, kun tarkistus on kirjastossa.
    if (p.terrain) await saveLegTerrain(race.id, leg.id, p.terrain);
    await onChange(saveLegReview(library, race.id, leg.id, p.controls, course, p.forbidden));
    dispatch({ type: 'markSaved' });
    dispatch({ type: 'notify', text: `${leg.series} ${leg.leg}. osuus tarkistettu (${reviewed + (leg.review ? 0 : 1)}/${race.legs.length}).` });
  };

  return (
    <div className={`review-card ${open ? '' : 'is-closed'}`} data-testid="review-card">
      <div className="review-head">
        <button className="review-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open} title={open ? 'Pienennä' : 'Avaa tarkistus'}>
          <span className="strong">Tarkistus</span>
          <span className="muted small">
            {leg.series} {leg.leg}. osuus · {reviewed}/{race.legs.length} tarkistettu
          </span>
        </button>
        <span className={`badge ${leg.review ? 'badge-map' : 'badge-skip'}`}>{leg.review ? 'Tarkistettu' : 'Tarkistamatta'}</span>
      </div>
      {open && (
        <>
          <p className="muted-2 small review-race">{race.name}</p>
          {p.courses.length === 0 ? (
            <RecognizeSection state={state} dispatch={dispatch} />
          ) : (
            <ul className="review-checks" data-testid="review-checks">
              {checks.map((c) => (
                <li key={c.id} className={`review-check is-${c.level}`}>
                  <span className="review-icon" aria-hidden="true">{ICON[c.level]}</span>
                  <span>{c.text}</span>
                </li>
              ))}
            </ul>
          )}
          {course && <ControlFeatures state={state} dispatch={dispatch} />}
          <label className="prop-row">
            <span className="prop-label">Hajontaryhmä</span>
            <select
              className="select"
              value={leg.group ?? ''}
              onChange={(e) => void onChange(setLegGroup(library, race.id, leg.id, e.target.value || null))}
              aria-label="Hajontaryhmä"
              title="Osuudet, joilla on yhteinen runko ja joiden kesken hajonnat jaetaan, kuuluvat samaan ryhmään."
            >
              <option value="">Ei ryhmää</option>
              {GROUPS.map((g) => {
                const others = race.legs.filter((l) => l.group === g && l.id !== leg.id).map((l) => `${l.series[0]}${l.leg}`);
                return (
                  <option key={g} value={g}>
                    Ryhmä {g}
                    {others.length ? ` (${others.join(', ')})` : ''}
                  </option>
                );
              })}
            </select>
          </label>
          <div className="review-actions">
            <button className="btn-accent" disabled={!ok || !course} onClick={() => void approve()} title={ok ? 'Tallentaa valitun radan osuuden tarkistetuksi tulkinnaksi' : 'Korjaa ensin punaisella merkityt kohdat'}>
              {leg.review ? 'Tallenna korjaukset' : 'Hyväksy osuus'}
            </button>
            {next ? (
              <button className="btn-outline" onClick={() => onOpenLeg(race, next)} title="Avaa seuraava tarkistamaton osuus">
                Seuraava: {next.series} {next.leg}. →
              </button>
            ) : (
              following && (
                <button className="btn-outline" onClick={() => onOpenLeg(race, following)}>
                  {following.series} {following.leg}. →
                </button>
              )
            )}
            {leg.review && (
              <button
                className="link-btn"
                onClick={() => {
                  if (window.confirm('Palautetaanko osuus tarkistamattomaksi? Tallennettu tulkinta poistuu kirjastosta, mutta kartalla oleva rata säilyy.'))
                    void onChange(clearLegReview(library, race.id, leg.id));
                }}
              >
                Palauta tarkistamattomaksi
              </button>
            )}
          </div>
          {canApprove(race) && (
            <div className="review-race-approve">
              {race.status === 'hyvaksytty' ? (
                <span className="small">Kisa on hyväksytty opetusaineistoksi.</span>
              ) : (
                <>
                  <span className="small grow">Kaikki osuudet on tarkistettu.</span>
                  <button
                    className="btn-accent"
                    onClick={() => {
                      void onChange(setRaceStatus(library, race.id, 'hyvaksytty'));
                      dispatch({ type: 'notify', text: `${race.name} hyväksytty opetusaineistoksi.` });
                    }}
                  >
                    Hyväksy kisa
                  </button>
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
