// @vitest-environment node
import { readRaceFolder, yearOf } from '../training/raceFolder';
import { addProfile, addRace, emptyLibrary, findSameRace, profileRaces, removeProfile, removeRace, renameProfile, setRaceInProfile, suggestedProfiles } from '../training/library';
import { buildLibraryFile, mergeLibraries, readLibraryFile } from '../training/storage';
import { forkingsText, legProject } from '../training/openLeg';

const PNG = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
const img = (name: string) => new File([PNG], name, { type: 'image/png' });
const txt = (name: string, s: string) => new File([s], name, { type: 'text/plain' });
const json = (name: string, o: unknown) => new File([JSON.stringify(o)], name, { type: 'application/json' });

const WORLD = ['0.00001', '0', '0', '-0.00001', '26.87', '60.62'].join('\n');
const legJson = (id: string, series: string, leg: number, extra: object = {}) =>
  json(`${id}_kalibrointi.json`, {
    race: `${series === 'Venla' ? 'Venlojen' : 'Jukolan'} viesti, ${leg}. osuus`,
    eventGroup: 'Jukolan viesti 2026',
    eventId: `2026${series === 'Venla' ? 'venj' : 'juko'}${leg}`,
    series,
    leg,
    date: '13.06.2026',
    site: 'tulospalvelu.fi',
    width: 4066,
    height: 5783,
    crs: 'EPSG:4326',
    affine: { a: 0.00001, b: 0, c: 26.87, d: 0, e: -0.00001, f: 60.62 },
    ...extra,
  });

function raceFiles() {
  return [
    json('kisa.json', { eventGroup: 'Jukolan viesti 2026', site: 'tulospalvelu.fi', legs: [{ id: 'jukola-1', series: 'Jukola', leg: 1 }, { id: 'jukola-3', series: 'Jukola', leg: 3 }, { id: 'venla-1', series: 'Venla', leg: 1 }] }),
    img('jukola-1_kartta.png'),
    txt('jukola-1_kartta.pgw', WORLD),
    legJson('jukola-1', 'Jukola', 1, { forkings: [[1, 2], [4]], branches: [['A', 'B', 'C'], ['D', 'E', 'F']] }),
    json('jukola-1_reitit.json', { eventId: '2026juko1', tracks: [{ id: 'c101', forking: 'AD', pts: [0, 10, 20, 5, 11, 21] }, { id: 'c102', forking: 'BE', pts: [0, 10, 20] }, { bad: 1 }] }),
    img('jukola-3_kartta.png'),
    legJson('jukola-3', 'Jukola', 3, { forkingsRaw: 'hajonta', forkings: null }),
    img('venla-1_kartta.png'),
    txt('venla-1_kartta.pgw', WORLD),
    legJson('venla-1', 'Venla', 1),
  ];
}

describe('kisakansion tuonti', () => {
  it('lukee kisa.jsonin osuudet, kohdistuksen ja hajontatiedot', async () => {
    const { race, images, tracks, warnings } = await readRaceFolder(raceFiles());
    expect(race.name).toBe('Jukolan viesti 2026');
    expect(race.year).toBe(2026);
    expect(race.status).toBe('luonnos');
    expect(race.legs.map((l) => l.id)).toEqual(['jukola-1', 'jukola-3', 'venla-1']);
    const j1 = race.legs[0];
    expect(j1).toMatchObject({ series: 'Jukola', leg: 1, eventId: '2026juko1', width: 4066, height: 5783, forkings: [[1, 2], [4]] });
    expect(j1.branches?.map((b) => b.length)).toEqual([3, 3]);
    expect(j1.georef?.source).toBe('jukola-1_kartta.pgw');
    expect(j1.tracks).toBe(2);
    expect(Object.keys(tracks)).toEqual(['jukola-1']);
    expect(tracks['jukola-1'][0]).toEqual({ id: 'c101', forking: 'AD', pts: [0, 10, 20, 5, 11, 21] });
    expect(race.legs[1].tracks).toBeUndefined();
    // Ilman world-tiedostoa kohdistus otetaan kalibrointi-jsonista.
    expect(race.legs[1].georef?.source).toMatch(/kalibrointi\.json/);
    expect(race.legs[1].forkings).toBeNull();
    expect(Object.keys(images).sort()).toEqual(['jukola-1', 'jukola-3', 'venla-1']);
    expect(warnings).toEqual([]);
  });

  it('kokoaa osuudet kalibrointi-jsoneista, kun kisa.json puuttuu, ja varoittaa puuttuvasta kuvasta', async () => {
    const files = raceFiles().filter((f) => f.name !== 'kisa.json' && f.name !== 'venla-1_kartta.png');
    const { race, warnings } = await readRaceFolder(files);
    expect(race.legs.map((l) => `${l.series} ${l.leg}`)).toEqual(['Jukola 1', 'Jukola 3']);
    expect(warnings.join(' ')).toMatch(/venla-1.*karttakuva puuttuu/);
  });

  it('antaa selkeän virheen, jos kansiossa ei ole kisaa', async () => {
    await expect(readRaceFolder([img('kuva.png')])).rejects.toThrow(/kisa.json/);
  });

  it('vuosi päätellään nimestä tai päivämäärästä', () => {
    expect(yearOf('Lakia-Jukola', '15.06.2024')).toBe(2024);
    expect(yearOf('Jukolan viesti 2019')).toBe(2019);
    expect(yearOf('Kisa')).toBeNull();
  });
});

