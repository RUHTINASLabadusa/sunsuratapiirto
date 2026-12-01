import { PROJECT_EXT } from './file';

/**
 * Google Drive -kansio: Google Drive for desktop synkronoi koneen kansion (esim. G:\Oma Drive),
 * joten projektit tallennetaan ja avataan suoraan siitä. Kansion kahva muistetaan selaimen
 * tietokannassa, jolloin sitä ei tarvitse valita joka kerta.
 */

/** Chromen tiedostojärjestelmä-API:n osat, joita tarvitaan (ei vielä TypeScriptin oletustyypeissä). */
export interface FileHandleLike {
  kind: 'file';
  name: string;
  getFile(): Promise<File>;
  createWritable(): Promise<{ write(data: Blob): Promise<void>; close(): Promise<void> }>;
}
export interface DirHandleLike {
  kind: 'directory';
  name: string;
  values(): AsyncIterable<FileHandleLike | DirHandleLike>;
  resolve(h: FileHandleLike): Promise<string[] | null>;
  queryPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(o: { mode: 'readwrite' }): Promise<PermissionState>;
}

const DB = 'sunsu-drive';
const STORE = 'handles';
const KEY = 'driveFolder';

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB ei ole käytettävissä'));
      return;
    }
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T | undefined> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const t = db.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => {
      db.close();
      resolve(req ? req.result : undefined);
    };
    t.onerror = () => {
      db.close();
      reject(t.error);
    };
  });
}

export async function loadDriveFolder(): Promise<DirHandleLike | null> {
  try {
    return (await tx<DirHandleLike>('readonly', (s) => s.get(KEY))) ?? null;
  } catch {
    return null;
  }
}

export async function storeDriveFolder(h: DirHandleLike | null): Promise<void> {
  await tx('readwrite', (s) => {
    if (h) s.put(h, KEY);
    else s.delete(KEY);
  });
}

/** Lukuoikeus kansioon. request=true kysyy luvan (vaatii käyttäjän klikkauksen). */
export async function hasPermission(h: DirHandleLike, request: boolean): Promise<boolean> {
  const o = { mode: 'readwrite' as const };
  if (!h.queryPermission) return true;
  if ((await h.queryPermission(o)) === 'granted') return true;
  return request && !!h.requestPermission && (await h.requestPermission(o)) === 'granted';
}

export interface DriveProject {
  /** Polku Drive-kansiosta, esim. "Kisat/Jukola.sunsu". */
  path: string;
  name: string;
  modified: number;
  size: number;
  handle: FileHandleLike;
}

/** Projektit Drive-kansiosta ja sen alikansioista (enintään depth tasoa syvältä), uusin ensin. */
export async function listDriveProjects(root: DirHandleLike, depth = 2, limit = 300): Promise<DriveProject[]> {
  const out: DriveProject[] = [];
  const walk = async (dir: DirHandleLike, prefix: string, level: number) => {
    for await (const entry of dir.values()) {
      if (out.length >= limit) return;
      if (entry.kind === 'file') {
        if (!entry.name.toLowerCase().endsWith(PROJECT_EXT)) continue;
        const f = await entry.getFile();
        out.push({ path: prefix + entry.name, name: entry.name.slice(0, -PROJECT_EXT.length), modified: f.lastModified, size: f.size, handle: entry });
      } else if (level < depth && !entry.name.startsWith('.')) {
        await walk(entry, `${prefix}${entry.name}/`, level + 1);
      }
    }
  };
  await walk(root, '', 0);
  return out.sort((a, b) => b.modified - a.modified);
}

/** Onko tiedosto Drive-kansiossa (tai sen alikansiossa)? */
export async function isInFolder(root: DirHandleLike | null, h: FileHandleLike | null): Promise<boolean> {
  if (!root || !h) return false;
  try {
    return (await root.resolve(h)) !== null;
  } catch {
    return false;
  }
}
