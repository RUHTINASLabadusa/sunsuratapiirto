import type { Point } from '../geo/affine';
import { legKey, type Course, type ProjectData } from './project';

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Rastivälin pituus pikseleinä kulmapisteiden kautta. */
export function legLengthPx(p: ProjectData, course: Course, fromId: string, toId: string): number {
  const a = p.controls[fromId];
  const b = p.controls[toId];
  if (!a || !b) return 0;
  const path = [a.pos, ...(course.legs[legKey(fromId, toId)]?.bends ?? []), b.pos];
  let s = 0;
  for (let i = 0; i < path.length - 1; i++) s += dist(path[i], path[i + 1]);
  return s;
}

/** Radan pituus pikseleinä (lähdöstä maaliin rastien kautta, IOF:n tapaan linnuntietä ja kulmapisteiden kautta). */
export function courseLengthPx(p: ProjectData, course: Course): number {
  let s = 0;
  for (let i = 0; i < course.controlIds.length - 1; i++) s += legLengthPx(p, course, course.controlIds[i], course.controlIds[i + 1]);
  return s;
}
