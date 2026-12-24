import { useEffect, useMemo, useRef, useState } from 'react';
import { formatNumber } from '../format';
import { getMmlKey } from '../georef/background';
import { terrainLabel } from '../model/terrain';
import { histogram, learnableLegs, learnProfile, mean, quantile, type Samples } from '../training/learn';
import { profileRaces, setLegDerived, type Library, type Profile } from '../training/library';
import { loadLegTerrain } from '../training/storage';
import { legClimbs, nearbyTerrain } from '../training/summary';
import { BarChart, type Bar } from './BarChart';

interface Props {
  library: Library;
  profile: Profile;
  onChange: (next: Library) => Promise<void>;
}

const pct = (v: number) => `${formatNumber(v * 100)} %`;
const metres = (v: number) => `${formatNumber(Math.round(v / 10) * 10)} m`;
const km = (v: number) => `${formatNumber(v / 1000, 1)} km`;
/** Väli, jolle keskimmäiset 80 % arvoista osuu. */
const spread = (s: Samples, f: (v: number) => string) => `${f(quantile(s, 0.1))} – ${f(quantile(s, 0.9))}`;

const LEG_EDGES = [0, 100, 200, 300, 400, 500, 600, 800, 1000, 1500];
const TURN_EDGES = [0, 30, 60, 90, 120, 150];
const PART_EDGES = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9];
const bars = (s: Samples, edges: number[], label: (from: number, to: number | undefined) => string): Bar[] => histogram(s, edges).map((v, i) => ({ label: label(edges[i], edges[i + 1]), values: [v] }));
const TOP_TYPES = 14;

