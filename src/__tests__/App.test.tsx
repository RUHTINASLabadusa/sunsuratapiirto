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
