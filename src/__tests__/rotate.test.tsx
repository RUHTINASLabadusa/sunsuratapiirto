import { fireEvent, render, screen } from '@testing-library/react';
import { App } from '../App';
import { angleFrom, dragRotation, wheelRotation } from '../state/rotate';

describe('kierto hiirellä', () => {
  it('laskee raahauksen kierron keskipisteen ympäri', () => {
    const start = angleFrom(0, 0, 10, 0); // oikealla: 0°
    const now = angleFrom(0, 0, 0, 10); // alhaalla: 90° myötäpäivään
    expect(dragRotation(20, start, now)).toBe(110);
  });

  it('rullan pykälä kääntää 5°', () => {
    expect(wheelRotation(100)).toBe(5);
    expect(wheelRotation(-3)).toBe(-5);
    expect(wheelRotation(0)).toBe(0);
  });

  it('Alt+rulla kiertää ja pelkkä rulla zoomaa', () => {
    render(<App />);
    const map = screen.getByRole('main', { name: 'Kartta' });
    const sheet = screen.getByTestId('map-sheet');
    fireEvent.wheel(sheet, { deltaY: -100, altKey: true });
    expect(sheet.style.transform).toContain('rotate(355deg)');
    fireEvent.wheel(sheet, { deltaY: -100 });
    expect(sheet.style.transform).toContain('scale(1.25)');
    expect(map).toBeInTheDocument();
  });

  it('Alt+raahaus kiertää, ilman Altia ei', () => {
    render(<App />);
    const map = screen.getByRole('main', { name: 'Kartta' });
    const sheet = screen.getByTestId('map-sheet');
    // jsdomissa elementin koko on 0, joten keskipiste on (0,0).
    fireEvent.pointerDown(sheet, { pointerId: 1, button: 0, clientX: 10, clientY: 0 });
    fireEvent.pointerMove(map, { pointerId: 1, clientX: 0, clientY: 10 });
    expect(sheet.style.transform).toContain('rotate(0deg)');
    fireEvent.pointerUp(map, { pointerId: 1 });
    fireEvent.pointerDown(sheet, { pointerId: 2, button: 0, altKey: true, clientX: 10, clientY: 0 });
    fireEvent.pointerMove(map, { pointerId: 2, clientX: 0, clientY: 10 });
    expect(sheet.style.transform).toContain('rotate(90deg)');
  });
});

describe('kierron nuolipainikkeet', () => {
  it('kääntävät asteen kerrallaan ja jatkavat nollan yli', () => {
    render(<App />);
    const sheet = screen.getByTestId('map-sheet');
    fireEvent.click(screen.getByRole('button', { name: 'Kierrä 1° vastapäivään' }));
    expect(sheet.style.transform).toContain('rotate(359deg)');
    fireEvent.click(screen.getByRole('button', { name: 'Kierrä 1° myötäpäivään' }));
    fireEvent.click(screen.getByRole('button', { name: 'Kierrä 1° myötäpäivään' }));
    expect(sheet.style.transform).toContain('rotate(1deg)');
    fireEvent.keyDown(screen.getByLabelText('Kierto'), { key: 'ArrowUp' });
    expect(sheet.style.transform).toContain('rotate(2deg)');
  });
});
