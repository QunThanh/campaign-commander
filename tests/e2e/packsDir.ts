import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import type { Files } from '../helpers/tinyPacks.ts';

/** Writes packs to a temporary folder and returns its path, for PACKS_DIR. */
export async function writePacks(files: Files): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'campaign-packs-'));
  for (const [name, content] of Object.entries(files)) {
    const file = path.join(root, name);
    await mkdir(path.dirname(file), { recursive: true });
    await writeFile(file, content);
  }
  return root;
}