describe('profiilikirjasto', () => {
  it('valmiit profiilit ja ehdotus sarjan mukaan', async () => {
    const lib = emptyLibrary();
    expect(lib.profiles.map((p) => p.name)).toEqual(['Jukola', 'Venla', 'Viestiliiga']);
    const { race } = await readRaceFolder(raceFiles());
    expect(suggestedProfiles(lib, race)).toEqual(['jukola', 'venla']);
    const l2 = addRace(lib, race, ['jukola', 'venla']);
    const jukola = l2.profiles.find((p) => p.id === 'jukola')!;
    // Jukola-profiili oppii vain Jukolan osuuksista.
    expect(profileRaces(l2, jukola)[0].legs.map((l) => l.id)).toEqual(['jukola-1', 'jukola-3']);
    expect(findSameRace(l2, { ...race, id: 'toinen' })?.id).toBe(race.id);
  });

  it('oma profiili: luonti, nimeäminen ja poisto; kisa poistuu, kun se ei kuulu mihinkään profiiliin', async () => {
    const { race } = await readRaceFolder(raceFiles());
    let { library: lib, id } = addProfile(emptyLibrary(), '  Rastiviesti ');
    expect(lib.profiles.find((p) => p.id === id)?.name).toBe('Rastiviesti');
    lib = renameProfile(lib, id, 'Hämeen Rastiviesti');
    expect(renameProfile(lib, 'jukola', 'X').profiles[0].name).toBe('Jukola');
    lib = addRace(lib, race, [id]);
    expect(profileRaces(lib, lib.profiles.find((p) => p.id === id)!)[0].legs).toHaveLength(3);
    expect(removeProfile(lib, 'jukola')).toBe(lib);
    expect(removeProfile(lib, id).races).toHaveLength(0);
    lib = addRace(lib, race, ['jukola']);
    lib = setRaceInProfile(lib, race.id, id, false);
    expect(lib.races).toHaveLength(1);
    lib = setRaceInProfile(lib, race.id, 'jukola', false);
    expect(lib.races).toHaveLength(0);
    expect(removeRace(addRace(lib, race, ['venla']), race.id).profiles.every((p) => p.raceIds.length === 0)).toBe(true);
  });

  it('.sunsuprofiili-tiedosto säilyttää kirjaston, karttakuvat, reitit ja maastokohteet', async () => {
    const { race, images, tracks } = await readRaceFolder(raceFiles());
    const lib = addRace(emptyLibrary(), race, ['jukola', 'venla']);
    const terrain = [{ id: 'k1', type: 'kivi' as const, pos: [5, 6] as [number, number], conf: 0.9, source: 'paikallinen' as const }];
    const file = await buildLibraryFile(lib, async (_r, legId) => images[legId] ?? null, async (_r, legId) => tracks[legId] ?? null, async (_r, legId) => (legId === 'jukola-1' ? terrain : null));
    const back = await readLibraryFile(file);
    expect(back.tracks).toEqual({ [`${race.id}/jukola-1`]: tracks['jukola-1'] });
    expect(back.terrain).toEqual({ [`${race.id}/jukola-1`]: terrain });
    expect(back.library).toEqual(lib);
    expect(Object.keys(back.images).sort()).toEqual(race.legs.map((l) => `${race.id}/${l.id}`).sort());
    expect(back.images[`${race.id}/jukola-1`].type).toBe('image/png');
    await expect(readLibraryFile(new Blob(['x']))).rejects.toThrow(/profiilikirjasto/);
  });

  it('tuotu kirjasto yhdistetään nykyiseen', async () => {
    const { race } = await readRaceFolder(raceFiles());
    const a = addRace(emptyLibrary(), race, ['jukola']);
    const other = { ...race, id: 'k2', name: 'Jukolan viesti 2025' };
    const { library: b0, id } = addProfile(emptyLibrary(), 'Oma');
    const b = addRace(addRace(b0, other, ['jukola', id]), race, ['venla']);
    const m = mergeLibraries(a, b);
    expect(m.races.map((r) => r.id).sort()).toEqual([race.id, 'k2'].sort());
    expect(m.profiles.find((p) => p.id === 'jukola')!.raceIds.sort()).toEqual([race.id, 'k2'].sort());
    expect(m.profiles.find((p) => p.id === 'venla')!.raceIds).toEqual([race.id]);
    expect(m.profiles.some((p) => p.name === 'Oma')).toBe(true);
  });
});

describe('osuuden avaus', () => {
  beforeAll(() => {
    if (!URL.createObjectURL) (URL as unknown as { createObjectURL: () => string }).createObjectURL = () => 'blob:osuus';
  });

  it('tekee projektin, jossa on kartta, kohdistus ja relay-tieto', async () => {
    const { race, images } = await readRaceFolder(raceFiles());
    const leg = race.legs[0];
    const o = legProject(race, leg, images[leg.id]);
    expect(o.projectName).toBe('Jukolan viesti 2026 – Jukola 1. osuus');
    expect(o.map.georef).toEqual(leg.georef);
    expect([o.map.width, o.map.height]).toEqual([4066, 5783]);
    expect(o.project.courses).toEqual([]);
    expect(o.project.relay).toMatchObject({ raceId: race.id, series: 'Jukola', leg: 1, eventId: '2026juko1', forkings: [[1, 2], [4]] });
  });

  it('hajontakohdat tekstinä', () => {
    expect(forkingsText([[1, 2], [4], [6, 7]])).toBe('1–2, 4, 6–7');
    expect(forkingsText(null)).toBe('');
  });
});
