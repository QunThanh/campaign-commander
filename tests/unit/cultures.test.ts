import { expect, test } from 'vitest';
import { mixCultures } from '../../src/core/cultures.ts';
import { startGame } from '../../src/core/setup.ts';
import { realWorlds, SU_CHEP } from '../helpers/realWorld.ts';
import { testGame } from '../helpers/world.ts';

const sum = (shares: Record<string, number>) => Object.values(shares).reduce((all, share) => all + share, 0);
/** Cultures by province in the campaign, mixed with many seeds. */
const mixed = (links: string, cultures: Record<string, string | Record<string, number>>) => {
  const { w, s } = testGame({ links, factions: { me: '' } });
  w.bundle.campaign.provinceCultures = cultures;
  return Array.from({ length: 200 }, (_, seed) => mixCultures(w, { ...s, random: seed * 7919 }));
};

test('only provinces next to another culture have up to 20% of it', () => {
  const rounds = mixed('a-b b-c c-d', { a: 'one', b: 'one', c: 'other', d: 'other' });
  for (const [a, b, c, d] of rounds) {
    expect([a, d]).toEqual([{ one: 1 }, { other: 1 }]);
    expect(b?.other ?? 0).toBeLessThanOrEqual(0.2);
    expect(c?.one ?? 0).toBeLessThanOrEqual(0.2);
    expect([sum(b!), sum(c!)].map((all) => Number(all.toFixed(9)))).toEqual([1, 1]);
  }
  const shares = rounds.map(([, b]) => b?.other ?? 0);
  expect(Math.max(...shares)).toBeGreaterThan(0.17);
  expect(Math.min(...shares)).toBeLessThan(0.03);
});

test('two other cultures next door share it', () => {
  for (const [b] of mixed('b-a b-c', { b: 'one', a: 'other', c: 'third' })) {
    expect(b?.other).toBe(b?.third);
    expect((b?.other ?? 0) + (b?.third ?? 0)).toBeLessThanOrEqual(0.2 + 1e-9);
    expect(sum(b!)).toBeCloseTo(1, 9);
  }
});

test('shares written in the campaign are kept, and count for the neighbours by the largest of them', () => {
  const rounds = mixed('a-b b-c', { a: { one: 0.3, other: 0.7 }, b: 'one', c: 'one' });
  for (const [a, b, c] of rounds) expect([a, c, Object.keys(b!).includes('third')]).toEqual([{ one: 0.3, other: 0.7 }, { one: 1 }, false]);
  expect(rounds.some(([, b]) => (b?.other ?? 0) > 0)).toBe(true);
});

test('a new game mixes them once, the same way for the same seed, and leaves everything else as it was', async () => {
  const w = (await realWorlds())[SU_CHEP]!;
  const start = (seed: number) => startGame(w, { player: 'dinh-bo-linh', difficulty: 'normal', seed });
  expect(start(3).cultures).toEqual(start(3).cultures);
  expect(start(3).cultures).not.toEqual(start(4).cultures);
  expect(start(3).cultures.some((shares) => Object.keys(shares).length > 1)).toBe(true);
  for (const shares of start(3).cultures) expect(sum(shares)).toBeCloseTo(1, 9);
  const plain = { ...w, bundle: { ...w.bundle, campaign: { ...w.bundle.campaign, cultures: [], provinceCultures: {} } } };
  const without = startGame(plain, { player: 'dinh-bo-linh', difficulty: 'normal', seed: 3 });
  expect(without.cultures.every((shares) => Object.keys(shares).length === 0)).toBe(true);
  expect(without.corps).toEqual(start(3).corps);
});
