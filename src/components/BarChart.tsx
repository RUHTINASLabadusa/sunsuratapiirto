import { useId, useState, type ReactNode } from 'react';

export interface Bar {
  label: string;
  /** Arvot sarjoittain; null = ei tietoa. */
  values: (number | null)[];
  /** Selite osoitettaessa ja taulukossa. */
  detail?: string;
}

interface Props {
  title: string;
  note?: ReactNode;
  /** Sarjojen nimet. Ensimmäinen on aina päävärillä. */
  series: string[];
  bars: Bar[];
  format: (v: number) => string;
  /** Pystypylväät jakaumille, vaakapalkit nimetyille luokille. */
  layout: 'columns' | 'rows';
  /** Taulukon ensimmäisen sarakkeen otsikko. */
  category: string;
  axis?: string;
}

const COLORS = ['#F63A64', '#3D5AFE'];

/** Pylväskuvaaja: arvot osoittamalla tai näppäimistöllä, kaikki luvut myös taulukkona. */
export function BarChart({ title, note, series, bars, format, layout, category, axis }: Props) {
  const [active, setActive] = useState<number | null>(null);
  const id = useId();
  const max = Math.max(...bars.flatMap((b) => b.values.map((v) => v ?? 0)), 1e-9);
  const peak = bars.findIndex((b) => b.values[0] === max);
  const text = (b: Bar) => `${b.label}: ${b.values.map((v, i) => `${series.length > 1 ? `${series[i]} ` : ''}${v === null ? 'ei tietoa' : format(v)}`).join(', ')}${b.detail ? `. ${b.detail}` : ''}`;
  return (
    <figure className="chart" aria-labelledby={id}>
      <figcaption>
        <span id={id} className="strong">{title}</span>
        {note && <span className="muted small">{note}</span>}
      </figcaption>
      {series.length > 1 && (
        <div className="chart-legend">
          {series.map((s, i) => (
            <span key={s}>
              <i style={{ background: COLORS[i] }} />
              {s}
            </span>
          ))}
        </div>
      )}
      <div className={`chart-plot is-${layout}`} onMouseLeave={() => setActive(null)}>
        {bars.map((b, i) => (
          <div
            key={b.label}
            className="chart-band"
            tabIndex={0}
            role="img"
            aria-label={text(b)}
            onMouseEnter={() => setActive(i)}
            onFocus={() => setActive(i)}
            onBlur={() => setActive(null)}
          >
            {layout === 'rows' && <span className="chart-label">{b.label}</span>}
            <span className="chart-track">
              {b.values.map((v, s) => (
                <span key={s} className="chart-slot">
                  {v !== null && <span className="chart-bar" style={{ [layout === 'rows' ? 'width' : 'height']: `${(v / max) * 100}%`, background: COLORS[s] }} />}
                  {v !== null && (layout === 'rows' ? s === 0 : i === peak) && <span className="chart-value">{format(v)}</span>}
                </span>
              ))}
            </span>
            {layout === 'columns' && <span className="chart-label">{b.label}</span>}
            {active === i && (
              <span className="chart-tip" role="presentation">
                {text(b)}
              </span>
            )}
          </div>
        ))}
      </div>
      {axis && <span className="muted small chart-axis">{axis}</span>}
      <details>
        <summary>Taulukkona</summary>
        <table className="leg-table">
          <thead>
            <tr>
              <th>{category}</th>
              {series.map((s) => (
                <th key={s}>{s}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bars.map((b) => (
              <tr key={b.label}>
                <td>{b.label}</td>
                {b.values.map((v, i) => (
                  <td key={i}>{v === null ? 'ei tietoa' : format(v)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}
