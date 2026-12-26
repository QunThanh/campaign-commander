import path from 'node:path';
import { describe, expect, test } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { Bundle } from '../../src/core/packs/types.ts';
import { battleKind, PICTURES, SIDES } from '../../src/render/battle/pictures.ts';
import { readSymbol } from '../../src/render/symbols.ts';

const source = fsSource(path.resolve('packs'));
const FRAMES = { foot: 12, mounted: 12, arrow: 1, engine: 8, shot: 1, wall: 5, ruin: 12 };
const TINTED: readonly string[] = ['foot', 'mounted', 'engine', 'wall', 'ruin'];

describe.each(['melee', 'guns'] as const)('pictures of the game, %s', (kind) => {
  test.each(PICTURES)('%s', async (id) => {
    const catalog = await loadCatalog(source);
    for (const campaign of catalog.packs.campaigns.keys()) {
      const { bundle } = await loadBundle(source, catalog, campaign);
      const svg = await readSymbol(source, bundle?.symbolsDirs ?? [], '', `battle/${kind}`, id);
      if (kind === 'guns' && id === 'arrow') {
        expect(svg).toBeNull();
        continue;
      }
      const [, width, height] = /^<svg [^>]*width="(\d+)" height="(\d+)"/.exec(svg ?? '') ?? [];
      expect([Number(width) / Number(height), Number(height)]).toEqual([FRAMES[id], SIDES[id]]);
      expect(svg?.includes('#CLOTH')).toBe(TINTED.includes(id));
      expect(svg).not.toMatch(/<script|href|NaN|undefined|Infinity/);
      expect(svg?.length).toBeLessThan(300 * 1024);
    }
  });
});

test('an era that is not named fights hand to hand', () => {
  const at = (era: string, style: object) => battleKind({ campaign: { era }, style } as unknown as Bundle);
  expect([at('now', { battleEras: { now: 'guns' } }), at('then', { battleEras: { now: 'guns' } }), at('now', {})]).toEqual(['guns', 'melee', 'melee']);
});
