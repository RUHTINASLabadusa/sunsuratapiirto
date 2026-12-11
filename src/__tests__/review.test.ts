// @vitest-environment node
import { readRaceFolder } from '../training/raceFolder';
import { addRace, canApprove, clearLegReview, emptyLibrary, nextUnreviewed, saveLegReview, setLegGroup, setRaceStatus } from '../training/library';
import { legProject } from '../training/openLeg';
import { courseForkings, reviewChecks, canApproveLeg } from '../training/review';
import { addControl, setFinish, setMapIssue, setStart, activeCourse, addFreeControl, type ProjectData } from '../model/project';
import { addFork } from '../model/forks';

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const img = (name: string) => new File([PNG], name, { type: 'image/png' });
const json = (name: string, o: unknown) => new File([JSON.stringify(o)], name, { type: 'application/json' });
const legJson = (id: string, leg: number) => json(`${id}_kalibrointi.json`, { eventGroup: 'Jukolan viesti 2026', series: 'Jukola', leg, width: 1000, height: 1000 });

async function loadRace() {
  const { race, images } = await readRaceFolder([
    json('kisa.json', { eventGroup: 'Jukolan viesti 2026', legs: [{ id: 'jukola-1' }, { id: 'jukola-2' }] }),
    img('jukola-1_kartta.png'),
    legJson('jukola-1', 1),
    img('jukola-2_kartta.png'),
    legJson('jukola-2', 2),
  ]);
  return { race, images, lib: addRace(emptyLibrary(), race, ['jukola']) };
}

/** Rata: lähtö, rasti, hajonta (2A/2B), rasti, maali. */
function courseProject(base: ProjectData): ProjectData {
  let p = setStart(base, [0, 0]).project;
  const k1 = addControl(p, [100, 0]);
  p = addControl(k1.project, [300, 0]).project;
  p = setFinish(p, [400, 0]).project;
  const f = addFork(p, activeCourse(p)!.id, k1.id);
  p = f.project;
  const c = activeCourse(p)!;
  const a = addFreeControl(p, [200, -50], 'control');
  const b = addFreeControl(a.project, [200, 50], 'control');
  p = b.project;
  const fork = c.forks![0];
  return {
    ...p,
    courses: p.courses.map((x) => ({ ...x, forks: [{ ...fork, branches: [{ ...fork.branches[0], controlIds: [a.id] }, { ...fork.branches[1], controlIds: [b.id] }] }] })),
  };
}

describe('osuuden tarkistus', () => {
  it('tarkistuslista kertoo puuttuvat ja poikkeavat kohdat', async () => {
    const { race, images } = await loadRace();
    const o = legProject(race, race.legs[0], images['jukola-1']);
    expect(canApproveLeg(reviewChecks(o.project, null, o.project.relay))).toBe(false);
    const relay = { ...o.project.relay!, forkings: [[2]], branches: [['A', 'B']] };
    const p = { ...courseProject(o.project), relay };
    const c = activeCourse(p)!;
    expect(courseForkings(p, c)).toEqual([[2]]);
    const checks = reviewChecks(p, c, relay);
    expect(canApproveLeg(checks)).toBe(true);
    expect(checks.find((x) => x.id === 'forkings')?.level).toBe('ok');
    expect(checks.find((x) => x.id === 'mapissue')?.level).toBe('warn');
    const withMi = setMapIssue(p, [-50, 0]).project;
    expect(reviewChecks(withMi, activeCourse(withMi), relay).find((x) => x.id === 'mapissue')?.level).toBe('ok');
    const wrong = reviewChecks(p, c, { ...relay, forkings: [[3]] });
    expect(wrong.find((x) => x.id === 'forkings')?.level).toBe('warn');
    const noFinish = { ...p, courses: [{ ...c, controlIds: c.controlIds.slice(0, -1) }] };
    expect(canApproveLeg(reviewChecks(noFinish, noFinish.courses[0], relay))).toBe(false);
  });

  it('hyväksytty tulkinta tallentuu kirjastoon ja palautuu, kun osuus avataan', async () => {
    const { race, images, lib } = await loadRace();
    const o = legProject(race, race.legs[0], images['jukola-1']);
    const p = courseProject(o.project);
    const extra = addFreeControl(p, [900, 900], 'control').project;
    const c = activeCourse(extra)!;
    let l = saveLegReview(lib, race.id, 'jukola-1', extra.controls, c, [[[1, 1], [2, 2], [3, 1]]]);
    const saved = l.races[0].legs[0];
    expect(Object.keys(saved.review!.controls)).toHaveLength(6);
    expect(nextUnreviewed(l.races[0], 'jukola-1')?.id).toBe('jukola-2');
    expect(canApprove(l.races[0])).toBe(false);
    // Kisaa ei voi hyväksyä ennen kuin kaikki osuudet on tarkistettu.
    expect(setRaceStatus(l, race.id, 'hyvaksytty').races[0].status).toBe('luonnos');

    const again = legProject(l.races[0], saved, images['jukola-1']);
    expect(again.project.courses).toHaveLength(1);
    expect(again.project.courses[0].forks).toHaveLength(1);
    expect(again.project.forbidden).toHaveLength(1);
    expect(Object.keys(again.project.controls)).toHaveLength(6);

    l = saveLegReview(l, race.id, 'jukola-2', extra.controls, c);
    expect(nextUnreviewed(l.races[0], 'jukola-2')).toBeNull();
    l = setRaceStatus(l, race.id, 'hyvaksytty');
    expect(l.races[0].status).toBe('hyvaksytty');
    // Korjaus tai palautus tarkistamattomaksi palauttaa kisan luonnokseksi.
    expect(saveLegReview(l, race.id, 'jukola-2', extra.controls, c).races[0].status).toBe('luonnos');
    const cleared = clearLegReview(l, race.id, 'jukola-1');
    expect(cleared.races[0].status).toBe('luonnos');
    expect(cleared.races[0].legs[0].review).toBeUndefined();
  });

  it('hajontaryhmä asetetaan ja poistetaan', async () => {
    const { race, lib } = await loadRace();
    const l = setLegGroup(lib, race.id, 'jukola-2', 'A');
    expect(l.races[0].legs[1].group).toBe('A');
    expect(setLegGroup(l, race.id, 'jukola-2', null).races[0].legs[1].group).toBeUndefined();
  });
});
