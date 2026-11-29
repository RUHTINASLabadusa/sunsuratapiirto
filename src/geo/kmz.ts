import JSZip from 'jszip';
import { fitAffine, type Affine, type Point } from './affine';

export interface KmzContent {
  image: Blob;
  imageName: string;
  /** LatLonBox muunnetaan affiiniksi, kun kuvan koko tiedetään. */
  toAffine: (width: number, height: number) => Affine | null;
}

interface LatLonBox {
  north: number;
  south: number;
  east: number;
  west: number;
  rotation: number;
}

function readBox(kml: string): LatLonBox | null {
  const get = (tag: string) => {
    const m = kml.match(new RegExp(`<${tag}>\\s*([-0-9.eE+]+)\\s*</${tag}>`));
    return m ? Number(m[1]) : null;
  };
  const north = get('north'), south = get('south'), east = get('east'), west = get('west');
  if (north === null || south === null || east === null || west === null) return null;
  return { north, south, east, west, rotation: get('rotation') ?? 0 };
}

/** LatLonBoxin kulmat kierrettyinä (KML: kierto vastapäivään asteina keskipisteen ympäri). */
export function latLonBoxCorners(b: LatLonBox): { tl: Point; tr: Point; br: Point; bl: Point } {
  const cx = (b.east + b.west) / 2;
  const cy = (b.north + b.south) / 2;
  const k = Math.cos((cy * Math.PI) / 180); // pituusasteet metreiksi suhteessa leveysasteisiin
  const r = (b.rotation * Math.PI) / 180;
  const rot = ([x, y]: Point): Point => {
    const dx = (x - cx) * k;
    const dy = y - cy;
    return [cx + (dx * Math.cos(r) - dy * Math.sin(r)) / k, cy + dx * Math.sin(r) + dy * Math.cos(r)];
  };
  return {
    tl: rot([b.west, b.north]),
    tr: rot([b.east, b.north]),
    br: rot([b.east, b.south]),
    bl: rot([b.west, b.south]),
  };
}

type Corners = { tl: Point; tr: Point; br: Point; bl: Point };

/** gx:LatLonQuad: neljä kulmaa järjestyksessä vasen ala, oikea ala, oikea ylä, vasen ylä. */
export function readLatLonQuad(kml: string): Corners | null {
  const m = kml.match(/<gx:LatLonQuad>[\s\S]*?<coordinates>([\s\S]*?)<\/coordinates>/);
  if (!m) return null;
  const pts = m[1]
    .trim()
    .split(/\s+/)
    .map((t) => t.split(',').slice(0, 2).map(Number) as Point);
  if (pts.length !== 4 || pts.some((p) => p.some((n) => !Number.isFinite(n)))) return null;
  return { bl: pts[0], br: pts[1], tr: pts[2], tl: pts[3] };
}

export async function readKmz(file: Blob): Promise<KmzContent | null> {
  const zip = await JSZip.loadAsync(file);
  const kmlFile = Object.values(zip.files).find((f) => f.name.toLowerCase().endsWith('.kml'));
  if (!kmlFile) return null;
  const kml = await kmlFile.async('string');
  const box = readBox(kml);
  const quad = readLatLonQuad(kml);
  // Ensimmäinen href voi olla luettelokuvake, joten kuva haetaan GroundOverlayn Icon-elementistä.
  const href = kml.match(/<GroundOverlay[\s\S]*?<Icon>[\s\S]*?<href>\s*([^<]+?)\s*<\/href>/)?.[1];
  const imgEntry =
    (href && zip.file(href)) ||
    Object.values(zip.files).find((f) => /\.(jpe?g|png|gif|webp)$/i.test(f.name));
  if ((!box && !quad) || !imgEntry) return null;
  const image = await imgEntry.async('blob');
  const corners: Corners = quad ?? latLonBoxCorners(box!);
  return {
    image,
    imageName: imgEntry.name.split('/').pop() ?? imgEntry.name,
    toAffine: (w, h) =>
      fitAffine([
        { pixel: [0, 0], world: corners.tl },
        { pixel: [w, 0], world: corners.tr },
        { pixel: [w, h], world: corners.br },
        { pixel: [0, h], world: corners.bl },
      ]),
  };
}
