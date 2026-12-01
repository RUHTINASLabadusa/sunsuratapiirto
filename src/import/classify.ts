export type FileRole = 'image' | 'world' | 'json' | 'kmz' | 'pdf' | 'courses' | 'later' | 'unknown';

export interface ClassifiedFile {
  file: File;
  role: FileRole;
  ext: string;
  base: string;
}


export function splitName(name: string): { base: string; ext: string } {
  const i = name.lastIndexOf('.');
  if (i <= 0) return { base: name, ext: '' };
  return { base: name.slice(0, i), ext: name.slice(i + 1).toLowerCase() };
}

export function classify(file: File): ClassifiedFile {
  const { base, ext } = splitName(file.name);
  let role: FileRole = 'unknown';
  if (['jpg', 'jpeg', 'png', 'gif', 'webp'].includes(ext)) role = 'image';
  else if (['pgw', 'jgw', 'pngw', 'jpgw', 'gfw', 'wld', 'tfw'].includes(ext)) role = 'world';
  else if (ext === 'json') role = 'json';
  else if (ext === 'kmz') role = 'kmz';
  else if (ext === 'pdf') role = 'pdf';
  else if (ext === 'ppen' || ext === 'xml') role = 'courses';
  else if (['ocd', 'gpx'].includes(ext)) role = 'later';
  return { file, role, ext, base };
}

/** Yhteinen nimen alkuosa: "kartta_kalibrointi" ja "kartta_kartta" → "kartta_". */
function commonPrefix(a: string, b: string): number {
  let i = 0;
  while (i < a.length && i < b.length && a[i].toLowerCase() === b[i].toLowerCase()) i++;
  return i;
}

/** Valitsee kuvalle parhaiten nimeltään sopivan tiedoston (sama nimi tai pisin yhteinen alku). */
export function bestMatch<T extends { base: string }>(imageBase: string, candidates: T[]): T | undefined {
  if (candidates.length === 0) return undefined;
  const exact = candidates.find((c) => c.base.toLowerCase() === imageBase.toLowerCase());
  if (exact) return exact;
  return [...candidates].sort((x, y) => commonPrefix(imageBase, y.base) - commonPrefix(imageBase, x.base))[0];
}
