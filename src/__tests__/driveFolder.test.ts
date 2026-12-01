import { describe, expect, it } from 'vitest';
import { isInFolder, listDriveProjects, type DirHandleLike, type FileHandleLike } from '../project/driveFolder';

const file = (name: string, modified: number): FileHandleLike => ({
  kind: 'file',
  name,
  getFile: async () => new File(['x'], name, { lastModified: modified }),
  createWritable: async () => ({ write: async () => undefined, close: async () => undefined }),
});

function dir(name: string, entries: (FileHandleLike | DirHandleLike)[]): DirHandleLike {
  return {
    kind: 'directory',
    name,
    async *values() {
      yield* entries;
    },
    async resolve(h) {
      for (const e of entries) {
        if (e === h) return [e.name];
        if (e.kind === 'directory') {
          const r = await e.resolve(h);
          if (r) return [e.name, ...r];
        }
      }
      return null;
    },
  };
}

describe('Google Drive -kansio', () => {
  const jukola = file('Jukola.sunsu', 3000);
  const deep = file('Syvä.sunsu', 4000);
  const root = dir('SunSu', [
    file('Harjoitus.sunsu', 1000),
    file('kartta.png', 5000),
    dir('Kisat', [jukola, dir('2025', [file('Vanha.sunsu', 2000), dir('arkisto', [deep])])]),
    dir('.tmp', [file('Piilo.sunsu', 6000)]),
  ]);

  it('listaa projektit alikansioineen uusin ensin', async () => {
    const list = await listDriveProjects(root);
    expect(list.map((p) => p.path)).toEqual(['Kisat/Jukola.sunsu', 'Kisat/2025/Vanha.sunsu', 'Harjoitus.sunsu']);
    expect(list[0].name).toBe('Jukola');
  });

  it('tunnistaa, onko tiedosto Drive-kansiossa', async () => {
    expect(await isInFolder(root, jukola)).toBe(true);
    expect(await isInFolder(root, file('Muu.sunsu', 0))).toBe(false);
    expect(await isInFolder(null, jukola)).toBe(false);
  });
});
