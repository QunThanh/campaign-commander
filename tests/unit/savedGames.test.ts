import { beforeAll, expect, test } from 'vitest';
import { saveStore } from '../../electron/saves.ts';
import { mkdtempSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { NewCountry } from '../../src/core/founding.ts';
import { toSave } from '../../src/core/save.ts';
import { startGame } from '../../src/core/setup.ts';
import type { World } from '../../src/core/rules.ts';
import { testGame } from '../helpers/world.ts';

const files = new Map<string, string>();
// What the window has in the app; it is read when the module is loaded.
Object.assign(globalThis, { saves: { read: async (id: string) => files.get(id) ?? null, write: async () => true } });
const { canFound, modeOf, readSaved, slotOf } = await import('../../src/ui/savedGames.ts');

const founding: NewCountry = { name: 'Đông Hải', king: 'Lê Thành', color: '#ef8577', flag: { design: 'frame', emblem: null, second: '#f3c64f', ink: '#fff6df' }, replaces: null, land: ['b'] };
let w: World;
beforeAll(() => { w = testGame({ links: 'a-b b-c', factions: { me: 'a', foe: 'c' } }).w; });
const start = (more = {}) => startGame(w, { player: 'me', difficulty: 'normal', seed: 1, ...more });

test('each way to play has a place of its own, worked out from the game', async () => {
  expect([slotOf('thu', 'campaign'), slotOf('thu', 'founded')]).toEqual(['thu', 'thu--founded']);
  expect([modeOf(start()), modeOf(start({ founding }))]).toEqual(['campaign', 'founded']);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'campaign-slots-'));
  expect(await saveStore(dir).write(slotOf('thu', 'founded'), 'x')).toBe(true);
  expect(readdirSync(dir)).toEqual(['thu--founded.json']);
});

test('a saved game is read from its place, and one that belongs into the other is not opened', async () => {
  files.set('test', toSave(w.bundle, start()));
  expect([(await readSaved(w, 'campaign'))?.state?.player, await readSaved(w, 'founded')]).toEqual([0, null]);
  files.set('test--founded', toSave(w.bundle, start({ founding })));
  expect((await readSaved(w, 'founded'))?.state?.factions[2]).toMatchObject({ id: 'founded', king: 'Lê Thành' });
  // It would be written to the other place and take the game that is there.
  files.set('test--founded', toSave(w.bundle, start()));
  expect(await readSaved(w, 'founded')).toEqual({ state: null, problem: 'broken' });
});

test('founding needs its numbers in the rules and a kit for flags', () => {
  const flagKit = { paints: [], inks: [], designs: [], emblems: [] };
  expect([canFound({ ...w.bundle, flagKit }), canFound(w.bundle), canFound({ ...w.bundle, flagKit, balance: { ...w.bundle.balance, founding: null } })]).toEqual([true, false, false]);
});
