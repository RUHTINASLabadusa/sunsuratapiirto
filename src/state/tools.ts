export type Mode = 'rata' | 'reitit';

export type ToolId =
  | 'valitse'
  | 'lahto'
  | 'lahtopaikka'
  | 'rasti'
  | 'maali'
  | 'kohde'
  | 'hajonta'
  | 'reitti'
  | 'gpx'
  | 'teksti'
  | 'nuoli'
  | 'korostus';

export interface ToolDef {
  id: ToolId;
  label: string;
  key: string;
}

const VALITSE: ToolDef = { id: 'valitse', label: 'Valitse', key: 'V' };

/** Merkintätyökalut ovat molemmissa tiloissa erotinviivan alapuolella. */
export const MARKUP_TOOLS: ToolDef[] = [
  { id: 'teksti', label: 'Teksti', key: 'T' },
  { id: 'nuoli', label: 'Nuoli', key: 'N' },
  { id: 'korostus', label: 'Korostus', key: 'O' },
];

export const MODE_TOOLS: Record<Mode, ToolDef[]> = {
  rata: [
    VALITSE,
    { id: 'lahto', label: 'Lähtö', key: 'S' },
    { id: 'rasti', label: 'Rasti', key: 'C' },
    { id: 'maali', label: 'Maali', key: 'M' },
    { id: 'hajonta', label: 'Hajonta', key: 'H' },
  ],
  reitit: [
    VALITSE,
    { id: 'reitti', label: 'Reitti', key: 'R' },
    { id: 'gpx', label: 'GPX', key: 'G' },
  ],
};

export function toolsForMode(mode: Mode): ToolDef[] {
  return [...MODE_TOOLS[mode], ...MARKUP_TOOLS];
}

/** Työkalut, joilla ei ole omaa painiketta eikä pikanäppäintä (otetaan käyttöön paneelista). */
const HIDDEN_TOOLS: Record<Mode, ToolId[]> = { rata: ['lahtopaikka', 'kohde'], reitit: [] };

export function isToolInMode(tool: ToolId, mode: Mode): boolean {
  return toolsForMode(mode).some((t) => t.id === tool) || HIDDEN_TOOLS[mode].includes(tool);
}

/** Etsii pikanäppäintä vastaavan työkalun. Jos työkalu kuuluu toiseen tilaan, palauttaa myös sen tilan. */
export function toolForKey(key: string): { tool: ToolId; mode?: Mode } | null {
  const k = key.toUpperCase();
  const markup = MARKUP_TOOLS.find((t) => t.key === k);
  if (markup) return { tool: markup.id };
  if (k === 'V') return { tool: 'valitse' };
  for (const mode of ['rata', 'reitit'] as Mode[]) {
    const t = MODE_TOOLS[mode].find((d) => d.key === k);
    if (t) return { tool: t.id, mode };
  }
  return null;
}
