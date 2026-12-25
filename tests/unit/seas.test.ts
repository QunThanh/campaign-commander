import path from 'node:path';
import { beforeAll, expect, test } from 'vitest';
import { fsSource } from '../../electron/packFiles.ts';
import { loadBundle } from '../../src/core/packs/bundle.ts';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import type { Bundle, Tile } from '../../src/core/packs/types.ts';
import { importMockup } from '../helpers/imported.ts';
import { SU_CHEP } from '../helpers/realWorld.ts';

const STEP = 0.5;
/** Fewer pairs of touching points than this are a corner, not a coast. */
const TOUCH = 20;
let bundle: Bundle;
let shipped: Bundle;

beforeAll(async () => {
  const load = async (folder: string) => {
    const source = fsSource(folder);
    return (await loadBundle(source, await loadCatalog(source), SU_CHEP)).bundle as Bundle;
  };
  [bundle, shipped] = await Promise.all([load(importMockup()), load(path.resolve('packs'))]);
});

function codeAt(layer: Tile['layer'], x: number, y: number): number {
  for (const { tile, data } of bundle.rasters) {
    if (tile.layer !== layer) continue;
    const [col, row] = [Math.floor(((x - tile.x) / tile.w) * tile.cols), Math.floor(((y - tile.y) / tile.h) * tile.rows)];
    if (col >= 0 && row >= 0 && col < tile.cols && row < tile.rows) return data[row * tile.cols + col] ?? 0;
  }
  return 0;
}

test('eight zones of about five provinces each', () => {
  const { seas, provinces } = bundle.map;
  expect(seas.map(({ name }) => name)).toEqual(['Đông bắc vịnh', 'Bắc vịnh', 'Tây bắc vịnh', 'Tây vịnh', 'Tây nam vịnh', 'Giữa vịnh', 'Đông vịnh', 'Đông nam vịnh']);
  const cells = (layer: Tile['layer']) => {
    const count = new Map<number, number>();
    for (const { tile, data } of bundle.rasters) if (tile.layer === layer) data.forEach((code) => count.set(code, (count.get(code) ?? 0) + (tile.w * tile.h) / (tile.cols * tile.rows)));
    return count;
  };
  const [land, sea] = [cells('provinces'), cells('seas')];
  const mean = provinces.reduce((sum, { px }) => sum + (land.get(px) ?? 0), 0) / provinces.length;
  for (const { id, px } of seas) {
    const size = (sea.get(px) ?? 0) / mean;
    expect([id, size > 4.4 && size < 6.1]).toEqual([id, true]);
  }
});

test('the zones touch what the map says they touch, and nothing else', () => {
  const { map, rasters } = bundle;
  const tile = rasters.find((one) => one.tile.layer === 'seas')!.tile;
  const names = new Map([...map.provinces, ...map.seas].map(({ px, id }) => [px, id]));
  const place = (x: number, y: number) => codeAt('seas', x, y) || codeAt('provinces', x, y);
  const pairs = new Map<string, number>();
  const zones = new Set(map.seas.map(({ px }) => px));
  for (let y = tile.y + STEP / 2; y < tile.y + tile.h; y += STEP) {
    for (let x = tile.x + STEP / 2; x < tile.x + tile.w; x += STEP) {
      const here = place(x, y);
      for (const next of [place(x + STEP, y), place(x, y + STEP)]) {
        if (!here || !next || here === next || !(zones.has(here) || zones.has(next))) continue;
        const key = [names.get(here), names.get(next)].sort().join(' ');
        pairs.set(key, (pairs.get(key) ?? 0) + 1);
      }
    }
  }
  const touching = [...pairs].filter(([, count]) => count >= TOUCH).map(([key]) => key).sort();
  expect(touching).toEqual(map.seaLinks.map(({ a, b }) => [a, b].sort().join(' ')).sort());
  expect(map.seaLinks).toHaveLength(29);
});

test('every zone holds its own centre and never covers land', () => {
  for (const { px, x, y } of bundle.map.seas) expect(codeAt('seas', x, y)).toBe(px);
  const { tile, data } = bundle.rasters.find((one) => one.tile.layer === 'seas')!;
  const onLand = data.reduce((sum, code, i) => {
    if (code === 0) return sum;
    const x = tile.x + (((i % tile.cols) + 0.5) / tile.cols) * tile.w;
    const y = tile.y + ((Math.floor(i / tile.cols) + 0.5) / tile.rows) * tile.h;
    return codeAt('provinces', x, y) || codeAt('base', x, y) ? sum + 1 : sum;
  }, 0);
  expect(onLand).toBe(0);
});

test('zones that touch have a border to draw, coasts have none', () => {
  const zones = new Set(bundle.map.seas.map(({ id }) => id));
  for (const { a, b, border } of bundle.map.seaLinks) expect([a, b, border.length]).toEqual([a, b, zones.has(a) && zones.has(b) ? 2 : 0]);
});

test('packs/ has the same sea', () => {
  expect([shipped.map.seas, shipped.map.seaLinks]).toEqual([bundle.map.seas, bundle.map.seaLinks]);
  expect(shipped.map).toEqual(bundle.map);
});
