import { expect, test } from 'vitest';
import { findPath, type Graph } from '../../src/core/graph.ts';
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
  expect(findPath(w.graph, p('a'), p('d'), one, open)).toEqual(['a', 'e', 'd'].map(p));
  const avoidE = (_: number, to: number) => (to === p('e') ? 5 : 1);
  expect(findPath(w.graph, p('a'), p('d'), avoidE, open)).toEqual(['a', 'b', 'c', 'd'].map(p));
});

test('blocked provinces cannot be crossed but can be the target', () => {
  const { w, p } = testGame({ links: 'a-b b-c', factions: { x: 'a' } });
  const canLeave = (province: number) => province !== p('b');
  expect(findPath(w.graph, p('a'), p('c'), one, canLeave)).toBeNull();
  expect(findPath(w.graph, p('a'), p('b'), one, canLeave)).toEqual([p('a'), p('b')]);
  // A corps can always leave the province it stands in.
  expect(findPath(w.graph, p('b'), p('c'), one, canLeave)).toEqual([p('b'), p('c')]);
});

test('findPath to the same place, to nowhere and to an unknown province', () => {
  const { w, p } = testGame({ links: 'a-b c', factions: { x: 'a' } });
  expect(findPath(w.graph, p('a'), p('a'), one, open)).toEqual([p('a')]);
  expect(findPath(w.graph, p('a'), p('c'), one, open)).toBeNull();
  expect(findPath(w.graph, p('a'), 99, one, open)).toBeNull();
});

test('10,000 provinces: 100 long paths in under half a second', () => {
  const side = 100;
  const neighbours = Array.from({ length: side * side }, (_, i) => {
    const [col, row] = [i % side, Math.floor(i / side)];
    return [row > 0 && i - side, col > 0 && i - 1, col < side - 1 && i + 1, row < side - 1 && i + side].filter((n) => n !== false);
  });
  const graph: Graph = { neighbours, km: one };
  const started = performance.now();
  for (let i = 0; i < 100; i++) expect(findPath(graph, i, side * side - 1 - i, one, open)).toHaveLength(side + Math.abs(side - 1 - 2 * i));
  expect(performance.now() - started).toBeLessThan(500);
});
