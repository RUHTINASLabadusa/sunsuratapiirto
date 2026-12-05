import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ProfilesDialog } from '../components/ProfilesDialog';
import { App } from '../App';
import { addRace, emptyLibrary, type Library, type TrainingRace } from '../training/library';

const race: TrainingRace = {
  id: 'k1',
  name: 'Jukolan viesti 2026',
  year: 2026,
  site: 'tulospalvelu.fi',
  importedAt: '2026-12-05T12:00:00Z',
  status: 'luonnos',
  legs: [
    { id: 'jukola-1', series: 'Jukola', leg: 1, mapFile: 'jukola-1_kartta.jpg', width: 10, height: 10, georef: null, forkings: [[1, 2], [4]], branches: null },
    { id: 'venla-1', series: 'Venla', leg: 1, mapFile: 'venla-1_kartta.jpg', width: 10, height: 10, georef: null, forkings: null, branches: null },
  ],
};

function setup(lib: Library) {
  const onChange = vi.fn(async () => undefined);
  const onOpenLeg = vi.fn();
  render(<ProfilesDialog library={lib} ready onChange={onChange} onOpenLeg={onOpenLeg} onExport={vi.fn()} onImportLibrary={vi.fn()} onClose={vi.fn()} />);
  return { onChange, onOpenLeg };
}

describe('profiilit-ikkuna', () => {
  it('näyttää profiilin kisat luonnoksina ja vain profiilin sarjan osuudet', () => {
    const { onOpenLeg } = setup(addRace(emptyLibrary(), race, ['jukola', 'venla']));
    expect(screen.getByRole('heading', { name: 'Jukola' })).toBeInTheDocument();
    expect(screen.getByText('Jukolan viesti 2026')).toBeInTheDocument();
    expect(screen.getByText('Luonnos')).toBeInTheDocument();
    expect(screen.getByText(/1 muun sarjan osuutta/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Jukola 1\./ }));
    expect(onOpenLeg).toHaveBeenCalledWith(race, race.legs[0]);
    fireEvent.click(screen.getByRole('button', { name: /^Venla/ }));
    expect(screen.getByRole('button', { name: /Venla 1\./ })).toBeInTheDocument();
  });

  it('tyhjä profiili neuvoo latausskilliin ja uuden profiilin voi luoda', async () => {
    const { onChange } = setup(emptyLibrary());
    expect(screen.getByText(/latausskillillä/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '+ Uusi profiili' }));
    fireEvent.change(screen.getByLabelText('Uuden profiilin nimi'), { target: { value: 'Rastiviesti' } });
    fireEvent.click(screen.getByRole('button', { name: 'Luo' }));
    await waitFor(() => expect(onChange).toHaveBeenCalled());
    const next = (onChange.mock.calls[0] as unknown as [Library])[0];
    expect(next.profiles.map((p) => p.name)).toContain('Rastiviesti');
  });

  it('yläpalkin Profiilit-painike avaa ikkunan', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Profiilit' }));
    expect(screen.getByRole('dialog', { name: 'Profiilit' })).toBeInTheDocument();
  });
});
