import type { Point } from '../geo/affine';
import { pixelToOl } from '../geo/pixel';

/** Ruudun reunaan jätettävä tila esitystilassa (näyttöpikseleinä). */
export const PRESENT_PADDING = 70;

/**
 * Kulma (radiaaneina, OpenLayersin näkymän kierto), jolla rastiväli osoittaa ruudulla suoraan ylös.
 * Rastiväliä kuvaa sen alku- ja loppupisteen välinen suora.
 */
export function legUpRotation(from: Point, to: Point): number {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  if (dx === 0 && dy === 0) return 0;
  // Kuvapikseleissä y kasvaa alaspäin; suunta pohjoisesta myötäpäivään.
  const bearing = Math.atan2(dx, -dy);
  return -bearing;
}

/**
 * Näkymä, jossa pisteet mahtuvat ruudulle: keskipiste (OpenLayers-koordinaatteina),
 * resoluutio ja kierto. Pisteet ovat kuvapikseleinä; margin lisätään joka suuntaan.
 */
export function presentationView(
  points: Point[],
  northUp: boolean,
  size: number[],
  margin: number,
  height: number,
): { center: number[]; resolution: number; rotation: number } | null {
  if (points.length === 0) return null;
  const rotation = northUp || points.length < 2 ? 0 : legUpRotation(points[0], points[points.length - 1]);
  const cos = Math.cos(rotation);
  const sin = Math.sin(rotation);
  // Pisteet näkymän kiertämään koordinaatistoon.
  const rot = points.map((p) => {
    const [x, y] = pixelToOl(p, height);
    return [x * cos + y * sin, -x * sin + y * cos];
  });
  const xs = rot.map((p) => p[0]);
  const ys = rot.map((p) => p[1]);
  const minX = Math.min(...xs) - margin;
  const maxX = Math.max(...xs) + margin;
  const minY = Math.min(...ys) - margin;
  const maxY = Math.max(...ys) + margin;
  const cx = (minX + maxX) / 2;
  const cy = (minY + maxY) / 2;
  const w = Math.max(1, size[0] - 2 * PRESENT_PADDING);
  const h = Math.max(1, size[1] - 2 * PRESENT_PADDING);
  const resolution = Math.max((maxX - minX) / w, (maxY - minY) / h);
  // Keskipiste takaisin kartan koordinaatistoon.
  const center = [cx * cos - cy * sin, cx * sin + cy * cos];
  return { center, resolution, rotation };
}
