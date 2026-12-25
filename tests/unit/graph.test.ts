import { expect, test } from 'vitest';
import { findPath } from '../../src/core/graph.ts';
import { placeAt } from '../../src/core/places.ts';
import { isSea } from '../../src/core/state.ts';
import { testGame } from '../helpers/world.ts';

const one = () => 1;
const open = () => true;

test('neighbours come from the links, both ways, and distances are in kilometres', () => {
  const { w, p } = testGame({ links: 'a-b b-c a-b', factions: { x: 'a' } });
  expect(w.graph.neighbours).toEqual([[1], [0, 2], [1]]);
  expect(w.graph.km(p('a'), p('c'))).toBe(20);
});

test('findPath takes the cheapest way', () => {
  const { w, p } = testGame({ links: 'a-b b-c c-d a-e e-d', factions: { x: 'a' } });
  expect(findPath(w.graph.neighbours, p('a'), p('d'), one, open)).toEqual(['a', 'e', 'd'].map(p));
  const avoidE = (_: number, to: number) => (to === p('e') ? 5 : 1);
  expect(findPath(w.graph.neighbours, p('a'), p('d'), avoidE, open)).toEqual(['a', 'b', 'c', 'd'].map(p));
});

test('blocked provinces cannot be crossed but can be the target', () => {
  const { w, p } = testGame({ links: 'a-b b-c', factions: { x: 'a' } });
  const canLeave = (province: number) => province !== p('b');
  expect(findPath(w.graph.neighbours, p('a'), p('c'), one, canLeave)).toBeNull();
  expect(findPath(w.graph.neighbours, p('a'), p('b'), one, canLeave)).toEqual([p('a'), p('b')]);
  // A corps can always leave the province it stands in.
  expect(findPath(w.graph.neighbours, p('b'), p('c'), one, canLeave)).toEqual([p('b'), p('c')]);
});

test('a step that costs without end is not taken', () => {
  const { w, p } = testGame({ links: 'a-b b-c', factions: { x: 'a' } });
  const shut = (from: number, to: number) => (from === p('b') && to === p('c') ? Infinity : 1);
  expect(findPath(w.graph.neighbours, p('a'), p('c'), shut, open)).toBeNull();
  expect(findPath(w.graph.neighbours, p('c'), p('a'), shut, open)).toEqual(['c', 'b', 'a'].map(p));
});

test('findPath to the same place, to nowhere and to an unknown province', () => {
  const { w, p } = testGame({ links: 'a-b c', factions: { x: 'a' } });
  expect(findPath(w.graph.neighbours, p('a'), p('a'), one, open)).toEqual([p('a')]);
  expect(findPath(w.graph.neighbours, p('a'), p('c'), one, open)).toBeNull();
  expect(findPath(w.graph.neighbours, p('a'), 99, one, open)).toBeNull();
});

test('10,000 provinces: 100 long paths in under half a second', () => {
  const side = 100;
  const neighbours = Array.from({ length: side * side }, (_, i) => {
    const [col, row] = [i % side, Math.floor(i / side)];
    return [row > 0 && i - side, col > 0 && i - 1, col < side - 1 && i + 1, row < side - 1 && i + side].filter((n) => n !== false);
  });
  const started = performance.now();
  for (let i = 0; i < 100; i++) expect(findPath(neighbours, i, side * side - 1 - i, one, open)).toHaveLength(side + Math.abs(side - 1 - 2 * i));
  expect(performance.now() - started).toBeLessThan(500);
});

test('sea zones come after the provinces, and only the ways lead over them', () => {
  const { w, s, p } = testGame({ links: 'port-inland beach-inland', factions: { me: 'port' }, seas: 'bay gulf', seaLinks: 'port-bay bay-gulf gulf-beach' });
  // Everything that walks over the neighbours keeps to the land.
  expect(w.graph.neighbours).toHaveLength(3);
  expect(w.graph.neighbours[p('port')]).toEqual([p('inland')]);
  expect(w.graph.ways[p('port')]).toEqual([p('inland'), p('bay')]);
  expect(w.graph.ways[p('bay')]).toEqual([p('port'), p('gulf')]);
  expect(w.graph.coasts[p('port')]).toEqual([p('bay')]);
  expect(w.graph.coasts[p('inland')]).toEqual([]);
  expect(placeAt(w.bundle.map, p('gulf'))?.id).toBe('gulf');
  expect(placeAt(w.bundle.map, p('beach'))?.id).toBe('beach');
  expect(placeAt(w.bundle.map, 5)).toBeUndefined();
  expect(placeAt(w.bundle.map, -1)).toBeUndefined();
  expect(['port', 'beach', 'bay', 'gulf'].map((id) => isSea(s, p(id)))).toEqual([false, false, true, true]);
  expect(w.graph.km(p('port'), p('bay'))).toBeGreaterThan(0);
});
