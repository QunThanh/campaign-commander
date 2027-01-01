import { cp, mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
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

/** The imported packs, with the stories of the game added to its first campaign. */
export async function storyPacks(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'campaign-stories-'));
  await cp(process.env.IMPORTED_PACKS ?? '', root, { recursive: true });
  await cp(path.resolve('packs/stories'), path.join(root, 'stories'), { recursive: true });
  const file = path.join(root, 'campaigns/loan-12-su-quan-su-chep/campaign.json');
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), stories: 'muoi-hai-su-quan' }));
  return root;
}

/** The same, with everything the game itself has in its symbols: pictures and sounds too. */
export async function livelyPacks(): Promise<string> {
  const root = await storyPacks();
  await cp(path.resolve('packs/symbols'), path.join(root, 'symbols'), { recursive: true });
  return root;
}

/** Everything it takes to found a country, with the year of history and the hints that the real campaign has. */
export async function foundingPacks(): Promise<string> {
  const root = await livelyPacks();
  const name = 'campaigns/loan-12-su-quan-su-chep/campaign.json';
  const { unification, starts } = JSON.parse(await readFile(path.resolve('packs', name), 'utf8'));
  const file = path.join(root, name);
  await writeFile(file, JSON.stringify({ ...JSON.parse(await readFile(file, 'utf8')), unification, starts }));
  return root;
}

/** A copy of the packs as the game has them now: the towns and mountains of the close level are only there. */
export async function livePacks(): Promise<string> {
  const root = await mkdtemp(path.join(os.tmpdir(), 'campaign-live-'));
  await cp(path.resolve('packs'), root, { recursive: true });
  return root;
}
