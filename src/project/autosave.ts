import type { ProjectFileJson } from './file';

/**
 * Automaattinen tallennus selaimen omaan tietokantaan (IndexedDB). Kartan kuva tallennetaan
 * vain kun kartta vaihtuu; radat ja muu sisältö aina muutoksen jälkeen.
 */
const DB = 'sunsu-ratapiirto';
const STORE = 'autosave';

function open(): Promise<IDBDatabase> {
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
  const db = await open();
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

export interface AutosaveEntry {
  json: ProjectFileJson;
  image: Blob;
}

export async function saveImage(key: string, image: Blob): Promise<void> {
  await tx('readwrite', (s) => {
    s.put(image, 'image');
    s.put(key, 'imageKey');
  });
}

export async function savedImageKey(): Promise<string | undefined> {
  return (await tx<string>('readonly', (s) => s.get('imageKey'))) ?? undefined;
}

export async function saveJson(json: ProjectFileJson): Promise<void> {
  await tx('readwrite', (s) => {
    s.put(json, 'json');
  });
}

export async function loadAutosave(): Promise<AutosaveEntry | null> {
  try {
    const json = await tx<ProjectFileJson>('readonly', (s) => s.get('json'));
    const image = await tx<Blob>('readonly', (s) => s.get('image'));
    return json && image ? { json, image } : null;
  } catch {
    return null;
  }
}

export async function clearAutosave(): Promise<void> {
  await tx('readwrite', (s) => {
    s.clear();
  });
}