/** Mitä profiili on oppinut hyväksytyistä kisoista: tunnusluvut, jakaumat ja kisojen vertailu. */
export function ProfileStats({ library, profile, onChange }: Props) {
  const [legNo, setLegNo] = useState<number | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef({ library, onChange });
  latest.current = { library, onChange };
  const live = useRef(true);
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
    };
  }, []);

  const approved = profileRaces(library, profile).filter((r) => r.race.status === 'hyvaksytty');
  const legNumbers = learnableLegs(library, profile);
  const learned = useMemo(() => learnProfile(library, profile, legNo), [library, profile, legNo]);
  const reviewed = approved.flatMap(({ race, legs }) => legs.flatMap((l) => (l.review && l.georef ? [{ race, leg: l, review: l.review }] : [])));

  // Maastokohteet luetaan tietokannasta kerran per tarkistettu osuus, ja määrät jäävät kirjastoon.
  const missing = reviewed.filter((x) => !x.review.nearby);
  const missingKey = missing.map((x) => `${x.race.id}/${x.leg.id}/${x.review.reviewedAt}`).join('|');
  useEffect(() => {
    if (!missingKey) return;
    let stop = false;
    void (async () => {
      const found: { race: string; leg: string; at: string; nearby: ReturnType<typeof nearbyTerrain> }[] = [];
      for (const { race, leg, review } of missing) {
        const terrain = await loadLegTerrain(race.id, leg.id);
        if (stop) return;
        found.push({ race: race.id, leg: leg.id, at: review.reviewedAt, nearby: nearbyTerrain(leg, terrain ?? []) });
      }
      await latest.current.onChange(found.reduce((l, f) => setLegDerived(l, f.race, f.leg, f.at, { nearby: f.nearby }), latest.current.library));
    })();
    return () => {
      stop = true;
    };
    // missingKey kertoo, mitkä osuudet puuttuvat.
  }, [missingKey]);

  const noClimbs = reviewed.filter((x) => !x.review.climbs);
  const fetchClimbs = async () => {
    const key = getMmlKey();
    setError(null);
    try {
      for (const [i, { race, leg, review }] of noClimbs.entries()) {
        setBusy(`Haetaan korkeuksia ${i + 1}/${noClimbs.length}…`);
        const climbs = await legClimbs(leg, key);
        if (!live.current) return;
        await latest.current.onChange(setLegDerived(latest.current.library, race.id, leg.id, review.reviewedAt, { climbs }));
      }
    } catch (e) {
      setError(`Korkeuksien haku epäonnistui: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(null);
    }
  };

  if (approved.length === 0)
    return (
      <p className="empty-text">
        Profiili oppii vain hyväksytyistä kisoista, eikä niitä vielä ole. Tarkista kisan kaikki osuudet ja paina ”Hyväksy kisa”, niin tilastot ilmestyvät tähän.
      </p>
    );

  const s = learned;
  const known = s.typed.known;
  const shown = s.types.filter((t) => t.used > 0).slice(0, TOP_TYPES);
  const favourites = s.types.filter((t) => t.ratio !== null && t.used >= 0.03 && t.ratio >= 1.3).sort((a, b) => b.ratio! - a.ratio!).slice(0, 3);
  const raceCount = s.races.filter((r) => r.legs).length;
  const skipped = s.races.reduce((n, r) => n + r.skipped, 0);
  const forkCounts = [...new Set(s.branches.map((b) => b.v))].sort((a, b) => a - b);
  const totalBranches = s.branches.reduce((a, b) => a + b.w, 0);

  return (
    <div className="profile-stats" data-testid="profile-stats">
      <div className="stats-filter">
        <label>
          Osuus{' '}
          <select className="select" value={legNo ?? ''} onChange={(e) => setLegNo(e.target.value ? Number(e.target.value) : null)}>
            <option value="">Kaikki osuudet</option>
            {legNumbers.map((n) => (
              <option key={n} value={n}>{n}. osuus</option>
            ))}
          </select>
        </label>
        <span className="muted small">
          {raceCount === 1 ? '1 hyväksytty kisa' : `${raceCount} hyväksyttyä kisaa`}, {s.legs === 1 ? '1 osuus' : `${s.legs} osuutta`}. Jokainen kisa painaa yhtä paljon.
        </span>
      </div>
      {skipped > 0 && <div className="status-box is-warn">{skipped === 1 ? '1 osuus' : `${skipped} osuutta`} jäi pois, koska kartan kohdistus, lähtö tai maali puuttuu.</div>}
      {s.legs === 0 ? null : (
        <>
          <div className="stat-tiles">
            <Tile label="Pituus" value={km(quantile(s.length, 0.5))} note={spread(s.length, km)} />
            <Tile label="Rasteja" value={formatNumber(quantile(s.controls, 0.5))} note={`${formatNumber(mean(s.controlsPerKm), 1)} rastia/km`} />
            <Tile label="Rastiväli" value={metres(quantile(s.legLengths, 0.5))} note={spread(s.legLengths, metres)} />
            <Tile label="Hajontoja" value={formatNumber(mean(s.forks), 1)} note={s.branches.length ? `${formatNumber(mean(s.branches), 1)} haaraa, ${formatNumber(mean(s.branchControls), 1)} rastia/haara` : 'ei hajontoja'} />
          </div>

          <BarChart title="Rastivälien pituudet" note="Osuus rastien välisistä matkoista" category="Pituus (m)" series={['Osuus']} layout="columns" format={pct} axis="metriä" bars={bars(s.legLengths, LEG_EDGES, (a, b) => (b ? `${a}–${b}` : `yli ${a}`))} />
          <BarChart title="Suunnanmuutokset rasteilla" note="0° jatkaa suoraan, 180° kääntyy takaisin" category="Käännös" series={['Osuus']} layout="columns" format={pct} axis="astetta" bars={bars(s.turns, TURN_EDGES, (a, b) => `${a}–${b ?? 180}`)} />
          {s.forkAt.length > 0 && (
            <BarChart title="Hajontojen paikat radalla" note="Haarautumisrastin kohta lähdöstä maaliin" category="Kohta radalla" series={['Osuus']} layout="columns" format={pct} axis="prosenttia radan pituudesta" bars={bars(s.forkAt, PART_EDGES, (a, b) => `${Math.round(a * 100)}–${Math.round((b ?? 1) * 100)}`)} />
          )}
          {known > 0 ? (
            <BarChart
              title="Rastien kohteet"
              note={`${known}/${s.typed.all} rastin kohde tiedetään. Tarjonta on laskettu 250 metrin säteeltä rasteista.`}
              category="Kohde"
              series={['Osuus rasteista', 'Osuus kartan kohteista']}
              layout="rows"
              format={(v) => `${formatNumber(v * 100, 1)} %`}
              bars={shown.map((t) => ({ label: terrainLabel(t.type), values: [t.used, t.available], detail: t.ratio !== null ? `Valintasuhde ${formatNumber(t.ratio, 1)}` : undefined }))}
            />
          ) : (
            <div className="status-box is-warn">Rastien kohteita ei ole vielä merkitty, joten profiili ei opi, millaisia rastipisteitä suositaan.</div>
          )}

          <table className="leg-table" aria-label="Muut opitut tunnusluvut">
            <thead>
              <tr>
                <th>Tunnusluku</th>
                <th>Mediaani</th>
                <th>80 % arvoista</th>
              </tr>
            </thead>
            <tbody>
              <Row label="Lähtöpaikalta K-pisteelle" s={s.marked} f={metres} />
              <Row label="K-pisteeltä ensimmäiselle rastille" s={s.first} f={metres} />
              <Row label="Viimeiseltä rastilta maaliin" s={s.last} f={metres} />
              <Row label="Pisin rastiväli" s={s.longest} f={metres} />
              <Row label="Pisimmän välin paikka radalla" s={s.longestAt} f={pct} />
              <Row label="Pitkiä välejä (vähintään 2 × radan mediaani)" s={s.longLegs} f={(v) => formatNumber(v)} />
              <Row label="Lyhyiden välien sarjoja (vähintään 3 peräkkäin)" s={s.shortRuns} f={(v) => formatNumber(v)} />
              <Row label="Haarojen pituusero yhdessä hajonnassa" s={s.forkSpread} f={metres} />
              <Row label="Suurin mahdollinen ero radan pituudessa" s={s.courseSpread} f={metres} />
              <Row label="Rastin etäisyys lähimpään toiseen rastiin" s={s.nearest} f={metres} />
              <Row label="Radan alue koko kartasta" s={s.mapUse} f={pct} />
              <Row label="Nousu linnuntietä kilometriä kohden" s={s.climbPerKm} f={(v) => `${formatNumber(v)} m`} />
              {s.groups && <Row label="Osuuksia hajontaryhmässä" s={s.groups.size} f={(v) => formatNumber(v)} />}
              {s.groups && <Row label="Ryhmän yhteisiä rasteja" s={s.groups.common} f={pct} />}
              {s.venla && <Row label="Venlan kanssa yhteisiä rasteja" s={s.venla.common} f={pct} />}
              {s.venla && <Row label="Venlan kanssa yhteisten rastien paikka radalla" s={s.venla.commonAt} f={pct} />}
              {s.venla && <Row label="Etäisyys lähimpään Venlan rastiin" s={s.venla.distance} f={metres} />}
            </tbody>
          </table>
          {forkCounts.length > 0 && (
            <p className="muted small">
              Haaroja hajonnassa: {forkCounts.map((n) => `${n} haaraa ${pct(s.branches.filter((b) => b.v === n).reduce((a, b) => a + b.w, 0) / totalBranches)}`).join(', ')}.
            </p>
          )}
          {favourites.length > 0 && (
            <p className="muted small">
              Kartan tarjontaan nähden eniten suositaan: {favourites.map((t) => `${terrainLabel(t.type).toLowerCase()} (${formatNumber(t.ratio!, 1)}-kertaisesti)`).join(', ')}.
            </p>
          )}
          {(noClimbs.length > 0 || busy || error) && (
            <div className="stats-filter">
              <button className="chip-btn" disabled={!!busy || !getMmlKey()} title={getMmlKey() ? undefined : 'Vaatii MML:n API-avaimen (kartan kohdistusnäkymä)'} onClick={() => void fetchClimbs()}>
                Laske nousut korkeusmallista
              </button>
              <span className={error ? 'warn-text small' : 'muted small'} role="status">
                {error ?? busy ?? (getMmlKey() ? `${noClimbs.length} osuudelta puuttuu nousutieto.` : 'Vaatii MML:n API-avaimen, jonka voi lisätä kartan kohdistusnäkymässä.')}
              </span>
            </div>
          )}

          <table className="leg-table" aria-label="Kisojen vertailu">
            <thead>
              <tr>
                <th>Kisa</th>
                <th>Osuuksia</th>
                <th>Pituus</th>
                <th>Rasteja</th>
                <th>Rastiväli</th>
                <th>Hajontoja</th>
              </tr>
            </thead>
            <tbody>
              {s.races.filter((r) => r.legs > 0).map((r) => {
                const cell = (k: (typeof r.outliers)[number], text: string) => (
                  <td className={r.outliers.includes(k) ? 'warn-text strong' : undefined} title={r.outliers.includes(k) ? 'Poikkeaa selvästi muista kisoista' : undefined}>
                    {r.outliers.includes(k) ? '⚠ ' : ''}
                    {text}
                  </td>
                );
                return (
                  <tr key={r.race.id}>
                    <td className="strong">{r.race.name}</td>
                    <td>{r.legs}</td>
                    {cell('length', km(r.length))}
                    {cell('controls', formatNumber(r.controls, 1))}
                    {cell('legMedian', metres(r.legMedian))}
                    {cell('forks', formatNumber(r.forks, 1))}
                  </tr>
                );
              })}
            </tbody>
          </table>
          {raceCount < 4 && <p className="muted small">Poikkeavat kisat merkitään, kun hyväksyttyjä kisoja on vähintään neljä.</p>}
        </>
      )}
    </div>
  );
}

function Tile({ label, value, note }: { label: string; value: string; note: string }) {
  return (
    <div className="stat-tile">
      <span className="muted small">{label}</span>
      <span className="stat-value">{value}</span>
      <span className="muted small">{note}</span>
    </div>
  );
}

function Row({ label, s, f }: { label: string; s: Samples; f: (v: number) => string }) {
  if (!s.length) return null;
  return (
    <tr>
      <td>{label}</td>
      <td className="strong">{f(quantile(s, 0.5))}</td>
      <td className="muted">{spread(s, f)}</td>
    </tr>
  );
}
