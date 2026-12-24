import { TERRAIN_GROUPS, TERRAIN_TYPES, type TerrainType } from '../model/terrain';

/** Kohdetyypin valinta ryhmittäin. empty = teksti, kun tyyppiä ei ole. */
export function TerrainTypeSelect({ value, onChange, label, empty }: { value: TerrainType | null; onChange: (t: TerrainType) => void; label: string; empty?: string }) {
  return (
    <select className="select" value={value ?? ''} onChange={(e) => e.target.value && onChange(e.target.value as TerrainType)} aria-label={label}>
      {(empty || !value) && (
        <option value="" disabled>
          {empty ?? 'Valitse kohde'}
        </option>
      )}
      {TERRAIN_GROUPS.map((g) => (
        <optgroup key={g.id} label={g.label}>
          {TERRAIN_TYPES.filter((t) => t.group === g.id).map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}
