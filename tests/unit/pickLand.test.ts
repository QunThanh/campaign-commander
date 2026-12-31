import { expect, test } from 'vitest';
import { pickLand, type Land } from '../../src/ui/found/pickLand.ts';
import { testGame } from '../helpers/world.ts';

const { w } = testGame({ links: 'x-a a-b b-c c-d d-e e-y', factions: { foe: 'x', rich: 'y' } });
const free = (...land: string[]): Land => ({ replaces: null, land });

test('a click on free land founds there, adds what is next to it, or takes it away again', () => {
  expect(pickLand(w, free(), 'b')).toEqual(free('b'));
  expect(pickLand(w, free('b'), 'a')).toEqual(free('b', 'a'));
  // Not next to it: another beginning.
  expect(pickLand(w, free('b'), 'e')).toEqual(free('e'));
  expect(pickLand(w, free('b', 'a', 'c'), 'd')).toEqual(free('d'));
  expect(pickLand(w, free('b', 'a'), 'b')).toEqual(free());
  // Whatever hung on it falls off as well.
  expect(pickLand(w, free('a', 'b', 'c'), 'b')).toEqual(free('a'));
  expect(pickLand(w, free('a', 'b', 'c'), 'c')).toEqual(free('a', 'b'));
});

test('a click on the land of a lord replaces the lord', () => {
  expect(pickLand(w, free('b', 'a'), 'x')).toEqual({ replaces: 'foe', land: [] });
  expect(pickLand(w, { replaces: 'foe', land: [] }, 'b')).toEqual(free('b'));
  expect(pickLand(w, free('b'), 'nowhere')).toEqual(free('b'));
});
