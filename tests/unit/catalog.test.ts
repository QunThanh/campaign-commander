import { expect, test } from 'vitest';
import { loadCatalog } from '../../src/core/packs/catalog.ts';
import { editJson, memorySource, tinyPacks, type Files } from '../helpers/tinyPacks.ts';

const load = (files: Files) => loadCatalog(memorySource(files));

test('lists every pack by type', async () => {
  const catalog = await load(tinyPacks());
  expect([...catalog.packs.campaigns.keys()]).toEqual(['thu']);
  expect([...catalog.packs.rules.keys()].sort()).toEqual(['co-ban', 'ke-thua']);
  expect(catalog.issues).toEqual([]);
});

test('duplicate id names both folders and keeps neither', async () => {
  const files = tinyPacks();
  files['maps/ban-sao/pack.json'] = files['maps/ti-hon/pack.json']!;
  const catalog = await load(files);
  expect(catalog.issues).toHaveLength(1);
  expect(catalog.issues[0]?.level).toBe('error');
  expect(catalog.issues[0]?.message).toContain('maps/ti-hon');
  expect(catalog.issues[0]?.message).toContain('maps/ban-sao');
  expect(catalog.packs.maps.has('ti-hon')).toBe(false);
});

test('broken json is reported and other packs survive', async () => {
  const catalog = await load({ ...tinyPacks(), 'symbols/kieu-hai/pack.json': '{ id:' });
  expect(catalog.issues.map((issue) => issue.file)).toEqual(['packs/symbols/kieu-hai/pack.json']);
  expect(catalog.packs.campaigns.has('thu')).toBe(true);
});

test('a byte order mark added by a text editor is accepted', async () => {
  const files = tinyPacks();
  files['maps/ti-hon/pack.json'] = `\uFEFF${files['maps/ti-hon/pack.json']}`;
  expect((await load(files)).issues).toEqual([]);
});

test.each([
  ['id', (p: any) => (p.id = 'Bắc Bộ')],
  ['format', (p: any) => (p.format = 2)],
  ['type', (p: any) => (p.type = 'rules')],
  ['name', (p: any) => delete p.name],
])('rejects a manifest with a bad %s', async (path, change) => {
  const catalog = await load(editJson(tinyPacks(), 'maps/ti-hon/pack.json', change));
  expect(catalog.issues).toMatchObject([{ level: 'error', path, file: 'packs/maps/ti-hon/pack.json' }]);
  expect(catalog.packs.maps.size).toBe(0);
});

test('a folder without pack.json is an error, stray files are ignored', async () => {
  const catalog = await load({ ...tinyPacks(), 'maps/.DS_Store': 'x', 'maps/moi/map.json': '{}' });
  expect(catalog.issues.map((issue) => issue.file)).toEqual(['packs/maps/moi/pack.json']);
});

test('a folder with a dot in its name is still a pack', async () => {
  const files = tinyPacks();
  files['maps/ban-1.0/pack.json'] = JSON.stringify({ id: 'ban-moi', type: 'maps', name: 'Bản mới', format: 1 });
  files['maps/README.md'] = 'ghi chú';
  const catalog = await load(files);
  expect(catalog.issues).toEqual([]);
  expect(catalog.packs.maps.get('ban-moi')?.dir).toBe('maps/ban-1.0');
});

test('campaigns are sorted by order', async () => {
  const files = tinyPacks();
  files['campaigns/dau/pack.json'] = JSON.stringify({ id: 'dau', type: 'campaigns', name: 'Z', format: 1, order: 0 });
  expect([...(await load(files)).packs.campaigns.keys()]).toEqual(['dau', 'thu']);
});
