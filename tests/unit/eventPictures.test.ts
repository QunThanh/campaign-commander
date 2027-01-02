import path from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { Bundle } from '../../src/core/packs/types.ts';
import { readSymbol } from '../../src/render/symbols.ts';
import { SCENES, type SceneId } from '../../src/ui/stops.ts';

// The pictures of the events that are shipped with the game. The packs of the other tests have none, which is no problem either.
const source = fsSource(path.resolve('packs'));
let bundles: Bundle[] = [];
beforeAll(async () => {
  const catalog = await loadCatalog(source);
  const loaded = await Promise.all([...catalog.packs.campaigns.keys()].map((id) => loadBundle(source, catalog, id)));
  bundles = loaded.flatMap(({ bundle }) => bundle ?? []);
});

/** Still to be drawn. A pop-up without a picture says all the same. */
const UNDRAWN: readonly SceneId[] = ['parley', 'renew', 'pledge', 'called'];

test('those without a picture are exactly the ones still to be drawn', async () => {
  for (const { symbolsDirs, campaign } of bundles) {
    const pictures = await Promise.all(SCENES.map((scene) => readSymbol(source, symbolsDirs, campaign.era, 'events', scene)));
    expect(SCENES.filter((_, i) => !pictures[i])).toEqual(UNDRAWN);
  }
});

test.each(SCENES.filter((scene) => !UNDRAWN.includes(scene)))('every campaign has a picture of "%s" in the colours of the countries', async (scene) => {
  expect(bundles.length).toBeGreaterThan(0);
  for (const { symbolsDirs, campaign } of bundles) {
    const svg = await readSymbol(source, symbolsDirs, campaign.era, 'events', scene) ?? '';
    expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" viewBox="[-\d. ]+"/);
    // Unrest among the own people has no flag at all, and a declaration of war only that of the other side.
    if (scene !== 'riot' && scene !== 'tyranny') expect(svg).toMatch(/#CLOTH|#FIELD/);
    expect(svg.replace('http://www.w3.org/2000/svg', '')).not.toMatch(/<script|<animate|http|href|NaN|undefined/);
    expect(svg.length).toBeLessThan(40 * 1024);
  }
});
