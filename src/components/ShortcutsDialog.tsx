import { useEffect, useRef } from 'react';

const GROUPS: { title: string; rows: [string, string][] }[] = [
  {
    title: 'Yleiset',
    rows: [
      ['Ctrl+S', 'Tallenna'],
      ['Ctrl+O', 'Avaa'],
      ['Ctrl+I', 'Tuo kartta'],
      ['Ctrl+E', 'Vie kuva'],
      ['Ctrl+Z / Ctrl+Shift+Z', 'Kumoa / tee uudelleen'],
      ['Tab', 'Ratapiirto ↔ reitinvalinnat'],
      ['F', 'Esitystila'],
      ['A', 'Animaatio'],
      ['Esc', 'Peruuta'],
      ['?', 'Tämä lista'],
    ],
  },
  {
    title: 'Työkalut',
    rows: [
      ['V', 'Valitse'],
      ['S', 'Lähtö'],
      ['C', 'Rasti'],
      ['M', 'Maali'],
      ['H', 'Hajonta'],
      ['R', 'Reitinvalinta'],
      ['G', 'GPX'],
      ['T', 'Teksti'],
      ['N', 'Nuoli'],
      ['O', 'Korostusympyrä'],
    ],
  },
  {
    title: 'Kartta',
    rows: [
      ['Rulla', 'Zoomaa'],
      ['Ctrl + rulla', 'Zoomaa 1 %'],
      ['Ctrl + klikkaus − / +', 'Zoomaa 1 %'],
      ['Välilyönti + veto', 'Siirrä'],
      ['0', 'Sovita'],
      ['Q / E', 'Kierrä 5° (Shift 45°)'],
      ['Alt + rulla', 'Kierrä 5°'],
      ['Alt + veto', 'Kierrä vapaasti'],
      ['Shift+N', 'Pohjoinen ylös'],
      ['Alt+1–9', 'Näkyvä rata'],
    ],
  },
  {
    title: 'Muokkaus',
    rows: [
      ['Enter', 'Päätä reitti'],
      ['Backspace', 'Poista viimeinen piste'],
      ['Alt+klikkaus viivaan', 'Kulmapiste'],
      ['Shift+klikkaus rastiin', 'Sama rasti uudelleen'],
      ['Numeron veto', 'Siirrä rastinumeroa'],
      ['Delete', 'Poista'],
      ['Ctrl+D', 'Monista'],
      ['Ctrl+C / Ctrl+V', 'Kopioi / liitä'],
      ['Nuolet', 'Siirrä 1 px (Shift 10 px)'],
      ['[ ]', 'Edellinen / seuraava rasti'],
    ],
  },
  {
    title: 'Esitystila',
    rows: [
      ['Välilyönti', 'Seuraava reitti / väli'],
      ['← / →', 'Rastiväli'],
      ['0', 'Koko rata'],
      ['1–9', 'Reitinvalinnat'],
      ['D', 'Himmennys'],
      ['P', 'Pohjoinen / rastiväli ylös'],
      ['V', 'Edelliset välit'],
      ['A', 'Automaattinen eteneminen'],
      ['N', 'Piirtoanimaatio'],
      ['R', 'Reitit yksi kerrallaan / yhtä aikaa'],
      ['T', 'Reitinvalinnat näkyvissä / piilossa'],
      ['H', 'Hajonnat: haara kerrallaan / yhtä aikaa / yksi'],
      ['+ / −', 'Nopeus'],
      ['Rulla', 'Zoomaa (vakiozoom)'],
      ['Esc / F', 'Poistu'],
    ],
  },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="dialog-backdrop" onClick={onClose}>
      <div
        ref={ref}
        className="dialog"
        role="dialog"
        aria-modal="true"
        aria-label="Pikanäppäimet"
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="dialog-head">
          <h2>Pikanäppäimet</h2>
          <button className="icon-btn" aria-label="Sulje" onClick={onClose}>×</button>
        </div>
        <div className="shortcut-grid">
          {GROUPS.map((g) => (
            <section key={g.title}>
              <h3>{g.title}</h3>
              <dl>
                {g.rows.map(([k, v]) => (
                  <div key={k} className="shortcut-row">
                    <dt><kbd>{k}</kbd></dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
