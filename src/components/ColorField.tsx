import { useRef } from 'react';

interface Props {
  value: string;
  onChange: (color: string, mergeWithPrevious: boolean) => void;
  label: string;
  compact?: boolean;
}

/**
 * Värikenttä: hex-koodin (tai värinapin) klikkaus avaa selaimen oman värinvalitsimen, jossa voi
 * valita minkä tahansa värin tai kirjoittaa hex-koodin. Vedon aikaiset muutokset yhdistetään yhdeksi kumottavaksi askeleeksi.
 */
export function ColorField({ value, onChange, label, compact }: Props) {
  const last = useRef(0);
  return (
    <label className={`color-field ${compact ? 'is-compact' : ''}`} title="Klikkaa valitaksesi värin" onClick={(e) => e.stopPropagation()}>
      <span className="color-chip" style={{ background: value }} />
      {!compact && <span className="mono">{value.toUpperCase()}</span>}
      <input
        type="color"
        aria-label={label}
        value={value.length === 7 ? value.toLowerCase() : '#000000'}
        onChange={(e) => {
          const now = Date.now();
          onChange(e.target.value.toUpperCase(), now - last.current < 1000);
          last.current = now;
        }}
      />
    </label>
  );
}
