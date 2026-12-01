import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';

describe('sovelluksen runko', () => {
  it('näyttää ratapiirron työkalut ja vaihtaa reitinvalintoihin', () => {
    render(<App />);
    expect(screen.getByRole('button', { name: /Rasti/ })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('tab', { name: 'Reitinvalinnat' }));
    expect(screen.queryByRole('button', { name: /Rasti \(C\)/ })).toBeNull();
    expect(screen.getByRole('button', { name: /Reitti/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('pikanäppäimet toimivat, mutta eivät kenttään kirjoitettaessa', () => {
    render(<App />);
    fireEvent.keyDown(window, { key: 'm' });
    expect(screen.getByRole('button', { name: /Maali/ })).toHaveAttribute('aria-pressed', 'true');
    const rotation = screen.getByLabelText('Kierto');
    fireEvent.keyDown(rotation, { key: 'v' });
    expect(screen.getByRole('button', { name: /Maali/ })).toHaveAttribute('aria-pressed', 'true');
  });

  it('? avaa pikanäppäinlistan ja Esc sulkee sen', () => {
    render(<App />);
    fireEvent.keyDown(window, { key: '?' });
    expect(screen.getByRole('dialog', { name: 'Pikanäppäimet' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('animaatiokytkin ja kierto näkyvät käyttöliittymässä', () => {
    render(<App />);
    const toggle = screen.getByRole('switch', { name: 'Animaatio' });
    fireEvent.click(toggle);
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    fireEvent.keyDown(window, { key: 'e' });
    expect(screen.getByTestId('map-sheet').style.transform).toContain('rotate(5deg)');
  });
});

describe('kartan tuonti', () => {
  it('Ctrl+I ja Tuo kartta -painike avaavat tuontiikkunan, Esc sulkee', () => {
    render(<App />);
    fireEvent.keyDown(window, { key: 'i', ctrlKey: true });
    expect(screen.getByRole('dialog', { name: 'Tuo kartta' })).toBeInTheDocument();
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getAllByRole('button', { name: 'Tuo kartta' })[0]);
    expect(screen.getByRole('dialog', { name: 'Tuo kartta' })).toBeInTheDocument();
  });

  it('näyttää ohitettavat tiedostot syineen', async () => {
    render(<App />);
    fireEvent.keyDown(window, { key: 'i', ctrlKey: true });
    const input = screen.getByTestId('file-input') as HTMLInputElement;
    fireEvent.change(input, { target: { files: [new File(['x'], 'rata.ppen'), new File(['x'], 'reitti.gpx')] } });
    expect(await screen.findByText('rata.ppen')).toBeInTheDocument();
    expect(screen.getByText(/Purple Pen/)).toBeInTheDocument();
    expect(screen.getByText(/GPX-reitti tuodaan/)).toBeInTheDocument();
  });
});

describe('zoomin hienosäätö', () => {
  it('Ctrl + painike ja Ctrl + rulla muuttavat zoomia prosentin', () => {
    render(<App />);
    const value = () => screen.getByTitle('Sovita kartta näkymään (0)').textContent;
    fireEvent.click(screen.getByRole('button', { name: 'Lähennä' }), { ctrlKey: true });
    expect(value()).toBe('101 %');
    fireEvent.click(screen.getByRole('button', { name: 'Loitonna' }), { ctrlKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Loitonna' }), { ctrlKey: true });
    expect(value()).toBe('99 %');
    fireEvent.wheel(screen.getByTestId('map-sheet'), { deltaY: -100, ctrlKey: true });
    expect(value()).toBe('100 %');
    fireEvent.click(screen.getByRole('button', { name: 'Lähennä' }));
    expect(value()).toBe('125 %');
  });
});
