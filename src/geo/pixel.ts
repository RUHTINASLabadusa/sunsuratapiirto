import type { Point } from './affine';

/**
 * OpenLayersin karttakoordinaatit kasvavat ylöspäin, karttakuvan pikselit alaspäin.
 * Kuva on sijoitettu alueelle [0, 0, leveys, korkeus].
 */
export const olToPixel = ([x, y]: number[], height: number): Point => [x, height - y];
export const pixelToOl = ([x, y]: Point, height: number): Point => [x, height - y];
