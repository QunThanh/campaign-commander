import { mkdir, open, readFile, rename, rm } from 'node:fs/promises';
import path from 'node:path';

/** One saved game per campaign. */
export interface SaveStore {
  /** The text of a saved game, or null when there is none. Rejects when there is one that cannot be read. */
  read(id: string): Promise<string | null>;
  /** Whether the game is safely on disk. */
  write(id: string, text: string): Promise<boolean>;
}

const isMissing = (cause: unknown): boolean => ['ENOENT', 'ENOTDIR'].includes((cause as NodeJS.ErrnoException | null)?.code ?? '');
const isId = (id: string): boolean => /^[a-z0-9-]+$/.test(id);

export function saveStore(dir: string): SaveStore {
  const fileOf = (id: string) => path.join(dir, `${id}.json`);
  return {
    async read(id) {
      if (!isId(id)) return null;
      try {
        return await readFile(fileOf(id), 'utf8');
      } catch (cause) {
        if (isMissing(cause)) return null;
        throw cause;
      }
    },

    async write(id, text) {
      if (!isId(id)) return false;
      const draft = `${fileOf(id)}.tmp`;
      try {
        await mkdir(dir, { recursive: true });
        const file = await open(draft, 'w');
        try {
          await file.writeFile(text, 'utf8');
          // The new name must never point at a file that is only half on disk.
          await file.sync();
        } finally {
          await file.close();
        }
        await rename(draft, fileOf(id));
        return true;
      } catch {
        await rm(draft, { force: true }).catch(() => {});
        return false;
      }
    },
  };
}
