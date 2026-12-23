import path from 'node:path';
import { expect, test } from 'vitest';
import { fsSource, resolveInside } from '../../electron/packFiles.ts';

const root = path.resolve('/game/packs');

test('resolves a path inside the packs folder', () => {
  expect(resolveInside(root, 'maps/bac-bo/map.json')).toBe(path.join(root, 'maps', 'bac-bo', 'map.json'));
  expect(resolveInside(root, '')).toBe(root);
});

test.each(['../x', '/etc/hosts', 'maps/../../x', 'C:\\x', 'maps\\..\\..\\x', 'C:/x', '../packs-other/x', 'a\0b'])('refuses %j', (rel) => {
  expect(resolveInside(root, rel)).toBeNull();
});

test('missing files and folders are empty, not errors', async () => {
  const source = fsSource(path.join(import.meta.dirname, 'khong-co'));
  expect(await source.list('maps')).toEqual([]);
  expect(await source.readText('maps/x.json')).toBeNull();
  expect(await source.readBytes('../../package.json')).toBeNull();
});
