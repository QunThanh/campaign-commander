import path from 'node:path';
import { expect, test } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import { SOUNDS } from '../../src/ui/soundOf.ts';

const source = fsSource(path.resolve('packs'));

test('every campaign has every sound, with a note where it comes from', async () => {
  const catalog = await loadCatalog(source);
  expect(catalog.packs.campaigns.size).toBeGreaterThan(0);
  for (const id of catalog.packs.campaigns.keys()) {
    const { bundle } = await loadBundle(source, catalog, id);
    for (const sound of SOUNDS) {
      const dirs = bundle?.symbolsDirs ?? [];
      const found = (await Promise.all(dirs.map(async (dir) => ({ dir, bytes: await source.readBytes(`${dir}/sounds/${sound}.mp3`) })))).find(({ bytes }) => bytes);
      const bytes = found?.bytes ?? new Uint8Array();
      const isMp3 = bytes[0] === 0xff || String.fromCharCode(...bytes.slice(0, 3)) === 'ID3';
      expect([sound, isMp3, bytes.length < 2.5 * 1024 * 1024]).toEqual([sound, true, true]);
      expect(await source.readText(`${found?.dir}/sounds/NGUON.md`)).toContain(`\`${sound}.mp3\``);
    }
  }
});
