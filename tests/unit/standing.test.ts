import { expect, test } from 'vitest';
import { standingOf } from '../../src/core/standing.ts';
import { testGame } from '../helpers/world.ts';

const board = () => testGame({
  links: 'a-b b-c c-d d-e e-f f-g', factions: { me: 'a', twin: 'b', large: 'c d', chief: 'e f g', lost: '' }, chieftains: ['chief'],
});
const places = ({ w, s }: ReturnType<typeof board>) => [0, 1, 2].map((faction) => standingOf(w, s, faction));

test('lords stand by their land; equals share a place and the next one comes after them', () => {
  const game = board();
  game.s.factions[4]!.alive = false;
  expect(places(game)).toEqual([{ place: 2, of: 3 }, { place: 2, of: 3 }, { place: 1, of: 3 }]);
  game.s.buildings[0] = ['city'];
  expect(places(game)).toEqual([{ place: 2, of: 3 }, { place: 3, of: 3 }, { place: 1, of: 3 }]);
  // Two of them before the last.
  game.s.owner = [3, 1, 2, 2, 1, 4, 4];
  game.s.buildings[0] = [];
  expect(places(game)).toEqual([{ place: 1, of: 3 }, { place: 1, of: 3 }, { place: 3, of: 3 }]);
});

test('men change nothing: they would tell what walls hide', () => {
  const game = board();
  const before = places(game);
  game.corps('twin', 'b', 90_000);
  expect(places(game)).toEqual(before);
});
