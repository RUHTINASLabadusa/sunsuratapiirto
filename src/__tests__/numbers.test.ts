import { describe, expect, it } from 'vitest';
import { emptyProject, type Course, type ProjectData } from '../model/project';
import { courseGeometry } from '../model/geometry';

function project(numbering: 'order' | 'code' = 'order', hideNumbers?: boolean): ProjectData {
  const ctrl = (id: string, kind: 'start' | 'control' | 'finish', x: number, y = 0) => ({ id, kind, pos: [x, y] as [number, number], code: id });
  const course: Course = {
    id: 'r',
    name: 'Rata',
    controlIds: ['S', 'K1', 'K3', 'F'],
    color: '#A62C91',
    lineWidthMm: 0.35,
    visible: true,
    legGapMm: 0.5,
    legs: {},
    numbering,
    hideNumbers,
    // Rasti X on kaikilla kolmella haaralla toisena (3A, 3B, 3C).
    forks: [
      {
        id: 'f',
        fromId: 'K1',
        branches: [
          { id: 'a', letter: 'A', controlIds: ['A1', 'X'] },
          { id: 'b', letter: 'B', controlIds: ['B1', 'X'] },
          { id: 'c', letter: 'C', controlIds: ['C1', 'X'] },
        ],
      },
    ],
  };
  const controls = Object.fromEntries(
    [ctrl('S', 'start', 0), ctrl('K1', 'control', 100), ctrl('A1', 'control', 200, -100), ctrl('B1', 'control', 200, 0), ctrl('C1', 'control', 200, 100), ctrl('X', 'control', 300), ctrl('K3', 'control', 400), ctrl('F', 'finish', 500)].map((c) => [c.id, c]),
  );
  return { ...emptyProject, controls, courses: [course], activeCourseId: 'r' };
}

describe('rastinumerot', () => {
  it('saman rastin numerot usealla haaralla yhdistetään yhdeksi merkinnäksi (3ABC)', () => {
    const g = courseGeometry(project(), project().courses[0], 1);
    const x = g.numbers.filter((n) => n.controlId === 'X');
    expect(x.map((n) => n.text)).toEqual(['3ABC']);
    expect(g.numbers.find((n) => n.controlId === 'A1')?.text).toBe('2A');
  });

  it('rastikoodi näytetään vain kerran', () => {
    const p = project('code');
    expect(courseGeometry(p, p.courses[0], 1).numbers.filter((n) => n.controlId === 'X').map((n) => n.text)).toEqual(['X']);
  });

  it('numerot voi piilottaa kokonaan', () => {
    const p = project('order', true);
    expect(courseGeometry(p, p.courses[0], 1).numbers).toEqual([]);
  });
});
