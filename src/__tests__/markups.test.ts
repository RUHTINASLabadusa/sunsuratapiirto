import { emptyProject } from '../model/project';
import { addMarkup, arrowHead, arrowPoints, moveMarkup, removeMarkup, updateMarkup } from '../model/markups';

describe('merkinnät', () => {
  it('uusi merkintä perii saman lajin edellisen tyylin', () => {
    const a = addMarkup(emptyProject, 'text', [0, 0]);
    const p = updateMarkup(a.project, a.id, { color: '#00A14D', sizeMm: 10, font: 'Kanit', text: 'Hei' });
    const b = addMarkup(p, 'text', [5, 5]);
    const m = b.project.markups!.find((x) => x.id === b.id)!;
    expect(m.color).toBe('#00A14D');
    expect(m.sizeMm).toBe(10);
    expect(m.font).toBe('Kanit');
    expect(m.text).toBe('Teksti');
    const arrow = addMarkup(b.project, 'arrow', [0, 0], { end: [10, 0] });
    expect(arrow.project.markups!.find((x) => x.id === arrow.id)!.color).toBe('#F63A64');
    expect(removeMarkup(arrow.project, a.id).markups).toHaveLength(2);
  });

  it('nuolen kierto keskipisteen ympäri ja kärki', () => {
    const a = addMarkup(emptyProject, 'arrow', [0, 0], { end: [10, 0] });
    const m = { ...a.project.markups![0], rotation: 90 };
    const [s, e] = arrowPoints(m);
    expect(s[0]).toBeCloseTo(5);
    expect(s[1]).toBeCloseTo(-5);
    expect(e[0]).toBeCloseTo(5);
    expect(e[1]).toBeCloseTo(5);
    const head = arrowHead([0, 0], [100, 0], 2);
    expect(head[0]).toEqual([100, 0]);
    expect(head[1][0]).toBeCloseTo(91);
    expect(moveMarkup(m, [1, 2])).toEqual({ pos: [1, 2], end: [11, 2] });
  });
});
