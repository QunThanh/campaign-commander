import path from 'node:path';
import { describe, expect, test, vi } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { Bundle } from '../../src/core/packs/types.ts';
import { readTownPicture, townLook, TownPictures } from '../../src/render/town/pictures.ts';
import { memorySource } from '../helpers/tinyPacks.ts';

describe('which drawing a town gets', () => {
  const source = memorySource({ 'top/town/old/b.svg': 'top old b', 'base/town/old/a.svg': 'old a', 'base/town/old/b.svg': 'old b', 'base/town/modern/b.svg': 'modern b', 'base/town/modern/c.svg': 'modern c' });
  const dirs = ['top', 'base'];

  test('modern towns fall back on old drawings, one by one', async () => {
    expect(await readTownPicture(source, dirs, 'modern', 'b')).toBe('modern b');
    expect(await readTownPicture(source, dirs, 'modern', 'a')).toBe('old a');
  });

  test('old towns never take a modern one', async () => {
    expect(await readTownPicture(source, dirs, 'old', 'b')).toBe('top old b');
    expect(await readTownPicture(source, dirs, 'old', 'c')).toBeNull();
  });

  test('without any drawing nothing is drawn, and nothing breaks', async () => {
    const onReady = vi.fn();
    const pictures = new TownPictures(source, dirs, 'old', onReady);
    const drawImage = vi.fn();
    const context = { drawImage } as unknown as CanvasRenderingContext2D;
    expect(pictures.draw(context, 'nothing', 1)).toBe(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(pictures.draw(context, 'nothing', 1)).toBe(false);
    expect(drawImage).not.toHaveBeenCalled();
    expect(onReady).not.toHaveBeenCalled();
  });

  test('an era that is not named has old towns', () => {
    const at = (era: string, style: object) => townLook({ campaign: { era }, style } as unknown as Bundle);
    expect([at('now', { townEras: { now: 'modern' } }), at('then', { townEras: { now: 'modern' } }), at('now', {})]).toEqual(['modern', 'old', 'old']);
  });
});

test('the packs of the game have a drawing of everything that can be built', async () => {
  const source = fsSource(path.resolve('packs'));
  const catalog = await loadCatalog(source);
  for (const campaign of catalog.packs.campaigns.keys()) {
    const { bundle } = await loadBundle(source, catalog, campaign);
    if (!bundle) throw new Error(campaign);
    const { balance, symbolsDirs, style } = bundle;
    expect(style.townEras).toEqual({ 'can-dai': 'modern' });
    // Walls and moats are drawn by the code.
    const byCode = [balance.buildings.wall, balance.buildings.moat];
    const ids = [...Object.keys(balance.construction).filter((id) => !byCode.includes(id)), 'tree', 'lawn', 'house-0', 'house-6'];
    for (const look of ['old', 'modern']) for (const id of ids) {
      const svg = (await Promise.all(symbolsDirs.map((dir) => source.readText(`${dir}/town/${look}/${id}.svg`)))).find((one) => one !== null);
      const [, width, height] = /^<svg [^>]*width="(\d+)" height="(\d+)"/.exec(svg ?? '') ?? [];
      expect(Number(width), `${look}/${id}`).toBeGreaterThan(0);
      expect(width).toBe(height);
      expect(svg).not.toMatch(/<script|href|NaN|undefined|Infinity/);
    }
  }
});
