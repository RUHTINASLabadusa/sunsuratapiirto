import type { Point } from '../geo/affine';
import { metersPerPixel, pixelToLonLat } from '../geo/georef';
import { pxPerMapMm, type PlacementMap } from '../import/courses';
import { courseVariations, MAX_VARIATIONS } from '../model/forks';
import { legLengthPx } from '../model/length';
import type { Control, ProjectData } from '../model/project';

/**
 * Ratojen vienti IOF XML 3.0 -muotoon (CourseData), jota esim. Livelox, OCAD ja Purple Pen lukevat.
 * Hajonnallinen rata viedään variaatioina (jokainen haarayhdistelmä omana ratanaan), koska IOF XML:ssä
 * ei ole hajontoja. Sijainnit kartan millimetreinä (origo vasen alakulma, y ylös) ja kohdistetulla
 * kartalla myös maantieteellisinä koordinaatteina.
 */

export { courseVariations, MAX_VARIATIONS, type Variation } from '../model/forks';

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const fx = (n: number, d: number) => (Math.round(n * 10 ** d) / 10 ** d).toString();

const TYPE: Record<Exclude<Control['kind'], 'mapissue'>, string> = { start: 'Start', control: 'Control', finish: 'Finish' };

export interface IofExport {
  xml: string;
  courses: number;
  controls: number;
  /** Montako hajontavariaatiota jäi pois enimmäismäärän takia. */
  truncated: boolean;
}

export function exportIofXml(p: ProjectData, map: PlacementMap, title: string, now = new Date()): IofExport {
  const k = pxPerMapMm(map, p.mapScale);
  const mm = (pt: Point): Point => [pt[0] / k, (map.height - pt[1]) / k];
  // Pituudet: kohdistuksesta tai PDF-kartalla mittakaavasta.
  const mpp = map.georef ? metersPerPixel(map.georef, map.width, map.height) : map.pdf ? p.mapScale / 1000 / k : null;

  // Rastien tunnisteet: rastikoodi, samalle koodille eri rasteissa juokseva lisäys.
  const idOf = new Map<string, string>();
  const used = new Set<string>();
  // IOF XML 3.0:ssa ei ole lähtöpaikkaa eikä alkuviitoitusta, joten ne jäävät pois.
  const controls = Object.values(p.controls).filter((c): c is Control & { kind: keyof typeof TYPE } => c.kind !== 'mapissue');
  for (const c of controls) {
    let id = c.code || (c.kind === 'start' ? 'S1' : c.kind === 'finish' ? 'F1' : '31');
    for (let n = 2; used.has(id); n++) id = `${c.code}-${n}`;
    used.add(id);
    idOf.set(c.id, id);
  }

  const lines: string[] = [];
  lines.push('<?xml version="1.0" encoding="UTF-8"?>');
  lines.push(
    `<CourseData xmlns="http://www.orienteering.org/datastandard/3.0" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" iofVersion="3.0" createTime="${now.toISOString()}" creator="SunSu Ratapiirto">`,
  );
  lines.push(`  <Event><Name>${esc(title)}</Name></Event>`);
  lines.push('  <RaceCourseData>');
  lines.push(`    <Map><Scale>${Math.round(p.mapScale)}</Scale>`);
  lines.push(`      <MapPositionTopLeft x="0" y="${fx(map.height / k, 2)}" unit="mm" />`);
  lines.push(`      <MapPositionBottomRight x="${fx(map.width / k, 2)}" y="0" unit="mm" />`);
  lines.push('    </Map>');
  for (const c of controls) {
    const [x, y] = mm(c.pos);
    const attrs = c.kind === 'control' ? '' : ` type="${TYPE[c.kind]}"`;
    let pos = '';
    if (map.georef) {
      const [lng, lat] = pixelToLonLat(map.georef, c.pos);
      pos = `<Position lng="${fx(lng, 7)}" lat="${fx(lat, 7)}" />`;
    }
    lines.push(`    <Control${attrs}><Id>${esc(idOf.get(c.id)!)}</Id>${pos}<MapPosition x="${fx(x, 2)}" y="${fx(y, 2)}" unit="mm" /></Control>`);
  }

  let count = 0;
  let truncated = false;
  for (const course of p.courses) {
    const vars = courseVariations(course);
    if (vars.length >= MAX_VARIATIONS) truncated = true;
    for (const v of vars) {
      const ids = v.controlIds.filter((id) => p.controls[id] && p.controls[id].kind !== 'mapissue');
      if (ids.length === 0) continue;
      count++;
      const legs = ids.map((id, i) => (i === 0 ? 0 : legLengthPx(p, course, ids[i - 1], id)));
      const total = legs.reduce((a, b) => a + b, 0);
      lines.push('    <Course>');
      lines.push(`      <Name>${esc(v.name)}</Name>`);
      if (mpp) lines.push(`      <Length>${Math.round(total * mpp)}</Length>`);
      ids.forEach((id, i) => {
        const c = p.controls[id] as Control & { kind: keyof typeof TYPE };
        const len = i > 0 && mpp ? `<LegLength>${Math.round(legs[i] * mpp)}</LegLength>` : '';
        lines.push(`      <CourseControl type="${TYPE[c.kind]}"><Control>${esc(idOf.get(id)!)}</Control>${len}</CourseControl>`);
      });
      lines.push('    </Course>');
    }
  }
  lines.push('  </RaceCourseData>');
  lines.push('</CourseData>');
  return { xml: lines.join('\n') + '\n', courses: count, controls: controls.length, truncated };
}
