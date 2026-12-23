import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, test } from 'vitest';
import { saveStore } from '../../electron/saves.ts';

const folder = () => path.join(mkdtempSync(path.join(os.tmpdir(), 'campaign-saves-')), 'saves');

test('a game is written and read back by campaign', async () => {
  const store = saveStore(folder());
  expect(await store.read('ban-mot')).toBeNull();
  expect(await store.write('ban-mot', 'lượt 1')).toBe(true);
  expect(await store.write('ban-mot', 'lượt 2')).toBe(true);
  expect(await store.write('ban-hai', 'khác')).toBe(true);
  expect([await store.read('ban-mot'), await store.read('ban-hai')]).toEqual(['lượt 2', 'khác']);
});

test.each(['', '..', '../ngoai', 'a/b', 'a\\b', 'A', 'a.json', '/etc/hosts', 'a\0'])('the id %j is refused and leaves no file', async (id) => {
  const dir = folder();
  const store = saveStore(dir);
  expect([await store.write(id, 'x'), await store.read(id)]).toEqual([false, null]);
  expect(existsSync(dir)).toBe(false);
});

test('when the new file cannot take its place, the old one stays and nothing is left behind', async () => {
  const dir = folder();
  // A folder in the place of the file cannot be replaced by a file.
  mkdirSync(path.join(dir, 'ban-mot.json'), { recursive: true });
  writeFileSync(path.join(dir, 'ban-mot.json', 'old'), 'old');
  expect(await saveStore(dir).write('ban-mot', 'new')).toBe(false);
  expect(readdirSync(dir)).toEqual(['ban-mot.json']);
  expect(readFileSync(path.join(dir, 'ban-mot.json', 'old'), 'utf8')).toBe('old');
});

test('a write that was cut off does not touch the last good save', async () => {
  const dir = folder();
  const store = saveStore(dir);
  await store.write('ban-mot', 'good');
  for (const name of readdirSync(dir)) writeFileSync(path.join(dir, `${name}.tmp`), 'half');
  expect(await store.read('ban-mot')).toBe('good');
  expect(await store.write('ban-mot', 'better')).toBe(true);
  expect([await store.read('ban-mot'), readdirSync(dir)]).toEqual(['better', ['ban-mot.json']]);
});

test('a file that cannot be read is not the same as no saved game', async () => {
  const dir = folder();
  mkdirSync(path.join(dir, 'ban-mot.json'), { recursive: true });
  await expect(saveStore(dir).read('ban-mot')).rejects.toThrow();
  // Without a folder for saves there are none.
  const blocked = folder();
  writeFileSync(blocked, '');
  expect(await saveStore(blocked).read('ban-mot')).toBeNull();
});
