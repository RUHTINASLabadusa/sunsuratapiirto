import type { Point } from '../geo/affine';
import { courseGraph } from './forks';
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
  const g = courseGraph(p, course);
  const byBranch = new Map<string | null, number>();
  for (const l of g.legs) byBranch.set(l.branchId, (byBranch.get(l.branchId) ?? 0) + legLengthPx(p, course, l.fromId, l.toId));
  // Hajonnoista lasketaan pisin haara.
  let s = byBranch.get(null) ?? 0;
  for (const f of course.forks ?? []) s += Math.max(0, ...f.branches.map((b) => byBranch.get(b.id) ?? 0));
  return s;
}

/** Haaran pituus pikseleinä (haarautumisrastista yhdistymisrastiin). */
export function branchLengthPx(p: ProjectData, course: Course, branchId: string): number {
  return courseGraph(p, course)
    .legs.filter((l) => l.branchId === branchId)
    .reduce((s, l) => s + legLengthPx(p, course, l.fromId, l.toId), 0);
}
